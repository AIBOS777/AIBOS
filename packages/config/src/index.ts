// @aibos/config
// Reads settings from environment variables (and .env.local / .env at the repo root),
// checks every one of them with zod, and refuses to start if anything is missing or wrong.
// No secret has a default value here: secrets must come from your own .env.local.

import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

const booleanFromString = z
  .union([z.boolean(), z.enum(['true', 'false', '1', '0'])])
  .transform((v) => v === true || v === 'true' || v === '1');

const ConfigSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  DATABASE_URL: z
    .string()
    .min(1, 'DATABASE_URL is required')
    .refine((v) => v.startsWith('mysql://'), 'DATABASE_URL must start with mysql://'),
  API_HOST: z.string().default('127.0.0.1'),
  API_PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  MFA_ENCRYPTION_KEY: z
    .string()
    .min(1, 'MFA_ENCRYPTION_KEY is required')
    .refine((v) => {
      try {
        return Buffer.from(v, 'base64').length === 32;
      } catch {
        return false;
      }
    }, 'MFA_ENCRYPTION_KEY must be 32 random bytes encoded as base64 (see .env.example)'),
  SESSION_COOKIE_NAME: z.string().regex(/^[a-zA-Z0-9_-]+$/).default('aibos_session'),
  COOKIE_SECURE: booleanFromString.optional(),
  SESSION_IDLE_MINUTES: z.coerce.number().int().min(1).max(24 * 60).default(30),
  SESSION_ABSOLUTE_HOURS: z.coerce.number().int().min(1).max(72).default(12),
  APP_TIMEZONE: z.string().default('Asia/Kolkata'),
  APP_LOCALE: z.string().default('en-IN'),
  APP_CURRENCY: z.string().length(3).default('INR'),
  TOTP_ISSUER: z.string().min(1).default('AI-BOS'),
});

export type AppConfig = Omit<z.infer<typeof ConfigSchema>, 'COOKIE_SECURE'> & {
  COOKIE_SECURE: boolean;
};

export class ConfigError extends Error {}

/** Find the repository root (the folder that holds pnpm-workspace.yaml). */
export function findRepoRoot(start: string = dirname(fileURLToPath(import.meta.url))): string {
  let dir = resolve(start);
  for (let i = 0; i < 10; i++) {
    if (existsSync(join(dir, 'pnpm-workspace.yaml'))) return dir;
    const parent = dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return process.cwd();
}

/**
 * Load .env.local (preferred) or .env from the repo root into process.env.
 * Values already set in the real environment win.
 */
export function loadEnvFiles(root: string = findRepoRoot()): void {
  for (const name of ['.env.local', '.env']) {
    const file = join(root, name);
    if (existsSync(file)) {
      process.loadEnvFile(file);
      return;
    }
  }
}

/** Validate an environment object and return typed settings. Throws ConfigError on problems. */
export function parseConfig(env: Record<string, string | undefined>): AppConfig {
  const result = ConfigSchema.safeParse(env);
  if (!result.success) {
    const lines = result.error.issues.map((i) => `  - ${i.path.join('.') || '(root)'}: ${i.message}`);
    throw new ConfigError(`AI-BOS settings are missing or invalid:\n${lines.join('\n')}`);
  }
  const data = result.data;
  return {
    ...data,
    // Secure cookies are mandatory in production; locally (plain http) they would never be sent.
    COOKIE_SECURE: data.COOKIE_SECURE ?? data.NODE_ENV === 'production',
  };
}

/** Load env files, then validate process.env. Use this at app start-up. */
export function loadConfig(): AppConfig {
  loadEnvFiles();
  return parseConfig(process.env);
}
