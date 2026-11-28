'use client';

// Portfolio dashboard: the businesses you can see, counted by sector, stage and status.
// Counts come straight from the registry (ACTUAL). Performance numbers are NOT CONNECTED.

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { formatCount, type PortfolioSummary } from '@aibos/shared';
import { api, isUnauthenticated } from '../../lib/api';
import { EmptyState, Label, PlainTile } from '../../lib/ui';

export default function PortfolioDashboardPage() {
  const router = useRouter();
  const [p, setP] = useState<PortfolioSummary | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<PortfolioSummary>('/portfolio/summary')
      .then(setP)
      .catch((err) => {
        if (isUnauthenticated(err)) router.replace('/login');
        else setError('Could not load the portfolio.');
      });
  }, [router]);

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Portfolio</h1>
          <p className="muted">Businesses grouped by sector and stage. Counts come from the registry.</p>
        </div>
        <Link href="/businesses">Open the full registry (search and filters)</Link>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      {!p && !error && <p className="muted">Loading…</p>}
      {p && p.total === 0 && <EmptyState title="Nothing yet">You do not have access to any business.</EmptyState>}
      {p && p.total > 0 && <Summary p={p} />}
    </>
  );
}

function Summary({ p }: { p: PortfolioSummary }) {
  const usedStages = p.byStage.filter((s) => s.count > 0);
  const maxStage = Math.max(1, ...usedStages.map((s) => s.count));
  const active = p.byStatus.find((s) => s.code === 'active')?.count ?? 0;

  return (
    <>
      <div className="tiles">
        <PlainTile label="Businesses" value={formatCount(p.total)} kind="ACTUAL" note="Registry records you can see" />
        <PlainTile label="Active" value={active > 0 ? formatCount(active) : 'None active yet'} kind="ACTUAL" empty={active === 0} />
        <PlainTile label="Regulated (health / finance)" value={formatCount(p.regulated)} kind="ACTUAL" note="Need extra controls" />
        <PlainTile label="Portfolio revenue (INR)" value="" kind="NOT CONNECTED" />
      </div>

      <div className="two-col">
        <section aria-labelledby="h-stage">
          <div className="section-head">
            <h2 id="h-stage">By stage</h2>
            <Label kind="ACTUAL" />
          </div>
          <div className="card">
            <ul className="bars" aria-label="Businesses by stage">
              {p.byStage.map((s) => (
                <li key={s.code}>
                  <Link href={`/businesses?stage=${s.code}`}>{s.name}</Link>
                  <span className="bar-track" aria-hidden="true">
                    {s.count > 0 && <span className="bar-fill" style={{ display: 'block', width: `${(s.count / maxStage) * 100}%` }} />}
                  </span>
                  <span className="num">{formatCount(s.count)}</span>
                </li>
              ))}
            </ul>
          </div>
        </section>
        <section aria-labelledby="h-status">
          <div className="section-head">
            <h2 id="h-status">By status</h2>
            <Label kind="ACTUAL" />
          </div>
          <div className="card table-card">
            <table>
              <thead>
                <tr><th scope="col">Status</th><th scope="col" className="num">Businesses</th></tr>
              </thead>
              <tbody>
                {p.byStatus.map((s) => (
                  <tr key={s.code}>
                    <td className="wrap-first"><Link href={`/businesses?status=${s.code}`}>{s.name}</Link></td>
                    <td className="num">{formatCount(s.count)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      <div className="section-head">
        <h2>By sector and stage</h2>
        <Label kind="ACTUAL" />
      </div>
      <p className="muted small-text" style={{ marginTop: '-0.4rem' }}>
        Only stages that have at least one business are shown as columns.
      </p>
      <div className="card table-card desktop-only">
        <table>
          <thead>
            <tr>
              <th scope="col">Sector</th>
              {usedStages.map((s) => <th key={s.code} scope="col" className="num">{s.name}</th>)}
              <th scope="col" className="num">Total</th>
            </tr>
          </thead>
          <tbody>
            {p.bySector.map((sec) => (
              <tr key={sec.number}>
                <td className="wrap-first"><Link href={`/businesses?sector=${sec.number}`}>{sec.number}. {sec.name}</Link></td>
                {usedStages.map((st) => {
                  const n = sec.byStage.find((x) => x.code === st.code)?.count ?? 0;
                  return <td key={st.code} className="num">{n === 0 ? <span className="muted">–</span> : formatCount(n)}</td>;
                })}
                <td className="num"><strong>{formatCount(sec.count)}</strong></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ul className="biz-cards mobile-only" aria-label="Sectors">
        {p.bySector.map((sec) => (
          <li key={sec.number} className="biz-card">
            <h3 className="biz-card-title">
              <Link href={`/businesses?sector=${sec.number}`}>{sec.number}. {sec.name}</Link>
            </h3>
            <dl className="kv">
              <dt>Total</dt><dd><strong>{formatCount(sec.count)}</strong></dd>
              {sec.byStage.filter((x) => x.count > 0).map((x) => (
                <div key={x.code} style={{ display: 'contents' }}>
                  <dt>{x.name}</dt><dd>{formatCount(x.count)}</dd>
                </div>
              ))}
            </dl>
          </li>
        ))}
      </ul>
    </>
  );
}
