// Loaded before every test file (vitest.config.ts "setupFiles").
// Blocks every outgoing HTTP(S) request and fetch() so no test can ever reach an AI provider
// (or anything else on the internet). The database connection (plain TCP to 127.0.0.1) is not HTTP
// and is not affected. Each blocked attempt is counted in globalThis.__aibosBlockedNetwork so the
// Phase 4 tests can prove that nothing tried to call out.

import http from 'node:http';
import https from 'node:https';
import { syncBuiltinESMExports } from 'node:module';

type Blocked = { count: number; urls: string[] };
const g = globalThis as unknown as { __aibosBlockedNetwork?: Blocked };
const blocked: Blocked = (g.__aibosBlockedNetwork ??= { count: 0, urls: [] });

function refuse(what: string): never {
  blocked.count += 1;
  blocked.urls.push(what);
  throw new Error(`Network access is blocked in tests (attempted: ${what})`);
}

globalThis.fetch = (async (input: unknown) => refuse(`fetch ${String((input as { url?: string })?.url ?? input)}`)) as typeof fetch;
for (const mod of [http, https] as const) {
  (mod as { request: unknown }).request = (...args: unknown[]) => refuse(`${mod === https ? 'https' : 'http'}.request ${String(args[0])}`);
  (mod as { get: unknown }).get = (...args: unknown[]) => refuse(`${mod === https ? 'https' : 'http'}.get ${String(args[0])}`);
}

// Make `import { request } from 'node:https'` see the blocked versions too.
syncBuiltinESMExports();

export function blockedNetworkAttempts(): Blocked {
  return blocked;
}
