import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runMigrations } from '@aibos/database';
import { setupTestEnv, type TestEnv } from './helpers/testEnv';

let env: TestEnv;
beforeAll(async () => {
  env = await setupTestEnv();
});
afterAll(async () => env?.teardown());

const one = async <T>(sql: string): Promise<T> => {
  const [rows] = await env.pool.query(sql);
  return (rows as T[])[0]!;
};

describe('database migrations', () => {
  it('applies 001 to 005 and records them in schema_migrations', async () => {
    const [rows] = await env.pool.query('SELECT filename FROM schema_migrations ORDER BY filename');
    expect((rows as Array<{ filename: string }>).map((r) => r.filename)).toEqual([
      '001_initial_schema.sql',
      '002_seed_portfolio.sql',
      '003_phase2_auth_permissions.sql',
      '004_phase3_command_centre.sql',
      '005_phase4_ai_gateway.sql',
    ]);
  });

  it('is safe to run again (nothing re-applied)', async () => {
    const result = await runMigrations(env.config.DATABASE_URL);
    expect(result.applied).toEqual([]);
    expect(result.skipped).toHaveLength(5);
  });

  it('seeds exactly 100 businesses, all Proposed / Idea, with no invented metrics', async () => {
    const r = await one<{ total: number; proposed: number; idea: number; with_health: number; internal: number; regulated: number }>(
      `SELECT COUNT(*) AS total,
              SUM(bs.code = 'proposed') AS proposed,
              SUM(st.code = 'idea') AS idea,
              SUM(b.health_score IS NOT NULL) AS with_health,
              SUM(b.is_internal) AS internal,
              SUM(b.is_regulated) AS regulated
         FROM businesses b
         JOIN business_statuses bs ON bs.id = b.status_id
         JOIN business_stages st ON st.id = b.stage_id`,
    );
    expect(Number(r.total)).toBe(100);
    expect(Number(r.proposed)).toBe(100);
    expect(Number(r.idea)).toBe(100);
    expect(Number(r.with_health)).toBe(0);
    expect(Number(r.internal)).toBe(1);
    expect(Number(r.regulated)).toBe(20);
  });

  it('stores the founder password only as an Argon2id hash and the TOTP seed only encrypted', async () => {
    const u = await one<{ password_hash: string; mfa_enabled: number }>(
      'SELECT password_hash, mfa_enabled FROM users WHERE is_founder = 1',
    );
    expect(u.password_hash.startsWith('$argon2id$')).toBe(true);
    expect(Number(u.mfa_enabled)).toBe(1);
    const m = await one<{ secret_ciphertext: string }>('SELECT secret_ciphertext FROM user_mfa_secrets');
    expect(m.secret_ciphertext).not.toContain(env.founder.totpSecret);
    const sr = await one<{ secret_locator: string }>("SELECT secret_locator FROM secret_references WHERE name = 'MFA encryption key'");
    expect(sr.secret_locator).toBe('MFA_ENCRYPTION_KEY');
  });
});
