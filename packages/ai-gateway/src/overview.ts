// Everything the "AI Gateway" screen shows, in one read. Never includes a key value:
// for each provider only WHETHER its setting exists in the server environment.

import type { Queryable } from '@aibos/database';
import { queryRows } from '@aibos/database';
import type { AiBudgetView, AiModelView, AiOverview, AiProviderState, AiProviderView, AiRouteView, AiUsageView } from '@aibos/shared';
import { istWindow, loadBudgets, usageInWindow } from './budget.js';
import type { AIProviderAdapter, EnvSource } from './providers/adapter.js';
import { liveCallsAllowed } from './providers/openai-compatible.js';
import { PROVIDER_SETTINGS } from './providers/index.js';
import { BLOCK_REASON_TEXT, PAID_SPEND_CAP_INR, USD_TO_INR_ESTIMATE, isPaidModel, loadModels, loadProviders, modelBlockReason } from './registry.js';
import { chooseRoute } from './routing.js';
import { DATA_CLASSES, TASK_PROFILES, TASK_TYPES } from './tasks.js';

function iso(v: unknown): string | null {
  return v ? new Date(v as string).toISOString() : null;
}

function providerState(
  p: { code: string; enabled: boolean },
  adapter: AIProviderAdapter | undefined,
  env: EnvSource,
): { state: AiProviderState; help: string; keyPresent: boolean; offline: boolean } {
  const offline = adapter?.offline ?? false;
  // Only WHETHER the setting exists. Its value is never read into the response.
  const setting = PROVIDER_SETTINGS[p.code];
  const keyPresent = setting ? !!env[setting]?.trim() : false;
  if (offline) {
    return p.enabled
      ? { state: 'READY (OFFLINE)', help: 'Built-in test model. No network, no AI, ₹0.', keyPresent, offline }
      : { state: 'DISABLED', help: 'Switched off by the founder.', keyPresent, offline };
  }
  if (!keyPresent) {
    return {
      state: 'NOT CONNECTED',
      help: p.enabled
        ? 'Enabled, but there is no key/address in the server settings, so it cannot run.'
        : 'Disabled, and no key/address in the server settings. Nothing can be sent.',
      keyPresent,
      offline,
    };
  }
  if (!p.enabled) return { state: 'DISABLED', help: 'A setting exists, but the founder has not enabled it.', keyPresent, offline };
  if (!liveCallsAllowed(env)) return { state: 'LIVE CALLS OFF', help: 'Enabled with a key, but AI_LIVE_CALLS is not on.', keyPresent, offline };
  return { state: 'READY', help: 'All three locks are open: it can be called.', keyPresent, offline };
}

export async function getOverview(db: Queryable, adapters: Record<string, AIProviderAdapter>, env: EnvSource): Promise<AiOverview> {
  const [providers, models, budgets] = await Promise.all([loadProviders(db), loadModels(db), loadBudgets(db)]);

  const providerViews: AiProviderView[] = providers.map((p) => {
    const s = providerState(p, adapters[p.code], env);
    return {
      code: p.code,
      name: p.name,
      type: p.type,
      enabled: p.enabled,
      offline: s.offline,
      keyPresent: s.keyPresent,
      settingName: PROVIDER_SETTINGS[p.code] ?? null,
      state: s.state,
      stateHelp: s.help,
      dataPolicyUrl: p.dataPolicyUrl,
      notes: p.notes,
      modelCount: models.filter((m) => m.providerCode === p.code).length,
    };
  });

  const modelViews: AiModelView[] = models.map((m) => {
    const reason = modelBlockReason(m, { adapters, env });
    return {
      id: m.id,
      provider: m.providerCode,
      providerName: m.providerName,
      modelId: m.modelIdentifier,
      name: m.displayName,
      status: m.status,
      free: m.isFreeTier,
      local: m.isLocal,
      paid: isPaidModel(m),
      capabilities: m.capabilities,
      inputPriceUsd: m.inputPrice,
      outputPriceUsd: m.outputPrice,
      priceLabel: m.pricingVerifiedOn ? 'VERIFIED' : 'UNVERIFIED',
      verifiedOn: m.pricingVerifiedOn,
      priceSource: m.pricingSourceUrl,
      priceNote: m.pricingNote,
      blockedReason: reason ? BLOCK_REASON_TEXT[reason] : null,
    };
  });

  const routing: AiRouteView[] = TASK_TYPES.map((t) => {
    const r = chooseRoute(models, { taskType: t, dataClass: 'synthetic', adapters, env });
    const pick = (m: (typeof r.candidates)[number]) => ({ provider: m.providerCode, model: m.modelIdentifier, name: m.displayName });
    const p = TASK_PROFILES[t];
    return {
      taskType: t,
      label: p.label,
      description: p.description,
      capabilities: p.capabilities,
      humanReview: p.humanReview || p.sensitive,
      sensitive: p.sensitive,
      primary: r.candidates[0] ? pick(r.candidates[0]) : null,
      fallbacks: r.candidates.slice(1).map(pick),
    };
  });

  const budgetViews: AiBudgetView[] = [];
  for (const b of budgets) {
    const used = b.period === 'per_task' ? { tokens: 0, costInr: '0.000000' } : await usageInWindow(db, b, istWindow(b.period));
    budgetViews.push({
      id: b.id,
      scope: b.scopeType,
      businessCode: b.businessCode,
      agentId: b.agentId,
      period: b.period,
      maxCostInr: b.maxCost,
      maxTokens: b.maxTokens,
      warningPct: b.warningPct,
      hardStop: b.hardStop,
      active: b.isActive,
      usedTokens: used.tokens,
      usedCostInr: used.costInr,
    });
  }

  const usageRows = await queryRows<Record<string, unknown>>(
    db,
    `SELECT u.request_uid, u.requested_at, u.task_type, p.code AS provider, m.model_identifier, u.status, u.error_code,
            u.data_class, u.input_tokens, u.output_tokens, COALESCE(c.amount, 0) AS cost, u.was_fallback, u.attempt_no,
            u.requires_human_review, u.prompt_sha256, u.prompt_chars, b.business_code, a.approval_uid
       FROM ai_usage_records u
       JOIN businesses b ON b.id = u.business_id
       LEFT JOIN ai_models m ON m.id = u.ai_model_id
       LEFT JOIN ai_providers p ON p.id = m.ai_provider_id
       LEFT JOIN ai_cost_records c ON c.ai_usage_record_id = u.id AND c.data_classification = 'estimate'
       LEFT JOIN approvals a ON a.id = u.approval_id
      ORDER BY u.id DESC LIMIT 50`,
  );
  const usage: AiUsageView[] = usageRows.map((r) => ({
    requestUid: String(r.request_uid),
    at: iso(r.requested_at)!,
    taskType: (r.task_type as string | null) ?? null,
    provider: (r.provider as string | null) ?? null,
    model: (r.model_identifier as string | null) ?? null,
    status: String(r.status),
    errorCode: (r.error_code as string | null) ?? null,
    dataClass: String(r.data_class),
    inputTokens: Number(r.input_tokens),
    outputTokens: Number(r.output_tokens),
    costInr: Number(r.cost).toFixed(2),
    wasFallback: Number(r.was_fallback) === 1,
    attempt: Number(r.attempt_no),
    humanReview: Number(r.requires_human_review) === 1,
    promptSha256: (r.prompt_sha256 as string | null) ?? null,
    promptChars: r.prompt_chars === null ? null : Number(r.prompt_chars),
    businessCode: String(r.business_code),
    approvalUid: (r.approval_uid as string | null) ?? null,
  }));

  const day = istWindow('daily');
  const [t] = await queryRows<{ calls: number; tokens: number | null; blocked: number | null; cost: string | number | null }>(
    db,
    `SELECT COUNT(*) AS calls,
            SUM(CASE WHEN u.status = 'success' THEN u.total_tokens ELSE 0 END) AS tokens,
            SUM(u.status IN ('blocked_by_limit','blocked_by_policy')) AS blocked,
            SUM(COALESCE(c.amount, 0)) AS cost
       FROM ai_usage_records u
       LEFT JOIN ai_cost_records c ON c.ai_usage_record_id = u.id AND c.data_classification = 'estimate'
      WHERE u.requested_at >= ? AND u.requested_at < ?`,
    [day.start, day.end],
  );

  const [ks] = await queryRows<{ is_engaged: number; reason: string | null; engaged_at: Date | null; name: string | null }>(
    db,
    `SELECT k.is_engaged, k.reason, k.engaged_at, u.display_name AS name
       FROM kill_switches k LEFT JOIN users u ON u.id = k.engaged_by_user_id
      WHERE k.scope_type = 'all_agents' ORDER BY k.id LIMIT 1`,
  );
  const engaged = Number(ks?.is_engaged ?? 0) === 1;

  return {
    generatedAt: new Date().toISOString(),
    liveCallsAllowed: liveCallsAllowed(env),
    paidSpendCapInr: PAID_SPEND_CAP_INR,
    usdToInrEstimate: USD_TO_INR_ESTIMATE,
    killSwitch: {
      engaged,
      reason: engaged ? (ks?.reason ?? null) : null,
      engagedAt: engaged ? iso(ks?.engaged_at) : null,
      engagedBy: engaged ? (ks?.name ?? null) : null,
    },
    providers: providerViews,
    models: modelViews,
    routing,
    budgets: budgetViews,
    usage,
    totals: {
      callsToday: Number(t?.calls ?? 0),
      tokensToday: Number(t?.tokens ?? 0),
      costTodayInr: Number(t?.cost ?? 0).toFixed(2),
      blockedToday: Number(t?.blocked ?? 0),
    },
    taskTypes: TASK_TYPES.map((c) => ({ code: c, label: TASK_PROFILES[c].label })),
    dataClasses: [...DATA_CLASSES],
  };
}
