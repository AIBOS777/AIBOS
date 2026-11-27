// Password hashing with Argon2id (OWASP-recommended). The plain password is never stored.

import { hash, verify } from '@node-rs/argon2';

// OWASP Password Storage Cheat Sheet minimum for Argon2id: m=19 MiB, t=2, p=1.
// @node-rs/argon2 uses the Argon2id variant by default.
const OPTIONS = { memoryCost: 19456, timeCost: 2, parallelism: 1 } as const;

export const MIN_PASSWORD_LENGTH = 14;
export const MAX_PASSWORD_LENGTH = 256;

// Small offline list of very common passwords (SECURITY_ARCHITECTURE.md §3.2).
const COMMON = new Set([
  'passwordpassword',
  'password12345678',
  '12345678901234',
  'qwertyuiopasdf',
  'iloveyouiloveyou',
  'administrator123',
  'letmeinletmein',
  'welcome1234567',
]);

/** Returns a list of problems; empty list means the password is acceptable. */
export function checkPasswordPolicy(password: string): string[] {
  const problems: string[] = [];
  if (password.length < MIN_PASSWORD_LENGTH) problems.push(`must be at least ${MIN_PASSWORD_LENGTH} characters`);
  if (password.length > MAX_PASSWORD_LENGTH) problems.push(`must be at most ${MAX_PASSWORD_LENGTH} characters`);
  if (COMMON.has(password.toLowerCase())) problems.push('is too common');
  if (/^(.)\1+$/.test(password)) problems.push('must not be one repeated character');
  return problems;
}

export async function hashPassword(password: string): Promise<string> {
  return hash(password, OPTIONS);
}

export async function verifyPassword(passwordHash: string, password: string): Promise<boolean> {
  try {
    return await verify(passwordHash, password);
  } catch {
    return false;
  }
}

// Used when the email is unknown, so a wrong email takes as long as a wrong password.
let dummyHash: Promise<string> | null = null;
export async function burnPasswordCheck(password: string): Promise<void> {
  dummyHash ??= hashPassword('dummy-password-for-timing-only');
  await verifyPassword(await dummyHash, password);
}
