'use client';

// Task board: every task in the businesses you can see, as a list or as columns by status.
// The founder can create tasks here; editing and status changes happen on the task page.
// Every change is written to the audit log by the API. Nothing here runs a task or calls an AI.

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { formatDateTimeIST, type TaskDetail, type TaskMeta, type TaskSummary } from '@aibos/shared';
import { api, ApiError, isUnauthenticated } from '../../lib/api';
import { can, useMe } from '../../lib/useMe';
import { EmptyState, Label, PRIORITY_NAMES, StatusPill, istInputToIso } from '../../lib/ui';

interface ListResponse {
  count: number;
  truncated: boolean;
  tasks: TaskSummary[];
}

export default function TasksPage() {
  const router = useRouter();
  const me = useMe();
  const [meta, setMeta] = useState<TaskMeta | null>(null);
  const [data, setData] = useState<ListResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [business, setBusiness] = useState('');
  const [status, setStatus] = useState('');
  const [owner, setOwner] = useState('');
  const [overdue, setOverdue] = useState(false);
  const [view, setView] = useState<'list' | 'board'>('list');
  const [showForm, setShowForm] = useState(false);

  useEffect(() => {
    const p = new URLSearchParams(window.location.search);
    setBusiness(p.get('business') ?? '');
    setOverdue(p.get('overdue') === '1');
    setReady(true);
    api<TaskMeta>('/tasks/meta').then(setMeta).catch((err) => {
      if (isUnauthenticated(err)) router.replace('/login');
    });
  }, [router]);

  const query = useMemo(() => {
    const p = new URLSearchParams();
    if (business) p.set('business', business);
    if (status) p.set('status', status);
    if (owner) p.set('owner', owner);
    if (overdue) p.set('overdue', '1');
    const s = p.toString();
    return s ? `?${s}` : '';
  }, [business, status, owner, overdue]);

  useEffect(() => {
    if (!ready) return;
    api<ListResponse>(`/tasks${query}`)
      .then((d) => {
        setData(d);
        setError(null);
      })
      .catch((err) => {
        if (isUnauthenticated(err)) router.replace('/login');
        else setError('Could not load tasks.');
      });
  }, [query, ready, router]);

  const filtered = !!query;
  const canManage = !!me?.isFounder && can(me, 'task.manage');

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Tasks</h1>
          <p className="muted">Due times are shown in IST. Overdue = past its due time and not finished.</p>
        </div>
        {canManage && (
          <button type="button" onClick={() => setShowForm((v) => !v)} aria-expanded={showForm} aria-controls="new-task">
            {showForm ? 'Close new task form' : 'New task'}
          </button>
        )}
      </div>

      {showForm && meta && (
        <NewTaskForm
          meta={meta}
          defaultBusiness={business}
          onCreated={(t) => {
            setShowForm(false);
            router.push(`/tasks/${t.uid}`);
          }}
        />
      )}

      <div className="card" style={{ marginBottom: '1rem' }}>
        <div className="filters">
          <div>
            <label htmlFor="f-business">Business</label>
            <select id="f-business" value={business} onChange={(e) => setBusiness(e.target.value)}>
              <option value="">All businesses</option>
              {meta?.businesses.map((b) => <option key={b.code} value={b.code}>{b.code} · {b.name}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="f-status">Status</label>
            <select id="f-status" value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="">All statuses</option>
              {meta?.statuses.map((s) => <option key={s.code} value={s.code}>{s.name}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="f-owner">Owner</label>
            <select id="f-owner" value={owner} onChange={(e) => setOwner(e.target.value)}>
              <option value="">Anyone</option>
              <option value="me">Me</option>
              <option value="none">Nobody (unassigned)</option>
              {meta?.owners.filter((o) => o.id !== me?.id).map((o) => <option key={o.id} value={String(o.id)}>{o.name}</option>)}
            </select>
          </div>
          <div>
            <label className="check" htmlFor="f-overdue">
              <input id="f-overdue" type="checkbox" checked={overdue} onChange={(e) => setOverdue(e.target.checked)} />
              Overdue only
            </label>
          </div>
        </div>
      </div>

      <div className="row" style={{ marginBottom: '0.75rem' }}>
        <p className="muted" style={{ margin: 0 }} aria-live="polite">
          {data ? `${data.count} task${data.count === 1 ? '' : 's'}${data.truncated ? ' (first 500 shown)' : ''}` : ''}
        </p>
        <div className="segmented" role="group" aria-label="Show tasks as">
          <button type="button" aria-pressed={view === 'list'} onClick={() => setView('list')}>List</button>
          <button type="button" aria-pressed={view === 'board'} onClick={() => setView('board')}>Board</button>
        </div>
      </div>

      {error && <p className="error" role="alert">{error}</p>}
      {!data && !error && <p className="muted">Loading…</p>}
      {data && data.tasks.length === 0 && (
        filtered ? (
          <EmptyState title="No tasks match these filters">Clear a filter to see more.</EmptyState>
        ) : (
          <EmptyState title="Nothing yet">
            There are no tasks. {canManage ? 'Use “New task” to add the first one.' : ''}
          </EmptyState>
        )
      )}
      {data && data.tasks.length > 0 && (view === 'list' ? <TaskList tasks={data.tasks} /> : <TaskBoard tasks={data.tasks} meta={meta} />)}
    </>
  );
}

function SampleOrActual({ t }: { t: TaskSummary }) {
  return t.dataLabel === 'SAMPLE' ? <Label kind="SAMPLE" /> : null;
}

function TaskList({ tasks }: { tasks: TaskSummary[] }) {
  return (
    <>
      <div className="card table-card desktop-only">
        <table>
          <thead>
            <tr>
              <th scope="col">Task</th>
              <th scope="col">Business</th>
              <th scope="col">Status</th>
              <th scope="col">Owner</th>
              <th scope="col">Due (IST)</th>
              <th scope="col">Priority</th>
            </tr>
          </thead>
          <tbody>
            {tasks.map((t) => (
              <tr key={t.uid}>
                <td className="wrap-first wrap">
                  <Link href={`/tasks/${t.uid}`}>{t.title}</Link> <SampleOrActual t={t} />
                </td>
                <td><Link href={`/businesses/${t.business.code}`} title={t.business.name}>{t.business.code}</Link></td>
                <td><StatusPill code={t.status.code} name={t.status.name} overdue={t.overdue} /></td>
                <td>{t.owner?.name ?? <span className="muted">Unassigned</span>}</td>
                <td style={{ whiteSpace: 'nowrap' }}>{t.dueAt ? formatDateTimeIST(t.dueAt) : <span className="muted">No due date</span>}</td>
                <td>{t.priority}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ul className="item-list mobile-only" aria-label="Tasks">
        {tasks.map((t) => <TaskCard key={t.uid} t={t} />)}
      </ul>
    </>
  );
}

function TaskCard({ t, compact }: { t: TaskSummary; compact?: boolean }) {
  return (
    <li className="item">
      <p className="item-title">
        <Link href={`/tasks/${t.uid}`}>{t.title}</Link> <SampleOrActual t={t} />
      </p>
      <div className="item-meta">
        <span>{t.business.code}</span>
        {!compact && <span><StatusPill code={t.status.code} name={t.status.name} /></span>}
        {t.overdue && <span className="pill overdue">Overdue</span>}
        <span>{t.dueAt ? `Due ${formatDateTimeIST(t.dueAt)}` : 'No due date'}</span>
        <span>{t.owner?.name ?? 'Unassigned'}</span>
      </div>
    </li>
  );
}

function TaskBoard({ tasks, meta }: { tasks: TaskSummary[]; meta: TaskMeta | null }) {
  const statuses = meta?.statuses ?? [];
  const cols = statuses
    .map((s) => ({ ...s, tasks: tasks.filter((t) => t.status.code === s.code) }))
    .filter((c) => c.tasks.length > 0);
  return (
    <>
      <p className="muted small-text">Statuses with no tasks are hidden.</p>
      <div className="board">
        {cols.map((c) => (
          <section key={c.code} className="board-col" aria-label={`${c.name}: ${c.tasks.length}`}>
            <h3><span>{c.name}</span><span className="muted">{c.tasks.length}</span></h3>
            <ul className="item-list">
              {c.tasks.map((t) => <TaskCard key={t.uid} t={t} compact />)}
            </ul>
          </section>
        ))}
      </div>
    </>
  );
}

function NewTaskForm({ meta, defaultBusiness, onCreated }: { meta: TaskMeta; defaultBusiness: string; onCreated: (t: TaskDetail) => void }) {
  const [businessCode, setBusinessCode] = useState(defaultBusiness || meta.businesses[0]?.code || '');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [department, setDepartment] = useState('operations');
  const [priority, setPriority] = useState('3');
  const [due, setDue] = useState('');
  const [ownerId, setOwnerId] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const submit = useCallback(
    async (e: FormEvent) => {
      e.preventDefault();
      setBusy(true);
      setMsg(null);
      try {
        const t = await api<TaskDetail>('/tasks', {
          method: 'POST',
          body: {
            businessCode,
            title,
            description,
            department,
            priority: Number(priority),
            dueAt: istInputToIso(due),
            ownerUserId: ownerId ? Number(ownerId) : null,
          },
        });
        onCreated(t);
      } catch (err) {
        setMsg(err instanceof ApiError && err.code === 'invalid_input' ? 'Please check the fields: the title needs at least 3 characters.' : 'Could not create the task.');
      } finally {
        setBusy(false);
      }
    },
    [businessCode, title, description, department, priority, due, ownerId, onCreated],
  );

  return (
    <form id="new-task" className="card" style={{ marginBottom: '1rem' }} onSubmit={submit} aria-labelledby="new-task-h">
      <h2 id="new-task-h" style={{ marginTop: 0 }}>New task</h2>
      <div className="form-grid">
        <div className="span-all">
          <label htmlFor="t-title">Title</label>
          <input id="t-title" required minLength={3} maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} />
        </div>
        <div>
          <label htmlFor="t-business">Business</label>
          <select id="t-business" value={businessCode} onChange={(e) => setBusinessCode(e.target.value)}>
            {meta.businesses.map((b) => <option key={b.code} value={b.code}>{b.code} · {b.name}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor="t-dept">Department</label>
          <select id="t-dept" value={department} onChange={(e) => setDepartment(e.target.value)}>
            {meta.departments.map((d) => <option key={d.code} value={d.code}>{d.name}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor="t-priority">Priority</label>
          <select id="t-priority" value={priority} onChange={(e) => setPriority(e.target.value)}>
            {[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{PRIORITY_NAMES[n]}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor="t-due">Due (IST, optional)</label>
          <input id="t-due" type="datetime-local" value={due} onChange={(e) => setDue(e.target.value)} />
        </div>
        <div>
          <label htmlFor="t-owner">Owner</label>
          <select id="t-owner" value={ownerId} onChange={(e) => setOwnerId(e.target.value)}>
            <option value="">Unassigned</option>
            {meta.owners.map((o) => <option key={o.id} value={String(o.id)}>{o.name}</option>)}
          </select>
        </div>
        <div className="span-all">
          <label htmlFor="t-desc">Description (optional)</label>
          <textarea id="t-desc" rows={3} maxLength={4000} value={description} onChange={(e) => setDescription(e.target.value)} />
        </div>
      </div>
      <button type="submit" disabled={busy}>{busy ? 'Creating…' : 'Create task'}</button>
      {msg && <p className="error" role="alert">{msg}</p>}
      <p className="muted small-text">The task is only a record. Creating it does not start any AI or send anything.</p>
    </form>
  );
}
