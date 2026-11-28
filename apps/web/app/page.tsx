'use client';

// Founder home: what needs the founder today.
// Every number is counted from real AI-BOS records (ACTUAL). Demo rows are shown separately (SAMPLE).
// Money, leads and customers have no data source yet: shown as NOT CONNECTED, never as numbers.

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import {
  formatCount,
  formatDateTimeIST,
  formatINR,
  type ApprovalSummary,
  type DashboardResponse,
  type TaskSummary,
} from '@aibos/shared';
import { api, isUnauthenticated } from '../lib/api';
import { CountTile, EmptyState, Label, PlainTile, StatusPill, actionText } from '../lib/ui';

function todayIST(): string {
  return new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(new Date());
}

export default function HomePage() {
  const router = useRouter();
  const [d, setD] = useState<DashboardResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<DashboardResponse>('/dashboard')
      .then(setD)
      .catch((err) => {
        if (isUnauthenticated(err)) router.replace('/login');
        else setError('Could not load the dashboard.');
      });
  }, [router]);

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Today</h1>
          <p className="muted">{todayIST()} · India Standard Time</p>
        </div>
        {d && <p className="muted small-text">Counts as of {formatDateTimeIST(d.generatedAt)}</p>}
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      {!d && !error && <p className="muted">Loading…</p>}
      {d && <Dashboard d={d} />}
    </>
  );
}

function Dashboard({ d }: { d: DashboardResponse }) {
  const p = d.portfolio;
  const active = p.byStatus.find((s) => s.code === 'active')?.count ?? 0;
  const nonZeroStages = p.byStage.filter((s) => s.count > 0);
  const max = Math.max(1, ...nonZeroStages.map((s) => s.count));

  return (
    <>
      <h2 className="sr-only">Needs your attention</h2>
      <div className="tiles">
        {d.approvals && (
          <CountTile label="Waiting for approval" count={d.approvals.pending} href="/approvals" linkText="Open approvals" attention />
        )}
        {d.tasks && (
          <>
            <CountTile label="Overdue tasks" count={d.tasks.overdue} href="/tasks?overdue=1" linkText="See overdue tasks" attention />
            <CountTile label="Tasks due today (IST)" count={d.tasks.dueToday} href="/tasks" linkText="Open task board" />
            <CountTile label="Open tasks" count={d.tasks.open} href="/tasks" linkText="Open task board" />
          </>
        )}
      </div>

      <div className="two-col">
        {d.approvals && (
          <section aria-labelledby="h-approvals">
            <div className="section-head">
              <h2 id="h-approvals">Waiting for your decision</h2>
              <Link href="/approvals">All approvals</Link>
            </div>
            {d.approvals.top.length === 0 ? (
              <EmptyState title="Nothing yet">No approval requests are waiting. Requests from AI agents arrive here in later phases.</EmptyState>
            ) : (
              <ul className="item-list">
                {d.approvals.top.map((a) => <ApprovalItem key={a.uid} a={a} />)}
              </ul>
            )}
          </section>
        )}
        {d.tasks && (
          <section aria-labelledby="h-overdue">
            <div className="section-head">
              <h2 id="h-overdue">Overdue tasks</h2>
              <Link href="/tasks">Task board</Link>
            </div>
            {d.tasks.overdueTop.length === 0 ? (
              <EmptyState title="Nothing overdue">No open task is past its due time.</EmptyState>
            ) : (
              <ul className="item-list">
                {d.tasks.overdueTop.map((t) => <TaskItem key={t.uid} t={t} />)}
              </ul>
            )}
          </section>
        )}
      </div>

      <div className="section-head">
        <h2>Portfolio</h2>
        <Link href="/portfolio">Portfolio dashboard</Link>
      </div>
      <div className="tiles">
        <PlainTile label="Businesses in the registry" value={formatCount(p.total)} kind="ACTUAL" note={`${p.internal} internal · ${p.regulated} regulated`} />
        <PlainTile label="Active businesses" value={active > 0 ? formatCount(active) : 'None active yet'} kind="ACTUAL" note="Status “Active” in the registry" empty={active === 0} />
        {d.tasks && (
          <PlainTile
            label="Tasks completed / failed"
            value={d.tasks.completed.actual + d.tasks.failed.actual === 0 ? 'Nothing yet' : `${formatCount(d.tasks.completed.actual)} / ${formatCount(d.tasks.failed.actual)}`}
            kind="ACTUAL"
            empty={d.tasks.completed.actual + d.tasks.failed.actual === 0}
            note={d.tasks.completed.sample + d.tasks.failed.sample > 0 ? 'SAMPLE demo tasks not included' : 'All time'}
          />
        )}
      </div>
      {p.total > 0 && (
        <div className="card" style={{ marginTop: '0.75rem' }}>
          <div className="row" style={{ marginBottom: '0.6rem' }}>
            <h3 style={{ margin: 0 }}>Businesses by stage</h3>
            <Label kind="ACTUAL" />
          </div>
          <ul className="bars" aria-label="Businesses by stage">
            {nonZeroStages.map((s) => (
              <li key={s.code}>
                <span>{s.name}</span>
                <span className="bar-track" aria-hidden="true"><span className="bar-fill" style={{ display: 'block', width: `${(s.count / max) * 100}%` }} /></span>
                <span className="num">{formatCount(s.count)}</span>
              </li>
            ))}
          </ul>
          <p className="muted small-text" style={{ marginBottom: 0 }}>Stages with no businesses are not shown.</p>
        </div>
      )}

      <h2>Money and customers</h2>
      <p className="muted small-text" style={{ marginTop: '-0.4rem' }}>Shown in INR once a data source is connected (Phase 6). AI-BOS never invents these numbers.</p>
      <div className="tiles">
        <PlainTile label="Revenue (INR)" value={formatINR(null)} kind="NOT CONNECTED" />
        <PlainTile label="Expenses (INR)" value={formatINR(null)} kind="NOT CONNECTED" />
        <PlainTile label="Leads" value="" kind="NOT CONNECTED" />
        <PlainTile label="Customers" value="" kind="NOT CONNECTED" />
      </div>

      {d.activity && (
        <>
          <h2>Recent activity</h2>
          {d.activity.length === 0 ? (
            <EmptyState title="Nothing yet">No recorded activity.</EmptyState>
          ) : (
            <div className="card">
              <ul className="activity" aria-label="Recent audit log entries">
                {d.activity.map((a, i) => (
                  <li key={i}>
                    <time dateTime={a.at}>{formatDateTimeIST(a.at)}</time>
                    <span className="wrap">
                      {actionText(a.action)}
                      {a.businessCode ? <> · <Link href={`/businesses/${a.businessCode}`}>{a.businessCode}</Link></> : null}
                      <span className="muted"> · {a.actor}</span>
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}
    </>
  );
}

function ApprovalItem({ a }: { a: ApprovalSummary }) {
  return (
    <li className="item">
      <p className="item-title">
        <Link href="/approvals">{a.title}</Link>{' '}
        {a.dataLabel === 'SAMPLE' && <Label kind="SAMPLE" />}
      </p>
      <div className="item-meta">
        <span>{a.business.code} · {a.business.name}</span>
        {a.amount && <span>Requested {formatINR(a.amount)}</span>}
        <span>{a.expiresAt ? `Expires ${formatDateTimeIST(a.expiresAt)}` : 'No expiry'}</span>
      </div>
    </li>
  );
}

function TaskItem({ t }: { t: TaskSummary }) {
  return (
    <li className="item">
      <p className="item-title">
        <Link href={`/tasks/${t.uid}`}>{t.title}</Link>{' '}
        {t.dataLabel === 'SAMPLE' && <Label kind="SAMPLE" />}
      </p>
      <div className="item-meta">
        <span>{t.business.code}</span>
        <span><StatusPill code={t.status.code} name={t.status.name} overdue={t.overdue} /></span>
        <span>Due {formatDateTimeIST(t.dueAt)}</span>
      </div>
    </li>
  );
}
