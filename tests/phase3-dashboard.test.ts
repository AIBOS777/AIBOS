import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { assertDemoDatabase, seedSampleData } from '../apps/api/src/sample';
import { CSRF, FOUNDER_PASSWORD, addUser, login, setupTestEnv, type TestEnv } from './helpers/testEnv';
import { insertApproval } from './helpers/phase3';

let env: TestEnv;
let founder: string;
let op: string;
let viewer: string;

const get = (url: string, cookie?: string) => env.app.inject({ method: 'GET', url, headers: cookie ? { cookie } : {} });

beforeAll(async () => {
  env = await setupTestEnv();
  founder = await login(env, env.founder, FOUNDER_PASSWORD);
  const u = await addUser(env, { email: 'op-dash@example.test', roleCode: 'business_operator', businessAccess: ['BUS-002', 'BUS-031'] });
  op = await login(env, u, 'synthetic-operator-passphrase-7');
  const a = await addUser(env, { email: 'auditor-dash@example.test', roleCode: 'auditor', businessAccess: [] });
  viewer = await login(env, a, 'synthetic-operator-passphrase-7');
});
afterAll(async () => env?.teardown());

describe('founder dashboard and portfolio dashboard', () => {
  it('needs a login', async () => {
    expect((await get('/dashboard')).statusCode).toBe(401);
    expect((await get('/portfolio/summary')).statusCode).toBe(401);
  });

  it('empty database: real zero counts only, portfolio counted from the registry, nothing invented', async () => {
    const d = (await get('/dashboard', founder)).json();
    expect(d.tasks).toMatchObject({ open: { actual: 0, sample: 0 }, overdue: { actual: 0, sample: 0 }, overdueTop: [] });
    expect(d.approvals).toMatchObject({ pending: { actual: 0, sample: 0 }, top: [] });
    expect(d.portfolio.total).toBe(100);
    expect(d.portfolio.byStage.find((s: { code: string }) => s.code === 'idea').count).toBe(100);
    expect(d.portfolio.bySector).toHaveLength(10);
    expect(d.portfolio.bySector.reduce((n: number, s: { count: number }) => n + s.count, 0)).toBe(100);
    expect(d.portfolio).toMatchObject({ internal: 1, regulated: 20 });
    expect(Array.isArray(d.activity)).toBe(true);
    // No money, revenue or health numbers exist anywhere in the response.
    expect(JSON.stringify(d)).not.toMatch(/revenue|expense|healthScore|health_score/i);
  });

  it('portfolio counts follow real stage changes', async () => {
    const r = await env.app.inject({
      method: 'PATCH', url: '/businesses/BUS-031/status', headers: { ...CSRF, cookie: founder },
      payload: { stage: 'research', reason: 'Synthetic stage change' },
    });
    expect(r.statusCode).toBe(200);
    const p = (await get('/portfolio/summary', founder)).json();
    expect(p.byStage.find((s: { code: string }) => s.code === 'research').count).toBe(1);
    expect(p.byStage.find((s: { code: string }) => s.code === 'idea').count).toBe(99);
  });

  it('isolation: an operator dashboard counts only granted businesses; no audit feed without audit.read', async () => {
    await insertApproval(env, { business: 'BUS-002' });
    await insertApproval(env, { business: 'BUS-050' });
    const d = (await get('/dashboard', op)).json();
    expect(d.portfolio.total).toBe(2);
    expect(d.approvals.pending.actual).toBe(1);
    expect(d.activity).toBeNull();
    const f = (await get('/dashboard', founder)).json();
    expect(f.approvals.pending.actual).toBe(2);
  });

  it('a user without business.read cannot open the dashboard (403)', async () => {
    expect((await get('/dashboard', viewer)).statusCode).toBe(403);
  });

  it('business activity feed needs audit.read and access to that business', async () => {
    const r = (await get('/businesses/BUS-031/activity', founder)).json();
    expect(r.activity.map((a: { action: string }) => a.action)).toContain('business.status_changed');
    expect((await get('/businesses/BUS-031/activity', op)).statusCode).toBe(403);
    expect((await get('/businesses/BUS-XYZ/activity', founder)).statusCode).toBe(404);
  });

  it('SAMPLE data is counted separately and never added to ACTUAL counts', async () => {
    const before = (await get('/dashboard', founder)).json();
    const seeded = await seedSampleData(env.pool);
    expect(seeded).toEqual({ tasks: 8, approvals: 5 });
    const d = (await get('/dashboard', founder)).json();
    expect(d.tasks.open.actual).toBe(before.tasks.open.actual);
    expect(d.tasks.open.sample).toBe(6);
    expect(d.tasks.overdue.sample).toBe(2);
    expect(d.approvals.pending.actual).toBe(before.approvals.pending.actual);
    expect(d.approvals.pending.sample).toBe(4);
    expect(d.approvals.expired.sample).toBe(1);
    const tasks = (await get('/tasks', founder)).json().tasks;
    expect(tasks.filter((t: { dataLabel: string }) => t.dataLabel === 'SAMPLE').every((t: { title: string }) => t.title.startsWith('SAMPLE:'))).toBe(true);
    await expect(seedSampleData(env.pool)).rejects.toThrow(/already loaded/);
  });

  it('the sample script refuses real-looking databases, production, and a missing confirmation', () => {
    expect(() => assertDemoDatabase('mysql://u:p@127.0.0.1:3306/aibos_dev', { AIBOS_SAMPLE_CONFIRM: 'yes' })).toThrow(/demo database/);
    expect(() => assertDemoDatabase('mysql://u:p@127.0.0.1:3306/aibos_demo', {})).toThrow(/AIBOS_SAMPLE_CONFIRM/);
    expect(() => assertDemoDatabase('mysql://u:p@127.0.0.1:3306/aibos_demo', { AIBOS_SAMPLE_CONFIRM: 'yes', NODE_ENV: 'production' })).toThrow(/production/);
    expect(() => assertDemoDatabase('mysql://u:p@127.0.0.1:3306/aibos_demo', { AIBOS_SAMPLE_CONFIRM: 'yes' })).not.toThrow();
  });
});
