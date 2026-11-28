// AI Gateway routes (Phase 4).
//
// - GET  /ai/overview            ai.read    providers, models, routing, budgets, usage, kill switch
// - POST /ai/run                 ai.manage  run a task through the gateway (founder; the screen pins the test model)
// - POST /ai/providers/:code     ai.manage  enable/disable a provider          (founder + MFA session, audited)
// - POST /ai/kill-switch         ai.manage  "Stop all AI" / resume            (founder + MFA session, audited)
// - PATCH /ai/budgets/:id        ai.manage  change a token limit (money stays Rs 0)  (founder + MFA, audited)
// - POST /ai/budgets             ai.manage  add a business/agent limit          (founder + MFA, audited)
// - POST /ai/models/:id/status   ai.manage  change a model's status; paid models refused (founder + MFA, audited)
//
// No route ever returns an API key: the overview only says whether a key exists.

import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { Pool } from '@aibos/database';
import { queryRows } from '@aibos/database';
import { PERMISSIONS, canAccessBusiness } from '@aibos/permissions';
import {
  RunRequestSchema,
  createBudget,
  getOverview,
  runAiTask,
  setAllAiStopped,
  setModelStatus,
  setProviderEnabled,
  updateBudget,
  type AIProviderAdapter,
  type AdminResult,
  type EnvSource,
  type FounderActor,
} from '@aibos/ai-gateway';

export const AI_PERMISSIONS = { READ: PERMISSIONS.AI_READ, MANAGE: PERMISSIONS.AI_MANAGE } as const;

const Reason = z.string().trim().min(3).max(500);

const RunBody = RunRequestSchema.extend({ business: z.string().regex(/^BUS-\d{3}$/).default('BUS-001') }).strict();
const ProviderBody = z.object({ enabled: z.boolean(), reason: Reason }).strict();
const KillBody = z.object({ engaged: z.boolean(), reason: Reason }).strict();
const BudgetPatch = z
  .object({
    maxTokens: z.number().int().min(1).max(100_000_000).nullable().optional(),
    maxCostInr: z.string().regex(/^\d{1,12}(\.\d{1,6})?$/).optional(),
    active: z.boolean().optional(),
    reason: Reason,
  })
  .strict();
const BudgetCreate = z
  .object({
    scope: z.enum(['business', 'agent']),
    business: z.string().regex(/^BUS-\d{3}$/).optional(),
    agentId: z.number().int().positive().optional(),
    period: z.enum(['per_task', 'daily', 'monthly']),
    maxTokens: z.number().int().min(1).max(100_000_000),
    reason: Reason,
  })
  .strict();
const ModelBody = z.object({ status: z.enum(['candidate', 'approved', 'disabled']), reason: Reason }).strict();

export interface AiRouteOptions {
  pool: Pool;
  adapters: Record<string, AIProviderAdapter>;
  env: EnvSource;
}

const RUN_HTTP: Record<string, number> = { ok: 200, needs_approval: 202, failed: 502 };

function adminHttp(r: AdminResult<Record<string, unknown>>): number {
  if (r.ok) return 200;
  switch (r.error) {
    case 'founder_mfa_required':
    case 'paid_model_blocked':
    case 'paid_spend_blocked':
      return 403;
    case 'not_found':
      return 404;
    case 'invalid':
      return 400;
    default:
      return 409;
  }
}

export async function aiRoutes(app: FastifyInstance, opts: AiRouteOptions): Promise<void> {
  const { pool, adapters, env } = opts;
  const read = { access: { permission: AI_PERMISSIONS.READ } } as const;
  const manage = { access: { permission: AI_PERMISSIONS.MANAGE } } as const;

  /** Second lock for changes: founder flag + this session passed MFA (checked again in the database). */
  async function founderActor(request: FastifyRequest): Promise<FounderActor> {
    const user = request.sessionUser!;
    const [s] = await queryRows<{ mfa: number }>(
      pool,
      `SELECT (s.mfa_verified_at IS NOT NULL AND u.mfa_enabled = 1 AND u.is_founder = 1) AS mfa
         FROM user_sessions s JOIN users u ON u.id = s.user_id
        WHERE s.id = ? AND s.user_id = ? AND s.revoked_at IS NULL`,
      [user.sessionId, user.userId],
    );
    return {
      userId: user.userId,
      isFounder: user.isFounder,
      mfaVerified: Number(s?.mfa ?? 0) === 1,
      requestId: request.id,
      ip: request.ip,
    };
  }

  function send(reply: FastifyReply, r: AdminResult<Record<string, unknown>>) {
    if (r.ok) return reply.code(200).send(r);
    return reply.code(adminHttp(r)).send({ error: r.error, message: r.message });
  }

  app.get('/ai/overview', { config: read }, async () => getOverview(pool, adapters, env));

  app.post('/ai/run', { config: manage }, async (request, reply) => {
    const actor = await founderActor(request);
    if (!actor.isFounder || !actor.mfaVerified) return reply.code(403).send({ error: 'founder_mfa_required' });
    const body = RunBody.parse(request.body);
    const [biz] = await queryRows<{ id: number }>(pool, 'SELECT id FROM businesses WHERE business_code = ? AND deleted_at IS NULL', [body.business]);
    if (!biz || !(await canAccessBusiness(pool, actor.userId, Number(biz.id), 'write'))) {
      return reply.code(404).send({ error: 'business_not_found' });
    }
    const result = await runAiTask(
      { pool, adapters, env },
      {
        taskType: body.taskType,
        input: body.input,
        dataClass: body.dataClass,
        provider: body.provider,
        businessId: Number(biz.id),
        agentId: null,
        userId: actor.userId,
        requestId: request.id,
        ip: request.ip,
      },
    );
    let code = RUN_HTTP[result.status] ?? 409;
    if (result.status === 'blocked') code = result.reason === 'kill_switch' ? 423 : result.reason === 'unknown_provider' ? 400 : 409;
    return reply.code(code).send(result);
  });

  app.post<{ Params: { code: string } }>('/ai/providers/:code', { config: manage }, async (request, reply) => {
    const body = ProviderBody.parse(request.body);
    if (!/^[a-z0-9_-]{1,32}$/.test(request.params.code)) return reply.code(404).send({ error: 'not_found' });
    const r = await setProviderEnabled(pool, await founderActor(request), { providerCode: request.params.code, ...body });
    return send(reply, r);
  });

  app.post('/ai/kill-switch', { config: manage }, async (request, reply) => {
    const body = KillBody.parse(request.body);
    return send(reply, await setAllAiStopped(pool, await founderActor(request), body));
  });

  app.patch<{ Params: { id: string } }>('/ai/budgets/:id', { config: manage }, async (request, reply) => {
    const id = Number(request.params.id);
    if (!Number.isInteger(id) || id <= 0) return reply.code(404).send({ error: 'not_found' });
    const body = BudgetPatch.parse(request.body);
    const r = await updateBudget(pool, await founderActor(request), {
      id,
      maxTokens: body.maxTokens,
      maxCostInr: body.maxCostInr,
      isActive: body.active,
      reason: body.reason,
    });
    return send(reply, r);
  });

  app.post('/ai/budgets', { config: manage }, async (request, reply) => {
    const body = BudgetCreate.parse(request.body);
    let businessId: number | null = null;
    if (body.business) {
      const [biz] = await queryRows<{ id: number }>(pool, 'SELECT id FROM businesses WHERE business_code = ? AND deleted_at IS NULL', [body.business]);
      if (!biz) return reply.code(404).send({ error: 'not_found' });
      businessId = Number(biz.id);
    }
    const r = await createBudget(pool, await founderActor(request), {
      scope: body.scope,
      businessId,
      agentId: body.agentId ?? null,
      period: body.period,
      maxTokens: body.maxTokens,
      reason: body.reason,
    });
    return send(reply, r);
  });

  app.post<{ Params: { id: string } }>('/ai/models/:id/status', { config: manage }, async (request, reply) => {
    const id = Number(request.params.id);
    if (!Number.isInteger(id) || id <= 0) return reply.code(404).send({ error: 'not_found' });
    const body = ModelBody.parse(request.body);
    return send(reply, await setModelStatus(pool, await founderActor(request), { modelId: id, ...body }));
  });
}
