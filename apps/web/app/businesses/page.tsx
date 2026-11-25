'use client';

// Portfolio list: every business the logged-in user may see, with sector/stage/status filters.
// Numbers are never invented: health score shows NOT CONNECTED until real data exists.

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import { NOT_CONNECTED, type BusinessSummary, type Lookups } from '@aibos/shared';
import { api, isUnauthenticated } from '../../lib/api';
import { SessionBar } from '../../lib/SessionBar';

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
  }, [query, router]);

  return (
    <>
      <SessionBar />
      <h1>Portfolio</h1>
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

      <div className="card" style={{ padding: 0, overflowX: 'auto' }}>
        <table>
          <thead>
            <tr>
              <th>ID</th>
              <th>Business</th>
              <th>Sector</th>
              <th>Stage</th>
              <th>Status</th>
              <th>Health score</th>
            </tr>
          </thead>
          <tbody>
            {data?.businesses.map((b) => (
              <tr key={b.code}>
                <td><Link href={`/businesses/${b.code}`}>{b.code}</Link></td>
                <td>
                  <Link href={`/businesses/${b.code}`}>{b.name}</Link>{' '}
                  {b.isInternal && <span className="badge int">Internal</span>}
                  {b.isRegulated && <span className="badge reg">Regulated</span>}
                </td>
                <td>{b.sector}</td>
                <td>{b.stage.name}</td>
                <td>{b.status.name}</td>
                <td>{b.healthScore === null ? <span className="nc">{NOT_CONNECTED}</span> : b.healthScore}</td>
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
    </>
  );
}
