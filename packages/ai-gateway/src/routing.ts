// Routing: task type -> the capabilities it needs -> the cheapest model that is allowed and has
// ALL of them. Fallbacks come from the same filtered list, so a fallback always has the same
// required capabilities. Sensitive tasks always get the human-review flag, whatever the model.

import type { AIProviderAdapter, EnvSource } from './providers/adapter.js';
import { USD_TO_INR_ESTIMATE, isPaidModel, modelBlockReason, type BlockReason, type RegistryModel } from './registry.js';
import { TASK_PROFILES, requiresHumanReview, type DataClass, type TaskType } from './tasks.js';

/**
 * Price per 1M tokens AI-BOS would actually pay for this model (USD, input + output).
 * Free-tier and local models cost 0: AI-BOS only ever uses the free tier.
 */
export function effectivePricePerMillion(m: RegistryModel): number {
  if (!isPaidModel(m)) return 0;
  const i = m.inputPrice === null ? Number.POSITIVE_INFINITY : Number(m.inputPrice);
  const o = m.outputPrice === null ? Number.POSITIVE_INFINITY : Number(m.outputPrice);
  return i + o;
}

/** INR ESTIMATE for one call, as a DECIMAL string with 6 places. Free/local = "0.000000". */
export function estimateCostInr(m: RegistryModel, inputTokens: number, outputTokens: number): string {
  if (!isPaidModel(m)) return '0.000000';
  if (m.inputPrice === null || m.outputPrice === null) return 'unknown';
  // Paid models never reach this line in Phase 4 (blocked earlier); kept for after Gate G4.
  const usd = (inputTokens * Number(m.inputPrice) + outputTokens * Number(m.outputPrice)) / 1_000_000;
  return (usd * Number(USD_TO_INR_ESTIMATE)).toFixed(6);
}

export interface RouteDecision {
  taskType: TaskType;
  requiresHumanReview: boolean;
  /** Allowed models, cheapest first. [0] is the primary, the rest are fallbacks. */
  candidates: RegistryModel[];
  skipped: Array<{ model: RegistryModel; reason: BlockReason }>;
}

export function chooseRoute(
  models: RegistryModel[],
  args: {
    taskType: TaskType;
    dataClass: DataClass;
    adapters: Record<string, AIProviderAdapter>;
    env: EnvSource;
    /** Only consider this provider (e.g. the "Try the test model" box). */
    provider?: string;
  },
): RouteDecision {
  const required = TASK_PROFILES[args.taskType].capabilities;
  const candidates: RegistryModel[] = [];
  const skipped: RouteDecision['skipped'] = [];
  for (const m of models) {
    if (args.provider && m.providerCode !== args.provider) continue;
    const reason = modelBlockReason(m, { adapters: args.adapters, env: args.env, dataClass: args.dataClass, required });
    if (reason) skipped.push({ model: m, reason });
    else candidates.push(m);
  }
  candidates.sort(
    (a, b) => effectivePricePerMillion(a) - effectivePricePerMillion(b) || a.routeRank - b.routeRank || a.id - b.id,
  );
  return { taskType: args.taskType, requiresHumanReview: requiresHumanReview(args.taskType), candidates, skipped };
}
