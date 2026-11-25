import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ConfigError, parseConfig } from '@aibos/config';

const root = join(__dirname, '..');
const GOOD_KEY = Buffer.alloc(32, 1).toString('base64'); // obviously fake test key

describe('config (zod-validated env)', () => {
  it('refuses to start without DATABASE_URL or MFA_ENCRYPTION_KEY', () => {
    expect(() => parseConfig({})).toThrow(ConfigError);
    expect(() => parseConfig({ DATABASE_URL: 'mysql://u:p@127.0.0.1/db' })).toThrow(/MFA_ENCRYPTION_KEY/);
    expect(() => parseConfig({ DATABASE_URL: 'postgres://x', MFA_ENCRYPTION_KEY: GOOD_KEY })).toThrow(/mysql/);
  });

  it('refuses the .env.example placeholder key', () => {
    expect(() =>
      parseConfig({ DATABASE_URL: 'mysql://u:p@127.0.0.1/db', MFA_ENCRYPTION_KEY: 'REPLACE_WITH_32_RANDOM_BYTES_BASE64' }),
    ).toThrow(/32 random bytes/);
  });

  it('applies IST / en-IN / INR defaults and secure cookies in production', () => {
    const c = parseConfig({ DATABASE_URL: 'mysql://u:p@127.0.0.1/db', MFA_ENCRYPTION_KEY: GOOD_KEY, NODE_ENV: 'production' });
    expect(c.APP_TIMEZONE).toBe('Asia/Kolkata');
    expect(c.APP_LOCALE).toBe('en-IN');
    expect(c.APP_CURRENCY).toBe('INR');
    expect(c.COOKIE_SECURE).toBe(true);
  });
});

describe('no secrets in the repository', () => {
  it('.gitignore excludes .env files but keeps .env.example', () => {
    const gi = readFileSync(join(root, '.gitignore'), 'utf8');
    expect(gi).toMatch(/^\.env$/m);
    expect(gi).toMatch(/^\.env\.\*$/m);
    expect(gi).toMatch(/^!\.env\.example$/m);
  });

  it('.env.example contains placeholders only', () => {
    const ex = readFileSync(join(root, '.env.example'), 'utf8');
    const values = ex
      .split('\n')
      .filter((l) => l && !l.startsWith('#') && l.includes('='))
      .map((l) => l.slice(l.indexOf('=') + 1));
    const key = ex.match(/^MFA_ENCRYPTION_KEY=(.*)$/m)?.[1];
    expect(key).toBe('REPLACE_WITH_32_RANDOM_BYTES_BASE64');
    expect(ex).toMatch(/DATABASE_URL=mysql:\/\/aibos_app:CHANGE_ME@/);
    // No long random-looking tokens.
    for (const v of values) expect(v).not.toMatch(/[A-Za-z0-9+/]{40,}={0,2}/);
  });

  it('no committed source file contains something that looks like a real API key or private key', () => {
    const skip = new Set(['node_modules', 'dist', '.next', '.git']);
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        if (skip.has(name)) continue;
        const p = join(dir, name);
        if (statSync(p).isDirectory()) walk(p);
        else if (/\.(ts|tsx|js|json|sql|md|ya?ml|example)$/.test(name) && name !== 'pnpm-lock.yaml') files.push(p);
      }
    };
    walk(root);
    const patterns = [/AIza[0-9A-Za-z_-]{35}/, /sk-[A-Za-z0-9]{32,}/, /-----BEGIN [A-Z ]*PRIVATE KEY-----/, /ghp_[A-Za-z0-9]{36}/, /gsk_[A-Za-z0-9]{40,}/];
    const hits = files.filter((f) => patterns.some((re) => re.test(readFileSync(f, 'utf8'))));
    expect(hits).toEqual([]);
  });
});
