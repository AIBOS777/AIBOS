// Founder controls for the gateway. Every change is audited (before/after, reason).
// Each function re-checks the actor: founder flag AND a session that passed MFA. The API checks the
// ai.manage permission first; this is the second lock, so a mistake in a route cannot skip it.

import type { Pool } from '@aibos/database';
import { execute, queryRows } from '@aibos/database';
import { withAudit, writeAudit } from '@aibos/audit';
import { loadBudgets, type BudgetPeriod } from './budget.js';
import { isPaidModel, loadModels } from './registry.js';

export interface FounderActor {
  userId: number;
  isFounder: boolean;
  /** The session passed the authenticator (TOTP) step. */
  mfaVerified: boolean;
  requestId?: string | null;
  ip?: string | null;
}

export type AdminResult<T = Record<string, unknown>> =
  | ({ ok: true } & T)
  | { ok: false; error: 'founder_mfa_required' | 'not_found' | 'paid_model_blocked' | 'paid_spend_blocked' | 'invalid' | 'no_change'; message?: string };

function founderCheck(actor: FounderActor): AdminResult | null {
  if (!actor.isFounder || !actor.mfaVerified) return { ok: false, error: 'founder_mfa_required' };
  return null;
}

async function auditRefusal(pool: Pool, actor: FounderActor, action: string, entityType: string, entityId: number | null, after: Record<string, unknown>) {
  await writeAudit(pool, {
    actorType: 'user',
    actorUserId: actor.userId,
    action,
    entityType,
    entityId,
    after,
    requestId: actor.requestId ?? null,
    ip: actor.ip ?? null,
  });
}

/** Switch a provider on or off. Switching on does NOT make it run: it still needs its key and AI_LIVE_CALLS=on. */
export async function setProviderEnabled(
  pool: Pool,
  actor: FounderActor,
  args: { providerCode: string; enabled: boolean; reason: string },
): Promise<AdminResult<{ enabled: boolean }>> {
  const denied = founderCheck(actor);
  if (denied) {
    await auditRefusal(pool, actor, 'ai.provider_change_refused', 'ai_provider', null, { provider: args.providerCode, why: 'founder_mfa_required' });
    return denied as AdminResult<{ enabled: boolean }>;
  }
  return withAudit(pool, async (conn, audit) => {
    const [p] = await queryRows<{ id: number; is_enabled: number; is_paid: number; billing_activated: number }>(
      conn,
      'SELECT id, is_enabled, is_paid, billing_activated FROM ai_providers WHERE code = ? AND deleted_at IS NULL FOR UPDATE',
      [args.providerCode],
    );
    if (!p) return { ok: false, error: 'not_found' } as const;
    if (args.enabled && (Number(p.is_paid) === 1 || Number(p.billing_activated) === 1)) {
      await audit({
        actorType: 'user',
        actorUserId: actor.userId,
        action: 'ai.paid_model_blocked',
        entityType: 'ai_provider',
        entityId: Number(p.id),
        after: { provider: args.providerCode, why: 'paid provider cannot be enabled in Phase 4' },
        requestId: actor.requestId ?? null,
        ip: actor.ip ?? null,
      });
      return { ok: false, error: 'paid_model_blocked' } as const;
    }
    const before = Number(p.is_enabled) === 1;
    if (before === args.enabled) return { ok: false, error: 'no_change' } as const;
    await execute(conn, 'UPDATE ai_providers SET is_enabled = ? WHERE id = ?', [args.enabled ? 1 : 0, p.id]);
    await audit({
      actorType: 'user',
      actorUserId: actor.userId,
      action: args.enabled ? 'ai.provider_enabled' : 'ai.provider_disabled',
      entityType: 'ai_provider',
      entityId: Number(p.id),
      before: { provider: args.providerCode, enabled: before },
      after: { provider: args.providerCode, enabled: args.enabled, reason: args.reason },
      requestId: actor.requestId ?? null,
      ip: actor.ip ?? null,
    });
    return { ok: true, enabled: args.enabled } as const;
  });
}

/** "Stop all AI" (engaged = true) or resume. While engaged, every gateway call is refused. */
export async function setAllAiStopped(
  pool: Pool,
  actor: FounderActor,
  args: { engaged: boolean; reason: string },
): Promise<AdminResult<{ engaged: boolean }>> {
  const denied = founderCheck(actor);
  if (denied) {
    await auditRefusal(pool, actor, 'ai.kill_switch_refused', 'kill_switch', null, { why: 'founder_mfa_required' });
    return denied as AdminResult<{ engaged: boolean }>;
  }
  return withAudit(pool, async (conn, audit) => {
    let [row] = await queryRows<{ id: number; is_engaged: number }>(
      conn,
      "SELECT id, is_engaged FROM kill_switches WHERE scope_type = 'all_agents' ORDER BY id LIMIT 1 FOR UPDATE",
    );
    if (!row) {
      const res = await execute(conn, "INSERT INTO kill_switches (scope_type, is_engaged) VALUES ('all_agents', 0)");
      row = { id: res.insertId, is_engaged: 0 };
    }
    const before = Number(row.is_engaged) === 1;
    if (before === args.engaged) return { ok: false, error: 'no_change' } as const;
    if (args.engaged) {
      await execute(
        conn,
        'UPDATE kill_switches SET is_engaged = 1, reason = ?, engaged_by_user_id = ?, engaged_at = UTC_TIMESTAMP(), released_by_user_id = NULL, released_at = NULL WHERE id = ?',
        [args.reason, actor.userId, row.id],
      );
    } else {
      await execute(
        conn,
        'UPDATE kill_switches SET is_engaged = 0, released_by_user_id = ?, released_at = UTC_TIMESTAMP() WHERE id = ?',
        [actor.userId, row.id],
      );
    }
    await audit({
      actorType: 'user',
      actorUserId: actor.userId,
      action: args.engaged ? 'ai.kill_switch_engaged' : 'ai.kill_switch_released',
      entityType: 'kill_switch',
      entityId: Number(row.id),
      before: { allAiStopped: before },
      after: { allAiStopped: args.engaged, reason: args.reason },
      requestId: actor.requestId ?? null,
      ip: actor.ip ?? null,
    });
    return { ok: true, engaged: args.engaged } as const;
  });
}

function isZeroMoney(v: string): boolean {
  return /^0+(\.0+)?$/.test(v.trim());
}

/** Change a budget limit. In Phase 4 the money limit can only be Rs 0; token limits and on/off can change. */
export async function updateBudget(
  pool: Pool,
  actor: FounderActor,
  args: { id: number; maxTokens?: number | null; maxCostInr?: string; isActive?: boolean; reason: string },
): Promise<AdminResult> {
  const denied = founderCheck(actor);
  if (denied) {
    await auditRefusal(pool, actor, 'ai.budget_change_refused', 'ai_budget_limit', args.id, { why: 'founder_mfa_required' });
    return denied;
  }
  if (args.maxCostInr !== undefined && !isZeroMoney(args.maxCostInr)) {
    await auditRefusal(pool, actor, 'ai.budget_change_refused', 'ai_budget_limit', args.id, {
      why: 'paid spend cap is Rs 0 in Phase 4',
      askedMaxCostInr: args.maxCostInr,
    });
    return { ok: false, error: 'paid_spend_blocked', message: 'The paid spending cap is ₹0 in Phase 4. Only token limits can change.' };
  }
  return withAudit(pool, async (conn, audit) => {
    const current = (await loadBudgets(conn)).find((b) => b.id === args.id);
    if (!current) return { ok: false, error: 'not_found' } as const;
    const next = {
      maxTokens: args.maxTokens === undefined ? current.maxTokens : args.maxTokens,
      isActive: args.isActive === undefined ? current.isActive : args.isActive,
    };
    if (next.maxTokens === null && current.maxCost === null) return { ok: false, error: 'invalid', message: 'A limit needs a token or money value.' } as const;
    if (next.maxTokens === current.maxTokens && next.isActive === current.isActive) return { ok: false, error: 'no_change' } as const;
    await execute(
      conn,
      'UPDATE ai_budget_limits SET max_tokens = ?, max_cost = 0, is_active = ?, updated_by_user_id = ? WHERE id = ?',
      [next.maxTokens, next.isActive ? 1 : 0, actor.userId, args.id],
    );
    await audit({
      actorType: 'user',
      actorUserId: actor.userId,
      businessId: current.businessId,
      action: 'ai.budget_changed',
      entityType: 'ai_budget_limit',
      entityId: args.id,
      before: { scope: current.scopeType, period: current.period, maxTokens: current.maxTokens, maxCostInr: current.maxCost, active: current.isActive },
      after: { scope: current.scopeType, period: current.period, maxTokens: next.maxTokens, maxCostInr: '0.000000', active: next.isActive, reason: args.reason },
      requestId: actor.requestId ?? null,
      ip: actor.ip ?? null,
    });
    return { ok: true } as const;
  });
}

/** Add a business- or agent-level limit. Money limit is always Rs 0 in Phase 4. */
export async function createBudget(
  pool: Pool,
  actor: FounderActor,
  args: { scope: 'business' | 'agent'; businessId: number | null; agentId: number | null; period: BudgetPeriod; maxTokens: number; reason: string },
): Promise<AdminResult<{ id: number }>> {
  const denied = founderCheck(actor);
  if (denied) {
    await auditRefusal(pool, actor, 'ai.budget_change_refused', 'ai_budget_limit', null, { why: 'founder_mfa_required' });
    return denied as AdminResult<{ id: number }>;
  }
  if (args.scope === 'business' && args.businessId === null) return { ok: false, error: 'invalid' };
  if (args.scope === 'agent' && args.agentId === null) return { ok: false, error: 'invalid' };
  return withAudit(pool, async (conn, audit) => {
    if (args.agentId !== null) {
      const a = await queryRows(conn, 'SELECT id FROM agents WHERE id = ? AND deleted_at IS NULL', [args.agentId]);
      if (a.length === 0) return { ok: false, error: 'not_found' } as const;
    }
    const res = await execute(
      conn,
      `INSERT INTO ai_budget_limits (scope_type, business_id, agent_id, period, max_cost, max_tokens, currency_code, hard_stop, is_active, updated_by_user_id)
       VALUES (?, ?, ?, ?, 0, ?, 'INR', 1, 1, ?)`,
      [args.scope, args.scope === 'business' ? args.businessId : args.businessId, args.scope === 'agent' ? args.agentId : null, args.period, args.maxTokens, actor.userId],
    );
    await audit({
      actorType: 'user',
      actorUserId: actor.userId,
      businessId: args.businessId,
      action: 'ai.budget_created',
      entityType: 'ai_budget_limit',
      entityId: res.insertId,
      after: { scope: args.scope, agentId: args.agentId, period: args.period, maxTokens: args.maxTokens, maxCostInr: '0.000000', reason: args.reason },
      requestId: actor.requestId ?? null,
      ip: actor.ip ?? null,
    });
    return { ok: true, id: res.insertId } as const;
  });
}

/** Change a model's status. A paid model can never be switched on in Phase 4 (also enforced by a DB CHECK). */
export async function setModelStatus(
  pool: Pool,
  actor: FounderActor,
  args: { modelId: number; status: 'candidate' | 'approved' | 'disabled'; reason: string },
): Promise<AdminResult> {
  const denied = founderCheck(actor);
  if (denied) {
    await auditRefusal(pool, actor, 'ai.model_change_refused', 'ai_model', args.modelId, { why: 'founder_mfa_required' });
    return denied;
  }
  const model = (await loadModels(pool)).find((m) => m.id === args.modelId);
  if (!model) return { ok: false, error: 'not_found' };
  if (args.status !== 'disabled' && isPaidModel(model)) {
    await auditRefusal(pool, actor, 'ai.paid_model_blocked', 'ai_model', model.id, {
      model: model.modelIdentifier,
      askedStatus: args.status,
      why: 'paid models are blocked in Phase 4 (free only)',
    });
    return { ok: false, error: 'paid_model_blocked', message: 'Paid models cannot be switched on in Phase 4.' };
  }
  if (model.status === args.status) return { ok: false, error: 'no_change' };
  return withAudit(pool, async (conn, audit) => {
    await execute(
      conn,
      `UPDATE ai_models SET status = ?, approved_by_user_id = ?, approved_at = ${args.status === 'approved' ? 'UTC_TIMESTAMP()' : 'NULL'} WHERE id = ?`,
      [args.status, args.status === 'approved' ? actor.userId : null, model.id],
    );
    await audit({
      actorType: 'user',
      actorUserId: actor.userId,
      action: 'ai.model_status_changed',
      entityType: 'ai_model',
      entityId: model.id,
      before: { model: model.modelIdentifier, status: model.status },
      after: { model: model.modelIdentifier, status: args.status, reason: args.reason },
      requestId: actor.requestId ?? null,
      ip: actor.ip ?? null,
    });
    return { ok: true } as const;
  });
}
