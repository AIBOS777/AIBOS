import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createFounder, currentTotp, FounderAlreadyExistsError } from '@aibos/auth';
import { CSRF, FOUNDER_PASSWORD, auditActions, login, sessionCookie, setupTestEnv, type TestEnv } from './helpers/testEnv';

let env: TestEnv;
beforeAll(async () => {
  env = await setupTestEnv();
});
afterAll(async () => env?.teardown());

const loginReq = (email: string, password: string) =>
  env.app.inject({ method: 'POST', url: '/auth/login', headers: CSRF, payload: { email, password } });

describe('login: password + mandatory TOTP MFA', () => {
  it('rejects a wrong password with 401 and the same message as an unknown email', async () => {
    const wrong = await loginReq(env.founder.email, 'not-the-right-password-123');
    const unknown = await loginReq('nobody@example.test', 'not-the-right-password-123');
    expect(wrong.statusCode).toBe(401);
    expect(unknown.statusCode).toBe(401);
    expect(wrong.json()).toEqual(unknown.json());
  });

  it('a correct password alone does NOT give access: the pending session cannot read data', async () => {
    const r = await loginReq(env.founder.email, FOUNDER_PASSWORD);
    expect(r.statusCode).toBe(200);
    expect(r.json()).toEqual({ next: 'mfa' });
    const cookie = sessionCookie(env, r);
    const me = await env.app.inject({ method: 'GET', url: '/auth/me', headers: { cookie } });
    expect(me.statusCode).toBe(401);
    const list = await env.app.inject({ method: 'GET', url: '/businesses', headers: { cookie } });
    expect(list.statusCode).toBe(401);
  });

  it('rejects a wrong MFA code, then accepts the right one and issues a NEW session id', async () => {
    const r1 = await loginReq(env.founder.email, FOUNDER_PASSWORD);
    const pending = sessionCookie(env, r1);
    const bad = await env.app.inject({
      method: 'POST',
      url: '/auth/mfa',
      headers: { ...CSRF, cookie: pending },
      payload: { code: currentTotp(env.founder.totpSecret) === '000000' ? '111111' : '000000' },
    });
    expect(bad.statusCode).toBe(401);
    const good = await env.app.inject({
      method: 'POST',
      url: '/auth/mfa',
      headers: { ...CSRF, cookie: pending },
      payload: { code: currentTotp(env.founder.totpSecret) },
    });
    expect(good.statusCode).toBe(200);
    const full = sessionCookie(env, good);
    expect(full).not.toEqual(pending);

    const setCookie = String(good.headers['set-cookie']);
    expect(setCookie).toMatch(/HttpOnly/i);
    expect(setCookie).toMatch(/SameSite=Strict/i);

    const me = await env.app.inject({ method: 'GET', url: '/auth/me', headers: { cookie: full } });
    expect(me.statusCode).toBe(200);
    expect(me.json()).toMatchObject({ email: 'founder@example.test', isFounder: true });

    // The pending session was revoked by the rotation and cannot be reused.
    const reuse = await env.app.inject({
      method: 'POST',
      url: '/auth/mfa',
      headers: { ...CSRF, cookie: pending },
      payload: { code: currentTotp(env.founder.totpSecret) },
    });
    expect(reuse.statusCode).toBe(401);
  });

  it('accepts a one-time recovery code exactly once', async () => {
    const code = env.founder.recoveryCodes[0]!;
    const r1 = await loginReq(env.founder.email, FOUNDER_PASSWORD);
    const ok = await env.app.inject({ method: 'POST', url: '/auth/mfa', headers: { ...CSRF, cookie: sessionCookie(env, r1) }, payload: { code } });
    expect(ok.statusCode).toBe(200);
    const r2 = await loginReq(env.founder.email, FOUNDER_PASSWORD);
    const again = await env.app.inject({ method: 'POST', url: '/auth/mfa', headers: { ...CSRF, cookie: sessionCookie(env, r2) }, payload: { code } });
    expect(again.statusCode).toBe(401);
  });

  it('stores sessions in user_sessions as a hash, never the raw token', async () => {
    const cookie = await login(env, env.founder, FOUNDER_PASSWORD);
    const raw = cookie.split('=')[1]!;
    const [rows] = await env.pool.query('SELECT session_token_hash FROM user_sessions');
    const hashes = (rows as Array<{ session_token_hash: string }>).map((r) => r.session_token_hash);
    expect(hashes.length).toBeGreaterThan(0);
    expect(hashes).not.toContain(raw);
  });

  it('logout revokes the session', async () => {
    const cookie = await login(env, env.founder, FOUNDER_PASSWORD);
    const out = await env.app.inject({ method: 'POST', url: '/auth/logout', headers: { ...CSRF, cookie } });
    expect(out.statusCode).toBe(200);
    const me = await env.app.inject({ method: 'GET', url: '/auth/me', headers: { cookie } });
    expect(me.statusCode).toBe(401);
  });

  it('refuses state-changing requests without the anti-CSRF header', async () => {
    const r = await env.app.inject({ method: 'POST', url: '/auth/login', payload: { email: env.founder.email, password: FOUNDER_PASSWORD } });
    expect(r.statusCode).toBe(403);
  });

  it('create-founder refuses to create a second founder', async () => {
    await expect(
      createFounder(env.pool, env.config, { email: 'second@example.test', displayName: 'Second', password: 'another-long-passphrase-9' }),
    ).rejects.toBeInstanceOf(FounderAlreadyExistsError);
  });

  it('locks the account after 10 failed passwords: even the right password is then refused', async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 10; i++) statuses.push((await loginReq(env.founder.email, `wrong-password-attempt-${i}`)).statusCode);
    // Successful logins reset the counter, so the 10th wrong password in this loop triggers the lock.
    expect(statuses).toContain(423);
    const right = await loginReq(env.founder.email, FOUNDER_PASSWORD);
    expect(right.statusCode).toBe(423);

    const [ev] = await env.pool.query("SELECT COUNT(*) AS n FROM security_events WHERE event_type = 'account_locked'");
    expect(Number((ev as Array<{ n: number }>)[0]!.n)).toBe(1);
    const actions = await auditActions(env);
    expect(actions).toContain('auth.account_locked');
  });

  it('rate-limits MFA guessing: 5 wrong codes lock the MFA step', async () => {
    // Unlock the account directly for this test (an admin action that has no API in Phase 2).
    await env.pool.query('UPDATE users SET locked_until = NULL, failed_login_count = 0 WHERE is_founder = 1');
    // Start a clean 5-minute window (earlier tests in this file already made wrong MFA attempts).
    await env.pool.query("DELETE FROM security_events WHERE event_type = 'mfa_failed'");
    const r1 = await loginReq(env.founder.email, FOUNDER_PASSWORD);
    const cookie = sessionCookie(env, r1);
    const wrong = currentTotp(env.founder.totpSecret) === '000000' ? '111111' : '000000';
    const codes: number[] = [];
    for (let i = 0; i < 6; i++) {
      codes.push((await env.app.inject({ method: 'POST', url: '/auth/mfa', headers: { ...CSRF, cookie }, payload: { code: wrong } })).statusCode);
    }
    expect(codes).toEqual([401, 401, 401, 401, 401, 429]);
    // The pending session is revoked once locked: even the right code no longer works.
    const right = await env.app.inject({
      method: 'POST',
      url: '/auth/mfa',
      headers: { ...CSRF, cookie },
      payload: { code: currentTotp(env.founder.totpSecret) },
    });
    expect(right.statusCode).toBe(401);
  });
});
