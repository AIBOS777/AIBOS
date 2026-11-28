'use client';

// Portfolio list: every business the logged-in user may see, with sector/stage/status filters.
// Numbers are never invented: health score shows NOT CONNECTED until real data exists.

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import { NOT_CONNECTED, type BusinessSummary, type Lookups } from '@aibos/shared';
import { api, isUnauthenticated } from '../../lib/api';

interface ListResponse {
  total: number;
  count: number;
  businesses: BusinessSummary[];
}

export default function BusinessesPage() {
  const router = useRouter();
  const [lookups, setLookups] = useState<Lookups | null>(null);
  const [data, setData] = useState<ListResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sector, setSector] = useState('');
  const [stage, setStage] = useState('');
  const [status, setStatus] = useState('');
  const [q, setQ] = useState('');
  const [ready, setReady] = useState(false);

  // Filters can arrive in the link, e.g. /businesses?sector=4 from the portfolio dashboard.
  useEffect(() => {
    const p = new URLSearchParams(window.location.search);
    setSector(p.get('sector') ?? '');
    setStage(p.get('stage') ?? '');
    setStatus(p.get('status') ?? '');
    setQ(p.get('q') ?? '');
    setReady(true);
  }, []);

  const query = useMemo(() => {
    const p = new URLSearchParams();
    if (sector) p.set('sector', sector);
    if (stage) p.set('stage', stage);
    if (status) p.set('status', status);
    if (q.trim()) p.set('q', q.trim());
    const s = p.toString();
    return s ? `?${s}` : '';
  }, [sector, stage, status, q]);

  useEffect(() => {
    api<Lookups>('/lookups').then(setLookups).catch((err) => {
      if (isUnauthenticated(err)) router.replace('/login');
    });
  }, [router]);

  useEffect(() => {
    if (!ready) return;
    const t = setTimeout(() => {
      api<ListResponse>(`/businesses${query}`)
        .then((d) => {
          setData(d);
          setError(null);
        })
        .catch((err) => {
          if (isUnauthenticated(err)) router.replace('/login');
          else setError('Could not load businesses.');
        });
    }, 200);
    return () => clearTimeout(t);
  }, [query, router, ready]);

  return (
    <>
      <p><Link href="/portfolio">← Portfolio dashboard</Link></p>
      <h1>Business registry</h1>
      <div className="card" style={{ marginBottom: '1rem' }}>
        <div className="filters">
          <div>
            <label htmlFor="sector">Sector</label>
            <select id="sector" value={sector} onChange={(e) => setSector(e.target.value)}>
              <option value="">All sectors</option>
              {lookups?.sectors.map((s) => (
                <option key={s.number} value={s.number}>{s.number}. {s.name}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="stage">Stage</label>
            <select id="stage" value={stage} onChange={(e) => setStage(e.target.value)}>
              <option value="">All stages</option>
              {lookups?.stages.map((s) => <option key={s.code} value={s.code}>{s.name}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="status">Status</label>
            <select id="status" value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="">All statuses</option>
              {lookups?.statuses.map((s) => <option key={s.code} value={s.code}>{s.name}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="q">Search name or BUS-ID</label>
            <input id="q" value={q} onChange={(e) => setQ(e.target.value)} placeholder="e.g. BUS-021 or Tutor" />
          </div>
        </div>
      </div>

      {error && <p className="error">{error}</p>}
      {data && (
        <p className="muted">
          Showing {data.count} of {data.total} businesses you have access to.
        </p>
      )}

      {/* Desktop/tablet: a table whose header stays pinned while the page scrolls.
          No overflow wrapper here on purpose: an overflow container would cancel position: sticky. */}
      <div className="card table-card desktop-only">
        <table className="portfolio-table">
          <thead>
            <tr>
              <th scope="col">ID</th>
              <th scope="col">Business</th>
              <th scope="col">Sector</th>
              <th scope="col">Stage</th>
              <th scope="col">Status</th>
              <th scope="col">Health score</th>
            </tr>
          </thead>
          <tbody>
            {data?.businesses.map((b) => (
              <tr key={b.code}>
                <td><Link href={`/businesses/${b.code}`}>{b.code}</Link></td>
                <td>
                  <Link href={`/businesses/${b.code}`}>{b.name}</Link>{' '}
                  <Badges b={b} />
                </td>
                <td>{b.sector}</td>
                <td>{b.stage.name}</td>
                <td>{b.status.name}</td>
                <td><Health b={b} /></td>
              </tr>
            ))}
            {data && data.businesses.length === 0 && (
              <tr><td colSpan={6} className="muted">No businesses match these filters.</td></tr>
            )}
            {!data && !error && (
              <tr><td colSpan={6} className="muted">Loading…</td></tr>
            )}
          </tbody>
        </table>
      </div>

      {/* Phones (640px and narrower): one card per business. CSS shows exactly one of the two
          views (display: none also hides the other from screen readers). */}
      <div className="mobile-only">
        {data && data.businesses.length === 0 && <p className="muted">No businesses match these filters.</p>}
        {!data && !error && <p className="muted">Loading…</p>}
        {data && data.businesses.length > 0 && (
          <ul className="biz-cards" aria-label="Businesses">
            {data.businesses.map((b) => (
              <li key={b.code} className="biz-card">
                <h2 className="biz-card-title">
                  <Link href={`/businesses/${b.code}`}>
                    <span className="biz-code">{b.code}</span> {b.name}
                  </Link>
                </h2>
                {(b.isInternal || b.isRegulated) && <div className="biz-badges"><Badges b={b} /></div>}
                <dl className="kv">
                  <dt>Sector</dt><dd>{b.sector}</dd>
                  <dt>Stage</dt><dd>{b.stage.name}</dd>
                  <dt>Status</dt><dd>{b.status.name}</dd>
                  <dt>Health score</dt><dd><Health b={b} /></dd>
                </dl>
              </li>
            ))}
          </ul>
        )}
      </div>
    </>
  );
}

function Badges({ b }: { b: BusinessSummary }) {
  return (
    <>
      {b.isInternal && <span className="badge int">Internal</span>}
      {b.isRegulated && <span className="badge reg">Regulated</span>}
    </>
  );
}

function Health({ b }: { b: BusinessSummary }) {
  return b.healthScore === null ? <span className="nc">{NOT_CONNECTED}</span> : <>{b.healthScore}</>;
}
