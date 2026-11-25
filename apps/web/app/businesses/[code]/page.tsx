'use client';

// One business: facts, metric slots (all NOT CONNECTED until real data sources exist),
// status history, and - for the founder only - a form to change stage/status (audited).

import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useEffect, useState, type FormEvent } from 'react';
import { formatDateTimeIST, type BusinessDetail, type CurrentUser, type Lookups } from '@aibos/shared';
import { api, ApiError, isUnauthenticated } from '../../../lib/api';
import { SessionBar } from '../../../lib/SessionBar';

export default function BusinessDetailPage() {
  const router = useRouter();
  const params = useParams<{ code: string }>();
  const code = String(params.code ?? '');
  const [biz, setBiz] = useState<BusinessDetail | null>(null);
  const [lookups, setLookups] = useState<Lookups | null>(null);
  const [user, setUser] = useState<CurrentUser | null>(null);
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
      <SessionBar onUser={setUser} />
      <p><Link href="/businesses">← Back to portfolio</Link></p>
      {error && <p className="error">{error}</p>}
      {biz && (
        <>
          <h1>
            {biz.code} · {biz.name}{' '}
            {biz.isInternal && <span className="badge int">Internal</span>}
            {biz.isRegulated && <span className="badge reg">Regulated</span>}
          </h1>

          <div className="card">
            <dl className="facts">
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
                <div className="value nc">{m.display}</div>
              </div>
            ))}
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

          <h2>Stage and status history</h2>
          <div className="card" style={{ padding: 0 }}>
            <table>
              <thead>
                <tr><th>When (IST)</th><th>Stage</th><th>Status</th><th>Reason</th><th>By</th></tr>
              </thead>
              <tbody>
                {biz.history.length === 0 && (
                  <tr><td colSpan={5} className="muted">No changes yet. Every business starts as Proposed / Idea.</td></tr>
                )}
                {biz.history.map((h, i) => (
                  <tr key={i}>
                    <td>{formatDateTimeIST(h.changedAt)}</td>
                    <td>{h.fromStage} → {h.toStage}</td>
                    <td>{h.fromStatus} → {h.toStatus}</td>
                    <td>{h.reason}</td>
                    <td>{h.changedBy}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </>
  );
}
