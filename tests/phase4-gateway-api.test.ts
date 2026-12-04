// Phase 4 AI Gateway against a real database, through the API: registry seed, test-model runs,
// usage/cost/audit rows, disabled-provider refusal, budget stop -> approval, kill switch,
// paid-model block, permission denials. No network: every test runs under tests/setup/no-network.ts.

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { verifyAuditChain } from '@aibos/audit';
import type { AiOverview } from '@aibos/shared';
import { CSRF, FOUNDER_PASSWORD, addUser, login, sessionCookie, setupTestEnv, type TestEnv } from './helpers/testEnv';
import { rows } from './helpers/phase3';
import { blockedNetworkAttempts } from './setup/no-network';

let env: TestEnv;
let founder: string;
let op: string;
let opManager: string;
const SYNTHETIC = 'SYNTHETIC TEST INPUT: a made-up bakery (BUS-002) wants to sell more cakes on weekends.';

beforeAll(async () => {
  env = await setupTestEnv();
  founder = await login(env, env.founder, FOUNDER_PASSWORD);
  const u = await addUser(env, { email: 'op-ai@example.test', roleCode: 'business_operator', businessAccess: ['BUS-002'] });
  op = await login(env, u, 'synthetic-operator-passphrase-7');
  // A non-founder who was (wrongly) given ai.read + ai.manage: changes must still be refused.
  await env.pool.query("INSERT INTO roles (code, name, description, is_system) VALUES ('ai_test_role', 'AI test role', 'tests only', 0)");
  await env.pool.query(
    "INSERT INTO role_permissions (role_id, permission_id) SELECT r.id, p.id FROM roles r JOIN permissions p WHERE r.code = 'ai_test_role' AND p.code IN ('ai.read','ai.manage')",
  );
  const m = await addUser(env, { email: 'ai-mgr@example.test', roleCode: 'ai_test_role', businessAccess: 'all', accessLevel: 'admin' });
  opManager = await login(env, m, 'synthetic-operator-passphrase-7');
});
afterAll(async () => env?.teardown());

const get = (url: string, cookie: string) => env.app.inject({ method: 'GET', url, headers: { cookie } });
const post = (url: string, cookie: string, payload: unknown, method: 'POST' | 'PATCH' = 'POST') =>
  env.app.inject({ method, url, headers: { ...CSRF, cookie }, payload: payload as object });
const run = (cookie: string, body: Record<string, unknown>) => post('/ai/run', cookie, { taskType: 'summarization', input: SYNTHETIC, provider: 'test', ...body });
const overview = async () => (await get('/ai/overview', founder)).json() as AiOverview;

describe('migration 005: registry seed, free only', () => {
  it('gives ai.read and ai.manage to the founder role only', async () => {
    const r = await rows<{ role: string; perm: string }>(
      env,
      "SELECT r.code AS role, p.code AS perm FROM role_permissions rp JOIN roles r ON r.id = rp.role_id JOIN permissions p ON p.id = rp.permission_id WHERE p.code LIKE 'ai.%' AND r.code <> 'ai_test_role' ORDER BY perm",
    );
    expect(r).toEqual([
      { role: 'founder', perm: 'ai.manage' },
      { role: 'founder', perm: 'ai.read' },
    ]);
  });

  it('seeds 5 providers with only the offline test provider enabled, and no secrets', async () => {
    const p = await rows<{ code: string; is_enabled: number; secret_reference_id: number | null; is_paid: number }>(
      env,
      'SELECT code, is_enabled, secret_reference_id, is_paid FROM ai_providers ORDER BY id',
    );
    expect(p.map((x) => [x.code, Number(x.is_enabled)])).toEqual([
      ['test', 1],
      ['gemini', 0],
      ['groq', 0],
      ['openrouter', 0],
      ['ollama', 0],
    ]);
    expect(p.every((x) => x.secret_reference_id === null && Number(x.is_paid) === 0)).toBe(true);
  });

  it('marks prices UNVERIFIED with a source note, and seeds paid models disabled', async () => {
    const m = await rows<{ model_identifier: string; status: string; is_free_tier: number; pricing_verified_on: Date | null; pricing_note: string | null }>(
      env,
      'SELECT model_identifier, status, is_free_tier, pricing_verified_on, pricing_note FROM ai_models',
    );
    expect(m.length).toBe(7);
    expect(m.every((x) => x.pricing_verified_on === null)).toBe(true);
    for (const x of m.filter((x) => x.model_identifier !== 'aibos-test-model' && x.model_identifier !== 'qwen3:8b')) expect(x.pricing_note).toMatch(/UNVERIFIED/);
    const paid = m.filter((x) => Number(x.is_free_tier) === 0);
    expect(paid.map((x) => [x.model_identifier, x.status])).toEqual([['gemini-4-carbon', 'disabled']]);
  });

  it('the database itself refuses to switch on a paid model', async () => {
    await expect(env.pool.query("UPDATE ai_models SET status = 'candidate' WHERE model_identifier = 'gemini-4-carbon'")).rejects.toThrow(/chk_ai_models_phase4_no_paid/);
  });

  it('seeds Rs 0 global budgets (per task / day / month) and a released "Stop all AI" switch', async () => {
    const b = await rows<{ scope_type: string; period: string; max_cost: string }>(env, 'SELECT scope_type, period, max_cost FROM ai_budget_limits ORDER BY id');
    expect(b.map((x) => [x.scope_type, x.period, Number(x.max_cost)])).toEqual([
      ['global', 'per_task', 0],
      ['global', 'daily', 0],
      ['global', 'monthly', 0],
    ]);
    const k = await rows<{ is_engaged: number }>(env, "SELECT is_engaged FROM kill_switches WHERE scope_type = 'all_agents'");
    expect(k.map((x) => Number(x.is_engaged))).toEqual([0]);
  });
});

describe('overview screen data', () => {
  it('shows providers NOT CONNECTED / disabled, the test model READY (OFFLINE), and routing to the test model', async () => {
    const o = await overview();
    expect(o.liveCallsAllowed).toBe(false);
    expect(o.paidSpendCapInr).toBe('0.00');
    expect(Object.fromEntries(o.providers.map((p) => [p.code, p.state]))).toEqual({
      test: 'READY (OFFLINE)',
      gemini: 'NOT CONNECTED',
      groq: 'NOT CONNECTED',
      openrouter: 'NOT CONNECTED',
      ollama: 'NOT CONNECTED',
    });
    expect(o.providers.every((p) => p.code === 'test' || (!p.enabled && !p.keyPresent))).toBe(true);
    expect(o.models.find((m) => m.modelId === 'gemini-4-carbon')!.blockedReason).toMatch(/Paid model/);
    expect(o.models.every((m) => m.priceLabel === 'UNVERIFIED')).toBe(true);
    for (const r of o.routing) expect(r.primary?.model).toBe('aibos-test-model');
    expect(o.routing.find((r) => r.taskType === 'sensitive_decision')!.humanReview).toBe(true);
    expect(o.usage).toEqual([]);
  });
});

describe('running the offline test model', () => {
  it('returns a schema-valid answer, costs Rs 0.00 (ESTIMATE), and logs usage + cost + audit without storing the text', async () => {
    const res = await run(founder, {});
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body).toMatchObject({
      status: 'ok',
      provider: 'test',
      model: 'aibos-test-model',
      requiresHumanReview: false,
      wasFallback: false,
      attempts: 1,
      cost: { amountInr: '0.00', label: 'ESTIMATE' },
      usage: { label: 'ESTIMATE' },
    });
    expect(body.output.summary).toMatch(/^TEST SUMMARY: /);

    const [u] = await rows<Record<string, unknown>>(env, 'SELECT * FROM ai_usage_records WHERE request_uid = ?', [body.requestUid]);
    expect(u).toMatchObject({ status: 'success', task_type: 'summarization', data_class: 'synthetic', prompt_chars: SYNTHETIC.length, attempt_no: 1 });
    expect(String(u!.prompt_sha256)).toMatch(/^[0-9a-f]{64}$/);
    expect(String(u!.response_sha256)).toMatch(/^[0-9a-f]{64}$/);
    const [c] = await rows<Record<string, unknown>>(env, 'SELECT amount, currency_code, data_classification FROM ai_cost_records WHERE ai_usage_record_id = ?', [u!.id]);
    expect(c).toEqual({ amount: '0.000000', currency_code: 'INR', data_classification: 'estimate' });

    const [a] = await rows<{ action: string; after_data: string | Record<string, unknown> }>(
      env,
      "SELECT action, after_data FROM audit_logs WHERE entity_type = 'ai_usage_record' AND entity_id = ?",
      [u!.id],
    );
    const after = typeof a!.after_data === 'string' ? JSON.parse(a!.after_data) : a!.after_data;
    expect(a!.action).toBe('ai.call_succeeded');
    expect(after).toMatchObject({ textStored: false, dataClass: 'synthetic', costLabel: 'ESTIMATE', promptChars: SYNTHETIC.length, provider: 'test' });
    expect(after.usage.input).toBeGreaterThan(0);

    // The prompt text itself appears nowhere in the database logs.
    const leaks = await rows<{ n: number }>(
      env,
      "SELECT (SELECT COUNT(*) FROM audit_logs WHERE CAST(after_data AS CHAR) LIKE '%made-up bakery%' OR CAST(before_data AS CHAR) LIKE '%made-up bakery%') AS n",
    );
    expect(Number(leaks[0]!.n)).toBe(0);
  });

  it('is deterministic: the same input gives the same answer', async () => {
    const a = (await run(founder, { taskType: 'classification' })).json();
    const b = (await run(founder, { taskType: 'classification' })).json();
    expect(a.output).toEqual(b.output);
    expect(a.requestUid).not.toBe(b.requestUid);
  });

  it('sensitive tasks are flagged for human review', async () => {
    const r = (await run(founder, { taskType: 'sensitive_decision' })).json();
    expect(r.status).toBe('ok');
    expect(r.requiresHumanReview).toBe(true);
    const [u] = await rows<{ requires_human_review: number }>(env, 'SELECT requires_human_review FROM ai_usage_records WHERE request_uid = ?', [r.requestUid]);
    expect(Number(u!.requires_human_review)).toBe(1);
  });

  it('refuses bad input (unknown task type, too long, unknown business) with 400/404 and runs nothing', async () => {
    const before = (await rows<{ n: number }>(env, 'SELECT COUNT(*) AS n FROM ai_usage_records'))[0]!.n;
    expect((await run(founder, { taskType: 'hack' })).statusCode).toBe(400);
    expect((await run(founder, { input: 'x'.repeat(8001) })).statusCode).toBe(400);
    expect((await run(founder, { business: 'BUS-999' })).statusCode).toBe(404);
    expect((await run(founder, { provider: 'nope' })).json()).toMatchObject({ status: 'blocked', reason: 'unknown_provider' });
    const after = (await rows<{ n: number }>(env, 'SELECT COUNT(*) AS n FROM ai_usage_records'))[0]!.n;
    expect(Number(after) - Number(before)).toBe(1); // only the unknown-provider refusal is logged (blocked_by_policy)
  });
});

describe('disabled providers refuse to run (nothing is sent)', () => {
  it('a disabled provider is refused; enabling it without a key is still refused (NOT CONNECTED)', async () => {
    const r1 = await run(founder, { provider: 'gemini' });
    expect(r1.statusCode).toBe(409);
    expect(r1.json()).toMatchObject({ status: 'blocked', reason: 'provider_disabled' });

    const en = await post('/ai/providers/gemini', founder, { enabled: true, reason: 'Synthetic test: enable without a key' });
    expect(en.statusCode).toBe(200);
    const r2 = await run(founder, { provider: 'gemini' });
    expect(r2.json()).toMatchObject({ status: 'blocked', reason: 'provider_not_connected' });
    expect((await overview()).providers.find((p) => p.code === 'gemini')!.state).toBe('NOT CONNECTED');

    // Even enabled, Gemini never becomes a routing choice without a key.
    for (const r of (await overview()).routing) expect(r.primary?.provider).toBe('test');

    const dis = await post('/ai/providers/gemini', founder, { enabled: false, reason: 'Synthetic test: back off' });
    expect(dis.statusCode).toBe(200);
    const actions = (await rows<{ action: string }>(env, "SELECT action FROM audit_logs WHERE action LIKE 'ai.provider_%' ORDER BY id")).map((x) => x.action);
    expect(actions).toEqual(['ai.provider_enabled', 'ai.provider_disabled']);
    const blocked = await rows<{ status: string; error_code: string }>(env, "SELECT status, error_code FROM ai_usage_records WHERE status = 'blocked_by_policy' AND error_code LIKE 'provider_%'");
    expect(blocked.map((b) => b.error_code)).toEqual(['provider_disabled', 'provider_not_connected']);
  });

  it('the test provider can be disabled too, and then nothing runs', async () => {
    expect((await post('/ai/providers/test', founder, { enabled: false, reason: 'Synthetic test: disable test model' })).statusCode).toBe(200);
    expect((await run(founder, {})).json()).toMatchObject({ status: 'blocked', reason: 'provider_disabled' });
    expect((await run(founder, { provider: undefined })).json()).toMatchObject({ status: 'blocked', reason: 'no_eligible_model' });
    expect((await post('/ai/providers/test', founder, { enabled: true, reason: 'Synthetic test: re-enable test model' })).statusCode).toBe(200);
    expect((await run(founder, {})).json().status).toBe('ok');
  });
});

describe('paid models are blocked', () => {
  it('switching on a paid model is refused (403) and audited', async () => {
    const [m] = await rows<{ id: number }>(env, "SELECT id FROM ai_models WHERE model_identifier = 'gemini-4-carbon'");
    for (const status of ['candidate', 'approved']) {
      const r = await post(`/ai/models/${m!.id}/status`, founder, { status, reason: 'Synthetic test: try to enable a paid model' });
      expect(r.statusCode).toBe(403);
      expect(r.json().error).toBe('paid_model_blocked');
    }
    const a = await rows<{ action: string }>(env, "SELECT action FROM audit_logs WHERE action = 'ai.paid_model_blocked'");
    expect(a).toHaveLength(2);
    const [still] = await rows<{ status: string }>(env, 'SELECT status FROM ai_models WHERE id = ?', [m!.id]);
    expect(still!.status).toBe('disabled');
  });

  it('a free model can be approved by the founder (audited)', async () => {
    const [m] = await rows<{ id: number }>(env, "SELECT id FROM ai_models WHERE model_identifier = 'aibos-test-model'");
    const r = await post(`/ai/models/${m!.id}/status`, founder, { status: 'approved', reason: 'Synthetic test: approve the test model' });
    expect(r.statusCode).toBe(200);
    expect((await rows<{ status: string }>(env, 'SELECT status FROM ai_models WHERE id = ?', [m!.id]))[0]!.status).toBe('approved');
  });

  it('the money limit cannot be raised above Rs 0 in Phase 4', async () => {
    const [b] = await rows<{ id: number }>(env, "SELECT id FROM ai_budget_limits WHERE scope_type = 'global' AND period = 'monthly'");
    const r = await post(`/ai/budgets/${b!.id}`, founder, { maxCostInr: '100.00', reason: 'Synthetic test: try to allow paid spend' }, 'PATCH');
    expect(r.statusCode).toBe(403);
    expect(r.json().error).toBe('paid_spend_blocked');
    expect(Number((await rows<{ max_cost: string }>(env, 'SELECT max_cost FROM ai_budget_limits WHERE id = ?', [b!.id]))[0]!.max_cost)).toBe(0);
    expect((await rows(env, "SELECT id FROM audit_logs WHERE action = 'ai.budget_change_refused'")).length).toBe(1);
  });
});

describe('budget limits stop a call BEFORE it runs and open an approval request', () => {
  it('per-task token limit: blocked_by_limit + pending approval (record-only) + linked audit row', async () => {
    const [b] = await rows<{ id: number }>(env, "SELECT id FROM ai_budget_limits WHERE scope_type = 'global' AND period = 'per_task'");
    const patch = await post(`/ai/budgets/${b!.id}`, founder, { maxTokens: 50, reason: 'Synthetic test: tiny per-task limit' }, 'PATCH');
    expect(patch.statusCode).toBe(200);

    const res = await run(founder, {});
    expect(res.statusCode).toBe(202);
    const body = res.json();
    expect(body).toMatchObject({ status: 'needs_approval', reason: 'over_per_task_tokens_limit' });

    const [ap] = await rows<Record<string, unknown>>(env, 'SELECT * FROM approvals WHERE approval_uid = ?', [body.approvalUid]);
    expect(ap).toMatchObject({ status: 'pending', action_type: 'cost_limit_exceeded', requested_by_type: 'system', subject_entity_type: 'ai_usage_records' });
    expect(ap!.expires_at).not.toBeNull();
    const [u] = await rows<Record<string, unknown>>(env, 'SELECT * FROM ai_usage_records WHERE request_uid = ?', [body.requestUid]);
    expect(u).toMatchObject({ status: 'blocked_by_limit', input_tokens: 0, output_tokens: 0, approval_id: ap!.id });
    expect(Number(ap!.subject_entity_id)).toBe(Number(u!.id));
    expect((await rows(env, 'SELECT id FROM ai_cost_records WHERE ai_usage_record_id = ?', [u!.id])).length).toBe(0);
    const [a] = await rows<{ action: string; approval_id: number }>(env, "SELECT action, approval_id FROM audit_logs WHERE entity_type = 'ai_usage_record' AND entity_id = ?", [u!.id]);
    expect(a).toEqual({ action: 'ai.call_blocked', approval_id: ap!.id });
    const [ev] = await rows<{ event_type: string; actor_type: string }>(env, 'SELECT event_type, actor_type FROM approval_events WHERE approval_id = ?', [ap!.id]);
    expect(ev).toEqual({ event_type: 'requested', actor_type: 'system' });

    // It shows in the Phase 3 approval centre and the founder can decide it (record-only).
    const list = (await get('/approvals?view=pending', founder)).json();
    expect(list.approvals.map((x: { uid: string }) => x.uid)).toContain(body.approvalUid);
    const d = await post(`/approvals/${body.approvalUid}/decision`, founder, { decision: 'reject', reason: 'Synthetic test: keep the limit' });
    expect(d.statusCode).toBe(200);
    expect(d.json().executed).toBe(false);

    await post(`/ai/budgets/${b!.id}`, founder, { maxTokens: 4000, reason: 'Synthetic test: restore default' }, 'PATCH');
    expect((await run(founder, {})).json().status).toBe('ok');
  });

  it('business-level limit only stops that business', async () => {
    const c = await post('/ai/budgets', founder, { scope: 'business', business: 'BUS-002', period: 'daily', maxTokens: 1, reason: 'Synthetic test: BUS-002 tiny daily limit' });
    expect(c.statusCode).toBe(200);
    expect((await run(founder, { business: 'BUS-002' })).json()).toMatchObject({ status: 'needs_approval', reason: 'over_daily_tokens_limit' });
    expect((await run(founder, { business: 'BUS-003' })).json().status).toBe('ok');
    const o = await overview();
    expect(o.budgets.find((x) => x.scope === 'business')).toMatchObject({ businessCode: 'BUS-002', period: 'daily', maxTokens: 1, maxCostInr: '0.000000' });
  });

  it('daily/monthly limits count real usage (tokens from earlier calls today)', async () => {
    const o = await overview();
    const daily = o.budgets.find((x) => x.scope === 'global' && x.period === 'daily')!;
    expect(daily.usedTokens).toBeGreaterThan(0);
    expect(daily.usedCostInr).toBe('0.000000');
    const [b] = await rows<{ id: number }>(env, "SELECT id FROM ai_budget_limits WHERE scope_type = 'global' AND period = 'daily'");
    await post(`/ai/budgets/${b!.id}`, founder, { maxTokens: daily.usedTokens + 1, reason: 'Synthetic test: daily limit just above usage' }, 'PATCH');
    expect((await run(founder, { business: 'BUS-003' })).json()).toMatchObject({ status: 'needs_approval', reason: 'over_daily_tokens_limit' });
    await post(`/ai/budgets/${b!.id}`, founder, { maxTokens: 200000, reason: 'Synthetic test: restore default' }, 'PATCH');
  });
});

describe('"Stop all AI" kill switch', () => {
  it('blocks every call (even the test model) until the founder releases it; both audited', async () => {
    const on = await post('/ai/kill-switch', founder, { engaged: true, reason: 'Synthetic test: emergency stop' });
    expect(on.statusCode).toBe(200);
    expect((await overview()).killSwitch).toMatchObject({ engaged: true, reason: 'Synthetic test: emergency stop', engagedBy: 'Synthetic Founder' });
    const r = await run(founder, {});
    expect(r.statusCode).toBe(423);
    expect(r.json()).toMatchObject({ status: 'blocked', reason: 'kill_switch' });
    expect((await post('/ai/kill-switch', founder, { engaged: true, reason: 'again' })).statusCode).toBe(409);
    const off = await post('/ai/kill-switch', founder, { engaged: false, reason: 'Synthetic test: all clear' });
    expect(off.statusCode).toBe(200);
    expect((await run(founder, {})).json().status).toBe('ok');
    const actions = (await rows<{ action: string }>(env, "SELECT action FROM audit_logs WHERE action LIKE 'ai.kill_switch%' ORDER BY id")).map((x) => x.action);
    expect(actions).toEqual(['ai.kill_switch_engaged', 'ai.kill_switch_released']);
  });
});

describe('permissions', () => {
  it('logged-out requests get 401; a password-only (no MFA) session gets 401', async () => {
    expect((await env.app.inject({ method: 'GET', url: '/ai/overview' })).statusCode).toBe(401);
    const r1 = await env.app.inject({ method: 'POST', url: '/auth/login', headers: CSRF, payload: { email: env.founder.email, password: FOUNDER_PASSWORD } });
    const half = sessionCookie(env, r1);
    expect((await get('/ai/overview', half)).statusCode).toBe(401);
    expect((await post('/ai/kill-switch', half, { engaged: true, reason: 'should not work' })).statusCode).toBe(401);
  });

  it('a user without ai.read / ai.manage gets 403 and the denial is audited', async () => {
    expect((await get('/ai/overview', op)).statusCode).toBe(403);
    expect((await run(op, { business: 'BUS-002' })).statusCode).toBe(403);
    expect((await post('/ai/kill-switch', op, { engaged: true, reason: 'operator tries' })).statusCode).toBe(403);
    const d = await rows<{ after_data: string | Record<string, unknown> }>(env, "SELECT after_data FROM audit_logs WHERE action = 'authz.denied'");
    const perms = d.map((x) => (typeof x.after_data === 'string' ? JSON.parse(x.after_data) : x.after_data).permission);
    expect(perms).toContain('ai.read');
    expect(perms).toContain('ai.manage');
  });

  it('a non-founder holding ai.manage still cannot run, enable a provider, change a budget or use the kill switch', async () => {
    expect((await get('/ai/overview', opManager)).statusCode).toBe(200); // read is allowed by the (test) grant
    expect((await run(opManager, {})).statusCode).toBe(403);
    expect((await post('/ai/providers/groq', opManager, { enabled: true, reason: 'not the founder' })).statusCode).toBe(403);
    expect((await post('/ai/kill-switch', opManager, { engaged: true, reason: 'not the founder' })).statusCode).toBe(403);
    const [b] = await rows<{ id: number }>(env, 'SELECT id FROM ai_budget_limits ORDER BY id LIMIT 1');
    expect((await post(`/ai/budgets/${b!.id}`, opManager, { maxTokens: 9, reason: 'not the founder' }, 'PATCH')).statusCode).toBe(403);
    const refused = (await rows<{ action: string }>(env, "SELECT action FROM audit_logs WHERE action LIKE 'ai.%refused' ORDER BY id")).map((x) => x.action);
    expect(refused).toEqual(expect.arrayContaining(['ai.provider_change_refused', 'ai.kill_switch_refused', 'ai.budget_change_refused']));
    expect((await rows<{ is_enabled: number }>(env, "SELECT is_enabled FROM ai_providers WHERE code = 'groq'"))[0]!.is_enabled).toBe(0);
  });

  it('changes need the anti-CSRF header', async () => {
    const r = await env.app.inject({ method: 'POST', url: '/ai/kill-switch', headers: { cookie: founder }, payload: { engaged: true, reason: 'no header' } });
    expect(r.statusCode).toBe(403);
    expect(r.json().error).toBe('csrf_header_missing');
  });
});

describe('integrity', () => {
  it('every call wrote a usage row and an audit row; the audit hash chain verifies', async () => {
    const [u] = await rows<{ n: number }>(env, 'SELECT COUNT(*) AS n FROM ai_usage_records');
    const [a] = await rows<{ n: number }>(env, "SELECT COUNT(*) AS n FROM audit_logs WHERE entity_type = 'ai_usage_record'");
    expect(Number(u!.n)).toBeGreaterThan(10);
    expect(Number(a!.n)).toBe(Number(u!.n));
    expect((await verifyAuditChain(env.pool)).ok).toBe(true);
  });

  it('no test in this file tried to use the network', () => {
    expect(blockedNetworkAttempts().count).toBe(0);
  });
});
