// Login, MFA, sessions and logout.
//
// Flow:
//   1. login(email, password)   -> correct password gives a SHORT "pending" session (5 min) that
//                                  can do nothing except step 2.
//   2. verifyMfa(code)          -> correct authenticator code (or one recovery code) replaces the
//                                  pending session with a NEW full session (session ID rotation).
//   3. authenticate(token)      -> used on every request; enforces idle and absolute timeouts.
//   4. logout(token)            -> revokes the session row.
// Every success and failure is written to audit_logs; failures also go to security_events,
// which doubles as the counter for rate limits and lockout (no Redis needed).

import type { Pool, Queryable } from '@aibos/database';
import { execute, queryRows } from '@aibos/database';
import { withAudit, writeAudit, writeSecurityEvent, normaliseIp } from '@aibos/audit';
import { burnPasswordCheck, verifyPassword } from './password.js';
import { verifyTotp } from './totp.js';
import { decryptSecret, newSessionToken, normaliseRecoveryCode, sha256Hex } from './crypto.js';

export interface AuthSettings {
  MFA_ENCRYPTION_KEY: string;
  SESSION_IDLE_MINUTES: number;
  SESSION_ABSOLUTE_HOURS: number;
}

/** Limits from SECURITY_ARCHITECTURE.md §8 (proposals, configurable here). */
export interface AuthLimits {
  /** Failed password attempts before the account is locked. */
  lockAfterFailures: number;
  lockMinutes: number;
  /** Failures before each extra attempt is slowed down. */
  slowAfterFailures: number;
  /** Extra delay per failure beyond slowAfterFailures (capped at 2 s). Set 0 in tests. */
  progressiveDelayMs: number;
  /** Failed logins from one IP address within ipWindowMinutes before that IP is blocked. */
  ipMaxFailures: number;
  ipWindowMinutes: number;
  /** Wrong MFA codes per user within 5 minutes before the MFA step is locked. */
  mfaMaxFailures: number;
  pendingSessionMinutes: number;
}

export const DEFAULT_LIMITS: AuthLimits = {
  lockAfterFailures: 10,
  lockMinutes: 15,
  slowAfterFailures: 3,
  progressiveDelayMs: 250,
  ipMaxFailures: 30,
  ipWindowMinutes: 15,
  mfaMaxFailures: 5,
  pendingSessionMinutes: 5,
};

export interface RequestContext {
  ip?: string | null;
  userAgent?: string | null;
  requestId?: string | null;
}

export type LoginResult =
  | { ok: true; pendingToken: string; userId: number }
  | { ok: false; reason: 'invalid_credentials' | 'locked' | 'rate_limited' };

export type MfaResult =
  | { ok: true; sessionToken: string; userId: number }
  | { ok: false; reason: 'invalid_session' | 'invalid_code' | 'rate_limited' };

export interface SessionUser {
  sessionId: number;
  userId: number;
  email: string;
  displayName: string;
  isFounder: boolean;
}

interface UserRow {
  id: number;
  email: string;
  display_name: string;
  password_hash: string | null;
  is_founder: number;
  failed_login_count: number;
  is_locked: number;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function normaliseEmail(email: string): string {
  return email.trim().toLowerCase();
}

export class AuthService {
  readonly limits: AuthLimits;

  constructor(
    private readonly pool: Pool,
    private readonly settings: AuthSettings,
    limits: Partial<AuthLimits> = {},
  ) {
    this.limits = { ...DEFAULT_LIMITS, ...limits };
  }

  // -------------------------------------------------------------------------
  // Step 1: password
  // -------------------------------------------------------------------------
  async login(emailInput: string, password: string, ctx: RequestContext = {}): Promise<LoginResult> {
    const email = normaliseEmail(emailInput);
    const emailHash = sha256Hex(email).slice(0, 16); // never log the raw email of a failed attempt

    // Per-IP limit (independent of the account).
    if (ctx.ip) {
      const [row] = await queryRows<{ n: number }>(
        this.pool,
        `SELECT COUNT(*) AS n FROM security_events
          WHERE event_type = 'login_failed' AND ip_address = INET6_ATON(?)
            AND occurred_at > UTC_TIMESTAMP() - INTERVAL ? MINUTE`,
        [normaliseIp(ctx.ip), this.limits.ipWindowMinutes],
      );
      if (Number(row?.n ?? 0) >= this.limits.ipMaxFailures) {
        await this.recordLoginFailure(null, 'ip_rate_limited', emailHash, ctx);
        return { ok: false, reason: 'rate_limited' };
      }
    }

    const [user] = await queryRows<UserRow>(
      this.pool,
      `SELECT id, email, display_name, password_hash, is_founder, failed_login_count,
              (locked_until IS NOT NULL AND locked_until > UTC_TIMESTAMP()) AS is_locked
         FROM users WHERE email = ? AND status = 'active' AND deleted_at IS NULL`,
      [email],
    );

    if (!user || !user.password_hash) {
      await burnPasswordCheck(password);
      await this.recordLoginFailure(null, 'unknown_email', emailHash, ctx);
      return { ok: false, reason: 'invalid_credentials' };
    }

    if (Number(user.is_locked) === 1) {
      // Do not even check the password while locked, so a locked account reveals nothing.
      await this.recordLoginFailure(user.id, 'account_locked', emailHash, ctx);
      return { ok: false, reason: 'locked' };
    }

    if (user.failed_login_count >= this.limits.slowAfterFailures && this.limits.progressiveDelayMs > 0) {
      const extra = user.failed_login_count - this.limits.slowAfterFailures + 1;
      await sleep(Math.min(extra * this.limits.progressiveDelayMs, 2000));
    }

    const valid = await verifyPassword(user.password_hash, password);
    if (!valid) {
      const failures = user.failed_login_count + 1;
      const lockNow = failures >= this.limits.lockAfterFailures;
      await execute(
        this.pool,
        `UPDATE users SET failed_login_count = ?,
                locked_until = IF(?, UTC_TIMESTAMP() + INTERVAL ? MINUTE, locked_until)
          WHERE id = ?`,
        [failures, lockNow ? 1 : 0, this.limits.lockMinutes, user.id],
      );
      await this.recordLoginFailure(user.id, 'wrong_password', emailHash, ctx, { failures });
      if (lockNow) {
        await writeSecurityEvent(this.pool, {
          eventType: 'account_locked',
          severity: 'high',
          userId: user.id,
          ip: ctx.ip,
          description: `Account locked for ${this.limits.lockMinutes} minutes after ${failures} failed logins`,
        });
        await writeAudit(this.pool, {
          actorType: 'system',
          action: 'auth.account_locked',
          entityType: 'user',
          entityId: user.id,
          after: { failures, lockMinutes: this.limits.lockMinutes },
          requestId: ctx.requestId,
          ip: ctx.ip,
        });
        return { ok: false, reason: 'locked' };
      }
      return { ok: false, reason: 'invalid_credentials' };
    }

    // Password correct: issue a pending session that is only good for the MFA step.
    const token = newSessionToken();
    await withAudit(this.pool, async (conn, audit) => {
      const res = await execute(
        conn,
        `INSERT INTO user_sessions (user_id, session_token_hash, ip_address, user_agent, mfa_verified_at, last_seen_at, expires_at)
         VALUES (?, ?, INET6_ATON(?), ?, NULL, UTC_TIMESTAMP(), UTC_TIMESTAMP() + INTERVAL ? MINUTE)`,
        [user.id, sha256Hex(token), normaliseIp(ctx.ip), ctx.userAgent?.slice(0, 512) ?? null, this.limits.pendingSessionMinutes],
      );
      await audit({
        actorType: 'user',
        actorUserId: user.id,
        action: 'auth.password_verified',
        entityType: 'user_session',
        entityId: res.insertId,
        after: { stage: 'mfa_pending' },
        requestId: ctx.requestId,
        ip: ctx.ip,
      });
    });
    return { ok: true, pendingToken: token, userId: user.id };
  }

  private async recordLoginFailure(
    userId: number | null,
    reason: string,
    emailHash: string,
    ctx: RequestContext,
    extra: Record<string, unknown> = {},
  ): Promise<void> {
    await writeSecurityEvent(this.pool, {
      eventType: 'login_failed',
      severity: reason === 'account_locked' || reason === 'ip_rate_limited' ? 'medium' : 'low',
      userId,
      ip: ctx.ip,
      description: `Login failed: ${reason}`,
      details: { reason, emailRef: emailHash, ...extra },
    });
    await writeAudit(this.pool, {
      actorType: userId ? 'user' : 'system',
      actorUserId: userId,
      action: 'auth.login_failed',
      entityType: 'user',
      entityId: userId,
      after: { reason, emailRef: emailHash, ...extra },
      requestId: ctx.requestId,
      ip: ctx.ip,
    });
  }

  // -------------------------------------------------------------------------
  // Step 2: MFA
  // -------------------------------------------------------------------------
  async verifyMfa(pendingToken: string, codeInput: string, ctx: RequestContext = {}): Promise<MfaResult> {
    const [pending] = await queryRows<{ id: number; user_id: number }>(
      this.pool,
      `SELECT s.id, s.user_id FROM user_sessions s JOIN users u ON u.id = s.user_id
        WHERE s.session_token_hash = ? AND s.revoked_at IS NULL AND s.mfa_verified_at IS NULL
          AND s.expires_at > UTC_TIMESTAMP() AND u.status = 'active' AND u.deleted_at IS NULL`,
      [sha256Hex(pendingToken)],
    );
    if (!pending) return { ok: false, reason: 'invalid_session' };
    const userId = Number(pending.user_id);

    const [recent] = await queryRows<{ n: number }>(
      this.pool,
      `SELECT COUNT(*) AS n FROM security_events
        WHERE event_type = 'mfa_failed' AND user_id = ? AND occurred_at > UTC_TIMESTAMP() - INTERVAL 5 MINUTE`,
      [userId],
    );
    if (Number(recent?.n ?? 0) >= this.limits.mfaMaxFailures) {
      await execute(this.pool, 'UPDATE user_sessions SET revoked_at = UTC_TIMESTAMP() WHERE id = ?', [pending.id]);
      await writeAudit(this.pool, {
        actorType: 'user',
        actorUserId: userId,
        action: 'auth.mfa_rate_limited',
        entityType: 'user_session',
        entityId: Number(pending.id),
        requestId: ctx.requestId,
        ip: ctx.ip,
      });
      return { ok: false, reason: 'rate_limited' };
    }

    const code = codeInput.trim().replace(/\s+/g, '');
    let method: 'totp' | 'recovery_code' | null = null;
    let recoveryId: number | null = null;

    if (/^\d{6}$/.test(code)) {
      const [mfa] = await queryRows<{ secret_ciphertext: string }>(
        this.pool,
        "SELECT secret_ciphertext FROM user_mfa_secrets WHERE user_id = ? AND method = 'totp'",
        [userId],
      );
      if (mfa && verifyTotp(decryptSecret(mfa.secret_ciphertext, this.settings.MFA_ENCRYPTION_KEY), code)) {
        method = 'totp';
      }
    } else if (normaliseRecoveryCode(code).length === 12) {
      const [rc] = await queryRows<{ id: number }>(
        this.pool,
        'SELECT id FROM user_recovery_codes WHERE user_id = ? AND code_sha256 = ? AND used_at IS NULL',
        [userId, sha256Hex(normaliseRecoveryCode(code))],
      );
      if (rc) {
        method = 'recovery_code';
        recoveryId = Number(rc.id);
      }
    }

    if (!method) {
      await writeSecurityEvent(this.pool, {
        eventType: 'mfa_failed',
        severity: 'low',
        userId,
        ip: ctx.ip,
        description: 'Wrong MFA code',
      });
      await writeAudit(this.pool, {
        actorType: 'user',
        actorUserId: userId,
        action: 'auth.mfa_failed',
        entityType: 'user_session',
        entityId: Number(pending.id),
        requestId: ctx.requestId,
        ip: ctx.ip,
      });
      return { ok: false, reason: 'invalid_code' };
    }

    // Success: revoke the pending session and issue a brand-new full session (rotation).
    const token = newSessionToken();
    await withAudit(this.pool, async (conn, audit) => {
      await execute(conn, 'UPDATE user_sessions SET revoked_at = UTC_TIMESTAMP() WHERE id = ?', [pending.id]);
      if (recoveryId) {
        await execute(conn, 'UPDATE user_recovery_codes SET used_at = UTC_TIMESTAMP() WHERE id = ?', [recoveryId]);
      }
      const res = await execute(
        conn,
        `INSERT INTO user_sessions (user_id, session_token_hash, ip_address, user_agent, mfa_verified_at, last_seen_at, expires_at)
         VALUES (?, ?, INET6_ATON(?), ?, UTC_TIMESTAMP(), UTC_TIMESTAMP(), UTC_TIMESTAMP() + INTERVAL ? HOUR)`,
        [userId, sha256Hex(token), normaliseIp(ctx.ip), ctx.userAgent?.slice(0, 512) ?? null, this.settings.SESSION_ABSOLUTE_HOURS],
      );
      await execute(
        conn,
        'UPDATE users SET failed_login_count = 0, locked_until = NULL, last_login_at = UTC_TIMESTAMP() WHERE id = ?',
        [userId],
      );
      await audit({
        actorType: 'user',
        actorUserId: userId,
        action: 'auth.login_succeeded',
        entityType: 'user_session',
        entityId: res.insertId,
        after: { mfaMethod: method },
        requestId: ctx.requestId,
        ip: ctx.ip,
      });
    });
    return { ok: true, sessionToken: token, userId };
  }

  // -------------------------------------------------------------------------
  // Every request
  // -------------------------------------------------------------------------
  async authenticate(token: string | undefined | null): Promise<SessionUser | null> {
    if (!token || token.length < 20 || token.length > 200) return null;
    const [row] = await queryRows<{
      session_id: number;
      user_id: number;
      email: string;
      display_name: string;
      is_founder: number;
      idle_expired: number;
      seen_seconds_ago: number;
    }>(
      this.pool,
      `SELECT s.id AS session_id, u.id AS user_id, u.email, u.display_name, u.is_founder,
              (s.last_seen_at IS NULL OR s.last_seen_at < UTC_TIMESTAMP() - INTERVAL ? MINUTE) AS idle_expired,
              TIMESTAMPDIFF(SECOND, s.last_seen_at, UTC_TIMESTAMP()) AS seen_seconds_ago
         FROM user_sessions s JOIN users u ON u.id = s.user_id
        WHERE s.session_token_hash = ? AND s.revoked_at IS NULL AND s.mfa_verified_at IS NOT NULL
          AND s.expires_at > UTC_TIMESTAMP() AND u.status = 'active' AND u.deleted_at IS NULL`,
      [this.settings.SESSION_IDLE_MINUTES, sha256Hex(token)],
    );
    if (!row) return null;
    if (Number(row.idle_expired) === 1) {
      await execute(this.pool, 'UPDATE user_sessions SET revoked_at = UTC_TIMESTAMP() WHERE id = ?', [row.session_id]);
      return null;
    }
    if (Number(row.seen_seconds_ago) >= 30) {
      await execute(this.pool, 'UPDATE user_sessions SET last_seen_at = UTC_TIMESTAMP() WHERE id = ?', [row.session_id]);
    }
    return {
      sessionId: Number(row.session_id),
      userId: Number(row.user_id),
      email: row.email,
      displayName: row.display_name,
      isFounder: Number(row.is_founder) === 1,
    };
  }

  async logout(token: string | undefined | null, ctx: RequestContext = {}): Promise<void> {
    if (!token) return;
    const [row] = await queryRows<{ id: number; user_id: number }>(
      this.pool,
      'SELECT id, user_id FROM user_sessions WHERE session_token_hash = ? AND revoked_at IS NULL',
      [sha256Hex(token)],
    );
    if (!row) return;
    await withAudit(this.pool, async (conn, audit) => {
      await execute(conn, 'UPDATE user_sessions SET revoked_at = UTC_TIMESTAMP() WHERE id = ?', [row.id]);
      await audit({
        actorType: 'user',
        actorUserId: Number(row.user_id),
        action: 'auth.logout',
        entityType: 'user_session',
        entityId: Number(row.id),
        requestId: ctx.requestId,
        ip: ctx.ip,
      });
    });
  }
}

/** Revoke every session of a user (e.g. after a password or MFA change). */
export async function revokeAllSessions(db: Queryable, userId: number): Promise<number> {
  const res = await execute(
    db,
    'UPDATE user_sessions SET revoked_at = UTC_TIMESTAMP() WHERE user_id = ? AND revoked_at IS NULL',
    [userId],
  );
  return res.affectedRows;
}
