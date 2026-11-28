// OPTIONAL demo data for the Command Centre. Every row is labelled SAMPLE (data_label = 'sample'),
// every title starts with "SAMPLE:", and dashboards count these rows separately from ACTUAL ones.
// Nothing here is real business data: the tasks and approval requests are invented examples
// for looking at the screens. Only `pnpm seed:sample` calls this; migrations never do.

import type { Pool } from '@aibos/database';
import { execute, queryRows } from '@aibos/database';
import { withAudit } from '@aibos/audit';
import { newUlid } from './lib/common.js';

export class SampleSeedRefusedError extends Error {}

const HOUR = 60 * 60 * 1000;

interface SampleTask {
  business: string;
  title: string;
  department: string;
  status: string;
  priority: number;
  dueInHours: number | null;
}

const TASKS: SampleTask[] = [
  { business: 'BUS-001', title: 'SAMPLE: Write the backup checklist for the founder Mac', department: 'operations', status: 'created', priority: 2, dueInHours: -30 },
  { business: 'BUS-002', title: 'SAMPLE: List 10 target industries for automation services', department: 'market_research', status: 'queued', priority: 3, dueInHours: 6 },
  { business: 'BUS-007', title: 'SAMPLE: Draft a content calendar outline', department: 'marketing', status: 'assigned', priority: 3, dueInHours: 72 },
  { business: 'BUS-021', title: 'SAMPLE: Compare tutoring business models', department: 'business_development', status: 'running', priority: 2, dueInHours: -4 },
  { business: 'BUS-031', title: 'SAMPLE: Note regulatory questions for a health service', department: 'executive', status: 'waiting_for_approval', priority: 1, dueInHours: 20 },
  { business: 'BUS-048', title: 'SAMPLE: Sketch dashboard screens for SME finance', department: 'product_management', status: 'completed', priority: 4, dueInHours: -48 },
  { business: 'BUS-069', title: 'SAMPLE: Gather questions for factory interviews', department: 'market_research', status: 'failed', priority: 4, dueInHours: -10 },
  { business: 'BUS-002', title: 'SAMPLE: Prepare a one-page service description', department: 'sales', status: 'created', priority: 3, dueInHours: null },
];

interface SampleApproval {
  business: string;
  policy: string;
  actionType: string;
  title: string;
  summary: string;
  amount: string | null;
  expiresInHours: number | null;
}

const APPROVALS: SampleApproval[] = [
  { business: 'BUS-002', policy: 'sample_software_purchase', actionType: 'software_purchase', title: 'SAMPLE: Buy a design tool subscription', summary: 'Demo request only. Example of a software purchase that would need the founder. Nothing will be bought.', amount: '1499.00', expiresInHours: 48 },
  { business: 'BUS-007', policy: 'sample_publish_content', actionType: 'publish_content', title: 'SAMPLE: Publish a blog post draft', summary: 'Demo request only. Example of publishing content. Nothing will be published.', amount: null, expiresInHours: 3 },
  { business: 'BUS-031', policy: 'sample_regulated_decision', actionType: 'regulated_decision', title: 'SAMPLE: Start research on a regulated health idea', summary: 'Demo request only. Example of a regulated-sector decision.', amount: null, expiresInHours: 70 },
  { business: 'BUS-001', policy: 'sample_external_message', actionType: 'external_message', title: 'SAMPLE: Send a test email to the founder', summary: 'Demo request only. Email is not connected; nothing will be sent.', amount: null, expiresInHours: null },
  { business: 'BUS-048', policy: 'sample_paid_api_activation', actionType: 'paid_api_activation', title: 'SAMPLE: Turn on a paid AI API', summary: 'Demo request only. This one has already expired, to show how expired requests look.', amount: '2500.00', expiresInHours: -5 },
];

/** Refuse to touch anything but a throw-away database. */
export function assertDemoDatabase(databaseUrl: string, env: Record<string, string | undefined>): void {
  if (env.NODE_ENV === 'production') throw new SampleSeedRefusedError('Refused: NODE_ENV is production.');
  if (env.AIBOS_SAMPLE_CONFIRM !== 'yes') {
    throw new SampleSeedRefusedError('Refused: set AIBOS_SAMPLE_CONFIRM=yes to confirm you want SAMPLE demo data.');
  }
  const name = new URL(databaseUrl).pathname.replace(/^\//, '');
  if (!/(demo|sample|test)/i.test(name)) {
    throw new SampleSeedRefusedError(
      `Refused: database "${name}" does not look like a demo database. Use a separate database whose name contains "demo", e.g. aibos_demo.`,
    );
  }
}

export async function seedSampleData(pool: Pool): Promise<{ tasks: number; approvals: number }> {
  const [existing] = await queryRows<{ n: number }>(
    pool,
    `SELECT (SELECT COUNT(*) FROM tasks WHERE data_label = 'sample') + (SELECT COUNT(*) FROM approvals WHERE data_label = 'sample') AS n`,
  );
  if (Number(existing?.n ?? 0) > 0) throw new SampleSeedRefusedError('SAMPLE data is already loaded in this database.');
  const [founder] = await queryRows<{ id: number }>(pool, 'SELECT id FROM users WHERE is_founder = 1 AND deleted_at IS NULL LIMIT 1');
  if (!founder) throw new SampleSeedRefusedError('Create the founder first (pnpm create-founder).');
  const [role] = await queryRows<{ id: number }>(pool, "SELECT id FROM roles WHERE code = 'founder'");
  const now = Date.now();

  return withAudit(pool, async (conn, audit) => {
    const statuses = new Map(
      (await queryRows<{ id: number; code: string }>(conn, 'SELECT id, code FROM task_statuses')).map((s) => [s.code, Number(s.id)]),
    );
    const depts = new Map(
      (await queryRows<{ id: number; code: string }>(conn, 'SELECT id, code FROM departments')).map((d) => [d.code, Number(d.id)]),
    );
    const biz = new Map(
      (await queryRows<{ id: number; business_code: string }>(conn, 'SELECT id, business_code FROM businesses')).map((b) => [b.business_code, Number(b.id)]),
    );

    for (const [i, t] of TASKS.entries()) {
      const businessId = biz.get(t.business)!;
      const res = await execute(
        conn,
        `INSERT INTO tasks (task_uid, business_id, department_id, owner_user_id, task_type, title, description, priority, data_label,
                            status_id, deadline_at, started_at, completed_at, created_by_type, created_by_user_id, created_at)
         VALUES (?, ?, ?, ?, 'manual', ?, ?, ?, 'sample', ?, ?, ?, ?, 'system', NULL, ?)`,
        [
          newUlid(now - (TASKS.length - i) * 1000),
          businessId,
          depts.get(t.department)!,
          i % 3 === 2 ? null : founder.id,
          t.title,
          'SAMPLE demo task created by `pnpm seed:sample`. Not real work.',
          t.priority,
          statuses.get(t.status)!,
          t.dueInHours === null ? null : new Date(now + t.dueInHours * HOUR),
          ['running', 'waiting_for_approval', 'completed', 'failed'].includes(t.status) ? new Date(now - 50 * HOUR) : null,
          t.status === 'completed' ? new Date(now - 49 * HOUR) : null,
          new Date(now - 72 * HOUR),
        ],
      );
      await execute(
        conn,
        `INSERT INTO task_logs (business_id, task_id, level, event_type, message) VALUES (?, ?, 'info', 'created', 'SAMPLE task created by the demo script')`,
        [businessId, res.insertId],
      );
    }

    for (const a of APPROVALS) {
      await execute(
        conn,
        `INSERT IGNORE INTO approval_policies (code, name, action_type, required_approver_role_id, expires_after_hours)
         VALUES (?, ?, ?, ?, 72)`,
        [a.policy, `SAMPLE policy: ${a.actionType.replace(/_/g, ' ')}`, a.actionType, role!.id],
      );
      const [policy] = await queryRows<{ id: number }>(conn, 'SELECT id FROM approval_policies WHERE code = ?', [a.policy]);
      const res = await execute(
        conn,
        `INSERT INTO approvals (approval_uid, approval_policy_id, business_id, action_type, subject_entity_type, title, request_summary,
                                amount, currency_code, requested_by_type, status, data_label, expires_at, created_at)
         VALUES (?, ?, ?, ?, 'sample', ?, ?, ?, ?, 'system', 'pending', 'sample', ?, ?)`,
        [
          newUlid(),
          policy!.id,
          biz.get(a.business)!,
          a.actionType,
          a.title,
          a.summary,
          a.amount,
          a.amount ? 'INR' : null,
          a.expiresInHours === null ? null : new Date(now + a.expiresInHours * HOUR),
          new Date(now - 24 * HOUR),
        ],
      );
      await execute(
        conn,
        `INSERT INTO approval_events (approval_id, event_type, actor_type, note) VALUES (?, 'requested', 'system', 'SAMPLE request created by the demo script')`,
        [res.insertId],
      );
    }

    await audit({
      actorType: 'system',
      action: 'sample.seeded',
      entityType: 'sample_data',
      after: { tasks: TASKS.length, approvals: APPROVALS.length, label: 'SAMPLE' },
    });
    return { tasks: TASKS.length, approvals: APPROVALS.length };
  });
}
