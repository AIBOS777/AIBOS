import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { verifyAuditChain } from '@aibos/audit';
import { decideApproval } from '@aibos/api';
import { CSRF, FOUNDER_PASSWORD, addUser, login, setupTestEnv, type TestEnv } from './helpers/testEnv';
import { insertApproval, rows } from './helpers/phase3';

let env: TestEnv;
let founder: string;
let op: string;

const get = (url: string, cookie?: string) => env.app.inject({ method: 'GET', url, headers: cookie ? { cookie } : {} });
const decide = (uid: string, payload: unknown, cookie: string) =>
  env.app.inject({ method: 'POST', url: `/approvals/${uid}/decision`, headers: { ...CSRF, cookie }, payload: payload as Record<string, unknown> });
const statusOf = async (id: number) => (await rows<{ status: string }>(env, 'SELECT status FROM approvals WHERE id = ?', [id]))[0]!.status;

beforeAll(async () => {
  env = await setupTestEnv();
  founder = await login(env, env.founder, FOUNDER_PASSWORD);
  const u = await addUser(env, { email: 'op-appr@example.test', roleCode: 'business_operator', businessAccess: ['BUS-002'] });
  op = await login(env, u, 'synthetic-operator-passphrase-7');
});
afterAll(async () => env?.teardown());

describe('approval centre API', () => {
  it('needs a login, and an empty database has no approvals', async () => {
    expect((await get('/approvals')).statusCode).toBe(401);
    const r = await get('/approvals?view=pending', founder);
    expect(r.statusCode).toBe(200);
    expect(r.json()).toMatchObject({ view: 'pending', count: 0, approvals: [] });
    expect((await get('/approvals?view=everything', founder)).statusCode).toBe(400);
  });

  it('the founder approves with a reason: recorded, audited with the approval id, nothing executed', async () => {
    const a = await insertApproval(env, { business: 'BUS-002', amount: '1499.00', expiresInHours: 24 });
    const list = (await get('/approvals?view=pending', founder)).json();
    expect(list.approvals[0]).toMatchObject({ uid: a.uid, status: 'pending', canDecide: true, amount: '1499.00', currency: 'INR' });
    const r = await decide(a.uid, { decision: 'approve', reason: 'Synthetic approval for the test' }, founder);
    expect(r.statusCode).toBe(200);
    expect(r.json()).toMatchObject({ executed: false, approval: { status: 'approved', decidedBy: 'Synthetic Founder' } });
    expect(await statusOf(a.id)).toBe('approved');
    const ev = await rows<{ event_type: string; actor_type: string; actor_user_id: number }>(env, 'SELECT event_type, actor_type, actor_user_id FROM approval_events WHERE approval_id = ?', [a.id]);
    expect(ev).toEqual([expect.objectContaining({ event_type: 'approved', actor_type: 'user', actor_user_id: env.founder.userId })]);
    const audit = await rows<{ action: string; approval_id: number; after_data: unknown }>(env, "SELECT action, approval_id, after_data FROM audit_logs WHERE action = 'approval.approved'");
    expect(audit).toHaveLength(1);
    expect(Number(audit[0]!.approval_id)).toBe(a.id);
    const after = typeof audit[0]!.after_data === 'string' ? JSON.parse(audit[0]!.after_data as string) : audit[0]!.after_data;
    expect(after).toMatchObject({ executed: false, status: 'approved' });
    // A decision is single-use.
    expect((await decide(a.uid, { decision: 'reject', reason: 'Changed my mind' }, founder)).statusCode).toBe(409);
    expect((await get('/approvals?view=decided', founder)).json().approvals[0]).toMatchObject({ uid: a.uid, canDecide: false });
  });

  it('reject needs a reason (400 without one), then records the rejection', async () => {
    const a = await insertApproval(env, { business: 'BUS-002' });
    expect((await decide(a.uid, { decision: 'reject' }, founder)).statusCode).toBe(400);
    expect((await decide(a.uid, { decision: 'reject', reason: ' ' }, founder)).statusCode).toBe(400);
    expect((await decide(a.uid, { decision: 'maybe', reason: 'Not a real choice' }, founder)).statusCode).toBe(400);
    expect(await statusOf(a.id)).toBe('pending');
    const r = await decide(a.uid, { decision: 'reject', reason: 'Synthetic rejection' }, founder);
    expect(r.statusCode).toBe(200);
    expect(await statusOf(a.id)).toBe('rejected');
    expect((await rows(env, "SELECT id FROM audit_logs WHERE action = 'approval.rejected'")).length).toBe(1);
  });

  it('expired requests are listed as expired, cannot be decided, and are marked expired when tried', async () => {
    const a = await insertApproval(env, { business: 'BUS-002', expiresInHours: -1 });
    expect((await get('/approvals?view=pending', founder)).json().approvals.find((x: { uid: string }) => x.uid === a.uid)).toBeUndefined();
    const exp = (await get('/approvals?view=expired', founder)).json().approvals;
    expect(exp.find((x: { uid: string }) => x.uid === a.uid)).toMatchObject({ status: 'expired', canDecide: false });
    expect((await decide(a.uid, { decision: 'approve', reason: 'Too late to approve' }, founder)).statusCode).toBe(409);
    expect(await statusOf(a.id)).toBe('expired');
    expect((await rows(env, "SELECT id FROM audit_logs WHERE action = 'approval.expired'")).length).toBe(1);
  });

  it('nobody approves their own request (403, still pending, audited)', async () => {
    const a = await insertApproval(env, { business: 'BUS-002', requestedByType: 'user', requestedByUserId: env.founder.userId });
    expect((await get('/approvals?view=pending', founder)).json().approvals.find((x: { uid: string }) => x.uid === a.uid).canDecide).toBe(false);
    const r = await decide(a.uid, { decision: 'approve', reason: 'Approving my own request' }, founder);
    expect(r.statusCode).toBe(403);
    expect(await statusOf(a.id)).toBe('pending');
    expect((await rows(env, "SELECT id FROM audit_logs WHERE action = 'approval.decision_denied'")).length).toBe(1);
  });

  it('agents and system identities can never approve, even holding approval.decide', async () => {
    const a = await insertApproval(env, { business: 'BUS-002' });
    const agent = { kind: 'agent' as const, agentId: 7, permissions: new Set(['approval.decide', 'approval.read']) };
    const r1 = await decideApproval(env.pool, { subject: agent, approvalId: a.id, decision: 'approve', reason: 'agent tries' });
    expect(r1).toMatchObject({ ok: false, error: 'forbidden' });
    const system = { kind: 'system' as const, name: 'scheduler', permissions: new Set(['approval.decide']) };
    const r2 = await decideApproval(env.pool, { subject: system, approvalId: a.id, decision: 'approve', reason: 'system tries' });
    expect(r2).toMatchObject({ ok: false, error: 'forbidden' });
    expect(await statusOf(a.id)).toBe('pending');
    expect((await rows(env, 'SELECT id FROM approval_events WHERE approval_id = ?', [a.id])).length).toBe(0);
    expect((await rows(env, "SELECT id FROM security_events WHERE event_type = 'approval_decision_denied' AND severity = 'high'")).length).toBe(2);
    // The database itself refuses an "approved" event by an agent.
    await expect(
      env.pool.query("INSERT INTO approval_events (approval_id, event_type, actor_type, actor_agent_id) VALUES (?, 'approved', 'agent', NULL)", [a.id]),
    ).rejects.toThrow();
  });

  it('a user without approval.decide is refused (403) and the request stays pending', async () => {
    const a = await insertApproval(env, { business: 'BUS-002' });
    const list = (await get('/approvals?view=pending', op)).json();
    expect(list.approvals.find((x: { uid: string }) => x.uid === a.uid)).toMatchObject({ canDecide: false });
    expect((await decide(a.uid, { decision: 'approve', reason: 'Operator tries' }, op)).statusCode).toBe(403);
    expect(await statusOf(a.id)).toBe('pending');
  });

  it('isolation: approvals of other businesses are invisible (404 + security event)', async () => {
    const other = await insertApproval(env, { business: 'BUS-009' });
    const list = (await get('/approvals?view=pending', op)).json();
    expect(list.approvals.every((x: { business: { code: string } }) => x.business.code === 'BUS-002')).toBe(true);
    expect((await get(`/approvals/${other.uid}`, op)).statusCode).toBe(404);
    expect((await get(`/approvals/${other.uid}`, founder)).statusCode).toBe(200);
    expect((await rows(env, "SELECT id FROM security_events WHERE event_type = 'cross_business_access_denied'")).length).toBeGreaterThan(0);
  });

  it('approval detail shows the timeline; the audit hash chain (now with approval ids) verifies', async () => {
    const decided = (await get('/approvals?view=decided', founder)).json().approvals[0];
    const d = (await get(`/approvals/${decided.uid}`, founder)).json();
    expect(d.events.map((e: { event: string }) => e.event)).toContain(decided.status);
    expect((await verifyAuditChain(env.pool)).ok).toBe(true);
  });
});
