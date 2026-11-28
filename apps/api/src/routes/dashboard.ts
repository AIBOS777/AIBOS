// Founder home dashboard and portfolio dashboard (Phase 3).
//
// Every number here is COUNTED from real AI-BOS records (label ACTUAL). Rows created by the
// optional sample script are counted separately (label SAMPLE) and never added to ACTUAL.
// Money, leads, customers and health have no data source yet: the web app shows them as
// NOT CONNECTED. Nothing is estimated or invented.
// All counts are limited to the businesses in the caller's user_business_access rows.

import type { FastifyInstance } from 'fastify';
import type { Pool } from '@aibos/database';
import { queryRows } from '@aibos/database';
import { BUSINESS_ACCESS_SQL, PERMISSIONS, can, levelsAtLeast } from '@aibos/permissions';
import { isBusinessCode, type ActivityItem, type DashboardResponse, type PortfolioSummary } from '@aibos/shared';
import { iso, istDayBoundsUtc, labelled } from '../lib/common.js';
import { SELECT_TASK, toTaskSummary, type TaskRow } from './tasks.js';
import { SELECT_APPROVAL, pendingApprovalsSql, toApprovalSummary, type ApprovalRow } from './approvals.js';

type Row = { data_label: string; n: number };

export async function portfolioSummary(pool: Pool, userId: number): Promise<PortfolioSummary> {
  const access = [userId, levelsAtLeast('aggregate')];
  const stages = await queryRows<{ id: number; code: string; name: string }>(pool, 'SELECT id, code, name FROM business_stages ORDER BY sort_order');
  const statuses = await queryRows<{ code: string; name: string; n: number }>(
    pool,
    `SELECT bs.code, bs.name, COUNT(b.id) AS n
       FROM business_statuses bs
       LEFT JOIN businesses b ON b.status_id = bs.id AND b.deleted_at IS NULL AND ${BUSINESS_ACCESS_SQL}
      GROUP BY bs.id, bs.code, bs.name, bs.sort_order ORDER BY bs.sort_order`,
    access,
  );
  const cells = await queryRows<{ sector_number: number; sector_name: string; stage_code: string | null; n: number }>(
    pool,
    `SELECT s.sector_number, s.name AS sector_name, st.code AS stage_code, COUNT(b.id) AS n
       FROM portfolio_sectors s
       LEFT JOIN businesses b ON b.sector_id = s.id AND b.deleted_at IS NULL AND ${BUSINESS_ACCESS_SQL}
       LEFT JOIN business_stages st ON st.id = b.stage_id
      GROUP BY s.sector_number, s.name, st.code ORDER BY s.sector_number`,
    access,
  );
  const [flags] = await queryRows<{ total: number; internal: number | null; regulated: number | null }>(
    pool,
    `SELECT COUNT(*) AS total, SUM(b.is_internal) AS internal, SUM(b.is_regulated) AS regulated
       FROM businesses b WHERE b.deleted_at IS NULL AND ${BUSINESS_ACCESS_SQL}`,
    access,
  );

  const sectorMap = new Map<number, { number: number; name: string; counts: Map<string, number> }>();
  for (const c of cells) {
    const num = Number(c.sector_number);
    if (!sectorMap.has(num)) sectorMap.set(num, { number: num, name: c.sector_name, counts: new Map() });
    if (c.stage_code) sectorMap.get(num)!.counts.set(c.stage_code, Number(c.n));
  }
  const stageTotals = new Map<string, number>();
  const bySector = [...sectorMap.values()].map((s) => {
    const byStage = stages.map((st) => ({ code: st.code, name: st.name, count: s.counts.get(st.code) ?? 0 }));
    for (const x of byStage) stageTotals.set(x.code, (stageTotals.get(x.code) ?? 0) + x.count);
    return { number: s.number, name: s.name, count: byStage.reduce((a, x) => a + x.count, 0), byStage };
  });
  return {
    total: Number(flags?.total ?? 0),
    byStage: stages.map((st) => ({ code: st.code, name: st.name, count: stageTotals.get(st.code) ?? 0 })),
    byStatus: statuses.map((s) => ({ code: s.code, name: s.name, count: Number(s.n) })),
    bySector,
    internal: Number(flags?.internal ?? 0),
    regulated: Number(flags?.regulated ?? 0),
  };
}

async function recentActivity(pool: Pool, userId: number, businessCode?: string, limit = 10): Promise<ActivityItem[]> {
  // Platform-level rows (business_id NULL, e.g. logins) are included only on the home feed.
  const params: unknown[] = [userId, levelsAtLeast('read')];
  let where = `(a.business_id IS NULL OR EXISTS (SELECT 1 FROM businesses b WHERE b.id = a.business_id AND ${BUSINESS_ACCESS_SQL}))`;
  if (businessCode) {
    where = `EXISTS (SELECT 1 FROM businesses b WHERE b.id = a.business_id AND b.business_code = ? AND ${BUSINESS_ACCESS_SQL})`;
    params.unshift(businessCode);
  }
  const rows = await queryRows<{ occurred_at: Date; action: string; actor_type: string; actor: string | null; agent: string | null; business_code: string | null; entity_type: string }>(
    pool,
    `SELECT a.occurred_at, a.action, a.actor_type, u.display_name AS actor, ag.name AS agent, bz.business_code, a.entity_type
       FROM audit_logs a
       LEFT JOIN users u ON u.id = a.actor_user_id
       LEFT JOIN agents ag ON ag.id = a.actor_agent_id
       LEFT JOIN businesses bz ON bz.id = a.business_id
      WHERE ${where}
      ORDER BY a.id DESC LIMIT ${Math.max(1, Math.min(50, limit))}`,
    params,
  );
  return rows.map((r) => ({
    at: iso(r.occurred_at)!,
    action: r.action,
    actor: r.actor ?? r.agent ?? (r.actor_type === 'system' ? 'AI-BOS system' : r.actor_type),
    businessCode: r.business_code,
    entityType: r.entity_type,
  }));
}

export async function dashboardRoutes(app: FastifyInstance, opts: { pool: Pool }): Promise<void> {
  const { pool } = opts;
  const read = { access: { permission: PERMISSIONS.BUSINESS_READ } } as const;

  app.get('/portfolio/summary', { config: read }, async (request) => portfolioSummary(pool, request.sessionUser!.userId));

  app.get('/dashboard', { config: read }, async (request): Promise<DashboardResponse> => {
    const userId = request.sessionUser!.userId;
    const subject = request.subject;
    const access = [userId, levelsAtLeast('read')];
    const now = new Date();

    let tasks: DashboardResponse['tasks'] = null;
    if (can(subject, PERMISSIONS.TASK_READ)) {
      const base = `FROM tasks t JOIN businesses b ON b.id = t.business_id JOIN task_statuses ts ON ts.id = t.status_id
                    WHERE t.deleted_at IS NULL AND b.deleted_at IS NULL AND ${BUSINESS_ACCESS_SQL}`;
      const count = (extra: string, params: unknown[] = []) =>
        queryRows<Row>(pool, `SELECT t.data_label, COUNT(*) AS n ${base} ${extra} GROUP BY t.data_label`, [...access, ...params]);
      const { start, end } = istDayBoundsUtc(now);
      const overdueRows = await queryRows<TaskRow>(
        pool,
        `${SELECT_TASK} AND ${BUSINESS_ACCESS_SQL} AND t.deadline_at < UTC_TIMESTAMP() AND ts.is_terminal = 0
          ORDER BY t.data_label = 'sample', t.deadline_at, t.priority LIMIT 5`,
        access,
      );
      tasks = {
        open: labelled(await count('AND ts.is_terminal = 0')),
        overdue: labelled(await count('AND ts.is_terminal = 0 AND t.deadline_at < UTC_TIMESTAMP()')),
        dueToday: labelled(await count('AND ts.is_terminal = 0 AND t.deadline_at >= ? AND t.deadline_at < ?', [start, end])),
        completed: labelled(await count("AND ts.code = 'completed'")),
        failed: labelled(await count("AND ts.code = 'failed'")),
        overdueTop: overdueRows.map((r) => toTaskSummary(r, now)),
      };
    }

    let approvals: DashboardResponse['approvals'] = null;
    if (can(subject, PERMISSIONS.APPROVAL_READ)) {
      const base = `FROM approvals a JOIN businesses b ON b.id = a.business_id WHERE b.deleted_at IS NULL AND ${BUSINESS_ACCESS_SQL}`;
      const pending = await queryRows<Row>(pool, `SELECT a.data_label, COUNT(*) AS n ${base} ${pendingApprovalsSql()} GROUP BY a.data_label`, access);
      const expired = await queryRows<Row>(
        pool,
        `SELECT a.data_label, COUNT(*) AS n ${base}
            AND (a.status = 'expired' OR (a.status = 'pending' AND a.expires_at IS NOT NULL AND a.expires_at <= UTC_TIMESTAMP()))
          GROUP BY a.data_label`,
        access,
      );
      const top = await queryRows<ApprovalRow>(
        pool,
        `${SELECT_APPROVAL} AND ${BUSINESS_ACCESS_SQL} ${pendingApprovalsSql()}
          ORDER BY a.data_label = 'sample', a.expires_at IS NULL, a.expires_at, a.created_at LIMIT 5`,
        access,
      );
      approvals = {
        pending: labelled(pending),
        expired: labelled(expired),
        top: top.map((r) => toApprovalSummary(r, subject)),
      };
    }

    return {
      generatedAt: now.toISOString(),
      approvals,
      tasks,
      portfolio: await portfolioSummary(pool, userId),
      activity: can(subject, PERMISSIONS.AUDIT_READ) ? await recentActivity(pool, userId) : null,
    };
  });

  app.get<{ Params: { code: string } }>(
    '/businesses/:code/activity',
    { config: { access: { permission: PERMISSIONS.AUDIT_READ } } },
    async (request, reply) => {
      if (!isBusinessCode(request.params.code)) return reply.code(404).send({ error: 'not_found' });
      const userId = request.sessionUser!.userId;
      const [visible] = await queryRows<{ id: number }>(
        pool,
        `SELECT b.id FROM businesses b WHERE b.business_code = ? AND b.deleted_at IS NULL AND ${BUSINESS_ACCESS_SQL}`,
        [request.params.code, userId, levelsAtLeast('read')],
      );
      if (!visible) return reply.code(404).send({ error: 'not_found' });
      return { activity: await recentActivity(pool, userId, request.params.code, 20) };
    },
  );
}
