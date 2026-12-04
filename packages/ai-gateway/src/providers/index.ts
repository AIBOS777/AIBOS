// The adapters AI-BOS knows. All real providers are disabled by default (see migration 005).

import type { AIProviderAdapter } from './adapter.js';
import { OpenAICompatibleAdapter, type FetchLike } from './openai-compatible.js';
import { TestModelAdapter } from './test-model.js';

export * from './adapter.js';
export * from './openai-compatible.js';
export * from './test-model.js';

/** Setting names per provider (the VALUES live only in the server's .env.local, never in Git or the DB). */
export const PROVIDER_SETTINGS: Record<string, string | null> = {
  test: null,
  gemini: 'GEMINI_API_KEY',
  groq: 'GROQ_API_KEY',
  openrouter: 'OPENROUTER_API_KEY',
  ollama: 'OLLAMA_BASE_URL',
};

export function defaultAdapters(fetchImpl?: FetchLike): Record<string, AIProviderAdapter> {
  return {
    test: new TestModelAdapter(),
    gemini: new OpenAICompatibleAdapter({
      code: 'gemini',
      baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
      keyEnv: 'GEMINI_API_KEY',
      fetchImpl,
    }),
    groq: new OpenAICompatibleAdapter({ code: 'groq', baseUrl: 'https://api.groq.com/openai/v1', keyEnv: 'GROQ_API_KEY', fetchImpl }),
    openrouter: new OpenAICompatibleAdapter({
      code: 'openrouter',
      baseUrl: 'https://openrouter.ai/api/v1',
      keyEnv: 'OPENROUTER_API_KEY',
      fetchImpl,
    }),
    ollama: new OpenAICompatibleAdapter({
      code: 'ollama',
      baseUrl: 'http://127.0.0.1:11434/v1',
      keyEnv: null,
      baseUrlEnv: 'OLLAMA_BASE_URL',
      fetchImpl,
    }),
  };
}
