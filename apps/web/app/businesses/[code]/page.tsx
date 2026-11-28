'use client';

// One business: facts, metric slots (all NOT CONNECTED until real data sources exist),
// status history, and - for the founder only - a form to change stage/status (audited).

import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useEffect, useState, type FormEvent } from 'react';
import {
  formatDateTimeIST,
  formatINR,
  type ActivityItem,
  type ApprovalSummary,
  type BusinessDetail,
  type Lookups,
  type TaskSummary,
} from '@aibos/shared';
import { api, ApiError, isUnauthenticated } from '../../../lib/api';
import { can, useMe } from '../../../lib/useMe';
import { EmptyState, Label, StatusPill, actionText } from '../../../lib/ui';

export default function BusinessDetailPage() {
  const router = useRouter();
  const params = useParams<{ code: string }>();
  const code = String(params.code ?? '');
  const [biz, setBiz] = useState<BusinessDetail | null>(null);
  const [lookups, setLookups] = useState<Lookups | null>(null);
  const user = useMe();
  const [tasks, setTasks] = useState<TaskSummary[] | null>(null);
  const [approvals, setApprovals] = useState<ApprovalSummary[] | null>(null);
  const [activity, setActivity] = useState<ActivityItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [stage, setStage] = useState('');
  const [status, setStatus] = useState('');
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [saveMsg, setSaveMsg] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    api<BusinessDetail>(`/businesses/${encodeURIComponent(code)}`)
      .then((b) => {
        setBiz(b);
        setStage(b.stage.code);
        setStatus(b.status.code);
      })
      .catch((err) => {
        if (isUnauthenticated(err)) router.replace('/login');
        else if (err instanceof ApiError && err.status === 404) setError('Business not found, or you do not have access to it.');
        else setError('Could not load this business.');
      });
    api<Lookups>('/lookups').then(setLookups).catch(() => undefined);
  }, [code, router]);

  // Extra sections, each only when the user holds the permission (no failing requests otherwise).
  useEffect(() => {
    if (!user || !biz) return;
    const q = encodeURIComponent(biz.code);
    if (can(user, 'task.read')) api<{ tasks: TaskSummary[] }>(`/tasks?business=${q}`).then((r) => setTasks(r.tasks)).catch(() => undefined);
    if (can(user, 'approval.read')) api<{ approvals: ApprovalSummary[] }>(`/approvals?view=pending&business=${q}`).then((r) => setApprovals(r.approvals)).catch(() => undefined);
    if (can(user, 'audit.read')) api<{ activity: ActivityItem[] }>(`/businesses/${q}/activity`).then((r) => setActivity(r.activity)).catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, biz?.code, biz?.updatedAt]);

  async function onSave(e: FormEvent) {
    e.preventDefault();
    if (!biz) return;
    setSaving(true);
    setSaveMsg(null);
    try {
      const body: Record<string, string> = { reason };
      if (stage !== biz.stage.code) body.stage = stage;
      if (status !== biz.status.code) body.status = status;
      const updated = await api<BusinessDetail>(`/businesses/${biz.code}/status`, { method: 'PATCH', body });
      setBiz(updated);
      setReason('');
      setSaveMsg({ ok: true, text: 'Saved. The change is recorded in the audit log.' });
    } catch (err) {
      const text =
        err instanceof ApiError && err.code === 'no_change'
          ? 'Nothing changed: pick a different stage or status.'
          : err instanceof ApiError && err.code === 'invalid_input'
            ? 'Please give a reason (at least 3 characters).'
            : 'Could not save the change.';
      setSaveMsg({ ok: false, text });
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <p><Link href="/businesses">← Back to the registry</Link></p>
      {error && <p className="error">{error}</p>}
      {biz && (
        <>
          <h1 className="wrap">
            {biz.code} · {biz.name}{' '}
            {biz.isInternal && <span className="badge int">Internal</span>}
            {biz.isRegulated && <span className="badge reg">Regulated</span>}
          </h1>

          <div className="card">
            <dl className="facts wrap">
              <dt>Sector</dt><dd>{biz.sector}</dd>
              <dt>Stage</dt><dd>{biz.stage.name}</dd>
              <dt>Status</dt><dd>{biz.status.name}</dd>
              <dt>Revenue model</dt><dd>{biz.revenueModel}</dd>
              <dt>Risk</dt><dd>{biz.riskStatus}</dd>
              <dt>Currency · time zone · locale</dt><dd>{biz.currency} · {biz.timezone} · {biz.locale}</dd>
              <dt>Launch date</dt><dd>{biz.launchDate ?? 'Not launched'}</dd>
              <dt>Record created</dt><dd>{formatDateTimeIST(biz.createdAt)}</dd>
              <dt>Last updated</dt><dd>{formatDateTimeIST(biz.updatedAt)}</dd>
            </dl>
          </div>

          <h2>Metrics</h2>
          <p className="muted">No data sources are connected yet, so no numbers are shown. AI-BOS never invents figures.</p>
          <div className="metrics">
            {biz.metrics.map((m) => (
              <div className="metric" key={m.key}>
                <div className="label">{m.label}</div>
                <div className="value"><Label kind="NOT CONNECTED" /></div>
              </div>
            ))}
          </div>

          <div className="two-col">
            {tasks && (
              <section aria-labelledby="h-btasks">
                <div className="section-head">
                  <h2 id="h-btasks">Tasks</h2>
                  <Link href={`/tasks?business=${biz.code}`}>Open in task board</Link>
                </div>
                {tasks.length === 0 ? (
                  <EmptyState title="Nothing yet">No tasks for this business.</EmptyState>
                ) : (
                  <ul className="item-list">
                    {tasks.slice(0, 8).map((t) => (
                      <li key={t.uid} className="item">
                        <p className="item-title"><Link href={`/tasks/${t.uid}`}>{t.title}</Link> {t.dataLabel === 'SAMPLE' && <Label kind="SAMPLE" />}</p>
                        <div className="item-meta">
                          <span><StatusPill code={t.status.code} name={t.status.name} overdue={t.overdue} /></span>
                          <span>{t.dueAt ? `Due ${formatDateTimeIST(t.dueAt)}` : 'No due date'}</span>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            )}
            {approvals && (
              <section aria-labelledby="h-bappr">
                <div className="section-head">
                  <h2 id="h-bappr">Waiting for approval</h2>
                  <Link href="/approvals">Approval centre</Link>
                </div>
                {approvals.length === 0 ? (
                  <EmptyState title="Nothing yet">No pending approval requests for this business.</EmptyState>
                ) : (
                  <ul className="item-list">
                    {approvals.map((a) => (
                      <li key={a.uid} className="item">
                        <p className="item-title">{a.title} {a.dataLabel === 'SAMPLE' && <Label kind="SAMPLE" />}</p>
                        <div className="item-meta">
                          {a.amount && <span>Requested {formatINR(a.amount)}</span>}
                          <span>{a.expiresAt ? `Expires ${formatDateTimeIST(a.expiresAt)}` : 'No expiry'}</span>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            )}
          </div>

          {user?.isFounder && lookups && (
            <>
              <h2>Change stage or status</h2>
              <form className="card" onSubmit={onSave}>
                <div className="filters">
                  <div>
                    <label htmlFor="stage">Stage</label>
                    <select id="stage" value={stage} onChange={(e) => setStage(e.target.value)}>
                      {lookups.stages.map((s) => <option key={s.code} value={s.code}>{s.name}</option>)}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="status">Status</label>
                    <select id="status" value={status} onChange={(e) => setStatus(e.target.value)}>
                      {lookups.statuses.map((s) => <option key={s.code} value={s.code}>{s.name}</option>)}
                    </select>
                  </div>
                </div>
                <label htmlFor="reason">Reason (kept in the history and audit log)</label>
                <textarea id="reason" rows={2} required minLength={3} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
                <button type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save change'}</button>
                {saveMsg && <p className={saveMsg.ok ? 'success' : 'error'}>{saveMsg.text}</p>}
              </form>
            </>
          )}

          {activity && (
            <>
              <h2>Recent activity (audit log)</h2>
              {activity.length === 0 ? (
                <EmptyState title="Nothing yet">No recorded changes for this business.</EmptyState>
              ) : (
                <div className="card">
                  <ul className="activity">
                    {activity.map((a, i) => (
                      <li key={i}>
                        <time dateTime={a.at}>{formatDateTimeIST(a.at)}</time>
                        <span className="wrap">{actionText(a.action)} <span className="muted">· {a.actor}</span></span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </>
          )}

          <h2>Stage and status history</h2>
          {biz.history.length === 0 ? (
            <p className="card muted">No changes yet. Every business starts as Proposed / Idea.</p>
          ) : (
            <>
              <div className="card table-card desktop-only">
                <table>
                  <thead>
                    <tr>
                      <th scope="col">When (IST)</th>
                      <th scope="col">Stage</th>
                      <th scope="col">Status</th>
                      <th scope="col">Reason</th>
                      <th scope="col">By</th>
                    </tr>
                  </thead>
                  <tbody>
                    {biz.history.map((h, i) => (
                      <tr key={i}>
                        <td>{formatDateTimeIST(h.changedAt)}</td>
                        <td>{h.fromStage} → {h.toStage}</td>
                        <td>{h.fromStatus} → {h.toStatus}</td>
                        <td className="wrap">{h.reason}</td>
                        <td>{h.changedBy}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {/* Phones: one card per change instead of a 5-column table. */}
              <ol className="biz-cards mobile-only" aria-label="Stage and status changes">
                {biz.history.map((h, i) => (
                  <li key={i} className="biz-card">
                    <dl className="kv">
                      <dt>When (IST)</dt><dd>{formatDateTimeIST(h.changedAt)}</dd>
                      <dt>Stage</dt><dd>{h.fromStage} → {h.toStage}</dd>
                      <dt>Status</dt><dd>{h.fromStatus} → {h.toStatus}</dd>
                      <dt>Reason</dt><dd className="wrap">{h.reason}</dd>
                      <dt>By</dt><dd>{h.changedBy}</dd>
                    </dl>
                  </li>
                ))}
              </ol>
            </>
          )}
        </>
      )}
    </>
  );
}
