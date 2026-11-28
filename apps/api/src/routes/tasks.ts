// Task board (Phase 3): list, view, create, edit and change the status of tasks.
//
// - Every query is limited to businesses in the caller's user_business_access rows.
//   A task in another business answers 404 (same as a task that does not exist) and is
//   logged as a security event.
// - Creating, editing and changing status need task.manage AND the founder flag AND write
//   access to the task's business. Every change writes an audit row in the same transaction,
//   plus a task_logs line for the task's own history.
// - Only valid status moves are allowed (TASK_TRANSITIONS); finished tasks are final.
// - Nothing here runs a task, calls an AI or sends anything. It is a record of work.

import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Pool, Queryable } from '@aibos/database';
import { execute, queryRows } from '@aibos/database';
import { withAudit } from '@aibos/audit';
import { BUSINESS_ACCESS_SQL, PERMISSIONS, levelsAtLeast } from '@aibos/permissions';
import {
  TASK_TRANSITIONS,
  TERMINAL_TASK_STATUSES,
  canMoveTask,
  isBusinessCode,
  isTaskOverdue,
  type LookupItem,
  type TaskDetail,
  type TaskMeta,
  type TaskStatusCode,
  type TaskSummary,
} from '@aibos/shared';
import { ULID_PATTERN, iso, logCrossBusinessDenial, newUlid, userHasBusinessAccess } from '../lib/common.js';

const CODE = /^[a-z_]{2,48}$/;

/** A due date/time with an explicit offset, e.g. 2026-12-01T18:00:00+05:30 (the web app sends IST). */
const DueAt = z
  .string()
  .trim()
  .max(40)
  .refine((s) => /([+-]\d{2}:\d{2}|Z)$/.test(s) && !Number.isNaN(Date.parse(s)), {
    message: 'Due date must be a date and time with a time zone, e.g. 2026-12-01T18:00:00+05:30',
  })
  .refine((s) => {
    const y = new Date(s).getUTCFullYear();
    return y >= 2020 && y <= 2100;
  }, { message: 'Due date must be between 2020 and 2100' });

const ListQuery = z.object({
  business: z.string().regex(/^BUS-\d{3}$/).optional(),
  status: z.string().regex(CODE).optional(),
  owner: z.union([z.literal('me'), z.literal('none'), z.string().regex(/^\d{1,10}$/)]).optional(),
  overdue: z.enum(['1', 'true']).optional(),
});

const CreateBody = z.object({
  businessCode: z.string().regex(/^BUS-\d{3}$/),
  title: z.string().trim().min(3).max(200),
  description: z.string().trim().max(4000).default(''),
  department: z.string().regex(CODE),
  priority: z.coerce.number().int().min(1).max(5).default(3),
  dueAt: DueAt.nullable().optional(),
  ownerUserId: z.number().int().positive().nullable().optional(),
});

const EditBody = z
  .object({
    title: z.string().trim().min(3).max(200).optional(),
    description: z.string().trim().max(4000).optional(),
    department: z.string().regex(CODE).optional(),
    priority: z.coerce.number().int().min(1).max(5).optional(),
    dueAt: DueAt.nullable().optional(),
    ownerUserId: z.number().int().positive().nullable().optional(),
  })
  .strict();

const StatusBody = z.object({
  status: z.string().regex(CODE),
  note: z.string().trim().max(500).optional(),
});

interface TaskRow {
  id: number;
  task_uid: string;
  title: string;
  description: string;
  priority: number;
  data_label: string;
  requires_approval: number;
  deadline_at: Date | null;
  started_at: Date | null;
  completed_at: Date | null;
  cancelled_at: Date | null;
  created_at: Date;
  updated_at: Date;
  business_id: number;
  business_code: string;
  business_name: string;
  department_id: number;
  dept_code: string;
  dept_name: string;
  status_id: number;
  status_code: string;
  status_name: string;
  owner_user_id: number | null;
  owner_name: string | null;
  created_by_name: string | null;
}

export const SELECT_TASK = `
  SELECT t.id, t.task_uid, t.title, t.description, t.priority, t.data_label, t.requires_approval,
         t.deadline_at, t.started_at, t.completed_at, t.cancelled_at, t.created_at, t.updated_at,
         t.business_id, b.business_code, b.name AS business_name,
         t.department_id, d.code AS dept_code, d.name AS dept_name,
         t.status_id, ts.code AS status_code, ts.name AS status_name,
         t.owner_user_id, ou.display_name AS owner_name, cu.display_name AS created_by_name
    FROM tasks t
    JOIN businesses b ON b.id = t.business_id
    JOIN departments d ON d.id = t.department_id
    JOIN task_statuses ts ON ts.id = t.status_id
    LEFT JOIN users ou ON ou.id = t.owner_user_id
    LEFT JOIN users cu ON cu.id = t.created_by_user_id
   WHERE t.deleted_at IS NULL AND b.deleted_at IS NULL`;

export function toTaskSummary(r: TaskRow, now: Date = new Date()): TaskSummary {
  const dueAt = iso(r.deadline_at);
  return {
    uid: r.task_uid,
    title: r.title,
    business: { code: r.business_code, name: r.business_name },
    department: { code: r.dept_code, name: r.dept_name },
    status: { code: r.status_code, name: r.status_name },
    priority: Number(r.priority),
    owner: r.owner_user_id === null ? null : { id: Number(r.owner_user_id), name: r.owner_name ?? 'Unknown user' },
    dueAt,
    overdue: isTaskOverdue(dueAt, r.status_code, now),
    dataLabel: r.data_label === 'sample' ? 'SAMPLE' : 'ACTUAL',
    createdAt: iso(r.created_at)!,
    updatedAt: iso(r.updated_at)!,
  };
}

export type { TaskRow };

async function statusLookup(db: Queryable): Promise<Map<string, { id: number; name: string }>> {
  const rows = await queryRows<{ id: number; code: string; name: string }>(db, 'SELECT id, code, name FROM task_statuses ORDER BY sort_order');
  return new Map(rows.map((r) => [r.code, { id: Number(r.id), name: r.name }]));
}

export async function taskRoutes(app: FastifyInstance, opts: { pool: Pool }): Promise<void> {
  const { pool } = opts;
  const read = { access: { permission: PERMISSIONS.TASK_READ } } as const;
  const manage = { access: { permission: PERMISSIONS.TASK_MANAGE } } as const;

  /** One task the caller may see at the given level, or null (security event if it exists elsewhere). */
  async function findVisible(db: Queryable, uid: string, userId: number, minLevel: 'read' | 'write', ip?: string, lock = false) {
    if (!ULID_PATTERN.test(uid)) return null;
    const [row] = await queryRows<TaskRow>(
      db,
      `${SELECT_TASK} AND t.task_uid = ? AND ${BUSINESS_ACCESS_SQL}${lock ? ' FOR UPDATE' : ''}`,
      [uid, userId, levelsAtLeast(minLevel)],
    );
    if (row) return row;
    const [exists] = await queryRows<{ business_id: number }>(db, 'SELECT business_id FROM tasks WHERE task_uid = ?', [uid]);
    if (exists) await logCrossBusinessDenial(pool, { userId, businessId: Number(exists.business_id), what: `task ${uid}`, ip });
    return null;
  }

  async function loadHistory(taskId: number, businessId: number) {
    const rows = await queryRows<{ logged_at: Date; event_type: string; message: string }>(
      pool,
      `SELECT logged_at, event_type, message FROM task_logs WHERE business_id = ? AND task_id = ?
        ORDER BY logged_at DESC, id DESC LIMIT 100`,
      [businessId, taskId],
    );
    return rows.map((r) => ({ at: iso(r.logged_at)!, event: r.event_type, message: r.message }));
  }

  async function toDetail(r: TaskRow): Promise<TaskDetail> {
    const statuses = await statusLookup(pool);
    const next = TASK_TRANSITIONS[r.status_code as TaskStatusCode] ?? [];
    return {
      ...toTaskSummary(r),
      description: r.description,
      requiresApproval: Number(r.requires_approval) === 1,
      startedAt: iso(r.started_at),
      completedAt: iso(r.completed_at),
      cancelledAt: iso(r.cancelled_at),
      createdBy: r.created_by_name,
      allowedNextStatuses: next.map((code): LookupItem => ({ code, name: statuses.get(code)?.name ?? code })),
      history: await loadHistory(Number(r.id), Number(r.business_id)),
    };
  }

  /** Owner must be an active user with at least read access to the task's business. */
  async function ownerOk(db: Queryable, ownerUserId: number | null | undefined, businessId: number): Promise<boolean> {
    if (ownerUserId === null || ownerUserId === undefined) return true;
    return userHasBusinessAccess(db, ownerUserId, businessId, levelsAtLeast('read'));
  }

  app.get('/tasks/meta', { config: read }, async (request): Promise<TaskMeta> => {
    const userId = request.sessionUser!.userId;
    const statuses = await queryRows<LookupItem>(pool, 'SELECT code, name FROM task_statuses ORDER BY sort_order');
    const departments = await queryRows<LookupItem>(pool, 'SELECT code, name FROM departments ORDER BY name');
    const businesses = await queryRows<{ business_code: string; name: string }>(
      pool,
      `SELECT b.business_code, b.name FROM businesses b WHERE b.deleted_at IS NULL AND ${BUSINESS_ACCESS_SQL} ORDER BY b.business_number`,
      [userId, levelsAtLeast('read')],
    );
    // People who can own tasks: active users who share at least one business with the caller.
    const owners = await queryRows<{ id: number; display_name: string }>(
      pool,
      `SELECT DISTINCT u.id, u.display_name FROM users u
         JOIN user_business_access a ON a.user_id = u.id
        WHERE u.status = 'active' AND u.deleted_at IS NULL
          AND a.business_id IN (SELECT business_id FROM user_business_access WHERE user_id = ?)
        ORDER BY u.display_name`,
      [userId],
    );
    return {
      statuses,
      departments,
      owners: owners.map((o) => ({ id: Number(o.id), name: o.display_name })),
      businesses: businesses.map((b) => ({ code: b.business_code, name: b.name })),
      transitions: Object.fromEntries(Object.entries(TASK_TRANSITIONS).map(([k, v]) => [k, [...v]])),
    };
  });

  app.get('/tasks', { config: read }, async (request) => {
    const q = ListQuery.parse(request.query);
    const userId = request.sessionUser!.userId;
    let sql = `${SELECT_TASK} AND ${BUSINESS_ACCESS_SQL}`;
    const params: unknown[] = [userId, levelsAtLeast('read')];
    if (q.business) {
      sql += ' AND b.business_code = ?';
      params.push(q.business);
    }
    if (q.status) {
      sql += ' AND ts.code = ?';
      params.push(q.status);
    }
    if (q.owner === 'me') {
      sql += ' AND t.owner_user_id = ?';
      params.push(userId);
    } else if (q.owner === 'none') {
      sql += ' AND t.owner_user_id IS NULL';
    } else if (q.owner) {
      sql += ' AND t.owner_user_id = ?';
      params.push(Number(q.owner));
    }
    if (q.overdue) {
      sql += ' AND t.deadline_at < UTC_TIMESTAMP() AND ts.is_terminal = 0';
    }
    sql += ' ORDER BY ts.sort_order, t.deadline_at IS NULL, t.deadline_at, t.priority, t.id LIMIT 501';
    const rows = await queryRows<TaskRow>(pool, sql, params);
    const now = new Date();
    const truncated = rows.length > 500;
    const tasks = rows.slice(0, 500).map((r) => toTaskSummary(r, now));
    return { count: tasks.length, truncated, tasks };
  });

  app.get<{ Params: { uid: string } }>('/tasks/:uid', { config: read }, async (request, reply) => {
    const row = await findVisible(pool, request.params.uid, request.sessionUser!.userId, 'read', request.ip);
    if (!row) return reply.code(404).send({ error: 'not_found' });
    return toDetail(row);
  });

  app.post('/tasks', { config: manage }, async (request, reply) => {
    const user = request.sessionUser!;
    if (!user.isFounder) return reply.code(403).send({ error: 'forbidden' });
    const body = CreateBody.parse(request.body);
    if (!isBusinessCode(body.businessCode)) return reply.code(400).send({ error: 'invalid_input' });

    const [biz] = await queryRows<{ id: number; business_code: string }>(
      pool,
      `SELECT b.id, b.business_code FROM businesses b WHERE b.deleted_at IS NULL AND b.business_code = ? AND ${BUSINESS_ACCESS_SQL}`,
      [body.businessCode, user.userId, levelsAtLeast('write')],
    );
    if (!biz) {
      const [exists] = await queryRows<{ id: number }>(pool, 'SELECT id FROM businesses WHERE business_code = ?', [body.businessCode]);
      if (exists) await logCrossBusinessDenial(pool, { userId: user.userId, businessId: Number(exists.id), what: body.businessCode, ip: request.ip });
      return reply.code(404).send({ error: 'not_found' });
    }

    const uid = newUlid();
    const result = await withAudit(pool, async (conn, audit) => {
      const [dept] = await queryRows<{ id: number }>(conn, 'SELECT id FROM departments WHERE code = ?', [body.department]);
      if (!dept) return { error: 'unknown_department' as const };
      if (!(await ownerOk(conn, body.ownerUserId, Number(biz.id)))) return { error: 'invalid_owner' as const };
      const statuses = await statusLookup(conn);
      const created = statuses.get('created')!;
      const dueAt = body.dueAt ? new Date(body.dueAt) : null;
      const res = await execute(
        conn,
        `INSERT INTO tasks (task_uid, business_id, department_id, owner_user_id, task_type, title, description,
                            priority, data_label, status_id, deadline_at, created_by_type, created_by_user_id)
         VALUES (?, ?, ?, ?, 'manual', ?, ?, ?, 'actual', ?, ?, 'user', ?)`,
        [uid, biz.id, dept.id, body.ownerUserId ?? null, body.title, body.description, body.priority, created.id, dueAt, user.userId],
      );
      const taskId = res.insertId;
      await execute(
        conn,
        `INSERT INTO task_logs (business_id, task_id, level, event_type, message) VALUES (?, ?, 'info', 'created', ?)`,
        [biz.id, taskId, `Task created by ${user.displayName} (status: Created)`],
      );
      await audit({
        actorType: 'user',
        actorUserId: user.userId,
        businessId: Number(biz.id),
        action: 'task.created',
        entityType: 'task',
        entityId: taskId,
        after: {
          taskUid: uid,
          businessCode: biz.business_code,
          title: body.title,
          department: body.department,
          priority: body.priority,
          status: 'created',
          dueAt: dueAt ? dueAt.toISOString() : null,
          ownerUserId: body.ownerUserId ?? null,
        },
        requestId: request.id,
        ip: request.ip,
      });
      return { error: null };
    });
    if (result.error) return reply.code(400).send({ error: result.error });

    const row = await findVisible(pool, uid, user.userId, 'read');
    return reply.code(201).send(await toDetail(row!));
  });

  app.patch<{ Params: { uid: string } }>('/tasks/:uid', { config: manage }, async (request, reply) => {
    const user = request.sessionUser!;
    if (!user.isFounder) return reply.code(403).send({ error: 'forbidden' });
    const body = EditBody.parse(request.body);

    const visible = await findVisible(pool, request.params.uid, user.userId, 'write', request.ip);
    if (!visible) return reply.code(404).send({ error: 'not_found' });

    const result = await withAudit(pool, async (conn, audit) => {
      const [cur] = await queryRows<TaskRow>(conn, `${SELECT_TASK} AND t.id = ? FOR UPDATE`, [visible.id]);
      if (!cur) return { error: 'not_found' as const };
      if (TERMINAL_TASK_STATUSES.has(cur.status_code as TaskStatusCode)) return { error: 'task_closed' as const };

      const sets: string[] = [];
      const params: unknown[] = [];
      const before: Record<string, unknown> = {};
      const after: Record<string, unknown> = {};

      if (body.title !== undefined && body.title !== cur.title) {
        sets.push('title = ?'); params.push(body.title);
        before.title = cur.title; after.title = body.title;
      }
      if (body.description !== undefined && body.description !== cur.description) {
        sets.push('description = ?'); params.push(body.description);
        before.description = cur.description; after.description = body.description;
      }
      if (body.priority !== undefined && body.priority !== Number(cur.priority)) {
        sets.push('priority = ?'); params.push(body.priority);
        before.priority = Number(cur.priority); after.priority = body.priority;
      }
      if (body.department !== undefined && body.department !== cur.dept_code) {
        const [dept] = await queryRows<{ id: number }>(conn, 'SELECT id FROM departments WHERE code = ?', [body.department]);
        if (!dept) return { error: 'unknown_department' as const };
        sets.push('department_id = ?'); params.push(dept.id);
        before.department = cur.dept_code; after.department = body.department;
      }
      if (body.dueAt !== undefined) {
        const next = body.dueAt === null ? null : new Date(body.dueAt);
        const curIso = iso(cur.deadline_at);
        const nextIso = next ? next.toISOString() : null;
        if (curIso !== nextIso) {
          sets.push('deadline_at = ?'); params.push(next);
          before.dueAt = curIso; after.dueAt = nextIso;
        }
      }
      if (body.ownerUserId !== undefined) {
        const curOwner = cur.owner_user_id === null ? null : Number(cur.owner_user_id);
        if (body.ownerUserId !== curOwner) {
          if (!(await ownerOk(conn, body.ownerUserId, Number(cur.business_id)))) return { error: 'invalid_owner' as const };
          sets.push('owner_user_id = ?'); params.push(body.ownerUserId);
          before.ownerUserId = curOwner; after.ownerUserId = body.ownerUserId;
        }
      }
      if (!sets.length) return { error: 'no_change' as const };

      await execute(conn, `UPDATE tasks SET ${sets.join(', ')} WHERE id = ?`, [...params, cur.id]);
      await execute(
        conn,
        `INSERT INTO task_logs (business_id, task_id, level, event_type, message) VALUES (?, ?, 'info', 'edited', ?)`,
        [cur.business_id, cur.id, `Edited by ${user.displayName}: ${Object.keys(after).join(', ')}`],
      );
      await audit({
        actorType: 'user',
        actorUserId: user.userId,
        businessId: Number(cur.business_id),
        action: 'task.updated',
        entityType: 'task',
        entityId: Number(cur.id),
        before: { taskUid: cur.task_uid, ...before },
        after: { taskUid: cur.task_uid, ...after },
        requestId: request.id,
        ip: request.ip,
      });
      return { error: null };
    });

    if (result.error === 'not_found') return reply.code(404).send({ error: 'not_found' });
    if (result.error === 'task_closed') return reply.code(409).send({ error: 'task_closed' });
    if (result.error) return reply.code(400).send({ error: result.error });
    const row = await findVisible(pool, visible.task_uid, user.userId, 'read');
    return toDetail(row!);
  });

  app.post<{ Params: { uid: string } }>('/tasks/:uid/status', { config: manage }, async (request, reply) => {
    const user = request.sessionUser!;
    if (!user.isFounder) return reply.code(403).send({ error: 'forbidden' });
    const body = StatusBody.parse(request.body);

    const visible = await findVisible(pool, request.params.uid, user.userId, 'write', request.ip);
    if (!visible) return reply.code(404).send({ error: 'not_found' });

    const result = await withAudit(pool, async (conn, audit) => {
      const [cur] = await queryRows<TaskRow>(conn, `${SELECT_TASK} AND t.id = ? FOR UPDATE`, [visible.id]);
      if (!cur) return { error: 'not_found' as const };
      const statuses = await statusLookup(conn);
      const target = statuses.get(body.status);
      if (!target) return { error: 'unknown_status' as const };
      if (!canMoveTask(cur.status_code, body.status)) return { error: 'invalid_transition' as const };

      const extra: string[] = [];
      if (body.status === 'running') extra.push('started_at = COALESCE(started_at, UTC_TIMESTAMP())');
      if (body.status === 'completed') extra.push('completed_at = UTC_TIMESTAMP()');
      if (body.status === 'cancelled') extra.push('cancelled_at = UTC_TIMESTAMP()');
      await execute(conn, `UPDATE tasks SET status_id = ?${extra.length ? `, ${extra.join(', ')}` : ''} WHERE id = ?`, [target.id, cur.id]);
      const message = `Status ${cur.status_name} → ${target.name} by ${user.displayName}${body.note ? `: ${body.note}` : ''}`;
      await execute(
        conn,
        `INSERT INTO task_logs (business_id, task_id, level, event_type, message, data) VALUES (?, ?, 'info', 'status_change', ?, ?)`,
        [cur.business_id, cur.id, message.slice(0, 2000), JSON.stringify({ from: cur.status_code, to: body.status })],
      );
      await audit({
        actorType: 'user',
        actorUserId: user.userId,
        businessId: Number(cur.business_id),
        action: 'task.status_changed',
        entityType: 'task',
        entityId: Number(cur.id),
        before: { taskUid: cur.task_uid, status: cur.status_code },
        after: { taskUid: cur.task_uid, status: body.status, note: body.note ?? null },
        requestId: request.id,
        ip: request.ip,
      });
      return { error: null };
    });

    if (result.error === 'not_found') return reply.code(404).send({ error: 'not_found' });
    if (result.error === 'invalid_transition') return reply.code(409).send({ error: 'invalid_transition' });
    if (result.error) return reply.code(400).send({ error: result.error });
    const row = await findVisible(pool, visible.task_uid, user.userId, 'read');
    return toDetail(row!);
  });
}
