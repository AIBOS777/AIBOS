// One adapter for the four real providers. Gemini, Groq, OpenRouter and Ollama all offer an
// "OpenAI-compatible" chat endpoint (docs/AI_PROVIDER_STRATEGY.md §7), so one small class covers them.
//
// THREE LOCKS must all be open before a single byte is sent:
//   1. the founder enabled the provider (ai_providers.is_enabled = 1),
//   2. its key (or, for Ollama, its local address) exists in the SERVER environment,
//   3. AI_LIVE_CALLS=on in the server environment (default off; only after Gate G4).
// In Phase 4 none of these are open, so these adapters never run. This code has NOT been tried
// against the real services (no keys exist): treat it as UNVERIFIED until Gate G4.
//
// The API key is read from the environment at call time, used only in the Authorization header,
// and never logged, stored, returned or put in an error message.

import type { AIProviderAdapter, EnvSource, ProviderContext, ProviderRequest, ProviderResponse, Readiness } from './adapter.js';
import { ProviderCallError, ProviderRefusedError } from './adapter.js';

export type FetchLike = (url: string, init: { method: string; headers: Record<string, string>; body: string; signal?: AbortSignal }) => Promise<{
  ok: boolean;
  status: number;
  json: () => Promise<unknown>;
}>;

export interface OpenAICompatibleOptions {
  code: string;
  /** Default endpoint; Ollama may override it with OLLAMA_BASE_URL. */
  baseUrl: string;
  /** Env var holding the API key, e.g. GEMINI_API_KEY. Null for Ollama (no key). */
  keyEnv: string | null;
  /** Env var that must be set for a keyless local provider (Ollama). */
  baseUrlEnv?: string;
  /** Network function. Defaults to the global fetch. Tests pass a fake. */
  fetchImpl?: FetchLike;
  timeoutMs?: number;
}

export const LIVE_CALLS_ENV = 'AI_LIVE_CALLS';

export function liveCallsAllowed(env: EnvSource): boolean {
  return env[LIVE_CALLS_ENV] === 'on';
}

export class OpenAICompatibleAdapter implements AIProviderAdapter {
  readonly code: string;
  readonly offline = false;
  private readonly opts: OpenAICompatibleOptions;

  constructor(opts: OpenAICompatibleOptions) {
    this.code = opts.code;
    this.opts = opts;
  }

  /** Only says WHETHER a key is present; never returns it. */
  keyPresent(env: EnvSource): boolean {
    if (this.opts.keyEnv) return !!env[this.opts.keyEnv]?.trim();
    if (this.opts.baseUrlEnv) return !!env[this.opts.baseUrlEnv]?.trim();
    return false;
  }

  /** Name of the setting the founder would fill in later (shown on screen, never its value). */
  settingName(): string {
    return this.opts.keyEnv ?? this.opts.baseUrlEnv ?? '';
  }

  readiness(ctx: ProviderContext): Readiness {
    if (!ctx.enabledByFounder) return { ready: false, reason: 'disabled_by_founder' };
    if (!this.keyPresent(ctx.env)) return { ready: false, reason: 'no_api_key' };
    if (!liveCallsAllowed(ctx.env)) return { ready: false, reason: 'live_calls_off' };
    return { ready: true };
  }

  async generate(req: ProviderRequest, ctx: ProviderContext): Promise<ProviderResponse> {
    const r = this.readiness(ctx);
    if (!r.ready) throw new ProviderRefusedError(this.code, r.reason); // checked BEFORE any network use

    const base = (this.opts.baseUrlEnv && ctx.env[this.opts.baseUrlEnv]?.trim()) || this.opts.baseUrl;
    const headers: Record<string, string> = { 'content-type': 'application/json' };
    if (this.opts.keyEnv) headers.authorization = `Bearer ${ctx.env[this.opts.keyEnv]!.trim()}`;
    const body = JSON.stringify({
      model: req.model,
      messages: req.messages,
      max_tokens: req.maxOutputTokens,
      temperature: 0,
      ...(req.json ? { response_format: { type: 'json_object' } } : {}),
    });
    const doFetch: FetchLike = this.opts.fetchImpl ?? (globalThis.fetch as unknown as FetchLike);
    let res: Awaited<ReturnType<FetchLike>>;
    try {
      res = await doFetch(`${base.replace(/\/$/, '')}/chat/completions`, {
        method: 'POST',
        headers,
        body,
        signal: AbortSignal.timeout(this.opts.timeoutMs ?? 30_000),
      });
    } catch {
      throw new ProviderCallError(this.code, 'network_error');
    }
    if (res.status === 429) throw new ProviderCallError(this.code, 'rate_limited');
    if (!res.ok) throw new ProviderCallError(this.code, `http_${res.status}`);
    const data = (await res.json().catch(() => null)) as {
      choices?: Array<{ message?: { content?: unknown } }>;
      usage?: { prompt_tokens?: unknown; completion_tokens?: unknown };
    } | null;
    const text = data?.choices?.[0]?.message?.content;
    if (typeof text !== 'string') throw new ProviderCallError(this.code, 'bad_response');
    const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.floor(v) : undefined);
    return { text, inputTokens: num(data?.usage?.prompt_tokens), outputTokens: num(data?.usage?.completion_tokens) };
  }
}
