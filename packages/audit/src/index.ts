// @aibos/audit
// The single audit-log writer every module uses.
//
// - Append-only: this module only ever INSERTs into audit_logs.
// - Hash chain: each row stores the previous row's hash and its own hash, so a later
//   edit or deletion of an old row is detectable with verifyAuditChain().
// - Redaction: fields whose names look secret (password, secret, token, hash, code) are
//   replaced with "[REDACTED]" before anything is written.
// - Ordering: writers take a named database lock (GET_LOCK) for the whole transaction,
//   so two writers can never build on the same previous hash.

import { createHash } from 'node:crypto';
import type { Pool, PoolConnection, Queryable } from '@aibos/database';
import { execute, queryRows } from '@aibos/database';

export type ActorType = 'user' | 'agent' | 'system';

export interface AuditEntry {
  actorType: ActorType;
  actorUserId?: number | null;
  actorAgentId?: number | null;
  businessId?: number | null;
  /** e.g. auth.login_succeeded, business.status_changed */
  action: string;
  /** e.g. user, user_session, business */
  entityType: string;
  entityId?: number | null;
  /** The approval this change belongs to (Phase 3 approval centre). Included in the row hash when set. */
  approvalId?: number | null;
  before?: Record<string, unknown> | null;
  after?: Record<string, unknown> | null;
  requestId?: string | null;
  ip?: string | null;
}

export type AuditWriter = (entry: AuditEntry) => Promise<number>;

const LOCK_NAME = 'aibos_audit_chain';
const SECRET_KEY_PATTERN = /pass(word)?|secret|token|hash|otp|totp|code_?value|recovery/i;

/** Replace secret-looking fields with [REDACTED], recursively. */
export function redact(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(redact);
  if (value && typeof value === 'object' && !(value instanceof Date)) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = SECRET_KEY_PATTERN.test(k) ? '[REDACTED]' : redact(v);
    }
    return out;
  }
  return value;
}

/** JSON with object keys sorted, so the same data always gives the same hash. */
export function canonicalJson(value: unknown): string {
  if (value === undefined) return 'null';
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (value instanceof Date) return JSON.stringify(value.toISOString());
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  const keys = Object.keys(value as Record<string, unknown>).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJson((value as Record<string, unknown>)[k])}`).join(',')}}`;
}

interface HashInput {
  prev: string | null;
  occurredAt: string;
  actorType: string;
  actorUserId: number | null;
  actorAgentId: number | null;
  businessId: number | null;
  action: string;
  entityType: string;
  entityId: number | null;
  before: unknown;
  after: unknown;
  requestId: string | null;
  /** Only present when the row is linked to an approval, so rows written before Phase 3 hash exactly as before. */
  approvalId?: number;
}

export function computeRowHash(input: HashInput): string {
  return createHash('sha256').update(canonicalJson(input)).digest('hex');
}

function parseJsonColumn(v: unknown): unknown {
  if (v === null || v === undefined) return null;
  if (typeof v === 'string') {
    try {
      return JSON.parse(v);
    } catch {
      return v;
    }
  }
  return v;
}

async function appendWithConnection(conn: PoolConnection, entry: AuditEntry): Promise<number> {
  const last = await queryRows<{ row_sha256: string | null }>(
    conn,
    'SELECT row_sha256 FROM audit_logs ORDER BY id DESC LIMIT 1',
  );
  const prev = last[0]?.row_sha256 ?? null;
  // Millisecond precision matches the DATETIME(3) column exactly.
  const occurred = new Date(Math.floor(Date.now()));
  const before = entry.before ? redact(entry.before) : null;
  const after = entry.after ? redact(entry.after) : null;
  const row: HashInput = {
    prev,
    occurredAt: occurred.toISOString(),
    actorType: entry.actorType,
    actorUserId: entry.actorUserId ?? null,
    actorAgentId: entry.actorAgentId ?? null,
    businessId: entry.businessId ?? null,
    action: entry.action,
    entityType: entry.entityType,
    entityId: entry.entityId ?? null,
    before,
    after,
    requestId: entry.requestId ?? null,
  };
  if (entry.approvalId !== undefined && entry.approvalId !== null) row.approvalId = entry.approvalId;
  const hash = computeRowHash(row);
  const res = await execute(
    conn,
    `INSERT INTO audit_logs
       (occurred_at, actor_type, actor_user_id, actor_agent_id, business_id, action, entity_type, entity_id,
        before_data, after_data, approval_id, request_id, ip_address, prev_row_sha256, row_sha256)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, INET6_ATON(?), ?, ?)`,
    [
      occurred,
      row.actorType,
      row.actorUserId,
      row.actorAgentId,
      row.businessId,
      row.action,
      row.entityType,
      row.entityId,
      before === null ? null : JSON.stringify(before),
      after === null ? null : JSON.stringify(after),
      row.approvalId ?? null,
      row.requestId,
      normaliseIp(entry.ip),
      prev,
      hash,
    ],
  );
  return res.insertId;
}

/** Strip the IPv4-mapped prefix so INET6_ATON stores a plain IPv4 address. */
export function normaliseIp(ip: string | null | undefined): string | null {
  if (!ip) return null;
  return ip.startsWith('::ffff:') ? ip.slice(7) : ip;
}

/**
 * Run a data change and its audit entries in ONE transaction.
 * If the change fails, no audit row is written; if the audit write fails, the change is rolled back.
 */
export async function withAudit<T>(
  pool: Pool,
  work: (conn: PoolConnection, audit: AuditWriter) => Promise<T>,
): Promise<T> {
  const conn = await pool.getConnection();
  let locked = false;
  try {
    const got = await queryRows<{ l: number | null }>(conn, 'SELECT GET_LOCK(?, 10) AS l', [LOCK_NAME]);
    if (got[0]?.l !== 1) throw new Error('Could not obtain the audit log lock');
    locked = true;
    await conn.beginTransaction();
    const result = await work(conn, (entry) => appendWithConnection(conn, entry));
    await conn.commit();
    return result;
  } catch (err) {
    await conn.rollback().catch(() => undefined);
    throw err;
  } finally {
    if (locked) await conn.query('SELECT RELEASE_LOCK(?)', [LOCK_NAME]).catch(() => undefined);
    conn.release();
  }
}

/** Write a single audit entry on its own. */
export async function writeAudit(pool: Pool, entry: AuditEntry): Promise<number> {
  return withAudit(pool, (_conn, audit) => audit(entry));
}

export interface ChainCheck {
  ok: boolean;
  checked: number;
  firstBadId: number | null;
}

/** Recompute every row hash and check the chain links. */
export async function verifyAuditChain(db: Queryable): Promise<ChainCheck> {
  const rows = await queryRows<{
    id: number;
    occurred_at: Date;
    actor_type: string;
    actor_user_id: number | null;
    actor_agent_id: number | null;
    business_id: number | null;
    action: string;
    entity_type: string;
    entity_id: number | null;
    before_data: unknown;
    after_data: unknown;
    request_id: string | null;
    approval_id: number | null;
    prev_row_sha256: string | null;
    row_sha256: string | null;
  }>(db, 'SELECT * FROM audit_logs ORDER BY id ASC');
  let prev: string | null = null;
  for (const r of rows) {
    const input: HashInput = {
      prev,
      occurredAt: new Date(r.occurred_at).toISOString(),
      actorType: r.actor_type,
      actorUserId: r.actor_user_id === null ? null : Number(r.actor_user_id),
      actorAgentId: r.actor_agent_id === null ? null : Number(r.actor_agent_id),
      businessId: r.business_id === null ? null : Number(r.business_id),
      action: r.action,
      entityType: r.entity_type,
      entityId: r.entity_id === null ? null : Number(r.entity_id),
      before: parseJsonColumn(r.before_data),
      after: parseJsonColumn(r.after_data),
      requestId: r.request_id,
    };
    if (r.approval_id !== null && r.approval_id !== undefined) input.approvalId = Number(r.approval_id);
    const expected = computeRowHash(input);
    if (r.prev_row_sha256 !== prev || r.row_sha256 !== expected) {
      return { ok: false, checked: rows.length, firstBadId: Number(r.id) };
    }
    prev = r.row_sha256;
  }
  return { ok: true, checked: rows.length, firstBadId: null };
}

// ---------------------------------------------------------------------------
// Security events (denied permissions, login failures, lockouts ...)
// Also used as the counter store for login/MFA rate limits (no Redis needed).
// ---------------------------------------------------------------------------

export interface SecurityEvent {
  eventType: string;
  severity?: 'info' | 'low' | 'medium' | 'high' | 'critical';
  description: string;
  userId?: number | null;
  businessId?: number | null;
  ip?: string | null;
  details?: Record<string, unknown> | null;
}

export async function writeSecurityEvent(db: Queryable, ev: SecurityEvent): Promise<void> {
  await execute(
    db,
    `INSERT INTO security_events (event_type, severity, business_id, user_id, ip_address, description, details)
     VALUES (?, ?, ?, ?, INET6_ATON(?), ?, ?)`,
    [
      ev.eventType,
      ev.severity ?? 'info',
      ev.businessId ?? null,
      ev.userId ?? null,
      normaliseIp(ev.ip),
      ev.description.slice(0, 1000),
      ev.details ? JSON.stringify(redact(ev.details)) : null,
    ],
  );
}
