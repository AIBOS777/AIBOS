// Helpers for the Phase 3 tests: synthetic approval requests inserted directly
// (in the real system they will come from agents and workflows in later phases).

import { newUlid } from '@aibos/api';
import type { TestEnv } from './testEnv';

export interface ApprovalInput {
  business: string;
  title?: string;
  requestedByType?: 'user' | 'agent' | 'system';
  requestedByUserId?: number | null;
  expiresInHours?: number | null;
  amount?: string | null;
  label?: 'actual' | 'sample';
}

export async function insertApproval(env: TestEnv, input: ApprovalInput): Promise<{ id: number; uid: string }> {
  const [roles] = await env.pool.query("SELECT id FROM roles WHERE code = 'founder'");
  const roleId = (roles as Array<{ id: number }>)[0]!.id;
  await env.pool.query(
    `INSERT IGNORE INTO approval_policies (code, name, action_type, required_approver_role_id, expires_after_hours)
     VALUES ('test_other', 'Synthetic test policy', 'other', ?, 72)`,
    [roleId],
  );
  const uid = newUlid();
  const expires =
    input.expiresInHours === null || input.expiresInHours === undefined
      ? null
      : new Date(Date.now() + input.expiresInHours * 3600_000);
  const [res] = await env.pool.query(
    `INSERT INTO approvals (approval_uid, approval_policy_id, business_id, action_type, subject_entity_type, title, request_summary,
                            amount, currency_code, requested_by_type, requested_by_user_id, status, data_label, expires_at)
     SELECT ?, p.id, b.id, 'other', 'test', ?, 'Synthetic approval request for tests', ?, ?, ?, ?, 'pending', ?, ?
       FROM approval_policies p, businesses b WHERE p.code = 'test_other' AND b.business_code = ?`,
    [
      uid,
      input.title ?? 'Synthetic request',
      input.amount ?? null,
      input.amount ? 'INR' : null,
      input.requestedByType ?? 'system',
      input.requestedByUserId ?? null,
      input.label ?? 'actual',
      expires,
      input.business,
    ],
  );
  return { id: (res as { insertId: number }).insertId, uid };
}

export async function rows<T>(env: TestEnv, sql: string, params: unknown[] = []): Promise<T[]> {
  const [r] = await env.pool.query(sql, params);
  return r as T[];
}
