'use client';

// Approval centre: requests waiting for the founder, decided ones and expired ones.
// Approve or reject needs a reason. A decision is RECORDED ONLY: AI-BOS does not pay, buy,
// publish, send or deploy anything in Phase 3. Expired requests cannot be decided.

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { formatDateTimeIST, formatINR, type ApprovalSummary, type ApprovalView, type BusinessSummary } from '@aibos/shared';
import { api, ApiError, isUnauthenticated } from '../../lib/api';
import { EmptyState, Label } from '../../lib/ui';

interface ListResponse {
  view: ApprovalView;
  count: number;
  truncated: boolean;
  approvals: ApprovalSummary[];
}

const VIEWS: Array<{ code: ApprovalView; name: string }> = [
  { code: 'pending', name: 'Pending' },
  { code: 'decided', name: 'Decided' },
  { code: 'expired', name: 'Expired' },
];

const EMPTY: Record<ApprovalView, { title: string; text: string }> = {
  pending: { title: 'Nothing yet', text: 'No approval requests are waiting for you. In later phases, AI agents will ask here before spending, publishing or sending anything.' },
  decided: { title: 'Nothing yet', text: 'You have not approved or rejected anything yet.' },
  expired: { title: 'Nothing expired', text: 'Requests that pass their expiry time without a decision are listed here.' },
};

const ACTION_NAMES: Record<string, string> = {
  financial_transaction: 'Payment', software_purchase: 'Software purchase', paid_api_activation: 'Paid API activation',
  bulk_communication: 'Bulk communication', external_message: 'External message', contract: 'Contract',
  pricing_change: 'Pricing change', production_deployment: 'Production deployment', record_deletion: 'Record deletion',
  permission_change: 'Permission change', security_config_change: 'Security setting change', regulated_decision: 'Regulated decision',
  cost_limit_exceeded: 'Cost limit exceeded', publish_content: 'Publish content', paid_campaign: 'Paid campaign',
  business_status_change: 'Business status change', other: 'Other',
};

function timeLeft(expiresAt: string | null): string {
  if (!expiresAt) return 'No expiry';
  const ms = new Date(expiresAt).getTime() - Date.now();
  if (ms <= 0) return `Expired ${formatDateTimeIST(expiresAt)}`;
  const h = Math.floor(ms / 3600_000);
  const left = h >= 48 ? `${Math.floor(h / 24)} days` : h >= 1 ? `${h} h` : `${Math.max(1, Math.floor(ms / 60_000))} min`;
  return `Expires in ${left} (${formatDateTimeIST(expiresAt)})`;
}

export default function ApprovalsPage() {
  const router = useRouter();
  const [view, setView] = useState<ApprovalView>('pending');
  const [business, setBusiness] = useState('');
  const [businesses, setBusinesses] = useState<Array<{ code: string; name: string }>>([]);
  const [data, setData] = useState<ListResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [flash, setFlash] = useState<string | null>(null);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    api<{ businesses: BusinessSummary[] }>('/businesses')
      .then((r) => setBusinesses(r.businesses.map((b) => ({ code: b.code, name: b.name }))))
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    setData(null);
    const q = new URLSearchParams({ view });
    if (business) q.set('business', business);
    api<ListResponse>(`/approvals?${q.toString()}`)
      .then((d) => {
        setData(d);
        setError(null);
      })
      .catch((err) => {
        if (isUnauthenticated(err)) router.replace('/login');
        else setError('Could not load approvals.');
      });
  }, [view, business, reload, router]);

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Approvals</h1>
          <p className="muted">Anything sensitive waits here for your decision. Times in IST, amounts in INR.</p>
        </div>
      </div>
      <p className="notice warn">
        <strong>Recording only.</strong> Approving or rejecting writes your decision and reason to the audit log.
        It does not pay, buy, publish, send or deploy anything. Requests from AI agents can never be approved by an agent.
      </p>
      {flash && <p className="success" role="status">{flash}</p>}

      <div className="row" style={{ marginBottom: '0.9rem' }}>
        <div className="segmented" role="group" aria-label="Which approvals">
          {VIEWS.map((v) => (
            <button key={v.code} type="button" aria-pressed={view === v.code} onClick={() => { setFlash(null); setView(v.code); }}>
              {v.name}
            </button>
          ))}
        </div>
        <div style={{ minWidth: 0, flex: '0 1 320px' }}>
          <label htmlFor="a-business" className="sr-only">Business</label>
          <select id="a-business" value={business} onChange={(e) => setBusiness(e.target.value)}>
            <option value="">All businesses</option>
            {businesses.map((b) => <option key={b.code} value={b.code}>{b.code} · {b.name}</option>)}
          </select>
        </div>
      </div>

      {error && <p className="error" role="alert">{error}</p>}
      {!data && !error && <p className="muted">Loading…</p>}
      {data && data.approvals.length === 0 && (
        <EmptyState title={business ? 'None for this business' : EMPTY[view].title}>{EMPTY[view].text}</EmptyState>
      )}
      {data && data.approvals.length > 0 && (
        <ul className="item-list" aria-label={`${VIEWS.find((v) => v.code === view)?.name} approvals`}>
          {data.approvals.map((a) => (
            <ApprovalCard
              key={a.uid}
              a={a}
              onDecided={(text) => {
                setFlash(text);
                setReload((n) => n + 1);
              }}
            />
          ))}
        </ul>
      )}
    </>
  );
}

function ApprovalCard({ a, onDecided }: { a: ApprovalSummary; onDecided: (text: string) => void }) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const reasonId = `reason-${a.uid}`;

  async function decide(decision: 'approve' | 'reject') {
    if (reason.trim().length < 3) {
      setMsg('Please give a reason (at least 3 characters). It is kept in the audit log.');
      return;
    }
    setBusy(true);
    setMsg(null);
    try {
      await api(`/approvals/${a.uid}/decision`, { method: 'POST', body: { decision, reason } });
      onDecided(`${decision === 'approve' ? 'Approved' : 'Rejected'}: “${a.title}”. Recorded in the audit log; nothing was executed.`);
    } catch (err) {
      const code = err instanceof ApiError ? err.code : '';
      setMsg(
        code === 'expired' ? 'This request has expired and can no longer be decided.'
          : code === 'already_decided' ? 'This request was already decided.'
            : code === 'forbidden' ? 'You are not allowed to decide this request.'
              : 'Could not record the decision.',
      );
      if (code === 'expired' || code === 'already_decided') onDecided('The list was refreshed.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <li className="item">
      <div className="row" style={{ alignItems: 'flex-start' }}>
        <p className="item-title" style={{ flex: '1 1 16rem' }}>
          {a.title} {a.dataLabel === 'SAMPLE' && <Label kind="SAMPLE" />}
        </p>
        <span className={`pill ${a.status}`}>{a.status[0]!.toUpperCase() + a.status.slice(1)}</span>
      </div>
      <p className="wrap" style={{ margin: '0.4rem 0' }}>{a.summary}</p>
      <div className="item-meta">
        <span><Link href={`/businesses/${a.business.code}`}>{a.business.code}</Link> · {a.business.name}</span>
        <span>{ACTION_NAMES[a.actionType] ?? a.actionType}</span>
        {a.amount && <span>Requested amount {formatINR(a.amount)}{a.currency && a.currency !== 'INR' ? ` (${a.currency})` : ''}</span>}
        <span>Asked by {a.requestedBy} · {formatDateTimeIST(a.requestedAt)}</span>
        {a.status === 'pending' && <span>{timeLeft(a.expiresAt)}</span>}
        {a.status === 'expired' && <span>Expired {formatDateTimeIST(a.expiresAt)}</span>}
      </div>
      {a.decidedAt && (
        <p className="small-text" style={{ margin: '0.5rem 0 0' }}>
          {a.status === 'approved' ? 'Approved' : a.status === 'rejected' ? 'Rejected' : 'Closed'} by {a.decidedBy ?? 'unknown'} on {formatDateTimeIST(a.decidedAt)}
          {a.decisionNote ? <> · Reason: <span className="wrap">{a.decisionNote}</span></> : null}
        </p>
      )}
      {a.status === 'pending' && !a.canDecide && (
        <p className="muted small-text" style={{ margin: '0.5rem 0 0' }}>You cannot decide this request (for example, nobody can approve their own request).</p>
      )}
      {a.canDecide && (
        <div style={{ marginTop: '0.6rem' }}>
          <label htmlFor={reasonId}>Reason for your decision (required, kept in the audit log)</label>
          <textarea id={reasonId} rows={2} maxLength={1000} value={reason} onChange={(e) => setReason(e.target.value)} />
          <div className="btn-row">
            <button type="button" disabled={busy} onClick={() => decide('approve')}>Approve</button>
            <button type="button" className="danger" disabled={busy} onClick={() => decide('reject')}>Reject</button>
          </div>
          {msg && <p className="error" role="alert">{msg}</p>}
        </div>
      )}
    </li>
  );
}
