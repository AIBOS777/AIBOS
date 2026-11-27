// Creating users. There is deliberately NO web/API route for this.
// The only way in is the local command `pnpm create-founder` (and test code).

import type { Pool } from '@aibos/database';
import { execute, queryRows } from '@aibos/database';
import { withAudit } from '@aibos/audit';
import { checkPasswordPolicy, hashPassword } from './password.js';
import { newTotpSecret, totpUri } from './totp.js';
import { encryptSecret, newRecoveryCode, normaliseRecoveryCode, sha256Hex } from './crypto.js';
import { normaliseEmail } from './service.js';

export class FounderAlreadyExistsError extends Error {
  constructor() {
    super('A founder account already exists. create-founder only runs once.');
    this.name = 'FounderAlreadyExistsError';
  }
}

export class InvalidUserInputError extends Error {}

export interface NewUserInput {
  email: string;
  displayName: string;
  password: string;
  /** roles.code, e.g. founder, business_operator */
  roleCode: string;
  isFounder?: boolean;
  /** 'all' = every business; otherwise a list of business codes such as ['BUS-002'] */
  businessAccess: 'all' | string[];
  accessLevel?: 'aggregate' | 'read' | 'write' | 'admin';
}

export interface CreatedUser {
  userId: number;
  email: string;
  /** Base32 TOTP secret. Shown ONCE to the person; stored only encrypted. */
  totpSecret: string;
  otpauthUrl: string;
  /** One-time recovery codes. Shown ONCE; stored only as hashes. */
  recoveryCodes: string[];
}

export interface UserCreationSettings {
  MFA_ENCRYPTION_KEY: string;
  TOTP_ISSUER: string;
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function createUser(pool: Pool, settings: UserCreationSettings, input: NewUserInput): Promise<CreatedUser> {
  const email = normaliseEmail(input.email);
  if (!EMAIL_PATTERN.test(email)) throw new InvalidUserInputError('Email address does not look valid');
  const displayName = input.displayName.trim();
  if (!displayName) throw new InvalidUserInputError('Display name is required');
  const problems = checkPasswordPolicy(input.password);
  if (problems.length) throw new InvalidUserInputError(`Password ${problems.join(', ')}`);

  const passwordHash = await hashPassword(input.password);
  const totpSecret = newTotpSecret();
  const recoveryCodes = Array.from({ length: 10 }, newRecoveryCode);

  const userId = await withAudit(pool, async (conn, audit) => {
    if (input.isFounder) {
      const existing = await queryRows<{ id: number }>(conn, 'SELECT id FROM users WHERE is_founder = 1 FOR UPDATE');
      if (existing.length) throw new FounderAlreadyExistsError();
    }
    const [role] = await queryRows<{ id: number }>(conn, 'SELECT id FROM roles WHERE code = ?', [input.roleCode]);
    if (!role) throw new InvalidUserInputError(`Unknown role ${input.roleCode}`);

    const [secretRef] = await queryRows<{ id: number }>(
      conn,
      "SELECT id FROM secret_references WHERE secret_store = 'env' AND secret_locator = 'MFA_ENCRYPTION_KEY'",
    );

    const res = await execute(
      conn,
      `INSERT INTO users (email, display_name, password_hash, is_founder, status, mfa_enabled, mfa_secret_reference_id, timezone, locale)
       VALUES (?, ?, ?, ?, 'active', 1, ?, 'Asia/Kolkata', 'en-IN')`,
      [email, displayName, passwordHash, input.isFounder ? 1 : 0, secretRef?.id ?? null],
    );
    const id = res.insertId;

    await execute(conn, 'INSERT INTO user_mfa_secrets (user_id, method, secret_ciphertext) VALUES (?, ?, ?)', [
      id,
      'totp',
      encryptSecret(totpSecret, settings.MFA_ENCRYPTION_KEY),
    ]);
    for (const code of recoveryCodes) {
      await execute(conn, 'INSERT INTO user_recovery_codes (user_id, code_sha256) VALUES (?, ?)', [
        id,
        sha256Hex(normaliseRecoveryCode(code)),
      ]);
    }
    await execute(conn, 'INSERT INTO user_roles (user_id, role_id) VALUES (?, ?)', [id, role.id]);

    const level = input.accessLevel ?? 'read';
    if (input.businessAccess === 'all') {
      await execute(
        conn,
        `INSERT INTO user_business_access (user_id, business_id, access_level, can_view_pii)
         SELECT ?, id, ?, ? FROM businesses WHERE deleted_at IS NULL`,
        [id, level, input.isFounder ? 1 : 0],
      );
    } else if (input.businessAccess.length) {
      await execute(
        conn,
        `INSERT INTO user_business_access (user_id, business_id, access_level)
         SELECT ?, id, ? FROM businesses WHERE business_code IN (?)`,
        [id, level, input.businessAccess],
      );
    }

    await audit({
      actorType: 'system',
      action: input.isFounder ? 'user.founder_created' : 'user.created',
      entityType: 'user',
      entityId: id,
      after: {
        email,
        displayName,
        role: input.roleCode,
        isFounder: Boolean(input.isFounder),
        businessAccess: input.businessAccess === 'all' ? 'all' : input.businessAccess,
        accessLevel: level,
        mfa: 'totp',
      },
    });
    return id;
  });

  return {
    userId,
    email,
    totpSecret,
    otpauthUrl: totpUri(totpSecret, settings.TOTP_ISSUER, email),
    recoveryCodes,
  };
}

export async function createFounder(
  pool: Pool,
  settings: UserCreationSettings,
  input: { email: string; displayName: string; password: string },
): Promise<CreatedUser> {
  return createUser(pool, settings, {
    ...input,
    roleCode: 'founder',
    isFounder: true,
    businessAccess: 'all',
    accessLevel: 'admin',
  });
}

export async function founderExists(pool: Pool): Promise<boolean> {
  const rows = await queryRows<{ id: number }>(pool, 'SELECT id FROM users WHERE is_founder = 1 LIMIT 1');
  return rows.length > 0;
}

/** Mark the MFA enrolment as confirmed (the person typed a correct code once). */
export async function confirmMfaEnrolment(pool: Pool, userId: number): Promise<void> {
  await execute(pool, 'UPDATE user_mfa_secrets SET confirmed_at = UTC_TIMESTAMP() WHERE user_id = ?', [userId]);
}
