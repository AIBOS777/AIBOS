// Shared test setup: a fresh database per test file, all migrations applied,
// a founder created the same way `pnpm create-founder` does it, and the API app.
//
// Point TEST_DATABASE_URL (environment or .env.local) at a MySQL/MariaDB server whose user may
// CREATE/DROP databases named aibos_test_*. There is no default: tests stop with a clear message
// if it is missing.

import { randomBytes } from 'node:crypto';
import mysql from 'mysql2/promise';
import type { FastifyInstance } from 'fastify';
import { loadEnvFiles, parseConfig, type AppConfig } from '@aibos/config';
import { createPool, runMigrations, type Pool } from '@aibos/database';
import { createFounder, createUser, currentTotp, type CreatedUser, type NewUserInput } from '@aibos/auth';
import { buildApp } from '@aibos/api';
import type { AIProviderAdapter, EnvSource } from '@aibos/ai-gateway';

export const FOUNDER_PASSWORD = 'synthetic-founder-passphrase-42';
export const CSRF = { 'x-aibos-csrf': '1' };

export interface TestEnv {
  app: FastifyInstance;
  pool: Pool;
  config: AppConfig;
  founder: CreatedUser;
  dbName: string;
  teardown: () => Promise<void>;
}

export async function setupTestEnv(
  options: {
    beforeReady?: (app: FastifyInstance) => void | Promise<void>;
    /** AI Gateway wiring for tests (fake adapters / fake env). Default: built-in adapters + an EMPTY env (no keys). */
    ai?: { adapters?: Record<string, AIProviderAdapter>; env?: EnvSource };
  } = {},
): Promise<TestEnv> {
  loadEnvFiles(); // lets you keep TEST_DATABASE_URL in .env.local
  const testUrl = process.env.TEST_DATABASE_URL;
  if (!testUrl || !testUrl.startsWith('mysql://')) {
    throw new Error('TEST_DATABASE_URL is not set. Add it to .env.local (see .env.example and docs/PHASE2_SETUP.md).');
  }
  const base = new URL(testUrl);
  const dbName = `aibos_test_${randomBytes(4).toString('hex')}`;
  base.pathname = '/';
  const admin = await mysql.createConnection({ uri: base.toString() });
  await admin.query(`CREATE DATABASE \`${dbName}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
  await admin.end();

  base.pathname = `/${dbName}`;
  const url = base.toString();
  await runMigrations(url);

  const config = parseConfig({
    NODE_ENV: 'test',
    DATABASE_URL: url,
    MFA_ENCRYPTION_KEY: randomBytes(32).toString('base64'), // throw-away key for this test run
    COOKIE_SECURE: 'false',
  });
  const pool = createPool(url);
  const founder = await createFounder(pool, config, {
    email: 'founder@example.test',
    displayName: 'Synthetic Founder',
    password: FOUNDER_PASSWORD,
  });
  const app = await buildApp({
    config,
    pool,
    authLimits: { progressiveDelayMs: 0 },
    beforeReady: options.beforeReady,
    // Tests never read the real environment for AI keys: an empty env means every real provider is NOT CONNECTED.
    ai: { adapters: options.ai?.adapters, env: options.ai?.env ?? {} },
  });
  await app.ready();

  return {
    app,
    pool,
    config,
    founder,
    dbName,
    teardown: async () => {
      await app.close();
      await pool.end();
      const u = new URL(url);
      u.pathname = '/';
      const c = await mysql.createConnection({ uri: u.toString() });
      await c.query(`DROP DATABASE IF EXISTS \`${dbName}\``);
      await c.end();
    },
  };
}

/** Extra (non-founder) user for permission / isolation tests. Created directly; there is no signup route. */
export async function addUser(env: TestEnv, input: Partial<NewUserInput> & { email: string; roleCode: string }) {
  return createUser(env.pool, env.config, {
    displayName: 'Synthetic Operator',
    password: 'synthetic-operator-passphrase-7',
    businessAccess: [],
    ...input,
  });
}

/** Cookie header value from a response's Set-Cookie for the session cookie. */
export function sessionCookie(env: TestEnv, res: { cookies: Array<{ name: string; value: string }> }): string {
  const c = res.cookies.find((x) => x.name === env.config.SESSION_COOKIE_NAME);
  if (!c) throw new Error('No session cookie in response');
  return `${c.name}=${c.value}`;
}

/** Full login (password + TOTP). Returns the Cookie header to use on later requests. */
export async function login(env: TestEnv, user: { email: string; totpSecret: string }, password: string): Promise<string> {
  const r1 = await env.app.inject({ method: 'POST', url: '/auth/login', headers: CSRF, payload: { email: user.email, password } });
  if (r1.statusCode !== 200) throw new Error(`password step failed: ${r1.statusCode} ${r1.body}`);
  const r2 = await env.app.inject({
    method: 'POST',
    url: '/auth/mfa',
    headers: { ...CSRF, cookie: sessionCookie(env, r1) },
    payload: { code: currentTotp(user.totpSecret) },
  });
  if (r2.statusCode !== 200) throw new Error(`MFA step failed: ${r2.statusCode} ${r2.body}`);
  return sessionCookie(env, r2);
}

export async function auditActions(env: TestEnv): Promise<string[]> {
  const [rows] = await env.pool.query('SELECT action FROM audit_logs ORDER BY id');
  return (rows as Array<{ action: string }>).map((r) => r.action);
}
