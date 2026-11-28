'use client';

// AI Gateway (Phase 4): providers and their status, models, routing table, budgets, usage,
// the "Stop all AI" kill switch, and a box to try the OFFLINE test model.
// Free only, paid spend cap ₹0. No real AI provider can run in Phase 4.
// Every founder change needs a reason and is written to the audit log.

import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import {
  formatDateTimeIST,
  formatINR,
  type AiBudgetView,
  type AiModelView,
  type AiOverview,
  type AiProviderView,
  type AiRunResult,
  type BusinessSummary,
} from '@aibos/shared';
import { api, ApiError, isUnauthenticated } from '../../lib/api';
import { EmptyState, Label } from '../../lib/ui';
import { can, useMe } from '../../lib/useMe';

const PERIOD: Record<string, string> = { per_task: 'Per task', daily: 'Per day (IST)', monthly: 'Per month (IST)' };
const STATUS_TEXT: Record<string, string> = {
  success: 'Done',
  error: 'Failed',
  blocked_by_limit: 'Stopped: over a limit',
  blocked_by_policy: 'Blocked',
};
const SAMPLE_INPUT = 'SYNTHETIC: A made-up tea shop wants more weekday customers. Ideas so far: a loyalty card and a student discount.';

function errorText(err: unknown, fallback: string): string {
  if (err instanceof ApiError) {
    if (err.code === 'founder_mfa_required') return 'Only the founder, logged in with the authenticator code, can do this.';
    if (err.code === 'paid_spend_blocked') return 'The paid spending cap is ₹0 in Phase 4.';
    if (err.code === 'paid_model_blocked') return 'Paid models cannot be switched on in Phase 4.';
    if (err.code === 'no_change') return 'Nothing changed.';
    if (err.code === 'forbidden') return 'You do not have permission for this.';
  }
  return fallback;
}

function n(v: number | null): string {
  return v === null ? '—' : new Intl.NumberFormat('en-IN').format(v);
}

function stateClass(p: AiProviderView): string {
  if (p.state === 'READY (OFFLINE)' || p.state === 'READY') return 'approved';
  if (p.state === 'NOT CONNECTED') return 'expired';
  return 'pending';
}

export default function AiGatewayPage() {
  const router = useRouter();
  const me = useMe();
  const manage = can(me, 'ai.manage') && !!me?.isFounder;
  const [data, setData] = useState<AiOverview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [flash, setFlash] = useState<string | null>(null);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    api<AiOverview>('/ai/overview')
      .then((d) => {
        setData(d);
        setError(null);
      })
      .catch((err) => {
        if (isUnauthenticated(err)) router.replace('/login');
        else if (err instanceof ApiError && err.status === 403) setError('You do not have permission to view the AI Gateway.');
        else setError('Could not load the AI Gateway.');
      });
  }, [reload, router]);

  const refresh = (msg?: string) => {
    if (msg) setFlash(msg);
    setReload((x) => x + 1);
  };

  return (
    <>
      <div className="page-head">
        <div>
          <h1>AI Gateway</h1>
          <p className="muted">The only door AI uses in AI-BOS. Every call is checked, limited and logged. Times in IST, money in INR.</p>
        </div>
      </div>
      <p className="notice warn">
        <strong>Free only. Paid spending cap ₹0.</strong> In Phase 4 no real AI provider is connected: only the built-in
        <strong> Test model (no AI)</strong> runs. It gives fixed, made-up answers, uses no internet and costs ₹0.
      </p>
      {flash && <p className="success" role="status">{flash}</p>}
      {error && <p className="error" role="alert">{error}</p>}
      {!data && !error && <p className="muted">Loading…</p>}
      {data && (
        <>
          <KillSwitch data={data} manage={manage} onDone={refresh} />
          <TryBox data={data} manage={manage} onDone={() => refresh()} />
          <Totals data={data} />
          <Providers providers={data.providers} manage={manage} onDone={refresh} />
          <Routing data={data} />
          <Models models={data.models} usdToInr={data.usdToInrEstimate} />
          <Budgets budgets={data.budgets} manage={manage} onDone={refresh} />
          <Usage data={data} />
        </>
      )}
    </>
  );
}

function ReasonField({ id, value, onChange, label }: { id: string; value: string; onChange: (v: string) => void; label?: string }) {
  return (
    <>
      <label htmlFor={id}>{label ?? 'Reason (required, kept in the audit log)'}</label>
      <input id={id} value={value} maxLength={500} onChange={(e) => onChange(e.target.value)} />
    </>
  );
}

function KillSwitch({ data, manage, onDone }: { data: AiOverview; manage: boolean; onDone: (m: string) => void }) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const engaged = data.killSwitch.engaged;
  async function toggle() {
    if (reason.trim().length < 3) return setMsg('Please give a reason (at least 3 characters).');
    setBusy(true);
    setMsg(null);
    try {
      await api('/ai/kill-switch', { method: 'POST', body: { engaged: !engaged, reason } });
      setReason('');
      onDone(engaged ? 'AI resumed. Recorded in the audit log.' : 'All AI stopped. Recorded in the audit log.');
    } catch (err) {
      setMsg(errorText(err, 'Could not change the kill switch.'));
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className={`card kill${engaged ? ' engaged' : ''}`} aria-labelledby="ks-h">
      <div className="row">
        <div style={{ minWidth: 0, flex: '1 1 18rem' }}>
          <h2 id="ks-h" style={{ margin: 0 }}>Kill switch</h2>
          <p style={{ margin: '0.3rem 0 0' }}>
            {engaged ? (
              <>
                <strong className="danger-text">ALL AI IS STOPPED.</strong> Every call is refused, even the test model.
                {data.killSwitch.engagedBy && <> Stopped by {data.killSwitch.engagedBy} on {formatDateTimeIST(data.killSwitch.engagedAt)}.</>}
                {data.killSwitch.reason && <> Reason: <span className="wrap">{data.killSwitch.reason}</span></>}
              </>
            ) : (
              <>AI is allowed (free providers only). Press <strong>Stop all AI</strong> to refuse every call at once.</>
            )}
          </p>
        </div>
        <span className={`pill ${engaged ? 'rejected' : 'approved'}`}>{engaged ? 'Stopped' : 'Running'}</span>
      </div>
      {manage && (
        <div className="kill-form">
          <div style={{ minWidth: 0, flex: '1 1 16rem' }}>
            <ReasonField id="ks-reason" value={reason} onChange={setReason} />
          </div>
          <button type="button" className={engaged ? '' : 'danger'} disabled={busy} onClick={toggle}>
            {engaged ? 'Resume AI' : 'Stop all AI'}
          </button>
        </div>
      )}
      {msg && <p className="error" role="alert">{msg}</p>}
    </section>
  );
}

function TryBox({ data, manage, onDone }: { data: AiOverview; manage: boolean; onDone: () => void }) {
  const [taskType, setTaskType] = useState('summarization');
  const [input, setInput] = useState(SAMPLE_INPUT);
  const [business, setBusiness] = useState('BUS-001');
  const [businesses, setBusinesses] = useState<Array<{ code: string; name: string }>>([]);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<AiRunResult | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    api<{ businesses: BusinessSummary[] }>('/businesses')
      .then((r) => setBusinesses(r.businesses.map((b) => ({ code: b.code, name: b.name }))))
      .catch(() => undefined);
  }, []);

  async function runIt() {
    setBusy(true);
    setMsg(null);
    setResult(null);
    try {
      const r = await api<AiRunResult>('/ai/run', { method: 'POST', body: { taskType, input, business, provider: 'test', dataClass: 'synthetic' } });
      setResult(r);
    } catch (err) {
      if (err instanceof ApiError && [409, 423, 502].includes(err.status)) {
        // Blocked / failed calls come back as a result body with a reason; show it plainly.
        setMsg(
          err.status === 423
            ? 'All AI is stopped by the kill switch. Nothing was run.'
            : err.status === 502
              ? 'The answer was rejected (wrong format) or the model failed. Nothing was used.'
              : 'Blocked: the test model is disabled or not allowed. Nothing was run.',
        );
      } else setMsg(errorText(err, 'Could not run the test model.'));
    } finally {
      setBusy(false);
      onDone();
    }
  }

  return (
    <section className="card" aria-labelledby="try-h" style={{ marginTop: '1rem' }}>
      <h2 id="try-h" style={{ marginTop: 0 }}>Try the test model</h2>
      <p className="muted small-text" style={{ marginTop: 0 }}>
        Sends your text to the built-in <strong>Test model (no AI)</strong> through the full gateway: checks, limits, logging.
        Use made-up text only. The text itself is not stored: only a fingerprint (SHA-256) and its length.
      </p>
      {!manage && <p className="muted">Only the founder can run the gateway.</p>}
      {manage && (
        <>
          <div className="form-grid">
            <div>
              <label htmlFor="try-task">Task type</label>
              <select id="try-task" value={taskType} onChange={(e) => setTaskType(e.target.value)}>
                {data.taskTypes.map((t) => <option key={t.code} value={t.code}>{t.label}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="try-biz">Business (for the usage log)</label>
              <select id="try-biz" value={business} onChange={(e) => setBusiness(e.target.value)}>
                {businesses.length === 0 && <option value="BUS-001">BUS-001</option>}
                {businesses.map((b) => <option key={b.code} value={b.code}>{b.code} · {b.name}</option>)}
              </select>
            </div>
            <div className="span-all">
              <label htmlFor="try-input">Text (synthetic only, up to 8,000 characters)</label>
              <textarea id="try-input" rows={3} maxLength={8000} value={input} onChange={(e) => setInput(e.target.value)} />
            </div>
          </div>
          <div className="btn-row">
            <button type="button" disabled={busy || data.killSwitch.engaged} onClick={runIt}>{busy ? 'Running…' : 'Run test model'}</button>
            {data.killSwitch.engaged && <span className="muted small-text">Disabled while all AI is stopped.</span>}
          </div>
        </>
      )}
      {msg && <p className="error" role="alert">{msg}</p>}
      {result && <RunResult r={result} />}
    </section>
  );
}

function RunResult({ r }: { r: AiRunResult }) {
  if (r.status !== 'ok') {
    return (
      <div className="result" role="status">
        <p style={{ margin: 0 }}><strong>{r.status === 'needs_approval' ? 'Stopped before running' : 'Not run'}:</strong> {r.message}</p>
        {r.status === 'needs_approval' && <p className="small-text" style={{ margin: '0.4rem 0 0' }}>An approval request was opened. See <a href="/approvals">Approvals</a>.</p>}
      </div>
    );
  }
  return (
    <div className="result" role="status">
      <div className="row" style={{ gap: '0.5rem' }}>
        <strong>Answer from {r.modelName}</strong>
        <span className="btn-row" style={{ gap: '0.4rem' }}>
          {r.requiresHumanReview && <span className="pill pending">Needs human review</span>}
          <span className="pill">Not AI: fixed test answer</span>
        </span>
      </div>
      <pre className="json">{JSON.stringify(r.output, null, 2)}</pre>
      <dl className="kv">
        <dt>Tokens</dt>
        <dd>{n(r.usage.inputTokens)} in · {n(r.usage.outputTokens)} out <Label kind={r.usage.label} /></dd>
        <dt>Cost</dt>
        <dd>{formatINR(r.cost.amountInr)} <Label kind="ESTIMATE" /></dd>
        <dt>Request ID</dt>
        <dd className="mono">{r.requestUid}</dd>
      </dl>
    </div>
  );
}

function Totals({ data }: { data: AiOverview }) {
  const t = data.totals;
  return (
    <>
      <div className="section-head"><h2>Today (IST)</h2></div>
      <div className="tiles">
        <div className="tile">
          <div className="tile-top"><span className="tile-label">Gateway calls</span><Label kind="ACTUAL" /></div>
          <span className={`tile-value${t.callsToday ? '' : ' none'}`}>{t.callsToday ? n(t.callsToday) : 'Nothing yet'}</span>
          {t.blockedToday > 0 && <span className="tile-note">{n(t.blockedToday)} blocked or stopped</span>}
        </div>
        <div className="tile">
          <div className="tile-top"><span className="tile-label">Tokens used</span><Label kind="ESTIMATE" /></div>
          <span className={`tile-value${t.tokensToday ? '' : ' none'}`}>{t.tokensToday ? n(t.tokensToday) : 'Nothing yet'}</span>
          <span className="tile-note">Counted from logged calls; sizes are estimates</span>
        </div>
        <div className="tile">
          <div className="tile-top"><span className="tile-label">AI cost</span><Label kind="ESTIMATE" /></div>
          <span className="tile-value">{formatINR(t.costTodayInr)}</span>
          <span className="tile-note">Paid spending cap {formatINR(data.paidSpendCapInr)}</span>
        </div>
        <div className="tile">
          <div className="tile-top"><span className="tile-label">Live AI calls</span><Label kind="ACTUAL" /></div>
          <span className="tile-value none">{data.liveCallsAllowed ? 'On' : 'Off'}</span>
          <span className="tile-note">Stays off until Gate G4</span>
        </div>
      </div>
    </>
  );
}

function Providers({ providers, manage, onDone }: { providers: AiProviderView[]; manage: boolean; onDone: (m: string) => void }) {
  return (
    <>
      <div className="section-head">
        <h2>Providers</h2>
        <span className="muted small-text">A real provider needs 3 locks open: you enable it, its key is in the server settings, and AI_LIVE_CALLS=on.</span>
      </div>
      <ul className="item-list cards-2">
        {providers.map((p) => <ProviderCard key={p.code} p={p} manage={manage} onDone={onDone} />)}
      </ul>
    </>
  );
}

function ProviderCard({ p, manage, onDone }: { p: AiProviderView; manage: boolean; onDone: (m: string) => void }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  async function save() {
    if (reason.trim().length < 3) return setMsg('Please give a reason (at least 3 characters).');
    setBusy(true);
    setMsg(null);
    try {
      await api(`/ai/providers/${p.code}`, { method: 'POST', body: { enabled: !p.enabled, reason } });
      setOpen(false);
      setReason('');
      onDone(`${p.name} ${p.enabled ? 'disabled' : 'enabled'}. Recorded in the audit log.${!p.enabled && !p.offline ? ' It still cannot run without its key and AI_LIVE_CALLS=on.' : ''}`);
    } catch (err) {
      setMsg(errorText(err, 'Could not change the provider.'));
    } finally {
      setBusy(false);
    }
  }
  return (
    <li className="item">
      <div className="row" style={{ alignItems: 'flex-start', gap: '0.5rem' }}>
        <p className="item-title" style={{ flex: '1 1 12rem' }}>{p.name}</p>
        <span className={`pill ${stateClass(p)}`}>{p.state}</span>
      </div>
      <p className="small-text" style={{ margin: '0.35rem 0' }}>{p.stateHelp}</p>
      <div className="item-meta">
        <span>{p.enabled ? 'Enabled' : 'Disabled'}</span>
        <span>{p.offline ? 'Offline, built in' : p.type === 'local' ? 'Runs on your computer' : p.type === 'aggregator' ? 'Router (many models)' : 'Cloud service'}</span>
        {p.settingName && <span>Setting {p.settingName}: {p.keyPresent ? 'set (hidden)' : 'not set'}</span>}
        <span>{p.modelCount} model{p.modelCount === 1 ? '' : 's'}</span>
        {p.dataPolicyUrl && <span><a href={p.dataPolicyUrl} target="_blank" rel="noreferrer noopener">Data terms</a></span>}
      </div>
      {manage && !open && (
        <button type="button" className="secondary small" style={{ marginTop: '0.6rem' }} onClick={() => setOpen(true)}>
          {p.enabled ? 'Disable' : 'Enable'}
        </button>
      )}
      {manage && open && (
        <div>
          <ReasonField id={`pr-${p.code}`} value={reason} onChange={setReason} />
          <div className="btn-row">
            <button type="button" className={p.enabled ? 'danger' : ''} disabled={busy} onClick={save}>{p.enabled ? 'Disable provider' : 'Enable provider'}</button>
            <button type="button" className="secondary" style={{ marginTop: '0.75rem' }} onClick={() => { setOpen(false); setMsg(null); }}>Cancel</button>
          </div>
        </div>
      )}
      {msg && <p className="error" role="alert">{msg}</p>}
    </li>
  );
}

function Routing({ data }: { data: AiOverview }) {
  const model = (m: { name: string } | null) => (m ? m.name : 'No allowed model');
  return (
    <>
      <div className="section-head">
        <h2>Routing</h2>
        <span className="muted small-text">Task → what it needs → cheapest allowed model. Fallbacks always have the same abilities.</span>
      </div>
      <div className="card table-card desktop-only">
        <table>
          <thead>
            <tr><th>Task</th><th>Needs</th><th>Uses now</th><th>Fallback</th><th>Human review</th></tr>
          </thead>
          <tbody>
            {data.routing.map((r) => (
              <tr key={r.taskType}>
                <td className="wrap-first"><strong>{r.label}</strong><br /><span className="muted small-text">{r.description}</span></td>
                <td><Caps caps={r.capabilities} /></td>
                <td>{model(r.primary)}</td>
                <td>{r.fallbacks.length ? r.fallbacks.map((f) => f.name).join(', ') : <span className="muted">None</span>}</td>
                <td>{r.humanReview ? <span className="pill pending">{r.sensitive ? 'Always (sensitive)' : 'Yes'}</span> : 'No'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ul className="item-list mobile-only">
        {data.routing.map((r) => (
          <li key={r.taskType} className="item">
            <div className="row" style={{ gap: '0.5rem' }}>
              <p className="item-title">{r.label}</p>
              {r.humanReview && <span className="pill pending">{r.sensitive ? 'Always review' : 'Review'}</span>}
            </div>
            <p className="small-text muted" style={{ margin: '0.2rem 0' }}>{r.description}</p>
            <Caps caps={r.capabilities} />
            <dl className="kv">
              <dt>Uses now</dt><dd>{model(r.primary)}</dd>
              <dt>Fallback</dt><dd>{r.fallbacks.length ? r.fallbacks.map((f) => f.name).join(', ') : 'None'}</dd>
            </dl>
          </li>
        ))}
      </ul>
    </>
  );
}

function Caps({ caps }: { caps: string[] }) {
  return (
    <span className="caps">
      {caps.map((c) => <span key={c} className="badge">{c.replace('_', ' ')}</span>)}
    </span>
  );
}

function price(v: string | null): string {
  if (v === null) return '?';
  return `$${Number(v).toFixed(Number(v) < 0.1 && Number(v) > 0 ? 3 : 2)}`;
}

function Models({ models, usdToInr }: { models: AiModelView[]; usdToInr: string }) {
  return (
    <>
      <div className="section-head">
        <h2>Models</h2>
        <span className="muted small-text">Prices are USD per 1 million tokens for the PAID tier, copied from the provider strategy (23 Nov 2026), not re-checked. AI-BOS uses free tiers only (₹0). 1 USD ≈ ₹{usdToInr} (estimate).</span>
      </div>
      <ul className="item-list cards-2">
        {models.map((m) => (
          <li key={m.id} className="item">
            <div className="row" style={{ alignItems: 'flex-start', gap: '0.5rem' }}>
              <p className="item-title" style={{ flex: '1 1 12rem' }}>{m.name}</p>
              <span className={`pill ${m.paid ? 'rejected' : 'approved'}`}>{m.paid ? 'Paid' : m.local ? 'Free (local)' : 'Free tier'}</span>
            </div>
            <p className="small-text mono wrap" style={{ margin: '0.25rem 0' }}>{m.provider} · {m.modelId}</p>
            <Caps caps={m.capabilities} />
            <dl className="kv">
              <dt>Price</dt>
              <dd>
                {m.local && !m.paid ? '₹0 (no per-token charge)' : <>{price(m.inputPriceUsd)} in / {price(m.outputPriceUsd)} out</>}{' '}
                {!(m.local && !m.paid) && m.priceLabel === 'UNVERIFIED' && (
                  <span className="dlabel unverified" title="Copied from the provider strategy document, not re-checked on the provider's page">
                    UNVERIFIED<span className="sr-only"> (price not re-checked)</span>
                  </span>
                )}
                {!(m.local && !m.paid) && m.priceLabel === 'VERIFIED' && <span className="muted small-text"> checked {m.verifiedOn}</span>}
              </dd>
              <dt>Status</dt>
              <dd>{m.blockedReason ? <span className="muted">{m.blockedReason}</span> : <span className="ok-text">Can be used</span>}</dd>
            </dl>
          </li>
        ))}
      </ul>
    </>
  );
}

function Budgets({ budgets, manage, onDone }: { budgets: AiBudgetView[]; manage: boolean; onDone: (m: string) => void }) {
  return (
    <>
      <div className="section-head">
        <h2>Budgets</h2>
        <span className="muted small-text">A call that would go over a limit is stopped before it runs and becomes an approval request.</span>
      </div>
      {budgets.length === 0 ? (
        <EmptyState title="No limits">Every call would be refused without limits.</EmptyState>
      ) : (
        <ul className="item-list cards-3">
          {budgets.map((b) => <BudgetCard key={b.id} b={b} manage={manage} onDone={onDone} />)}
        </ul>
      )}
    </>
  );
}

function BudgetCard({ b, manage, onDone }: { b: AiBudgetView; manage: boolean; onDone: (m: string) => void }) {
  const [open, setOpen] = useState(false);
  const [tokens, setTokens] = useState(String(b.maxTokens ?? ''));
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const pct = b.maxTokens && b.period !== 'per_task' ? Math.min(100, Math.round((b.usedTokens / b.maxTokens) * 100)) : null;
  async function save() {
    const v = Number(tokens);
    if (!Number.isInteger(v) || v < 1) return setMsg('Enter a whole number of tokens (1 or more).');
    if (reason.trim().length < 3) return setMsg('Please give a reason (at least 3 characters).');
    setBusy(true);
    setMsg(null);
    try {
      await api(`/ai/budgets/${b.id}`, { method: 'PATCH', body: { maxTokens: v, reason } });
      setOpen(false);
      setReason('');
      onDone('Budget changed. Recorded in the audit log.');
    } catch (err) {
      setMsg(errorText(err, 'Could not change the budget.'));
    } finally {
      setBusy(false);
    }
  }
  const scope = b.scope === 'global' ? 'All businesses' : b.scope === 'business' ? b.businessCode : `Agent ${b.agentId}`;
  return (
    <li className="item">
      <div className="row" style={{ gap: '0.5rem' }}>
        <p className="item-title">{PERIOD[b.period]}</p>
        <span className="pill">{scope}</span>
      </div>
      <dl className="kv">
        <dt>Paid spend</dt><dd>{formatINR(b.maxCostInr ?? '0')} max</dd>
        <dt>Tokens</dt><dd>{n(b.maxTokens)} max{b.period === 'per_task' ? ' per call' : ''}</dd>
        {b.period !== 'per_task' && (
          <>
            <dt>Used</dt>
            <dd>{n(b.usedTokens)} tokens{pct !== null ? ` (${pct}%)` : ''} · {formatINR(b.usedCostInr)} <Label kind="ESTIMATE" /></dd>
          </>
        )}
        <dt>When reached</dt><dd>{b.hardStop ? 'Stop and ask the founder' : 'Warn only'}{b.active ? '' : ' (limit off)'}</dd>
      </dl>
      {manage && !open && <button type="button" className="secondary small" style={{ marginTop: '0.6rem' }} onClick={() => setOpen(true)}>Change token limit</button>}
      {manage && open && (
        <div>
          <label htmlFor={`bt-${b.id}`}>Token limit</label>
          <input id={`bt-${b.id}`} inputMode="numeric" value={tokens} onChange={(e) => setTokens(e.target.value.replace(/[^0-9]/g, ''))} />
          <ReasonField id={`br-${b.id}`} value={reason} onChange={setReason} />
          <p className="muted small-text" style={{ margin: '0.4rem 0 0' }}>The money limit stays ₹0 in Phase 4.</p>
          <div className="btn-row">
            <button type="button" disabled={busy} onClick={save}>Save</button>
            <button type="button" className="secondary" style={{ marginTop: '0.75rem' }} onClick={() => { setOpen(false); setMsg(null); }}>Cancel</button>
          </div>
        </div>
      )}
      {msg && <p className="error" role="alert">{msg}</p>}
    </li>
  );
}

function Usage({ data }: { data: AiOverview }) {
  return (
    <>
      <div className="section-head">
        <h2>Recent AI calls</h2>
        <span className="muted small-text">Last 50. Text is never stored: only its fingerprint and length.</span>
      </div>
      {data.usage.length === 0 ? (
        <EmptyState title="Nothing yet">No AI calls have been made. Try the test model above.</EmptyState>
      ) : (
        <ul className="item-list">
          {data.usage.map((u) => (
            <li key={u.requestUid} className="item">
              <div className="row" style={{ gap: '0.5rem' }}>
                <p className="item-title">{data.taskTypes.find((t) => t.code === u.taskType)?.label ?? u.taskType ?? 'Unknown task'}</p>
                <span className={`pill ${u.status === 'success' ? 'approved' : u.status === 'error' ? 'rejected' : 'pending'}`}>{STATUS_TEXT[u.status] ?? u.status}</span>
              </div>
              <div className="item-meta">
                <span>{formatDateTimeIST(u.at)}</span>
                <span>{u.businessCode}</span>
                <span>{u.model ? `${u.provider} · ${u.model}` : 'No model used'}</span>
                <span>Data: {u.dataClass}</span>
                {u.status === 'success' && <span>{n(u.inputTokens + u.outputTokens)} tokens (est.) · {formatINR(u.costInr)} est.</span>}
                {u.errorCode && <span>Reason: {u.errorCode.replace(/_/g, ' ')}</span>}
                {u.wasFallback && <span>Fallback (attempt {u.attempt})</span>}
                {u.humanReview && <span>Needs human review</span>}
                {u.approvalUid && <span><a href="/approvals">Approval request</a></span>}
                {u.promptSha256 && <span className="mono">Text fingerprint {u.promptSha256.slice(0, 12)}… ({n(u.promptChars)} chars)</span>}
              </div>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
