import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { can, checkPermission, PERMISSIONS, type Subject } from '@aibos/permissions';
import { CSRF, FOUNDER_PASSWORD, addUser, login, setupTestEnv, type TestEnv } from './helpers/testEnv';

describe('permission checks deny by default (unit)', () => {
  it('denies anonymous, null and unknown subjects', () => {
    expect(can(null, PERMISSIONS.BUSINESS_READ)).toBe(false);
    expect(can(undefined, PERMISSIONS.BUSINESS_READ)).toBe(false);
    expect(can({ kind: 'anonymous' }, PERMISSIONS.BUSINESS_READ)).toBe(false);
  });

  it('denies a user who holds no permissions, and any permission not explicitly granted', () => {
    const empty: Subject = { kind: 'user', userId: 1, isFounder: false, permissions: new Set() };
    expect(checkPermission(empty, PERMISSIONS.BUSINESS_READ)).toEqual({ allowed: false, reason: 'permission_not_granted' });
    const reader: Subject = { kind: 'user', userId: 2, isFounder: false, permissions: new Set([PERMISSIONS.BUSINESS_READ]) };
    expect(can(reader, PERMISSIONS.BUSINESS_READ)).toBe(true);
    expect(can(reader, PERMISSIONS.BUSINESS_UPDATE_STATUS)).toBe(false);
    expect(can(reader, 'something.made.up')).toBe(false);
    expect(can(reader, '')).toBe(false);
  });

  it('being the founder does not bypass the allow-list', () => {
    const founderWithoutGrant: Subject = { kind: 'user', userId: 1, isFounder: true, permissions: new Set() };
    expect(can(founderWithoutGrant, PERMISSIONS.BUSINESS_READ)).toBe(false);
  });
});

describe('API guard (real database)', () => {
  let env: TestEnv;
  let founderCookie: string;
  let operatorCookie: string;

  beforeAll(async () => {
    env = await setupTestEnv({
      beforeReady: (app) => {
        // A route someone forgot to protect: no access rule declared.
        app.get('/test/forgot-access-rule', async () => ({ secret: 'should never be returned' }));
      },
    });
    founderCookie = await login(env, env.founder, FOUNDER_PASSWORD);
    const op = await addUser(env, { email: 'operator@example.test', roleCode: 'business_operator', businessAccess: ['BUS-002'], accessLevel: 'write' });
    operatorCookie = await login(env, op, 'synthetic-operator-passphrase-7');
  });
  afterAll(async () => env?.teardown());

  it('a route without an access rule is denied (403) even for the logged-in founder', async () => {
    const anon = await env.app.inject({ method: 'GET', url: '/test/forgot-access-rule' });
    expect(anon.statusCode).toBe(403);
    const founder = await env.app.inject({ method: 'GET', url: '/test/forgot-access-rule', headers: { cookie: founderCookie } });
    expect(founder.statusCode).toBe(403);
    expect(founder.body).not.toContain('should never be returned');
  });

  it('protected routes return 401 without a session', async () => {
    for (const url of ['/businesses', '/businesses/BUS-001', '/lookups', '/auth/me']) {
      expect((await env.app.inject({ method: 'GET', url })).statusCode).toBe(401);
    }
  });

  it('a non-founder without business.update_status cannot change a business (403), even one they can write', async () => {
    const res = await env.app.inject({
      method: 'PATCH',
      url: '/businesses/BUS-002/status',
      headers: { ...CSRF, cookie: operatorCookie },
      payload: { stage: 'research', reason: 'operator should not be able to do this' },
    });
    expect(res.statusCode).toBe(403);
    const [rows] = await env.pool.query("SELECT st.code FROM businesses b JOIN business_stages st ON st.id = b.stage_id WHERE b.business_code = 'BUS-002'");
    expect((rows as Array<{ code: string }>)[0]!.code).toBe('idea');
  });

  it('denials are recorded as security events and audit entries', async () => {
    const [ev] = await env.pool.query("SELECT COUNT(*) AS n FROM security_events WHERE event_type = 'permission_denied'");
    expect(Number((ev as Array<{ n: number }>)[0]!.n)).toBeGreaterThanOrEqual(3);
    const [au] = await env.pool.query("SELECT COUNT(*) AS n FROM audit_logs WHERE action = 'authz.denied'");
    expect(Number((au as Array<{ n: number }>)[0]!.n)).toBeGreaterThanOrEqual(3);
  });

  it('the founder can change stage/status', async () => {
    const res = await env.app.inject({
      method: 'PATCH',
      url: '/businesses/BUS-002/status',
      headers: { ...CSRF, cookie: founderCookie },
      payload: { stage: 'research', reason: 'synthetic test: start desk research' },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().stage.code).toBe('research');
  });

  it('invalid input is rejected (400), unknown stage codes too', async () => {
    const noReason = await env.app.inject({
      method: 'PATCH',
      url: '/businesses/BUS-003/status',
      headers: { ...CSRF, cookie: founderCookie },
      payload: { stage: 'research' },
    });
    expect(noReason.statusCode).toBe(400);
    const unknown = await env.app.inject({
      method: 'PATCH',
      url: '/businesses/BUS-003/status',
      headers: { ...CSRF, cookie: founderCookie },
      payload: { stage: 'moonshot', reason: 'not a real stage' },
    });
    expect(unknown.statusCode).toBe(400);
  });
});
