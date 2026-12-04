// Budget limits (table ai_budget_limits): per task, per day, per month; global, per business, per agent.
// A call is checked BEFORE it runs. If it would go over any active hard-stop limit, it does not run:
// the gateway records it as blocked_by_limit and opens an approval request for the founder.
// Days and months are counted in India Standard Time.

import type { Queryable } from '@aibos/database';
import { queryRows } from '@aibos/database';

export type BudgetScope = 'global' | 'business' | 'agent';
export type BudgetPeriod = 'per_task' | 'daily' | 'monthly';

export interface BudgetLimit {
  id: number;
  scopeType: BudgetScope;
  businessId: number | null;
  businessCode: string | null;
  agentId: number | null;
  period: BudgetPeriod;
  maxCost: string | null;
  maxTokens: number | null;
  currency: string;
  warningPct: number;
  hardStop: boolean;
  isActive: boolean;
}

const IST_OFFSET_MS = 330 * 60 * 1000; // UTC+05:30, no daylight saving

/** UTC start/end of the IST day or month that contains `now`. */
export function istWindow(period: 'daily' | 'monthly', now: Date = new Date()): { start: Date; end: Date } {
  const ist = new Date(now.getTime() + IST_OFFSET_MS);
  const y = ist.getUTCFullYear();
  const mo = ist.getUTCMonth();
  if (period === 'daily') {
    const start = Date.UTC(y, mo, ist.getUTCDate()) - IST_OFFSET_MS;
    return { start: new Date(start), end: new Date(start + 86_400_000) };
  }
  return { start: new Date(Date.UTC(y, mo, 1) - IST_OFFSET_MS), end: new Date(Date.UTC(y, mo + 1, 1) - IST_OFFSET_MS) };
}

export async function loadBudgets(db: Queryable, opts: { activeOnly?: boolean } = {}): Promise<BudgetLimit[]> {
  const rows = await queryRows<Record<string, unknown>>(
    db,
    `SELECT l.*, b.business_code FROM ai_budget_limits l LEFT JOIN businesses b ON b.id = l.business_id
      ${opts.activeOnly ? 'WHERE l.is_active = 1' : ''}
      ORDER BY FIELD(l.scope_type,'global','business','agent'), FIELD(l.period,'per_task','daily','monthly'), l.id`,
  );
  return rows.map((r) => ({
    id: Number(r.id),
    scopeType: r.scope_type as BudgetScope,
    businessId: r.business_id === null ? null : Number(r.business_id),
    businessCode: (r.business_code as string | null) ?? null,
    agentId: r.agent_id === null ? null : Number(r.agent_id),
    period: r.period as BudgetPeriod,
    maxCost: r.max_cost === null ? null : String(r.max_cost),
    maxTokens: r.max_tokens === null ? null : Number(r.max_tokens),
    currency: String(r.currency_code),
    warningPct: Number(r.warning_threshold_pct),
    hardStop: Number(r.hard_stop) === 1,
    isActive: Number(r.is_active) === 1,
  }));
}

/** Tokens and ESTIMATED cost (INR) of successful gateway calls in a window and scope. */
export async function usageInWindow(
  db: Queryable,
  limit: Pick<BudgetLimit, 'scopeType' | 'businessId' | 'agentId'>,
  window: { start: Date; end: Date },
): Promise<{ tokens: number; costInr: string }> {
  let where = `u.status = 'success' AND u.requested_at >= ? AND u.requested_at < ?`;
  const params: unknown[] = [window.start, window.end];
  if (limit.scopeType === 'business') {
    where += ' AND u.business_id = ?';
    params.push(limit.businessId);
  } else if (limit.scopeType === 'agent') {
    where += ' AND u.agent_id = ?';
    params.push(limit.agentId);
    if (limit.businessId !== null) {
      where += ' AND u.business_id = ?';
      params.push(limit.businessId);
    }
  }
  const [row] = await queryRows<{ tokens: string | number | null; cost: string | number | null }>(
    db,
    `SELECT COALESCE(SUM(u.total_tokens), 0) AS tokens,
            COALESCE(SUM(c.amount), 0) AS cost
       FROM ai_usage_records u
       LEFT JOIN ai_cost_records c ON c.ai_usage_record_id = u.id AND c.data_classification = 'estimate'
      WHERE ${where}`,
    params,
  );
  return { tokens: Number(row?.tokens ?? 0), costInr: Number(row?.cost ?? 0).toFixed(6) };
}

export function limitApplies(limit: BudgetLimit, call: { businessId: number; agentId: number | null }): boolean {
  if (!limit.isActive) return false;
  if (limit.scopeType === 'global') return true;
  if (limit.scopeType === 'business') return limit.businessId === call.businessId;
  // agent
  if (call.agentId === null || limit.agentId !== call.agentId) return false;
  return limit.businessId === null || limit.businessId === call.businessId;
}

export interface BudgetBreach {
  limit: BudgetLimit;
  kind: 'tokens' | 'cost';
  used: string;
  thisCall: string;
  max: string;
}

/**
 * Would this call go over any active hard-stop limit? Returns the first breach, or null.
 * `estCostInr` is a DECIMAL string. Compared in millionths of a rupee (integers), never floats.
 */
export async function checkBudgets(
  db: Queryable,
  call: { businessId: number; agentId: number | null; estTokens: number; estCostInr: string; now?: Date },
): Promise<BudgetBreach | null> {
  const limits = (await loadBudgets(db, { activeOnly: true })).filter((l) => l.hardStop && limitApplies(l, call));
  const micro = (v: string) => BigInt(Math.round(Number(v) * 1_000_000));
  for (const l of limits) {
    const used =
      l.period === 'per_task' ? { tokens: 0, costInr: '0' } : await usageInWindow(db, l, istWindow(l.period, call.now));
    if (l.maxTokens !== null && used.tokens + call.estTokens > l.maxTokens) {
      return { limit: l, kind: 'tokens', used: String(used.tokens), thisCall: String(call.estTokens), max: String(l.maxTokens) };
    }
    if (l.maxCost !== null && micro(used.costInr) + micro(call.estCostInr) > micro(l.maxCost)) {
      return { limit: l, kind: 'cost', used: used.costInr, thisCall: call.estCostInr, max: l.maxCost };
    }
  }
  return null;
}

export function describeLimit(l: Pick<BudgetLimit, 'scopeType' | 'period' | 'businessCode' | 'agentId'>): string {
  const period = l.period === 'per_task' ? 'per-task' : l.period === 'daily' ? 'daily' : 'monthly';
  const scope =
    l.scopeType === 'global' ? 'global' : l.scopeType === 'business' ? `${l.businessCode ?? 'business'}` : `agent ${l.agentId ?? ''}`.trim();
  return `${scope} ${period} limit`;
}
