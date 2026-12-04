// The AI Gateway: the ONLY way AI-BOS runs an AI task.
//
// Order of checks for every call (each one stops the call before any provider is asked):
//   1. Input checks (task type, size, data class).
//   2. "Stop all AI" kill switch.
//   3. Routing: cheapest allowed model that has every capability the task needs
//      (paid models never qualify; disabled / not-connected providers never qualify;
//       non-synthetic data only goes to local providers).
//   4. Budget limits (per task / day / month; global / business / agent). Over a limit ->
//      not run, recorded as blocked_by_limit, and an approval request is opened (record-only).
//   5. Run the primary model; on an error or an answer that fails the schema, try the next
//      allowed model (same capabilities). Every attempt is logged.
//
// Every call (run, failed or blocked) writes an ai_usage_records row and an audit_logs row.
// Successful calls also write an ai_cost_records row (INR, ESTIMATE). The prompt and the answer
// are stored ONLY as a SHA-256 hash and a length, with the data class.

import { createHash, randomBytes } from 'node:crypto';
import { z } from 'zod';
import type { Pool, PoolConnection } from '@aibos/database';
import { execute, queryRows } from '@aibos/database';
import { withAudit, type AuditWriter } from '@aibos/audit';
import type { AiRunResult } from '@aibos/shared';
import { checkBudgets, describeLimit, type BudgetBreach } from './budget.js';
import { buildMessages } from './prompt.js';
import { ProviderCallError, ProviderRefusedError, type AIProviderAdapter, type EnvSource } from './providers/adapter.js';
import { estimateTokens } from './providers/test-model.js';
import { loadModels, type RegistryModel } from './registry.js';
import { chooseRoute, estimateCostInr } from './routing.js';
import { DATA_CLASSES, TASK_PROFILES, TASK_TYPES, validateOutput, type DataClass, type TaskType } from './tasks.js';

export const MAX_INPUT_CHARS = 8000;

export interface GatewayDeps {
  pool: Pool;
  adapters: Record<string, AIProviderAdapter>;
  env: EnvSource;
}

export const RunRequestSchema = z.object({
  taskType: z.enum(TASK_TYPES),
  input: z.string().max(MAX_INPUT_CHARS),
  dataClass: z.enum(DATA_CLASSES).default('synthetic'),
  provider: z.string().regex(/^[a-z0-9_-]{1,32}$/).optional(),
});

export interface RunRequest {
  taskType: TaskType;
  input: string;
  dataClass: DataClass;
  businessId: number;
  agentId?: number | null;
  /** The person who asked (null for system jobs). */
  userId: number | null;
  /** Only use this provider (e.g. 'test' for the "Try the test model" box). */
  provider?: string;
  requestId?: string | null;
  ip?: string | null;
}

const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
export function newRequestUid(now: number = Date.now()): string {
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

export function sha256(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

export async function isAllAiStopped(db: Pool | PoolConnection): Promise<boolean> {
  const rows = await queryRows<{ n: number }>(
    db,
    "SELECT COUNT(*) AS n FROM kill_switches WHERE scope_type = 'all_agents' AND is_engaged = 1",
  );
  return Number(rows[0]?.n ?? 0) > 0;
}

interface AttemptLog {
  uid: string;
  req: RunRequest;
  model: RegistryModel | null;
  attempt: number;
  wasFallback: boolean;
  status: 'success' | 'error' | 'blocked_by_limit' | 'blocked_by_policy';
  errorCode: string | null;
  inputTokens: number;
  outputTokens: number;
  tokenLabel: 'ESTIMATE' | 'ACTUAL';
  costInr: string | null;
  promptSha: string;
  responseSha: string | null;
  responseChars: number | null;
  humanReview: boolean;
  latencyMs: number | null;
  approvalId?: number | null;
}

async function insertUsage(conn: PoolConnection, a: AttemptLog): Promise<number> {
  const res = await execute(
    conn,
    `INSERT INTO ai_usage_records
       (request_uid, business_id, agent_id, ai_model_id, operation, task_type, data_class, input_tokens, output_tokens,
        latency_ms, status, error_code, was_fallback, attempt_no, prompt_sha256, prompt_chars, response_sha256,
        response_chars, requires_human_review, requested_by_user_id, approval_id, completed_at)
     VALUES (?, ?, ?, ?, 'generate_structured', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, UTC_TIMESTAMP(3))`,
    [
      a.uid,
      a.req.businessId,
      a.req.agentId ?? null,
      a.model?.id ?? null,
      a.req.taskType,
      a.req.dataClass,
      a.inputTokens,
      a.outputTokens,
      a.latencyMs,
      a.status,
      a.errorCode,
      a.wasFallback ? 1 : 0,
      a.attempt,
      a.promptSha,
      a.req.input.length,
      a.responseSha,
      a.responseChars,
      a.humanReview ? 1 : 0,
      a.req.userId,
      a.approvalId ?? null,
    ],
  );
  return res.insertId;
}

function auditAction(status: AttemptLog['status']): string {
  if (status === 'success') return 'ai.call_succeeded';
  if (status === 'error') return 'ai.call_failed';
  return 'ai.call_blocked';
}

async function auditAttempt(audit: AuditWriter, usageId: number, a: AttemptLog): Promise<void> {
  await audit({
    actorType: a.req.userId ? 'user' : 'system',
    actorUserId: a.req.userId,
    businessId: a.req.businessId,
    action: auditAction(a.status),
    entityType: 'ai_usage_record',
    entityId: usageId,
    approvalId: a.approvalId ?? null,
    after: {
      requestUid: a.uid,
      attempt: a.attempt,
      taskType: a.req.taskType,
      dataClass: a.req.dataClass,
      provider: a.model?.providerCode ?? null,
      model: a.model?.modelIdentifier ?? null,
      status: a.status,
      errorCode: a.errorCode,
      // The prompt and the answer are NOT stored: only their SHA-256 and length.
      promptSha256: a.promptSha,
      promptChars: a.req.input.length,
      responseSha256: a.responseSha,
      responseChars: a.responseChars,
      textStored: false,
      usage: { input: a.inputTokens, output: a.outputTokens, label: a.tokenLabel },
      costInr: a.costInr,
      costLabel: 'ESTIMATE',
      wasFallback: a.wasFallback,
      humanReview: a.humanReview,
    },
    requestId: a.req.requestId ?? null,
    ip: a.req.ip ?? null,
  });
}

async function logAttempt(pool: Pool, a: AttemptLog): Promise<number> {
  return withAudit(pool, async (conn, audit) => {
    const usageId = await insertUsage(conn, a);
    if (a.status === 'success' && a.model && a.costInr !== null) {
      await execute(
        conn,
        `INSERT INTO ai_cost_records (ai_usage_record_id, business_id, agent_id, ai_model_id, cost_date, amount, currency_code,
                                      data_classification, source)
         VALUES (?, ?, ?, ?, UTC_DATE(), ?, 'INR', 'estimate', 'computed_from_pricing')`,
        [usageId, a.req.businessId, a.req.agentId ?? null, a.model.id, a.costInr],
      );
    }
    await auditAttempt(audit, usageId, a);
    return usageId;
  });
}

/** Budget stop: record the blocked call AND open an approval request, in one transaction. */
async function logBudgetStop(pool: Pool, a: AttemptLog, breach: BudgetBreach): Promise<string> {
  return withAudit(pool, async (conn, audit) => {
    const [policy] = await queryRows<{ id: number; expires_after_hours: number | null }>(
      conn,
      "SELECT id, expires_after_hours FROM approval_policies WHERE code = 'ai_budget_exceeded' AND is_active = 1",
    );
    if (!policy) throw new Error('Approval policy ai_budget_exceeded is missing (migration 005)');
    const approvalUid = newRequestUid();
    const what = describeLimit(breach.limit);
    const unit = breach.kind === 'tokens' ? 'tokens' : 'INR';
    const summary =
      `An AI call (${TASK_PROFILES[a.req.taskType].label}, model ${a.model?.displayName ?? 'unknown'}) was stopped BEFORE it ran ` +
      `because it would go over the ${what}: used ${breach.used} + this call ${breach.thisCall} > limit ${breach.max} ${unit} ` +
      `(token counts are estimates). Request ${a.uid}. Approving only records your decision: it does not re-run the call or raise the limit.`;
    const hours = policy.expires_after_hours === null ? null : Number(policy.expires_after_hours);
    const res = await execute(
      conn,
      `INSERT INTO approvals (approval_uid, approval_policy_id, business_id, action_type, subject_entity_type, title,
                              request_summary, request_payload, payload_sha256, requested_by_type, status, data_label, expires_at)
       VALUES (?, ?, ?, 'cost_limit_exceeded', 'ai_usage_records', ?, ?, ?, ?, 'system', 'pending', 'actual',
               ${hours === null ? 'NULL' : 'UTC_TIMESTAMP() + INTERVAL ? HOUR'})`,
      [
        approvalUid,
        policy.id,
        a.req.businessId,
        `AI call stopped: over the ${what}`,
        summary,
        JSON.stringify({ requestUid: a.uid, limitId: breach.limit.id, kind: breach.kind, executed: false }),
        sha256(a.uid),
        ...(hours === null ? [] : [hours]),
      ],
    );
    const approvalId = res.insertId;
    await execute(
      conn,
      `INSERT INTO approval_events (approval_id, event_type, actor_type, note, event_data) VALUES (?, 'requested', 'system', ?, ?)`,
      [approvalId, 'AI gateway budget stop', JSON.stringify({ requestUid: a.uid })],
    );
    const usageId = await insertUsage(conn, { ...a, approvalId });
    await execute(conn, 'UPDATE approvals SET subject_entity_id = ? WHERE id = ?', [usageId, approvalId]);
    await auditAttempt(audit, usageId, { ...a, approvalId });
    return approvalUid;
  });
}

const BLOCK_MESSAGES: Record<string, string> = {
  kill_switch: 'All AI is stopped by the founder ("Stop all AI"). Nothing was run.',
  unknown_provider: 'That provider does not exist in the registry.',
  provider_disabled: 'That provider is disabled. Nothing was sent.',
  provider_not_connected: 'That provider is not connected (no key/address in the server settings). Nothing was sent.',
  live_calls_off: 'Live AI calls are off (AI_LIVE_CALLS is not on). Nothing was sent.',
  paid_model_blocked: 'Only paid models could do this. Paid models are blocked in Phase 4.',
  no_eligible_model: 'No allowed model has every capability this task needs for this data class. Nothing was run.',
};

/** Run one AI task through the gateway. Never throws for an expected refusal: it returns a result. */
export async function runAiTask(deps: GatewayDeps, req: RunRequest): Promise<AiRunResult> {
  const { pool } = deps;
  const callUid = newRequestUid();
  const promptSha = sha256(req.input);
  const humanReview = TASK_PROFILES[req.taskType].sensitive || TASK_PROFILES[req.taskType].humanReview;
  const base = {
    req,
    promptSha,
    humanReview,
    responseSha: null,
    responseChars: null,
    inputTokens: 0,
    outputTokens: 0,
    tokenLabel: 'ESTIMATE' as const,
    costInr: null,
    latencyMs: null,
    wasFallback: false,
    attempt: 1,
  };

  const block = async (reason: string, model: RegistryModel | null = null): Promise<AiRunResult> => {
    await logAttempt(pool, { ...base, uid: callUid, model, status: 'blocked_by_policy', errorCode: reason });
    return { status: 'blocked', requestUid: callUid, reason, message: BLOCK_MESSAGES[reason] ?? 'Blocked. Nothing was run.' };
  };

  // 2. Kill switch
  if (await isAllAiStopped(pool)) return block('kill_switch');

  // 3. Routing
  const models = await loadModels(pool);
  if (req.provider && !models.some((m) => m.providerCode === req.provider)) {
    const known = await queryRows<{ n: number }>(pool, 'SELECT COUNT(*) AS n FROM ai_providers WHERE code = ?', [req.provider]);
    if (Number(known[0]?.n ?? 0) === 0) return block('unknown_provider');
    return block('no_eligible_model');
  }
  const route = chooseRoute(models, {
    taskType: req.taskType,
    dataClass: req.dataClass,
    adapters: deps.adapters,
    env: deps.env,
    provider: req.provider,
  });
  if (route.candidates.length === 0) {
    const reasons = new Set(route.skipped.map((s) => s.reason));
    let reason = 'no_eligible_model';
    if (req.provider) {
      if (reasons.has('provider_disabled')) reason = 'provider_disabled';
      else if (reasons.has('no_api_key')) reason = 'provider_not_connected';
      else if (reasons.has('live_calls_off')) reason = 'live_calls_off';
      else if (reasons.size === 1 && reasons.has('paid_model_blocked')) reason = 'paid_model_blocked';
    }
    return block(reason);
  }

  // 4. Budget check (before anything runs), on the primary model's estimate.
  const primary = route.candidates[0]!;
  const messages = buildMessages(req.taskType, req.input);
  const estIn = estimateTokens(messages.map((m) => m.content).join('\n'));
  const estOut = TASK_PROFILES[req.taskType].maxOutputTokens;
  const estCost = estimateCostInr(primary, estIn, estOut);
  if (estCost === 'unknown') return block('paid_model_blocked', primary);
  const breach = await checkBudgets(pool, {
    businessId: req.businessId,
    agentId: req.agentId ?? null,
    estTokens: estIn + estOut,
    estCostInr: estCost,
  });
  if (breach) {
    const approvalUid = await logBudgetStop(
      pool,
      { ...base, uid: callUid, model: primary, status: 'blocked_by_limit', errorCode: `over_${breach.limit.period}_${breach.kind}_limit` },
      breach,
    );
    return {
      status: 'needs_approval',
      requestUid: callUid,
      approvalUid,
      reason: `over_${breach.limit.period}_${breach.kind}_limit`,
      message: `Stopped before running: it would go over the ${describeLimit(breach.limit)}. An approval request was opened for the founder (record-only).`,
    };
  }

  // 5. Run primary, then fallbacks (all from the same capability-filtered list).
  let invalidOutputs = 0;
  let otherErrors = 0;
  let attempt = 0;
  for (const model of route.candidates) {
    attempt += 1;
    const uid = attempt === 1 ? callUid : newRequestUid();
    const adapter = deps.adapters[model.providerCode]!;
    const started = Date.now();
    const common = { ...base, uid, model, attempt, wasFallback: attempt > 1 };
    try {
      const res = await adapter.generate(
        { model: model.modelIdentifier, messages, maxOutputTokens: TASK_PROFILES[req.taskType].maxOutputTokens, json: true },
        { enabledByFounder: model.providerEnabled, env: deps.env },
      );
      const latencyMs = Date.now() - started;
      const reported = res.inputTokens !== undefined && res.outputTokens !== undefined;
      const inputTokens = res.inputTokens ?? estIn;
      const outputTokens = res.outputTokens ?? estimateTokens(res.text);
      const responseSha = sha256(res.text);
      const valid = validateOutput(req.taskType, res.text);
      if (!valid.ok) {
        invalidOutputs += 1;
        await logAttempt(pool, {
          ...common,
          status: 'error',
          errorCode: `invalid_output:${valid.error}`,
          inputTokens,
          outputTokens,
          tokenLabel: reported ? 'ACTUAL' : 'ESTIMATE',
          responseSha,
          responseChars: res.text.length,
          latencyMs,
        });
        continue;
      }
      const costInr = estimateCostInr(model, inputTokens, outputTokens);
      await logAttempt(pool, {
        ...common,
        status: 'success',
        errorCode: null,
        inputTokens,
        outputTokens,
        tokenLabel: reported ? 'ACTUAL' : 'ESTIMATE',
        costInr: costInr === 'unknown' ? '0.000000' : costInr,
        responseSha,
        responseChars: res.text.length,
        latencyMs,
      });
      return {
        status: 'ok',
        requestUid: callUid,
        provider: model.providerCode,
        model: model.modelIdentifier,
        modelName: model.displayName,
        output: valid.value,
        requiresHumanReview: route.requiresHumanReview,
        wasFallback: attempt > 1,
        attempts: attempt,
        usage: { inputTokens, outputTokens, label: reported ? 'ACTUAL' : 'ESTIMATE' },
        cost: { amountInr: Number(costInr === 'unknown' ? 0 : costInr).toFixed(2), label: 'ESTIMATE' },
      };
    } catch (err) {
      const code =
        err instanceof ProviderRefusedError
          ? `refused:${err.reason}`
          : err instanceof ProviderCallError
            ? err.code
            : 'adapter_error';
      otherErrors += 1;
      await logAttempt(pool, { ...common, status: 'error', errorCode: code, latencyMs: Date.now() - started });
    }
  }
  const lastError = invalidOutputs > 0 && otherErrors === 0 ? 'invalid_output' : 'all_models_failed';
  return {
    status: 'failed',
    requestUid: callUid,
    reason: lastError,
    message:
      lastError === 'invalid_output'
        ? 'The answer did not match the required format, so it was rejected and not shown.'
        : 'Every allowed model failed. Nothing was used.',
    attempts: attempt,
  };
}

