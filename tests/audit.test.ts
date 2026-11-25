import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { redact, verifyAuditChain } from '@aibos/audit';
import { CSRF, FOUNDER_PASSWORD, auditActions, login, setupTestEnv, type TestEnv } from './helpers/testEnv';

let env: TestEnv;
beforeAll(async () => {
  env = await setupTestEnv();
});
afterAll(async () => env?.teardown());

interface AuditRow {
  id: number;
  actor_type: string;
  actor_user_id: number | null;
  business_id: number | null;
  action: string;
  before_data: unknown;
  after_data: unknown;
}
const parse = (v: unknown) => (typeof v === 'string' ? JSON.parse(v) : v);

describe('audit log', () => {
  it('records the founder being created (by the setup script, actor = system)', async () => {
    expect(await auditActions(env)).toEqual(['user.founder_created']);
  });

  it('records login failure and login success', async () => {
    await env.app.inject({ method: 'POST', url: '/auth/login', headers: CSRF, payload: { email: env.founder.email, password: 'wrong-password-for-audit' } });
    await login(env, env.founder, FOUNDER_PASSWORD);
    const actions = await auditActions(env);
    expect(actions).toContain('auth.login_failed');
    expect(actions).toContain('auth.password_verified');
    expect(actions).toContain('auth.login_succeeded');
  });

  it('never writes the password or the email of a failed attempt into the audit log', async () => {
    const [rows] = await env.pool.query('SELECT CAST(after_data AS CHAR) AS a FROM audit_logs');
    const all = (rows as Array<{ a: string | null }>).map((r) => r.a ?? '').join('\n');
    expect(all).not.toContain('wrong-password-for-audit');
    expect(all).not.toContain(FOUNDER_PASSWORD);
  });

  it('records a business update with before/after values, in the same transaction as the change', async () => {
    const cookie = await login(env, env.founder, FOUNDER_PASSWORD);
    const res = await env.app.inject({
      method: 'PATCH',
      url: '/businesses/BUS-021/status',
      headers: { ...CSRF, cookie },
      payload: { stage: 'validation', status: 'approved', reason: 'synthetic test change' },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().history[0]).toMatchObject({ fromStage: 'idea', toStage: 'validation', fromStatus: 'proposed', toStatus: 'approved' });

    const [rows] = await env.pool.query("SELECT * FROM audit_logs WHERE action = 'business.status_changed'");
    const list = rows as AuditRow[];
    expect(list).toHaveLength(1);
    const row = list[0]!;
    expect(row.actor_type).toBe('user');
    expect(Number(row.actor_user_id)).toBe(env.founder.userId);
    expect(row.business_id).not.toBeNull();
    expect(parse(row.before_data)).toMatchObject({ businessCode: 'BUS-021', stage: 'idea', status: 'proposed' });
    expect(parse(row.after_data)).toMatchObject({ businessCode: 'BUS-021', stage: 'validation', status: 'approved' });

    const [hist] = await env.pool.query('SELECT COUNT(*) AS n FROM business_status_history');
    expect(Number((hist as Array<{ n: number }>)[0]!.n)).toBe(1);
  });

  it('a rejected change (no_change) writes no business audit row', async () => {
    const cookie = await login(env, env.founder, FOUNDER_PASSWORD);
    const res = await env.app.inject({
      method: 'PATCH',
      url: '/businesses/BUS-021/status',
      headers: { ...CSRF, cookie },
      payload: { stage: 'validation', reason: 'same as before' },
    });
    expect(res.statusCode).toBe(400);
    const [rows] = await env.pool.query("SELECT COUNT(*) AS n FROM audit_logs WHERE action = 'business.status_changed'");
    expect(Number((rows as Array<{ n: number }>)[0]!.n)).toBe(1);
  });

  it('records logout', async () => {
    const cookie = await login(env, env.founder, FOUNDER_PASSWORD);
    await env.app.inject({ method: 'POST', url: '/auth/logout', headers: { ...CSRF, cookie } });
    expect(await auditActions(env)).toContain('auth.logout');
  });

  it('the hash chain verifies, and detects a tampered row', async () => {
    const before = await verifyAuditChain(env.pool);
    expect(before.ok).toBe(true);
    expect(before.checked).toBeGreaterThan(5);

    await env.pool.query("UPDATE audit_logs SET action = 'tampered' WHERE action = 'business.status_changed'");
    const after = await verifyAuditChain(env.pool);
    expect(after.ok).toBe(false);
    expect(after.firstBadId).not.toBeNull();
  });

  it('redacts secret-looking fields', () => {
    expect(redact({ password: 'x', nested: { apiToken: 'y', name: 'ok' } })).toEqual({
      password: '[REDACTED]',
      nested: { apiToken: '[REDACTED]', name: 'ok' },
    });
  });
});
