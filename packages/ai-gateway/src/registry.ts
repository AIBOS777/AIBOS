// Model registry (database tables ai_providers, ai_models, ai_model_capabilities) and the rules
// that decide whether a model may be used at all.

import type { Queryable } from '@aibos/database';
import { queryRows } from '@aibos/database';
import type { AIProviderAdapter, EnvSource } from './providers/adapter.js';
import type { Capability, DataClass } from './tasks.js';

export interface RegistryModel {
  id: number;
  providerId: number;
  providerCode: string;
  providerName: string;
  providerType: string;
  providerEnabled: boolean;
  providerPaid: boolean;
  modelIdentifier: string;
  displayName: string;
  status: string;
  routeRank: number;
  isFreeTier: boolean;
  isLocal: boolean;
  inputPrice: string | null;
  outputPrice: string | null;
  priceCurrency: string;
  pricingVerifiedOn: string | null;
  pricingSourceUrl: string | null;
  pricingNote: string | null;
  capabilities: Capability[];
}

export interface RegistryProvider {
  id: number;
  code: string;
  name: string;
  type: string;
  enabled: boolean;
  paid: boolean;
  billingActivated: boolean;
  dataPolicyUrl: string | null;
  notes: string | null;
}

/** Phase 4 rule (founder, 2026-11-28): free only. A paid model can never be used or switched on. */
export const PAID_MODELS_BLOCKED = true;

/** Paid spend cap in Phase 4, INR. Budgets can never be raised above this. */
export const PAID_SPEND_CAP_INR = '0.00';

/**
 * Exchange rate used only to turn USD list prices into an INR ESTIMATE.
 * Source: docs/AI_PROVIDER_STRATEGY.md §6 (FBIL reference rate on 2026-11-23). Not live.
 */
export const USD_TO_INR_ESTIMATE = '92.80';

export function isPaidModel(m: Pick<RegistryModel, 'isFreeTier' | 'isLocal' | 'providerPaid'>): boolean {
  return m.providerPaid || (!m.isFreeTier && !m.isLocal);
}

/** Free cloud tiers may train on prompts: only synthetic data may go there. Local models take anything. */
export function dataClassAllowed(m: Pick<RegistryModel, 'providerType'>, dataClass: DataClass): boolean {
  return dataClass === 'synthetic' || m.providerType === 'local';
}

export async function loadProviders(db: Queryable): Promise<RegistryProvider[]> {
  const rows = await queryRows<{
    id: number;
    code: string;
    name: string;
    provider_type: string;
    is_enabled: number;
    is_paid: number;
    billing_activated: number;
    data_policy_url: string | null;
    notes: string | null;
  }>(db, 'SELECT * FROM ai_providers WHERE deleted_at IS NULL ORDER BY id');
  return rows.map((r) => ({
    id: Number(r.id),
    code: r.code,
    name: r.name,
    type: r.provider_type,
    enabled: Number(r.is_enabled) === 1,
    paid: Number(r.is_paid) === 1,
    billingActivated: Number(r.billing_activated) === 1,
    dataPolicyUrl: r.data_policy_url,
    notes: r.notes,
  }));
}

function dec(v: unknown): string | null {
  if (v === null || v === undefined) return null;
  return String(v);
}

function dateOnly(v: unknown): string | null {
  if (!v) return null;
  return new Date(v as string).toISOString().slice(0, 10);
}

export async function loadModels(db: Queryable): Promise<RegistryModel[]> {
  const rows = await queryRows<Record<string, unknown>>(
    db,
    `SELECT m.id, m.ai_provider_id, p.code AS provider_code, p.name AS provider_name, p.provider_type,
            p.is_enabled AS provider_enabled, (p.is_paid OR p.billing_activated) AS provider_paid,
            m.model_identifier, m.display_name, m.status, m.route_rank, m.is_free_tier, m.is_local,
            m.input_price_per_million, m.output_price_per_million, m.price_currency_code,
            m.pricing_verified_on, m.pricing_source_url, m.pricing_note,
            (SELECT GROUP_CONCAT(c.capability ORDER BY c.capability)
               FROM ai_model_capabilities c WHERE c.ai_model_id = m.id AND c.is_supported = 1) AS caps
       FROM ai_models m JOIN ai_providers p ON p.id = m.ai_provider_id
      WHERE m.deleted_at IS NULL AND p.deleted_at IS NULL
      ORDER BY p.id, m.route_rank, m.id`,
  );
  return rows.map((r) => ({
    id: Number(r.id),
    providerId: Number(r.ai_provider_id),
    providerCode: String(r.provider_code),
    providerName: String(r.provider_name),
    providerType: String(r.provider_type),
    providerEnabled: Number(r.provider_enabled) === 1,
    providerPaid: Number(r.provider_paid) === 1,
    modelIdentifier: String(r.model_identifier),
    displayName: String(r.display_name),
    status: String(r.status),
    routeRank: Number(r.route_rank),
    isFreeTier: Number(r.is_free_tier) === 1,
    isLocal: Number(r.is_local) === 1,
    inputPrice: dec(r.input_price_per_million),
    outputPrice: dec(r.output_price_per_million),
    priceCurrency: String(r.price_currency_code),
    pricingVerifiedOn: dateOnly(r.pricing_verified_on),
    pricingSourceUrl: (r.pricing_source_url as string | null) ?? null,
    pricingNote: (r.pricing_note as string | null) ?? null,
    capabilities: (r.caps ? String(r.caps).split(',') : []) as Capability[],
  }));
}

export type BlockReason =
  | 'paid_model_blocked'
  | 'model_disabled'
  | 'provider_disabled'
  | 'no_adapter'
  | 'no_api_key'
  | 'live_calls_off'
  | 'data_class_not_allowed'
  | 'missing_capability';

export const BLOCK_REASON_TEXT: Record<BlockReason, string> = {
  paid_model_blocked: 'Paid model: blocked in Phase 4 (free only)',
  model_disabled: 'Model switched off',
  provider_disabled: 'Provider disabled',
  no_adapter: 'No adapter for this provider',
  no_api_key: 'NOT CONNECTED: no key/address in the server settings',
  live_calls_off: 'Live AI calls are off (AI_LIVE_CALLS is not on)',
  data_class_not_allowed: 'Free cloud tier: synthetic data only',
  missing_capability: 'Missing a capability this task needs',
};

/**
 * Why a model may NOT be used right now (null = it may be used, capabilities aside).
 * Order matters: the paid block is checked first and cannot be overridden.
 */
export function modelBlockReason(
  m: RegistryModel,
  opts: { adapters: Record<string, AIProviderAdapter>; env: EnvSource; dataClass?: DataClass; required?: Capability[] },
): BlockReason | null {
  if (PAID_MODELS_BLOCKED && isPaidModel(m)) return 'paid_model_blocked';
  if (m.status === 'disabled' || m.status === 'deprecated') return 'model_disabled';
  if (!m.providerEnabled) return 'provider_disabled';
  const adapter = opts.adapters[m.providerCode];
  if (!adapter) return 'no_adapter';
  const r = adapter.readiness({ enabledByFounder: m.providerEnabled, env: opts.env });
  if (!r.ready) return r.reason === 'disabled_by_founder' ? 'provider_disabled' : r.reason;
  if (opts.dataClass && !dataClassAllowed(m, opts.dataClass)) return 'data_class_not_allowed';
  if (opts.required && !opts.required.every((c) => m.capabilities.includes(c))) return 'missing_capability';
  return null;
}
