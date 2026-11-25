import { existsSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CSRF, setupTestEnv, type TestEnv } from './helpers/testEnv';

let env: TestEnv;
beforeAll(async () => {
  env = await setupTestEnv();
});
afterAll(async () => env?.teardown());

const SIGNUP_PATHS = [
  '/signup',
  '/sign-up',
  '/register',
  '/auth/signup',
  '/auth/sign-up',
  '/auth/register',
  '/users',
  '/api/signup',
  '/api/register',
];

describe('there is no signup (D-01: founder-only private HQ)', () => {
  it.each(SIGNUP_PATHS)('POST %s returns 404', async (url) => {
    const res = await env.app.inject({
      method: 'POST',
      url,
      headers: CSRF,
      payload: { email: 'attacker@example.test', password: 'whatever-long-password-1' },
    });
    expect(res.statusCode).toBe(404);
  });

  it.each(SIGNUP_PATHS)('GET %s returns 404', async (url) => {
    const res = await env.app.inject({ method: 'GET', url });
    expect(res.statusCode).toBe(404);
  });

  it('no API route mentions signup/register or creates users', () => {
    const routes = env.app.printRoutes({ commonPrefix: false });
    expect(routes).not.toMatch(/sign-?up|register/i);
    expect(routes).not.toMatch(/\busers\b/);
  });

  it('the web app has no signup/register page', () => {
    const appDir = join(__dirname, '..', 'apps', 'web', 'app');
    expect(existsSync(appDir)).toBe(true);
    const walk = (dir: string): string[] =>
      readdirSync(dir).flatMap((name) => {
        const p = join(dir, name);
        return statSync(p).isDirectory() ? [p, ...walk(p)] : [p];
      });
    const offenders = walk(appDir).filter((p) => /sign-?up|register/i.test(p.slice(appDir.length)));
    expect(offenders).toEqual([]);
  });

  it('only one user exists after setup: the founder', async () => {
    const [rows] = await env.pool.query('SELECT COUNT(*) AS n, SUM(is_founder) AS f FROM users');
    const r = (rows as Array<{ n: number; f: number }>)[0]!;
    expect(Number(r.n)).toBe(1);
    expect(Number(r.f)).toBe(1);
  });
});
