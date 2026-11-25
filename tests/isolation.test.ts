import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { canAccessBusiness } from '@aibos/permissions';
import { FOUNDER_PASSWORD, addUser, login, setupTestEnv, type TestEnv } from './helpers/testEnv';

let env: TestEnv;
let founderCookie: string;
let opCookie: string;
let opId: number;

beforeAll(async () => {
  env = await setupTestEnv();
  founderCookie = await login(env, env.founder, FOUNDER_PASSWORD);
  const op = await addUser(env, { email: 'op2@example.test', roleCode: 'business_operator', businessAccess: ['BUS-002', 'BUS-005'] });
  opId = op.userId;
  opCookie = await login(env, op, 'synthetic-operator-passphrase-7');
});
afterAll(async () => env?.teardown());

describe('business isolation via user_business_access', () => {
  it('the founder sees all 100 businesses', async () => {
    const res = await env.app.inject({ method: 'GET', url: '/businesses', headers: { cookie: founderCookie } });
    expect(res.statusCode).toBe(200);
    expect(res.json().total).toBe(100);
    expect(res.json().businesses).toHaveLength(100);
  });

  it('an operator sees only the businesses granted to them', async () => {
    const res = await env.app.inject({ method: 'GET', url: '/businesses', headers: { cookie: opCookie } });
    expect(res.statusCode).toBe(200);
    expect(res.json().businesses.map((b: { code: string }) => b.code)).toEqual(['BUS-002', 'BUS-005']);
  });

  it('filters can never widen access', async () => {
    const res = await env.app.inject({ method: 'GET', url: '/businesses?sector=1&q=BUS-00', headers: { cookie: opCookie } });
    expect(res.json().businesses.map((b: { code: string }) => b.code)).toEqual(['BUS-002', 'BUS-005']);
  });

  it('opening another business returns 404 (existence is not revealed) and logs a security event', async () => {
    const ok = await env.app.inject({ method: 'GET', url: '/businesses/BUS-002', headers: { cookie: opCookie } });
    expect(ok.statusCode).toBe(200);
    const other = await env.app.inject({ method: 'GET', url: '/businesses/BUS-003', headers: { cookie: opCookie } });
    expect(other.statusCode).toBe(404);
    const missing = await env.app.inject({ method: 'GET', url: '/businesses/BUS-999', headers: { cookie: opCookie } });
    expect(missing.statusCode).toBe(404);
    expect(other.json()).toEqual(missing.json());

    const [rows] = await env.pool.query(
      "SELECT COUNT(*) AS n FROM security_events WHERE event_type = 'cross_business_access_denied' AND user_id = ?",
      [opId],
    );
    expect(Number((rows as Array<{ n: number }>)[0]!.n)).toBe(1);
  });

  it('an expired grant no longer gives access', async () => {
    expect(await canAccessBusiness(env.pool, opId, 5)).toBe(true);
    await env.pool.query(
      "UPDATE user_business_access SET expires_at = UTC_TIMESTAMP() - INTERVAL 1 MINUTE WHERE user_id = ? AND business_id = (SELECT id FROM businesses WHERE business_code = 'BUS-005')",
      [opId],
    );
    const res = await env.app.inject({ method: 'GET', url: '/businesses/BUS-005', headers: { cookie: opCookie } });
    expect(res.statusCode).toBe(404);
    const list = await env.app.inject({ method: 'GET', url: '/businesses', headers: { cookie: opCookie } });
    expect(list.json().businesses.map((b: { code: string }) => b.code)).toEqual(['BUS-002']);
  });

  it('metrics are never invented: every slot is null / NOT CONNECTED', async () => {
    const res = await env.app.inject({ method: 'GET', url: '/businesses/BUS-001', headers: { cookie: founderCookie } });
    const body = res.json();
    expect(body.healthScore).toBeNull();
    expect(body.metrics.length).toBeGreaterThan(0);
    for (const m of body.metrics) {
      expect(m.value).toBeNull();
      expect(m.display).toBe('NOT CONNECTED');
    }
    expect(body.currency).toBe('INR');
    expect(body.timezone).toBe('Asia/Kolkata');
    expect(body.locale).toBe('en-IN');
  });
});
