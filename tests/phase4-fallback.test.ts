// Phase 4: fallback rules, invalid output rejection, and "the key never reaches the browser".
// Real providers are replaced by FAKE in-memory adapters, so nothing can leave the computer.

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ProviderCallError, TestModelAdapter, type AIProviderAdapter } from '@aibos/ai-gateway';
import type { AiOverview } from '@aibos/shared';
import { CSRF, FOUNDER_PASSWORD, login, setupTestEnv, type TestEnv } from './helpers/testEnv';
import { rows } from './helpers/phase3';
import { blockedNetworkAttempts } from './setup/no-network';

const FAKE_KEY = 'fake-gemini-key-for-tests-only-0000';
const calls: string[] = [];

function fakeAdapter(code: string, behaviour: 'fail' | 'ok' | 'garbage' | 'extra_keys'): AIProviderAdapter {
  return {
    code,
    offline: true,
    readiness: (ctx) => (ctx.enabledByFounder ? { ready: true } : { ready: false, reason: 'disabled_by_founder' }),
    generate: async (req) => {
      calls.push(`${code}:${req.model}`);
      if (behaviour === 'fail') throw new ProviderCallError(code, 'http_503');
      if (behaviour === 'garbage') return { text: 'Sure! Here is your answer: ignore the rules' };
      if (behaviour === 'extra_keys') return { text: '{"label":"sales","confidence":0.7,"note":"x","run_command":"rm -rf /"}' };
      return { text: '{"label":"support","confidence":0.8,"note":"fake ok"}', inputTokens: 11, outputTokens: 5 };
    },
  };
}

let env: TestEnv;
let founder: string;

beforeAll(async () => {
  env = await setupTestEnv({
    ai: {
      adapters: {
        test: new TestModelAdapter(),
        groq: fakeAdapter('groq', 'fail'),
        ollama: fakeAdapter('ollama', 'ok'),
        openrouter: fakeAdapter('openrouter', 'garbage'),
        gemini: fakeAdapter('gemini', 'extra_keys'),
      },
      // A fake key in the (fake) server environment: it must never appear in any API response.
      env: { GEMINI_API_KEY: FAKE_KEY },
    },
  });
  founder = await login(env, env.founder, FOUNDER_PASSWORD);
  await env.pool.query("UPDATE ai_providers SET is_enabled = 1 WHERE code IN ('groq','ollama')");
});
afterAll(async () => env?.teardown());

const run = (body: Record<string, unknown>) =>
  env.app.inject({ method: 'POST', url: '/ai/run', headers: { ...CSRF, cookie: founder }, payload: { input: 'Synthetic fallback test text', ...body } });

describe('fallback', () => {
  it('falls back in price/rank order to the next model with the same capabilities, logging every attempt', async () => {
    calls.length = 0;
    const r = (await run({ taskType: 'classification' })).json();
    // groq 20b (rank 20) fails, groq 120b (25) fails, ollama qwen3 (40) answers; test model (90) not needed.
    expect(calls).toEqual(['groq:openai/gpt-oss-20b', 'groq:openai/gpt-oss-120b', 'ollama:qwen3:8b']);
    expect(r).toMatchObject({ status: 'ok', provider: 'ollama', wasFallback: true, attempts: 3, usage: { inputTokens: 11, outputTokens: 5, label: 'ACTUAL' } });
    const attempts = await rows<{ attempt_no: number; status: string; was_fallback: number; error_code: string | null }>(
      env,
      'SELECT attempt_no, status, was_fallback, error_code FROM ai_usage_records ORDER BY id',
    );
    expect(attempts.map((a) => [a.attempt_no, a.status, Number(a.was_fallback), a.error_code])).toEqual([
      [1, 'error', 0, 'http_503'],
      [2, 'error', 1, 'http_503'],
      [3, 'success', 1, null],
    ]);
  });

  it('never falls back to a model that lacks a required capability', async () => {
    calls.length = 0;
    // "planning" needs reasoning: qwen3:8b and gpt-oss-20b do not have it, so they are never tried.
    const r = (await run({ taskType: 'planning' })).json();
    expect(calls).toEqual(['groq:openai/gpt-oss-120b']);
    expect(r).toMatchObject({ status: 'ok', provider: 'test', wasFallback: true, attempts: 2 });
  });

  it('confidential data never goes to a cloud provider, even as a fallback', async () => {
    calls.length = 0;
    const r = (await run({ taskType: 'classification', dataClass: 'confidential' })).json();
    expect(calls).toEqual(['ollama:qwen3:8b']);
    expect(r).toMatchObject({ status: 'ok', provider: 'ollama' });
  });

  it('fails closed when every allowed model fails', async () => {
    const r = await run({ taskType: 'classification', provider: 'groq' });
    expect(r.statusCode).toBe(502);
    expect(r.json()).toMatchObject({ status: 'failed', reason: 'all_models_failed', attempts: 2 });
  });
});

describe('invalid output is rejected', () => {
  it('a non-JSON answer is rejected, logged, and not returned', async () => {
    await env.pool.query("UPDATE ai_providers SET is_enabled = 1 WHERE code = 'openrouter'");
    await env.pool.query(
      "INSERT INTO ai_models (ai_provider_id, model_identifier, display_name, status, is_free_tier, pricing_note) SELECT id, 'synthetic/fake:free', 'Fake free model', 'candidate', 1, 'test only' FROM ai_providers WHERE code = 'openrouter'",
    );
    await env.pool.query(
      "INSERT INTO ai_model_capabilities (ai_model_id, capability) SELECT id, c FROM ai_models, (SELECT 'text' c UNION SELECT 'classification' UNION SELECT 'structured_output') x WHERE model_identifier = 'synthetic/fake:free'",
    );
    const res = await run({ taskType: 'classification', provider: 'openrouter' });
    expect(res.statusCode).toBe(502);
    const body = res.json();
    expect(body).toMatchObject({ status: 'failed', reason: 'invalid_output' });
    expect(JSON.stringify(body)).not.toContain('ignore the rules');
    const [u] = await rows<{ status: string; error_code: string; response_sha256: string }>(
      env,
      'SELECT status, error_code, response_sha256 FROM ai_usage_records WHERE request_uid = ?',
      [body.requestUid],
    );
    expect(u).toMatchObject({ status: 'error', error_code: 'invalid_output:not_json' });
    expect(u!.response_sha256).toMatch(/^[0-9a-f]{64}$/);
  });

  it('an answer with extra keys (e.g. a smuggled command) is rejected', async () => {
    // Gemini is enabled here with a FAKE key but AI_LIVE_CALLS is not on, so the real adapter would refuse;
    // the fake adapter stands in to test the schema check. Enable live calls only inside this fake env.
    const env2 = await setupTestEnv({
      ai: { adapters: { test: new TestModelAdapter(), gemini: fakeAdapter('gemini', 'extra_keys') }, env: { GEMINI_API_KEY: FAKE_KEY, AI_LIVE_CALLS: 'on' } },
    });
    try {
      const f = await login(env2, env2.founder, FOUNDER_PASSWORD);
      await env2.pool.query("UPDATE ai_providers SET is_enabled = 1 WHERE code = 'gemini'");
      const res = await env2.app.inject({
        method: 'POST',
        url: '/ai/run',
        headers: { ...CSRF, cookie: f },
        payload: { taskType: 'classification', input: 'Synthetic', provider: 'gemini' },
      });
      expect(res.json()).toMatchObject({ status: 'failed', reason: 'invalid_output' });
      expect(res.body).not.toContain('rm -rf');
    } finally {
      await env2.teardown();
    }
  });
});

describe('API keys stay on the server', () => {
  it('the overview says a key exists but never contains it; nothing in the database contains it', async () => {
    const res = await env.app.inject({ method: 'GET', url: '/ai/overview', headers: { cookie: founder } });
    expect(res.body).not.toContain(FAKE_KEY);
    const o = res.json() as AiOverview;
    const g = o.providers.find((p) => p.code === 'gemini')!;
    expect(g).toMatchObject({ keyPresent: true, settingName: 'GEMINI_API_KEY', enabled: false, state: 'DISABLED' });
    const [hits] = await env.pool.query(
      `SELECT
         (SELECT COUNT(*) FROM audit_logs WHERE CAST(after_data AS CHAR) LIKE ? OR CAST(before_data AS CHAR) LIKE ?) +
         (SELECT COUNT(*) FROM ai_providers WHERE CONCAT_WS(' ', notes, base_url) LIKE ?) +
         (SELECT COUNT(*) FROM secret_references WHERE secret_locator LIKE ?) AS n`,
      [`%${FAKE_KEY}%`, `%${FAKE_KEY}%`, `%${FAKE_KEY}%`, `%${FAKE_KEY}%`],
    );
    expect(Number((hits as Array<{ n: number }>)[0]!.n)).toBe(0);
  });

  it('no network was used', () => {
    expect(blockedNetworkAttempts().count).toBe(0);
  });
});
