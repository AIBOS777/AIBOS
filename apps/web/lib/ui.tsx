// Small shared UI pieces for the Command Centre. No animation, no charts library.

import Link from 'next/link';
import type { ReactNode } from 'react';
import { formatCount, type DataLabel, type LabelledCount } from '@aibos/shared';

const LABEL_HELP: Record<DataLabel, string> = {
  ACTUAL: 'Counted from real records in AI-BOS',
  ESTIMATE: 'An estimate, not a verified figure',
  FORECAST: 'A forecast of the future, not a fact',
  SAMPLE: 'Demo data from the sample script. Not real and never added to ACTUAL numbers',
  'NOT CONNECTED': 'No data source is connected yet, so there is no number',
};

const LABEL_CLASS: Record<DataLabel, string> = {
  ACTUAL: 'actual',
  ESTIMATE: 'estimate',
  FORECAST: 'forecast',
  SAMPLE: 'sample',
  'NOT CONNECTED': 'nc',
};

/** The label every number carries (FR-CC-11). */
export function Label({ kind }: { kind: DataLabel }) {
  return (
    <span className={`dlabel ${LABEL_CLASS[kind]}`} title={LABEL_HELP[kind]}>
      {kind}
      <span className="sr-only"> ({LABEL_HELP[kind]})</span>
    </span>
  );
}

export function EmptyState({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="empty" role="status">
      <strong>{title}</strong>
      {children}
    </div>
  );
}

/**
 * A count tile. ACTUAL is the main number; SAMPLE rows (demo data) are shown on a separate line
 * and never added to it. A zero shows "Nothing yet" instead of a big 0.
 */
export function CountTile({
  label,
  count,
  href,
  linkText,
  attention,
  zeroText = 'Nothing yet',
}: {
  label: string;
  count: LabelledCount;
  href?: string;
  linkText?: string;
  attention?: boolean;
  zeroText?: string;
}) {
  return (
    <div className={`tile${attention && count.actual > 0 ? ' attention' : ''}`}>
      <div className="tile-top">
        <span className="tile-label">{label}</span>
        <Label kind="ACTUAL" />
      </div>
      {count.actual > 0 ? (
        <span className="tile-value">{formatCount(count.actual)}</span>
      ) : (
        <span className="tile-value none">{zeroText}</span>
      )}
      {count.sample > 0 && (
        <span className="tile-note">
          + {formatCount(count.sample)} <Label kind="SAMPLE" /> demo, not counted
        </span>
      )}
      {href && <Link className="tile-link" href={href}>{linkText ?? 'Open'}</Link>}
    </div>
  );
}

export function PlainTile({ label, value, kind, note, empty }: { label: string; value: ReactNode; kind: DataLabel; note?: string; empty?: boolean }) {
  const nc = kind === 'NOT CONNECTED';
  return (
    <div className={`tile${nc ? ' nc-tile' : ''}`}>
      <div className="tile-top">
        <span className="tile-label">{label}</span>
        <Label kind={kind} />
      </div>
      <span className={`tile-value${nc || empty ? ' none' : ''}`}>{nc ? 'No data source yet' : value}</span>
      {note && <span className="tile-note">{note}</span>}
    </div>
  );
}

/** Human words for audit actions shown in activity feeds. */
const ACTIONS: Record<string, string> = {
  'auth.login_succeeded': 'Logged in',
  'auth.login_failed': 'Login failed',
  'auth.password_verified': 'Password accepted (waiting for code)',
  'auth.mfa_failed': 'Wrong authenticator code',
  'auth.logout': 'Logged out',
  'auth.locked': 'Account locked',
  'authz.denied': 'Request refused (no permission)',
  'user.founder_created': 'Founder account created',
  'user.created': 'User created',
  'business.status_changed': 'Business stage/status changed',
  'task.created': 'Task created',
  'task.updated': 'Task edited',
  'task.status_changed': 'Task status changed',
  'approval.approved': 'Approval request approved',
  'approval.rejected': 'Approval request rejected',
  'approval.expired': 'Approval request expired',
  'approval.decision_denied': 'Approval decision refused',
  'sample.seeded': 'SAMPLE demo data loaded',
  'ai.call_succeeded': 'AI call (gateway) completed',
  'ai.call_failed': 'AI call (gateway) failed',
  'ai.call_blocked': 'AI call blocked or stopped',
  'ai.provider_enabled': 'AI provider enabled',
  'ai.provider_disabled': 'AI provider disabled',
  'ai.provider_change_refused': 'AI provider change refused',
  'ai.kill_switch_engaged': 'Stop all AI: engaged',
  'ai.kill_switch_released': 'Stop all AI: released',
  'ai.kill_switch_refused': 'Kill switch change refused',
  'ai.budget_changed': 'AI budget changed',
  'ai.budget_created': 'AI budget added',
  'ai.budget_change_refused': 'AI budget change refused',
  'ai.model_status_changed': 'AI model status changed',
  'ai.model_change_refused': 'AI model change refused',
  'ai.paid_model_blocked': 'Paid AI model blocked',
};

export function actionText(action: string): string {
  return ACTIONS[action] ?? action;
}

export function StatusPill({ code, name, overdue }: { code: string; name: string; overdue?: boolean }) {
  return (
    <>
      <span className={`pill ${code}`}>{name}</span>
      {overdue && <> <span className="pill overdue">Overdue</span></>}
    </>
  );
}

export const PRIORITY_NAMES: Record<number, string> = { 1: '1 · Highest', 2: '2 · High', 3: '3 · Normal', 4: '4 · Low', 5: '5 · Lowest' };

/** Turn an <input type="datetime-local"> value (read as IST) into an ISO string with +05:30. */
export function istInputToIso(value: string): string | null {
  if (!value) return null;
  return `${value.length === 16 ? `${value}:00` : value}+05:30`;
}

/** Turn a UTC ISO string into the "YYYY-MM-DDTHH:mm" an IST datetime-local input expects. */
export function isoToIstInput(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(new Date(iso).getTime() + 330 * 60 * 1000);
  return d.toISOString().slice(0, 16);
}
