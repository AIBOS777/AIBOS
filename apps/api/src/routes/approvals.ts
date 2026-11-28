// Approval centre (Phase 3): list approval requests and let the founder approve or reject them.
//
// Rules:
// - Deny by default: listing needs approval.read; deciding needs approval.decide (human-only),
//   the founder flag, and write access to the approval's business.
// - assertCanDecideApproval() is called before every decision: agents and system identities can
//   never decide, and nobody decides their own request.
// - A reason is required for both approve and reject.
// - A pending item past its expiry time is EXPIRED: it cannot be decided. A decision attempt marks it
//   expired (system event + audit row) and answers 409.
// - RECORD ONLY: a decision changes the approval record, its timeline and the audit log. It never
//   executes the requested action (no payment, no message, no deployment, no task run).

import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Pool, Queryable } from '@aibos/database';
import { execute, queryRows } from '@aibos/database';
import { withAudit, writeAudit, writeSecurityEvent } from '@aibos/audit';
import {
  ApprovalNotAllowedError,
  BUSINESS_ACCESS_SQL,
  PERMISSIONS,
  assertCanDecideApproval,
  levelsAtLeast,
  type Subject,
} from '@aibos/permissions';
import type { ApprovalSummary, ApprovalView } from '@aibos/shared';
import { ULID_PATTERN, iso, logCrossBusinessDenial } from '../lib/common.js';

const ListQuery = z.object({
  view: z.enum(['pending', 'decided', 'expired']).default('pending'),
  business: z.string().regex(/^BUS-\d{3}$/).optional(),
});

const DecisionBody = z.object({
  decision: z.enum(['approve', 'reject']),
  reason: z.string().trim().min(3).max(1000),
});

export interface ApprovalRow {
  id: number;
  approval_uid: string;
  title: string;
  request_summary: string;
  action_type: string;
  status: string;
  effective_status: string;
  data_label: string;
  amount: string | null;
  currency_code: string | null;
  requested_by_type: 'user' | 'agent' | 'system';
  requested_by_user_id: number | null;
  requested_by_agent_id: number | null;
  requester_user: string | null;
  requester_agent: string | null;
  created_at: Date;
  expires_at: Date | null;
  decided_by: string | null;
  decided_at: Date | null;
  decision_note: string | null;
  business_id: number;
  business_code: string;
  business_name: string;
}

export const SELECT_APPROVAL = `
  SELECT a.id, a.approval_uid, a.title, a.request_summary, a.action_type, a.status,
         CASE WHEN a.status = 'pending' AND a.expires_at IS NOT NULL AND a.expires_at <= UTC_TIMESTAMP()
              THEN 'expired' ELSE a.status END AS effective_status,
         a.data_label, a.amount, a.currency_code,
         a.requested_by_type, a.requested_by_user_id, a.requested_by_agent_id,
         ru.display_name AS requester_user, ag.name AS requester_agent,
         a.created_at, a.expires_at, du.display_name AS decided_by, a.decided_at, a.decision_note,
         a.business_id, b.business_code, b.name AS business_name
    FROM approvals a
    JOIN businesses b ON b.id = a.business_id
    LEFT JOIN users ru ON ru.id = a.requested_by_user_id
    LEFT JOIN agents ag ON ag.id = a.requested_by_agent_id
    LEFT JOIN users du ON du.id = a.decided_by_user_id
   WHERE b.deleted_at IS NULL`;

const VIEW_SQL: Record<ApprovalView, string> = {
  pending: ` AND a.status = 'pending' AND (a.expires_at IS NULL OR a.expires_at > UTC_TIMESTAMP())`,
  decided: ` AND a.status IN ('approved','rejected','cancelled')`,
  expired: ` AND (a.status = 'expired' OR (a.status = 'pending' AND a.expires_at IS NOT NULL AND a.expires_at <= UTC_TIMESTAMP()))`,
};
const VIEW_ORDER: Record<ApprovalView, string> = {
  pending: ' ORDER BY a.expires_at IS NULL, a.expires_at, a.created_at, a.id',
  decided: ' ORDER BY a.decided_at DESC, a.id DESC',
  expired: ' ORDER BY a.expires_at DESC, a.id DESC',
};

export function pendingApprovalsSql(): string {
  return VIEW_SQL.pending;
}

function requesterName(r: ApprovalRow): string {
  if (r.requested_by_type === 'agent') return r.requester_agent ? `${r.requester_agent} (AI agent)` : 'AI agent';
  if (r.requested_by_type === 'system') return 'AI-BOS system';
  return r.requester_user ?? 'Unknown user';
}

function isOwnRequest(r: ApprovalRow, userId: number): boolean {
  return r.requested_by_type === 'user' && Number(r.requested_by_user_id) === userId;
}

export function toApprovalSummary(r: ApprovalRow, subject: Subject): ApprovalSummary {
  const canDecide =
    r.effective_status === 'pending' &&
    subject.kind === 'user' &&
    subject.isFounder &&
    subject.permissions.has(PERMISSIONS.APPROVAL_DECIDE) &&
    !isOwnRequest(r, subject.userId);
  return {
    uid: r.approval_uid,
    title: r.title,
    summary: r.request_summary,
    business: { code: r.business_code, name: r.business_name },
    actionType: r.action_type,
    status: r.effective_status,
    amount: r.amount === null ? null : String(r.amount),
    currency: r.currency_code,
    requestedBy: requesterName(r),
    requestedAt: iso(r.created_at)!,
    expiresAt: iso(r.expires_at),
    decidedBy: r.decided_by,
    decidedAt: iso(r.decided_at),
    decisionNote: r.decision_note,
    dataLabel: r.data_label === 'sample' ? 'SAMPLE' : 'ACTUAL',
    canDecide,
  };
}

export type DecisionResult =
  | { ok: true; status: 'approved' | 'rejected' }
  | { ok: false; error: 'not_found' | 'already_decided' | 'expired' | 'forbidden'; reason?: string };

/**
 * Record a decision. The single enforcement point for approve/reject.
 * Exported so tests can prove that an agent or system subject is refused here, not just at the route.
 */
export async function decideApproval(
  pool: Pool,
  args: {
    subject: Subject;
    approvalId: number;
    decision: 'approve' | 'reject';
    reason: string;
    requestId?: string;
    ip?: string;
  },
): Promise<DecisionResult> {
  const { subject } = args;
  // Agents and system identities stop here, before the database is touched.
  if (subject.kind !== 'user') {
    try {
      assertCanDecideApproval(subject);
    } catch (err) {
      await writeSecurityEvent(pool, {
        eventType: 'approval_decision_denied',
        severity: 'high',
        description: `A ${subject.kind} identity tried to decide an approval: ${(err as Error).message}`,
        details: { approvalId: args.approvalId, subjectKind: subject.kind },
      });
      await writeAudit(pool, {
        // The agent id goes in the details, not the agent foreign key: a refused identity may not be a real agent.
        actorType: subject.kind === 'agent' ? 'agent' : 'system',
        action: 'approval.decision_denied',
        entityType: 'approval',
        entityId: args.approvalId,
        after: {
          reason: (err as Error).message,
          subjectKind: subject.kind,
          agentId: subject.kind === 'agent' ? subject.agentId : null,
        },
        requestId: args.requestId ?? null,
        ip: args.ip ?? null,
      });
      return { ok: false, error: 'forbidden', reason: (err as Error).message };
    }
    return { ok: false, error: 'forbidden' };
  }

  const outcome = await withAudit(pool, async (conn, audit): Promise<DecisionResult> => {
    const [cur] = await queryRows<ApprovalRow>(conn, `${SELECT_APPROVAL} AND a.id = ? FOR UPDATE`, [args.approvalId]);
    if (!cur) return { ok: false, error: 'not_found' };

    try {
      assertCanDecideApproval(subject, {
        requestedByType: cur.requested_by_type,
        requestedById: cur.requested_by_type === 'user' ? Number(cur.requested_by_user_id) : null,
      });
    } catch (err) {
      if (!(err instanceof ApprovalNotAllowedError)) throw err;
      return { ok: false, error: 'forbidden', reason: err.message };
    }

    if (cur.effective_status === 'expired' && cur.status === 'pending') {
      await execute(conn, `UPDATE approvals SET status = 'expired' WHERE id = ?`, [cur.id]);
      await execute(
        conn,
        `INSERT INTO approval_events (approval_id, event_type, actor_type, note) VALUES (?, 'expired', 'system', ?)`,
        [cur.id, 'Expired before a decision was made'],
      );
      await audit({
        actorType: 'system',
        businessId: Number(cur.business_id),
        action: 'approval.expired',
        entityType: 'approval',
        entityId: Number(cur.id),
        approvalId: Number(cur.id),
        before: { approvalUid: cur.approval_uid, status: 'pending' },
        after: { approvalUid: cur.approval_uid, status: 'expired', expiresAt: iso(cur.expires_at) },
        requestId: args.requestId ?? null,
        ip: args.ip ?? null,
      });
      return { ok: false, error: 'expired' };
    }
    if (cur.status !== 'pending') return { ok: false, error: cur.status === 'expired' ? 'expired' : 'already_decided' };

    const status = args.decision === 'approve' ? 'approved' : 'rejected';
    await execute(
      conn,
      `UPDATE approvals SET status = ?, decided_by_user_id = ?, decided_at = UTC_TIMESTAMP(), decision_note = ? WHERE id = ?`,
      [status, subject.userId, args.reason, cur.id],
    );
    await execute(
      conn,
      `INSERT INTO approval_events (approval_id, event_type, actor_type, actor_user_id, note, event_data)
       VALUES (?, ?, 'user', ?, ?, ?)`,
      [cur.id, status, subject.userId, args.reason, JSON.stringify({ executed: false })],
    );
    await audit({
      actorType: 'user',
      actorUserId: subject.userId,
      businessId: Number(cur.business_id),
      action: `approval.${status}`,
      entityType: 'approval',
      entityId: Number(cur.id),
      approvalId: Number(cur.id),
      before: { approvalUid: cur.approval_uid, status: 'pending' },
      after: {
        approvalUid: cur.approval_uid,
        status,
        reason: args.reason,
        actionType: cur.action_type,
        // Phase 3 records decisions only. Nothing is executed.
        executed: false,
      },
      requestId: args.requestId ?? null,
      ip: args.ip ?? null,
    });
    return { ok: true, status };
  });

  if (!outcome.ok && outcome.error === 'forbidden') {
    await writeSecurityEvent(pool, {
      eventType: 'approval_decision_denied',
      severity: 'medium',
      userId: subject.userId,
      ip: args.ip,
      description: `Approval decision refused: ${outcome.reason ?? 'not allowed'}`,
      details: { approvalId: args.approvalId },
    });
    await writeAudit(pool, {
      actorType: 'user',
      actorUserId: subject.userId,
      action: 'approval.decision_denied',
      entityType: 'approval',
      entityId: args.approvalId,
      approvalId: args.approvalId,
      after: { reason: outcome.reason ?? 'not allowed' },
      requestId: args.requestId ?? null,
      ip: args.ip ?? null,
    });
  }
  return outcome;
}

export async function approvalRoutes(app: FastifyInstance, opts: { pool: Pool }): Promise<void> {
  const { pool } = opts;
  const read = { access: { permission: PERMISSIONS.APPROVAL_READ } } as const;

  async function findVisible(db: Queryable, uid: string, userId: number, minLevel: 'read' | 'write', ip?: string) {
    if (!ULID_PATTERN.test(uid)) return null;
    const [row] = await queryRows<ApprovalRow>(
      db,
      `${SELECT_APPROVAL} AND a.approval_uid = ? AND ${BUSINESS_ACCESS_SQL}`,
      [uid, userId, levelsAtLeast(minLevel)],
    );
    if (row) return row;
    const [exists] = await queryRows<{ business_id: number }>(db, 'SELECT business_id FROM approvals WHERE approval_uid = ?', [uid]);
    if (exists) await logCrossBusinessDenial(pool, { userId, businessId: Number(exists.business_id), what: `approval ${uid}`, ip });
    return null;
  }

  app.get('/approvals', { config: read }, async (request) => {
    const q = ListQuery.parse(request.query);
    const userId = request.sessionUser!.userId;
    let sql = `${SELECT_APPROVAL} AND ${BUSINESS_ACCESS_SQL}${VIEW_SQL[q.view]}`;
    const params: unknown[] = [userId, levelsAtLeast('read')];
    if (q.business) {
      sql += ' AND b.business_code = ?';
      params.push(q.business);
    }
    sql += `${VIEW_ORDER[q.view]} LIMIT 201`;
    const rows = await queryRows<ApprovalRow>(pool, sql, params);
    const approvals = rows.slice(0, 200).map((r) => toApprovalSummary(r, request.subject));
    return { view: q.view, count: approvals.length, truncated: rows.length > 200, approvals };
  });

  app.get<{ Params: { uid: string } }>('/approvals/:uid', { config: read }, async (request, reply) => {
    const row = await findVisible(pool, request.params.uid, request.sessionUser!.userId, 'read', request.ip);
    if (!row) return reply.code(404).send({ error: 'not_found' });
    const events = await queryRows<{ occurred_at: Date; event_type: string; actor_type: string; actor: string | null; note: string | null }>(
      pool,
      `SELECT e.occurred_at, e.event_type, e.actor_type, u.display_name AS actor, e.note
         FROM approval_events e LEFT JOIN users u ON u.id = e.actor_user_id
        WHERE e.approval_id = ? ORDER BY e.occurred_at, e.id`,
      [row.id],
    );
    return {
      ...toApprovalSummary(row, request.subject),
      events: events.map((e) => ({
        at: iso(e.occurred_at),
        event: e.event_type,
        actor: e.actor ?? (e.actor_type === 'system' ? 'AI-BOS system' : e.actor_type),
        note: e.note,
      })),
    };
  });

  app.post<{ Params: { uid: string } }>(
    '/approvals/:uid/decision',
    { config: { access: { permission: PERMISSIONS.APPROVAL_DECIDE } } },
    async (request, reply) => {
      const user = request.sessionUser!;
      if (!user.isFounder) return reply.code(403).send({ error: 'forbidden' });
      const body = DecisionBody.parse(request.body);
      const visible = await findVisible(pool, request.params.uid, user.userId, 'write', request.ip);
      if (!visible) return reply.code(404).send({ error: 'not_found' });

      const result = await decideApproval(pool, {
        subject: request.subject,
        approvalId: Number(visible.id),
        decision: body.decision,
        reason: body.reason,
        requestId: request.id,
        ip: request.ip,
      });
      if (!result.ok) {
        const code = result.error === 'not_found' ? 404 : result.error === 'forbidden' ? 403 : 409;
        return reply.code(code).send({ error: result.error });
      }
      const fresh = await findVisible(pool, visible.approval_uid, user.userId, 'read');
      return {
        approval: toApprovalSummary(fresh!, request.subject),
        executed: false,
        message: 'Decision recorded in the audit log. Nothing was executed: AI-BOS does not move money or contact anyone in Phase 3.',
      };
    },
  );
}
