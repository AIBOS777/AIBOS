// @aibos/permissions
// Who may do what, and on which business.
//
// Rules (SECURITY_ARCHITECTURE.md §4-§5, DECISION_LOG D-07):
//  1. Deny by default. A subject can do something only if it holds that exact permission code.
//  2. Some permissions are HUMAN-ONLY (e.g. approval.decide). Agents and system identities are
//     always refused these, even if a permission row was granted to them by mistake.
//  3. Business isolation: a user sees a business only if user_business_access lists it
//     (and the grant has not expired). This applies to the founder too; create-founder
//     grants the founder access to every business explicitly.

import type { Queryable } from '@aibos/database';
import { queryRows } from '@aibos/database';

export const PERMISSIONS = {
  BUSINESS_READ: 'business.read',
  BUSINESS_UPDATE_STATUS: 'business.update_status',
  AUDIT_READ: 'audit.read',
  APPROVAL_DECIDE: 'approval.decide',
  PERMISSION_CHANGE: 'permission.change',
  // Phase 3 (migration 004)
  TASK_READ: 'task.read',
  TASK_MANAGE: 'task.manage',
  APPROVAL_READ: 'approval.read',
  // Phase 4 (migration 005)
  AI_READ: 'ai.read',
  AI_MANAGE: 'ai.manage',
} as const;

export type PermissionCode = (typeof PERMISSIONS)[keyof typeof PERMISSIONS] | (string & {});

/** Permissions only a human (logged-in user) can ever use. */
export const HUMAN_ONLY_PERMISSIONS: ReadonlySet<string> = new Set([
  PERMISSIONS.APPROVAL_DECIDE,
  PERMISSIONS.PERMISSION_CHANGE,
]);

export type Subject =
  | { kind: 'user'; userId: number; isFounder: boolean; permissions: ReadonlySet<string> }
  | { kind: 'agent'; agentId: number; permissions: ReadonlySet<string> }
  | { kind: 'system'; name: string; permissions: ReadonlySet<string> }
  | { kind: 'anonymous' };

export type Decision = { allowed: true } | { allowed: false; reason: string };

/** The core check. Anything not explicitly allowed is denied. */
export function checkPermission(subject: Subject | null | undefined, permission: string): Decision {
  if (!subject || subject.kind === 'anonymous') return { allowed: false, reason: 'not_authenticated' };
  if (!permission) return { allowed: false, reason: 'no_permission_specified' };
  if (HUMAN_ONLY_PERMISSIONS.has(permission) && subject.kind !== 'user') {
    return { allowed: false, reason: 'human_only_permission' };
  }
  if (!subject.permissions.has(permission)) return { allowed: false, reason: 'permission_not_granted' };
  return { allowed: true };
}

export function can(subject: Subject | null | undefined, permission: string): boolean {
  return checkPermission(subject, permission).allowed;
}

export class ApprovalNotAllowedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ApprovalNotAllowedError';
  }
}

/**
 * Call this before recording ANY approve/reject decision.
 * Agents and system identities can never approve (D-07c). A human also needs approval.decide,
 * and can never approve a request they raised themselves.
 * Phase 2 has no approval feature yet; this is the enforcement point Phase 3+ must use.
 */
export function assertCanDecideApproval(
  subject: Subject,
  request?: { requestedByType: 'user' | 'agent' | 'system'; requestedById: number | null },
): void {
  if (subject.kind !== 'user') {
    throw new ApprovalNotAllowedError(`${subject.kind} identities can never approve or reject`);
  }
  if (!subject.permissions.has(PERMISSIONS.APPROVAL_DECIDE)) {
    throw new ApprovalNotAllowedError('approval.decide permission not granted');
  }
  if (request && request.requestedByType === 'user' && request.requestedById === subject.userId) {
    throw new ApprovalNotAllowedError('nobody can approve their own request');
  }
}

/** Load a user's permission codes from their roles. Disabled/locked/deleted users get none. */
export async function loadUserPermissions(db: Queryable, userId: number): Promise<Set<string>> {
  const rows = await queryRows<{ code: string }>(
    db,
    `SELECT DISTINCT p.code
       FROM users u
       JOIN user_roles ur ON ur.user_id = u.id
       JOIN role_permissions rp ON rp.role_id = ur.role_id
       JOIN permissions p ON p.id = rp.permission_id
      WHERE u.id = ? AND u.status = 'active' AND u.deleted_at IS NULL`,
    [userId],
  );
  return new Set(rows.map((r) => r.code));
}

// ---------------------------------------------------------------------------
// Business isolation
// ---------------------------------------------------------------------------

export type AccessLevel = 'aggregate' | 'read' | 'write' | 'admin';
const LEVEL_RANK: Record<AccessLevel, number> = { aggregate: 0, read: 1, write: 2, admin: 3 };

/** SQL fragment: a business is visible to user ? (append to a WHERE on alias b). */
export const BUSINESS_ACCESS_SQL = `EXISTS (
  SELECT 1 FROM user_business_access uba
   WHERE uba.business_id = b.id AND uba.user_id = ?
     AND (uba.expires_at IS NULL OR uba.expires_at > UTC_TIMESTAMP())
     AND uba.access_level IN (?))`;

/** Access levels that satisfy a minimum level, e.g. 'read' -> ['read','write','admin']. */
export function levelsAtLeast(min: AccessLevel): AccessLevel[] {
  return (Object.keys(LEVEL_RANK) as AccessLevel[]).filter((l) => LEVEL_RANK[l] >= LEVEL_RANK[min]);
}

export async function canAccessBusiness(
  db: Queryable,
  userId: number,
  businessId: number,
  minLevel: AccessLevel = 'read',
): Promise<boolean> {
  const rows = await queryRows<{ ok: number }>(
    db,
    `SELECT 1 AS ok FROM user_business_access
      WHERE user_id = ? AND business_id = ?
        AND (expires_at IS NULL OR expires_at > UTC_TIMESTAMP())
        AND access_level IN (?)`,
    [userId, businessId, levelsAtLeast(minLevel)],
  );
  return rows.length > 0;
}
