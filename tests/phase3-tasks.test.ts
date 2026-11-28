import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { verifyAuditChain } from '@aibos/audit';
import { CSRF, FOUNDER_PASSWORD, addUser, login, setupTestEnv, type TestEnv } from './helpers/testEnv';
import { rows } from './helpers/phase3';

let env: TestEnv;
let founder: string;
let op: string;

const get = (url: string, cookie?: string) => env.app.inject({ method: 'GET', url, headers: cookie ? { cookie } : {} });
const send = (method: 'POST' | 'PATCH', url: string, payload: unknown, cookie: string) =>
  env.app.inject({ method, url, headers: { ...CSRF, cookie }, payload: payload as Record<string, unknown> });

beforeAll(async () => {
  env = await setupTestEnv();
  founder = await login(env, env.founder, FOUNDER_PASSWORD);
  const u = await addUser(env, { email: 'op-tasks@example.test', roleCode: 'business_operator', businessAccess: ['BUS-002'] });
  op = await login(env, u, 'synthetic-operator-passphrase-7');
});
afterAll(async () => env?.teardown());

const newTask = (over: Record<string, unknown> = {}) => ({
  businessCode: 'BUS-002',
  title: 'Synthetic task for tests',
  description: 'Made-up work item',
  department: 'operations',
  priority: 2,
  dueAt: '2030-01-15T18:30:00+05:30',
  ...over,
});

describe('task board API', () => {
  it('migration 004 gives the founder task.read, task.manage and approval.read', async () => {
    const me = await get('/auth/me', founder);
    expect(me.json().permissions).toEqual(expect.arrayContaining(['task.read', 'task.manage', 'approval.read']));
  });

  it('requires a login (401) and a declared permission', async () => {
    expect((await get('/tasks')).statusCode).toBe(401);
    expect((await get('/tasks/meta')).statusCode).toBe(401);
    const r = await env.app.inject({ method: 'POST', url: '/tasks', headers: CSRF, payload: newTask() });
    expect(r.statusCode).toBe(401);
  });

  it('an empty database has no tasks (nothing invented)', async () => {
    const r = await get('/tasks', founder);
    expect(r.statusCode).toBe(200);
    expect(r.json()).toMatchObject({ count: 0, tasks: [] });
  });

  it('the founder creates a task; due time entered in IST is stored in UTC; audited in the same transaction', async () => {
    const r = await send('POST', '/tasks', newTask(), founder);
    expect(r.statusCode).toBe(201);
    const t = r.json();
    expect(t).toMatchObject({ title: 'Synthetic task for tests', status: { code: 'created' }, business: { code: 'BUS-002' }, dataLabel: 'ACTUAL', overdue: false });
    expect(t.dueAt).toBe('2030-01-15T13:00:00.000Z');
    expect(t.uid).toMatch(/^[0-9A-HJKMNP-TV-Z]{26}$/);
    const audit = await rows<{ action: string; business_id: number; after_data: string | object }>(
      env, "SELECT action, business_id, after_data FROM audit_logs WHERE action = 'task.created'");
    expect(audit).toHaveLength(1);
    const after = typeof audit[0]!.after_data === 'string' ? JSON.parse(audit[0]!.after_data) : audit[0]!.after_data;
    expect(after).toMatchObject({ taskUid: t.uid, businessCode: 'BUS-002', status: 'created' });
    expect(t.history[0]).toMatchObject({ event: 'created' });
  });

  it('rejects invalid input with 400 and writes no audit row', async () => {
    const before = (await rows(env, "SELECT id FROM audit_logs WHERE action LIKE 'task.%'")).length;
    expect((await send('POST', '/tasks', newTask({ title: '' }), founder)).statusCode).toBe(400);
    expect((await send('POST', '/tasks', newTask({ dueAt: '2030-01-15T18:30' }), founder)).statusCode).toBe(400); // no time zone
    expect((await send('POST', '/tasks', newTask({ priority: 9 }), founder)).statusCode).toBe(400);
    expect((await send('POST', '/tasks', newTask({ department: 'no_such_dept' }), founder)).statusCode).toBe(400);
    expect((await send('POST', '/tasks', newTask({ ownerUserId: 999999 }), founder)).statusCode).toBe(400);
    expect((await send('POST', '/tasks', newTask({ businessCode: 'BUS-999' }), founder)).statusCode).toBe(404);
    expect((await rows(env, "SELECT id FROM audit_logs WHERE action LIKE 'task.%'")).length).toBe(before);
  });

  it('edits a task with before/after in the audit log; no-op and unknown fields are refused', async () => {
    const t = (await send('POST', '/tasks', newTask({ title: 'Task to edit' }), founder)).json();
    const r = await send('PATCH', `/tasks/${t.uid}`, { title: 'Edited title', dueAt: null, ownerUserId: env.founder.userId }, founder);
    expect(r.statusCode).toBe(200);
    expect(r.json()).toMatchObject({ title: 'Edited title', dueAt: null, owner: { id: env.founder.userId } });
    const [a] = await rows<{ before_data: unknown; after_data: unknown }>(env, "SELECT before_data, after_data FROM audit_logs WHERE action = 'task.updated' ORDER BY id DESC LIMIT 1");
    const parse = (v: unknown) => (typeof v === 'string' ? JSON.parse(v) : v);
    expect(parse(a!.before_data)).toMatchObject({ title: 'Task to edit' });
    expect(parse(a!.after_data)).toMatchObject({ title: 'Edited title', dueAt: null });
    expect((await send('PATCH', `/tasks/${t.uid}`, { title: 'Edited title' }, founder)).statusCode).toBe(400);
    expect((await send('PATCH', `/tasks/${t.uid}`, { status: 'completed' }, founder)).statusCode).toBe(400);
  });

  it('allows only valid status changes; finished tasks are final', async () => {
    const t = (await send('POST', '/tasks', newTask({ title: 'Status flow' }), founder)).json();
    expect(t.allowedNextStatuses.map((s: { code: string }) => s.code)).toContain('running');
    const run = await send('POST', `/tasks/${t.uid}/status`, { status: 'running', note: 'starting' }, founder);
    expect(run.statusCode).toBe(200);
    expect(run.json().startedAt).not.toBeNull();
    expect((await send('POST', `/tasks/${t.uid}/status`, { status: 'created' }, founder)).statusCode).toBe(409);
    const done = await send('POST', `/tasks/${t.uid}/status`, { status: 'completed' }, founder);
    expect(done.json()).toMatchObject({ status: { code: 'completed' }, allowedNextStatuses: [] });
    expect((await send('POST', `/tasks/${t.uid}/status`, { status: 'running' }, founder)).statusCode).toBe(409);
    expect((await send('PATCH', `/tasks/${t.uid}`, { title: 'Too late' }, founder)).statusCode).toBe(409);
    expect((await send('POST', `/tasks/${t.uid}/status`, { status: 'bogus' }, founder)).statusCode).toBe(400);
    const audits = await rows<{ action: string }>(env, "SELECT action FROM audit_logs WHERE action = 'task.status_changed'");
    expect(audits).toHaveLength(2);
    const logs = await rows(env, "SELECT id FROM task_logs WHERE event_type = 'status_change'");
    expect(logs).toHaveLength(2);
  });

  it('flags overdue tasks and filters by overdue, business and owner', async () => {
    const past = new Date(Date.now() - 2 * 3600_000).toISOString();
    const t = (await send('POST', '/tasks', newTask({ title: 'Overdue one', businessCode: 'BUS-005', dueAt: past, ownerUserId: env.founder.userId }), founder)).json();
    expect(t.overdue).toBe(true);
    const overdue = (await get('/tasks?overdue=1', founder)).json();
    expect(overdue.tasks.map((x: { uid: string }) => x.uid)).toEqual([t.uid]);
    const byBiz = (await get('/tasks?business=BUS-005', founder)).json();
    expect(byBiz.tasks).toHaveLength(1);
    const mine = (await get('/tasks?owner=me', founder)).json();
    expect(mine.tasks.every((x: { owner: { id: number } | null }) => x.owner?.id === env.founder.userId)).toBe(true);
    expect((await get('/tasks?business=bad', founder)).statusCode).toBe(400);
  });

  it('isolation: an operator sees only tasks of granted businesses; others answer 404 and log a security event', async () => {
    const list = (await get('/tasks', op)).json();
    expect(list.tasks.length).toBeGreaterThan(0);
    expect(list.tasks.every((x: { business: { code: string } }) => x.business.code === 'BUS-002')).toBe(true);
    const other = (await get('/tasks?business=BUS-005', founder)).json().tasks[0];
    const r = await get(`/tasks/${other.uid}`, op);
    expect(r.statusCode).toBe(404);
    const ev = await rows(env, "SELECT id FROM security_events WHERE event_type = 'cross_business_access_denied'");
    expect(ev.length).toBeGreaterThan(0);
    const meta = (await get('/tasks/meta', op)).json();
    expect(meta.businesses.map((b: { code: string }) => b.code)).toEqual(['BUS-002']);
  });

  it('an operator (read only) cannot create, edit or move tasks', async () => {
    const t = (await get('/tasks?business=BUS-002', founder)).json().tasks[0];
    expect((await send('POST', '/tasks', newTask(), op)).statusCode).toBe(403);
    expect((await send('PATCH', `/tasks/${t.uid}`, { title: 'Nope nope' }, op)).statusCode).toBe(403);
    expect((await send('POST', `/tasks/${t.uid}/status`, { status: 'cancelled' }, op)).statusCode).toBe(403);
    const denied = await rows(env, "SELECT id FROM audit_logs WHERE action = 'authz.denied'");
    expect(denied.length).toBeGreaterThanOrEqual(3);
  });

  it('every change requires the anti-CSRF header', async () => {
    const r = await env.app.inject({ method: 'POST', url: '/tasks', headers: { cookie: founder }, payload: newTask() });
    expect(r.statusCode).toBe(403);
  });

  it('the audit hash chain still verifies after all task changes', async () => {
    expect((await verifyAuditChain(env.pool)).ok).toBe(true);
  });
});
