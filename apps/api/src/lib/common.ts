// Small helpers shared by the Phase 3 routes.

import { randomBytes } from 'node:crypto';
import type { Queryable } from '@aibos/database';
import { queryRows } from '@aibos/database';
import { writeSecurityEvent } from '@aibos/audit';

const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

/** A ULID: 26 characters, time-ordered, safe to show in links (used as Task ID / Approval ID). */
export function newUlid(now: number = Date.now()): string {
  let time = '';
  let t = now;
  for (let i = 0; i < 10; i++) {
    time = CROCKFORD[t % 32] + time;
    t = Math.floor(t / 32);
  }
  const bytes = randomBytes(16);
  let rand = '';
  for (let i = 0; i < 16; i++) rand += CROCKFORD[bytes[i]! % 32];
  return time + rand;
}

export const ULID_PATTERN = /^[0-9A-HJKMNP-TV-Z]{26}$/;

/** Start and end (UTC) of "today" in India Standard Time. */
export function istDayBoundsUtc(now: Date = new Date()): { start: Date; end: Date } {
  const offsetMs = 330 * 60 * 1000; // IST = UTC+05:30, no daylight saving
  const ist = new Date(now.getTime() + offsetMs);
  const startUtc = Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate()) - offsetMs;
  return { start: new Date(startUtc), end: new Date(startUtc + 24 * 60 * 60 * 1000) };
}

export function iso(v: Date | string | null | undefined): string | null {
  if (v === null || v === undefined) return null;
  return new Date(v).toISOString();
}

/** Log a security event when a record exists in a business the caller has no grant for. */
export async function logCrossBusinessDenial(
  db: Queryable,
  args: { userId: number; businessId: number; what: string; ip?: string },
): Promise<void> {
  await writeSecurityEvent(db, {
    eventType: 'cross_business_access_denied',
    severity: 'medium',
    userId: args.userId,
    businessId: args.businessId,
    ip: args.ip,
    description: `User ${args.userId} tried to access ${args.what} without a grant for its business`,
  });
}

/** Split rows of {label, n} into an ACTUAL / SAMPLE count. */
export function labelled(rows: Array<{ data_label: string; n: number | string }>): { actual: number; sample: number } {
  const out = { actual: 0, sample: 0 };
  for (const r of rows) {
    if (r.data_label === 'sample') out.sample += Number(r.n);
    else out.actual += Number(r.n);
  }
  return out;
}

export async function userHasBusinessAccess(db: Queryable, userId: number, businessId: number, levels: string[]): Promise<boolean> {
  const rows = await queryRows<{ ok: number }>(
    db,
    `SELECT 1 AS ok FROM user_business_access uba JOIN users u ON u.id = uba.user_id
      WHERE uba.user_id = ? AND uba.business_id = ? AND u.status = 'active' AND u.deleted_at IS NULL
        AND (uba.expires_at IS NULL OR uba.expires_at > UTC_TIMESTAMP()) AND uba.access_level IN (?)`,
    [userId, businessId, levels],
  );
  return rows.length > 0;
}
