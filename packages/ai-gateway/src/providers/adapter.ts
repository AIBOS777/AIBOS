// The ONE interface every AI provider adapter implements.
// Nothing outside src/providers/ knows how a provider is called.

import type { ChatMessage } from '../prompt.js';

/** Where secrets come from: the server's environment only (never the database, never the browser). */
export type EnvSource = Readonly<Record<string, string | undefined>>;

export interface ProviderContext {
  /** ai_providers.is_enabled: the founder switched this provider on. */
  enabledByFounder: boolean;
  env: EnvSource;
}

export type NotReadyReason = 'disabled_by_founder' | 'no_api_key' | 'live_calls_off';

export type Readiness = { ready: true } | { ready: false; reason: NotReadyReason };

export interface ProviderRequest {
  model: string;
  messages: ChatMessage[];
  maxOutputTokens: number;
  /** Ask for a JSON object answer (structured output). */
  json: boolean;
}

export interface ProviderResponse {
  text: string;
  /** Token counts reported by the provider; undefined = not reported (the gateway estimates). */
  inputTokens?: number;
  outputTokens?: number;
}

export interface AIProviderAdapter {
  /** Matches ai_providers.code. */
  readonly code: string;
  /** True when calling this adapter never leaves the computer (no network at all). */
  readonly offline: boolean;
  /** Can this adapter run now? Checked by the gateway AND again inside generate(). */
  readiness(ctx: ProviderContext): Readiness;
  generate(req: ProviderRequest, ctx: ProviderContext): Promise<ProviderResponse>;
}

/** Thrown when an adapter is asked to run but one of its locks is closed. No request is sent. */
export class ProviderRefusedError extends Error {
  constructor(
    public readonly provider: string,
    public readonly reason: NotReadyReason,
  ) {
    super(`Provider ${provider} refused to run: ${reason}`);
    this.name = 'ProviderRefusedError';
  }
}

/** Thrown when the provider answered with an error. The message never contains the API key. */
export class ProviderCallError extends Error {
  constructor(
    public readonly provider: string,
    public readonly code: string,
  ) {
    super(`Provider ${provider} call failed: ${code}`);
    this.name = 'ProviderCallError';
  }
}
