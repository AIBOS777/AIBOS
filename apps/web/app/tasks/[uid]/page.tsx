'use client';

// One task: details, edit form and status change (founder only), and its history.
// Every change is audited by the API. Finished tasks (completed, failed, cancelled) are final.

import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useEffect, useState, type FormEvent } from 'react';
import { formatDateTimeIST, type TaskDetail, type TaskMeta } from '@aibos/shared';
import { api, ApiError, isUnauthenticated } from '../../../lib/api';
import { can, useMe } from '../../../lib/useMe';
import { Label, PRIORITY_NAMES, StatusPill, istInputToIso, isoToIstInput } from '../../../lib/ui';

const ERRORS: Record<string, string> = {
  invalid_transition: 'That status change is not allowed from the current status.',
  task_closed: 'This task is finished, so it can no longer be edited.',
  no_change: 'Nothing changed.',
  invalid_input: 'Please check the fields (title needs at least 3 characters).',
  invalid_owner: 'That person cannot own tasks in this business.',
};

export default function TaskPage() {
  const router = useRouter();
  const params = useParams<{ uid: string }>();
  const uid = String(params.uid ?? '');
  const me = useMe();
  const [task, setTask] = useState<TaskDetail | null>(null);
  const [meta, setMeta] = useState<TaskMeta | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<TaskDetail>(`/tasks/${encodeURIComponent(uid)}`)
      .then(setTask)
      .catch((err) => {
        if (isUnauthenticated(err)) router.replace('/login');
        else if (err instanceof ApiError && err.status === 404) setError('Task not found, or you do not have access to it.');
        else setError('Could not load this task.');
      });
    api<TaskMeta>('/tasks/meta').then(setMeta).catch(() => undefined);
  }, [uid, router]);

  const canManage = !!me?.isFounder && can(me, 'task.manage');
  const finished = !!task && task.allowedNextStatuses.length === 0;

  return (
    <>
      <p><Link href="/tasks">← Back to tasks</Link></p>
      {error && <p className="error" role="alert">{error}</p>}
      {!task && !error && <p className="muted">Loading…</p>}
      {task && (
        <>
          <h1 className="wrap">
            {task.title} {task.dataLabel === 'SAMPLE' && <Label kind="SAMPLE" />}
          </h1>
          <p className="muted small-text">Task ID {task.uid}</p>

          <div className="card">
            <dl className="facts wrap">
              <dt>Status</dt><dd><StatusPill code={task.status.code} name={task.status.name} overdue={task.overdue} /></dd>
              <dt>Business</dt><dd><Link href={`/businesses/${task.business.code}`}>{task.business.code} · {task.business.name}</Link></dd>
              <dt>Department</dt><dd>{task.department.name}</dd>
              <dt>Priority</dt><dd>{PRIORITY_NAMES[task.priority] ?? task.priority}</dd>
              <dt>Owner</dt><dd>{task.owner?.name ?? 'Unassigned'}</dd>
              <dt>Due (IST)</dt><dd>{task.dueAt ? formatDateTimeIST(task.dueAt) : 'No due date'}</dd>
              <dt>Description</dt><dd style={{ whiteSpace: 'pre-wrap' }}>{task.description || <span className="muted">None</span>}</dd>
              <dt>Created</dt><dd>{formatDateTimeIST(task.createdAt)}{task.createdBy ? ` by ${task.createdBy}` : ''}</dd>
              {task.startedAt && (<><dt>Started</dt><dd>{formatDateTimeIST(task.startedAt)}</dd></>)}
              {task.completedAt && (<><dt>Completed</dt><dd>{formatDateTimeIST(task.completedAt)}</dd></>)}
              {task.cancelledAt && (<><dt>Cancelled</dt><dd>{formatDateTimeIST(task.cancelledAt)}</dd></>)}
            </dl>
          </div>

          {canManage && !finished && <StatusForm task={task} onSaved={setTask} />}
          {canManage && !finished && meta && <EditForm key={task.updatedAt} task={task} meta={meta} onSaved={setTask} />}
          {finished && <p className="notice">This task is finished ({task.status.name}). Finished tasks cannot be reopened or edited.</p>}

          <h2>History</h2>
          {task.history.length === 0 ? (
            <p className="muted">No history yet.</p>
          ) : (
            <div className="card">
              <ul className="activity" aria-label="Task history">
                {task.history.map((h, i) => (
                  <li key={i}>
                    <time dateTime={h.at}>{formatDateTimeIST(h.at)}</time>
                    <span className="wrap">{h.message}</span>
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

function StatusForm({ task, onSaved }: { task: TaskDetail; onSaved: (t: TaskDetail) => void }) {
  const [next, setNext] = useState(task.allowedNextStatuses[0]?.code ?? '');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => setNext(task.allowedNextStatuses[0]?.code ?? ''), [task]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      const t = await api<TaskDetail>(`/tasks/${task.uid}/status`, { method: 'POST', body: { status: next, note: note || undefined } });
      onSaved(t);
      setNote('');
      setMsg({ ok: true, text: `Status changed to ${t.status.name}. Recorded in the audit log.` });
    } catch (err) {
      setMsg({ ok: false, text: (err instanceof ApiError && ERRORS[err.code]) || 'Could not change the status.' });
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <h2>Change status</h2>
      <form className="card" onSubmit={submit}>
        <div className="form-grid">
          <div>
            <label htmlFor="s-next">Move to</label>
            <select id="s-next" value={next} onChange={(e) => setNext(e.target.value)}>
              {task.allowedNextStatuses.map((s) => <option key={s.code} value={s.code}>{s.name}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="s-note">Note (optional, kept in history)</label>
            <input id="s-note" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
          </div>
        </div>
        <button type="submit" disabled={busy || !next}>{busy ? 'Saving…' : 'Change status'}</button>
        {msg && <p className={msg.ok ? 'success' : 'error'} role={msg.ok ? 'status' : 'alert'}>{msg.text}</p>}
        <p className="muted small-text">Only allowed moves are listed. “Waiting for approval” only records that the task waits; nothing is executed.</p>
      </form>
    </>
  );
}

function EditForm({ task, meta, onSaved }: { task: TaskDetail; meta: TaskMeta; onSaved: (t: TaskDetail) => void }) {
  const [title, setTitle] = useState(task.title);
  const [description, setDescription] = useState(task.description);
  const [department, setDepartment] = useState(task.department.code);
  const [priority, setPriority] = useState(String(task.priority));
  const [due, setDue] = useState(isoToIstInput(task.dueAt));
  const [ownerId, setOwnerId] = useState(task.owner ? String(task.owner.id) : '');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    const body: Record<string, unknown> = {};
    if (title !== task.title) body.title = title;
    if (description !== task.description) body.description = description;
    if (department !== task.department.code) body.department = department;
    if (Number(priority) !== task.priority) body.priority = Number(priority);
    if (due !== isoToIstInput(task.dueAt)) body.dueAt = istInputToIso(due);
    const curOwner = task.owner ? String(task.owner.id) : '';
    if (ownerId !== curOwner) body.ownerUserId = ownerId ? Number(ownerId) : null;
    try {
      const t = await api<TaskDetail>(`/tasks/${task.uid}`, { method: 'PATCH', body });
      onSaved(t);
      setMsg({ ok: true, text: 'Saved. The change is recorded in the audit log.' });
    } catch (err) {
      setMsg({ ok: false, text: (err instanceof ApiError && ERRORS[err.code]) || 'Could not save the task.' });
    } finally {
      setBusy(false);
    }
  }

  return (
    <details className="card" style={{ marginTop: '1rem' }}>
      <summary style={{ cursor: 'pointer', fontWeight: 600 }}>Edit task</summary>
      <form onSubmit={submit}>
        <div className="form-grid">
          <div className="span-all">
            <label htmlFor="e-title">Title</label>
            <input id="e-title" required minLength={3} maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} />
          </div>
          <div>
            <label htmlFor="e-dept">Department</label>
            <select id="e-dept" value={department} onChange={(e) => setDepartment(e.target.value)}>
              {meta.departments.map((d) => <option key={d.code} value={d.code}>{d.name}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="e-priority">Priority</label>
            <select id="e-priority" value={priority} onChange={(e) => setPriority(e.target.value)}>
              {[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{PRIORITY_NAMES[n]}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="e-due">Due (IST)</label>
            <input id="e-due" type="datetime-local" value={due} onChange={(e) => setDue(e.target.value)} />
          </div>
          <div>
            <label htmlFor="e-owner">Owner</label>
            <select id="e-owner" value={ownerId} onChange={(e) => setOwnerId(e.target.value)}>
              <option value="">Unassigned</option>
              {meta.owners.map((o) => <option key={o.id} value={String(o.id)}>{o.name}</option>)}
            </select>
          </div>
          <div className="span-all">
            <label htmlFor="e-desc">Description</label>
            <textarea id="e-desc" rows={3} maxLength={4000} value={description} onChange={(e) => setDescription(e.target.value)} />
          </div>
        </div>
        <button type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save changes'}</button>
        {msg && <p className={msg.ok ? 'success' : 'error'} role={msg.ok ? 'status' : 'alert'}>{msg.text}</p>}
      </form>
    </details>
  );
}
