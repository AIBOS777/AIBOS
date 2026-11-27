// Business registry: list, view one, and (founder only) change stage/status.
// Every query is limited to the businesses in the caller's user_business_access rows.
// Metrics are never invented: until a data source is connected they are null / NOT CONNECTED.

import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Pool } from '@aibos/database';
import { execute, queryRows } from '@aibos/database';
import { withAudit, writeSecurityEvent } from '@aibos/audit';
import { BUSINESS_ACCESS_SQL, PERMISSIONS, levelsAtLeast } from '@aibos/permissions';
import {
  BUSINESS_METRIC_SLOTS,
  NOT_CONNECTED,
  isBusinessCode,
  type BusinessDetail,
  type BusinessStatusChange,
  type BusinessSummary,
  type Lookups,
} from '@aibos/shared';

const ListQuery = z.object({
  sector: z.coerce.number().int().min(1).max(99).optional(),
  stage: z.string().regex(/^[a-z_]{2,32}$/).optional(),
  status: z.string().regex(/^[a-z_]{2,32}$/).optional(),
  q: z.string().trim().max(100).optional(),
});

const StatusBody = z
  .object({
    stage: z.string().regex(/^[a-z_]{2,32}$/).optional(),
    status: z.string().regex(/^[a-z_]{2,32}$/).optional(),
    reason: z.string().trim().min(3).max(500),
  })
  .refine((b) => b.stage || b.status, { message: 'Give a new stage, a new status, or both' });

interface BusinessRow {
  id: number;
  business_code: string;
  business_number: number;
  name: string;
  sector_name: string;
  sector_number: number;
  stage_id: number;
  stage_code: string;
  stage_name: string;
  status_id: number;
  status_code: string;
  status_name: string;
  is_internal: number;
  is_regulated: number;
  health_score: string | null;
  industry: string | null;
  description: string | null;
  revenue_model: string;
  risk_status: string;
  base_currency_code: string;
  timezone: string;
  default_locale: string;
  launch_date: Date | null;
  created_at: Date;
  updated_at: Date;
}

const SELECT_BUSINESS = `
  SELECT b.id, b.business_code, b.business_number, b.name,
         s.name AS sector_name, s.sector_number,
         b.stage_id, st.code AS stage_code, st.name AS stage_name,
         b.status_id, bs.code AS status_code, bs.name AS status_name,
         b.is_internal, b.is_regulated, b.health_score,
         b.industry, b.description, b.revenue_model, b.risk_status,
         b.base_currency_code, b.timezone, b.default_locale, b.launch_date, b.created_at, b.updated_at
    FROM businesses b
    JOIN portfolio_sectors s ON s.id = b.sector_id
    JOIN business_stages st ON st.id = b.stage_id
    JOIN business_statuses bs ON bs.id = b.status_id
   WHERE b.deleted_at IS NULL`;

function toSummary(r: BusinessRow): BusinessSummary {
  return {
    code: r.business_code,
    number: Number(r.business_number),
    name: r.name,
    sector: r.sector_name,
    sectorNumber: Number(r.sector_number),
    stage: { code: r.stage_code, name: r.stage_name },
    status: { code: r.status_code, name: r.status_name },
    isInternal: Number(r.is_internal) === 1,
    isRegulated: Number(r.is_regulated) === 1,
    healthScore: r.health_score === null ? null : Number(r.health_score),
  };
}

async function loadHistory(pool: Pool, businessId: number): Promise<BusinessStatusChange[]> {
  const rows = await queryRows<{
    changed_at: Date;
    from_stage: string | null;
    to_stage: string | null;
    from_status: string | null;
    to_status: string | null;
    reason: string | null;
    changed_by: string | null;
  }>(
    pool,
    `SELECT h.changed_at, fs.code AS from_stage, ts.code AS to_stage,
            fst.code AS from_status, tst.code AS to_status, h.reason, u.display_name AS changed_by
       FROM business_status_history h
       LEFT JOIN business_stages fs ON fs.id = h.from_stage_id
       LEFT JOIN business_stages ts ON ts.id = h.to_stage_id
       LEFT JOIN business_statuses fst ON fst.id = h.from_status_id
       LEFT JOIN business_statuses tst ON tst.id = h.to_status_id
       LEFT JOIN users u ON u.id = h.changed_by_user_id
      WHERE h.business_id = ?
      ORDER BY h.changed_at DESC, h.id DESC
      LIMIT 50`,
    [businessId],
  );
  return rows.map((r) => ({
    changedAt: new Date(r.changed_at).toISOString(),
    fromStage: r.from_stage,
    toStage: r.to_stage,
    fromStatus: r.from_status,
    toStatus: r.to_status,
    reason: r.reason,
    changedBy: r.changed_by,
  }));
}

function toDetail(r: BusinessRow, history: BusinessStatusChange[]): BusinessDetail {
  return {
    ...toSummary(r),
    industry: r.industry,
    description: r.description,
    revenueModel: r.revenue_model,
    riskStatus: r.risk_status,
    currency: r.base_currency_code,
    timezone: r.timezone,
    locale: r.default_locale,
    launchDate: r.launch_date ? new Date(r.launch_date).toISOString().slice(0, 10) : null,
    createdAt: new Date(r.created_at).toISOString(),
    updatedAt: new Date(r.updated_at).toISOString(),
    metrics: BUSINESS_METRIC_SLOTS.map((m) => ({ ...m, value: null, display: NOT_CONNECTED })),
    history,
  };
}

export async function businessRoutes(app: FastifyInstance, opts: { pool: Pool }): Promise<void> {
  const { pool } = opts;
  const read = { access: { permission: PERMISSIONS.BUSINESS_READ } } as const;

  /** Find one business the caller may see; logs a security event when it exists but is not theirs. */
  async function findVisible(code: string, userId: number, minLevel: 'read' | 'write' = 'read', ip?: string) {
    if (!isBusinessCode(code)) return null;
    const [row] = await queryRows<BusinessRow>(
      pool,
      `${SELECT_BUSINESS} AND b.business_code = ? AND ${BUSINESS_ACCESS_SQL}`,
      [code, userId, levelsAtLeast(minLevel)],
    );
    if (row) return row;
    const [exists] = await queryRows<{ id: number }>(pool, 'SELECT id FROM businesses WHERE business_code = ?', [code]);
    if (exists) {
      await writeSecurityEvent(pool, {
        eventType: 'cross_business_access_denied',
        severity: 'medium',
        userId,
        businessId: Number(exists.id),
        ip,
        description: `User ${userId} tried to access ${code} without a grant`,
      });
    }
    return null;
  }

  app.get('/lookups', { config: read }, async (): Promise<Lookups> => {
    const sectors = await queryRows<{ id: number; sector_number: number; name: string }>(
      pool,
      'SELECT id, sector_number, name FROM portfolio_sectors ORDER BY sector_number',
    );
    const stages = await queryRows<{ code: string; name: string }>(
      pool,
      'SELECT code, name FROM business_stages ORDER BY sort_order',
    );
    const statuses = await queryRows<{ code: string; name: string }>(
      pool,
      'SELECT code, name FROM business_statuses ORDER BY sort_order',
    );
    return {
      sectors: sectors.map((s) => ({ id: Number(s.id), number: Number(s.sector_number), name: s.name })),
      stages,
      statuses,
    };
  });

  app.get('/businesses', { config: read }, async (request) => {
    const q = ListQuery.parse(request.query);
    const userId = request.sessionUser!.userId;
    let sql = `${SELECT_BUSINESS} AND ${BUSINESS_ACCESS_SQL}`;
    const params: unknown[] = [userId, levelsAtLeast('aggregate')];
    if (q.sector) {
      sql += ' AND s.sector_number = ?';
      params.push(q.sector);
    }
    if (q.stage) {
      sql += ' AND st.code = ?';
      params.push(q.stage);
    }
    if (q.status) {
      sql += ' AND bs.code = ?';
      params.push(q.status);
    }
    if (q.q) {
      sql += ' AND (b.name LIKE ? OR b.business_code LIKE ?)';
      const like = `%${q.q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
      params.push(like, like);
    }
    sql += ' ORDER BY b.business_number';
    const rows = await queryRows<BusinessRow>(pool, sql, params);
    const [total] = await queryRows<{ n: number }>(
      pool,
      `SELECT COUNT(*) AS n FROM businesses b WHERE b.deleted_at IS NULL AND ${BUSINESS_ACCESS_SQL}`,
      [userId, levelsAtLeast('aggregate')],
    );
    return { total: Number(total?.n ?? 0), count: rows.length, businesses: rows.map(toSummary) };
  });

  app.get<{ Params: { code: string } }>('/businesses/:code', { config: read }, async (request, reply) => {
    const row = await findVisible(request.params.code, request.sessionUser!.userId, 'read', request.ip);
    if (!row) return reply.code(404).send({ error: 'not_found' });
    return toDetail(row, await loadHistory(pool, Number(row.id)));
  });

  app.patch<{ Params: { code: string } }>(
    '/businesses/:code/status',
    { config: { access: { permission: PERMISSIONS.BUSINESS_UPDATE_STATUS } } },
    async (request, reply) => {
      const user = request.sessionUser!;
      // Founder-only rule (Phase 2), checked on top of the permission.
      if (!user.isFounder) return reply.code(403).send({ error: 'forbidden' });
      const body = StatusBody.parse(request.body);

      const visible = await findVisible(request.params.code, user.userId, 'write', request.ip);
      if (!visible) return reply.code(404).send({ error: 'not_found' });

      const result = await withAudit(pool, async (conn, audit) => {
        const [current] = await queryRows<BusinessRow>(conn, `${SELECT_BUSINESS} AND b.id = ? FOR UPDATE`, [visible.id]);
        if (!current) return { error: 'not_found' as const };

        let stageId = Number(current.stage_id);
        let stageCode = current.stage_code;
        if (body.stage) {
          const [s] = await queryRows<{ id: number }>(conn, 'SELECT id FROM business_stages WHERE code = ?', [body.stage]);
          if (!s) return { error: 'unknown_stage' as const };
          stageId = Number(s.id);
          stageCode = body.stage;
        }
        let statusId = Number(current.status_id);
        let statusCode = current.status_code;
        if (body.status) {
          const [s] = await queryRows<{ id: number }>(conn, 'SELECT id FROM business_statuses WHERE code = ?', [body.status]);
          if (!s) return { error: 'unknown_status' as const };
          statusId = Number(s.id);
          statusCode = body.status;
        }
        if (stageId === Number(current.stage_id) && statusId === Number(current.status_id)) {
          return { error: 'no_change' as const };
        }

        await execute(conn, 'UPDATE businesses SET stage_id = ?, status_id = ? WHERE id = ?', [stageId, statusId, current.id]);
        await execute(
          conn,
          `INSERT INTO business_status_history
             (business_id, from_stage_id, to_stage_id, from_status_id, to_status_id, reason, changed_by_type, changed_by_user_id)
           VALUES (?, ?, ?, ?, ?, ?, 'user', ?)`,
          [current.id, current.stage_id, stageId, current.status_id, statusId, body.reason, user.userId],
        );
        await audit({
          actorType: 'user',
          actorUserId: user.userId,
          businessId: Number(current.id),
          action: 'business.status_changed',
          entityType: 'business',
          entityId: Number(current.id),
          before: { businessCode: current.business_code, stage: current.stage_code, status: current.status_code },
          after: { businessCode: current.business_code, stage: stageCode, status: statusCode, reason: body.reason },
          requestId: request.id,
          ip: request.ip,
        });
        return { error: null };
      });

      if (result.error === 'not_found') return reply.code(404).send({ error: 'not_found' });
      if (result.error) return reply.code(400).send({ error: result.error });

      const [fresh] = await queryRows<BusinessRow>(pool, `${SELECT_BUSINESS} AND b.id = ?`, [visible.id]);
      return toDetail(fresh!, await loadHistory(pool, Number(visible.id)));
    },
  );
}
