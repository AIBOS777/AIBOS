// @aibos/shared
// Small, dependency-free building blocks used by both the API and the web app.

/** Display settings. The database always stores UTC; these are for showing values. */
export const APP_TIMEZONE = 'Asia/Kolkata';
export const APP_LOCALE = 'en-IN';
export const APP_CURRENCY = 'INR';

/**
 * Shown wherever a number would go but no real data source is connected yet.
 * AI-BOS never invents numbers.
 */
export const NOT_CONNECTED = 'NOT CONNECTED';

/** Human business IDs look like BUS-001 ... BUS-100. */
export const BUSINESS_CODE_PATTERN = /^BUS-\d{3}$/;

export function isBusinessCode(value: string): boolean {
  return BUSINESS_CODE_PATTERN.test(value);
}

/** Format a UTC date/time for display in IST, e.g. "25 Nov 2026, 10:18 am IST". */
export function formatDateTimeIST(value: string | Date | null | undefined): string {
  if (value === null || value === undefined || value === '') return '—';
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  const text = new Intl.DateTimeFormat(APP_LOCALE, {
    timeZone: APP_TIMEZONE,
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(date);
  return `${text} IST`;
}

/**
 * Format a real money value in Indian Rupees (e.g. ₹1,23,456.00).
 * Pass null when there is no real value: it returns NOT CONNECTED instead of ₹0.
 */
export function formatINR(value: number | string | null | undefined): string {
  if (value === null || value === undefined || value === '') return NOT_CONNECTED;
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n)) return NOT_CONNECTED;
  return new Intl.NumberFormat(APP_LOCALE, { style: 'currency', currency: APP_CURRENCY }).format(n);
}

// ---------------------------------------------------------------------------
// Types shared between the API responses and the web pages
// ---------------------------------------------------------------------------

export interface LookupItem {
  code: string;
  name: string;
}

export interface SectorItem {
  id: number;
  number: number;
  name: string;
}

export interface Lookups {
  sectors: SectorItem[];
  stages: LookupItem[];
  statuses: LookupItem[];
}

export interface BusinessSummary {
  code: string;
  number: number;
  name: string;
  sector: string;
  sectorNumber: number;
  stage: LookupItem;
  status: LookupItem;
  isInternal: boolean;
  isRegulated: boolean;
  /** Always null until real data exists. Shown as NOT CONNECTED. */
  healthScore: number | null;
}

export interface BusinessStatusChange {
  changedAt: string;
  fromStage: string | null;
  toStage: string | null;
  fromStatus: string | null;
  toStatus: string | null;
  reason: string | null;
  changedBy: string | null;
}

/** A metric slot on the detail page. value is null when no data source is connected. */
export interface MetricSlot {
  key: string;
  label: string;
  value: null;
  display: typeof NOT_CONNECTED;
}

export interface BusinessDetail extends BusinessSummary {
  industry: string | null;
  description: string | null;
  revenueModel: string;
  riskStatus: string;
  currency: string;
  timezone: string;
  locale: string;
  launchDate: string | null;
  createdAt: string;
  updatedAt: string;
  metrics: MetricSlot[];
  history: BusinessStatusChange[];
}

export interface CurrentUser {
  id: number;
  email: string;
  displayName: string;
  isFounder: boolean;
  permissions: string[];
}

/** Metric slots shown on every business detail page until data sources are connected. */
export const BUSINESS_METRIC_SLOTS: ReadonlyArray<{ key: string; label: string }> = [
  { key: 'revenue', label: 'Revenue (INR)' },
  { key: 'expenses', label: 'Expenses (INR)' },
  { key: 'leads', label: 'Leads' },
  { key: 'customers', label: 'Customers' },
  { key: 'open_tickets', label: 'Open support tickets' },
  { key: 'health_score', label: 'Health score' },
];

// ---------------------------------------------------------------------------
// Phase 3: data labels, tasks, approvals, dashboards
// ---------------------------------------------------------------------------

/**
 * Every number on a dashboard carries one of these labels (FR-CC-11).
 * ACTUAL = counted from real records in AI-BOS. SAMPLE = demo records from the optional sample script.
 * NOT CONNECTED = no data source exists yet, so there is no number at all.
 */
export type DataLabel = 'ACTUAL' | 'ESTIMATE' | 'FORECAST' | 'SAMPLE' | 'NOT CONNECTED';

/** A count split by data label. SAMPLE rows are never added to the ACTUAL number. */
export interface LabelledCount {
  actual: number;
  sample: number;
}

/** Format a UTC date for display as a date only in IST, e.g. "28 Nov 2026". */
export function formatDateIST(value: string | Date | null | undefined): string {
  if (value === null || value === undefined || value === '') return '—';
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat(APP_LOCALE, { timeZone: APP_TIMEZONE, day: '2-digit', month: 'short', year: 'numeric' }).format(date);
}

/** Format a whole number the Indian way (1,00,000). */
export function formatCount(n: number): string {
  return new Intl.NumberFormat(APP_LOCALE).format(n);
}

export const TASK_STATUS_CODES = [
  'created',
  'queued',
  'assigned',
  'running',
  'waiting_for_approval',
  'retrying',
  'completed',
  'failed',
  'cancelled',
] as const;
export type TaskStatusCode = (typeof TASK_STATUS_CODES)[number];

export const TERMINAL_TASK_STATUSES: ReadonlySet<TaskStatusCode> = new Set(['completed', 'failed', 'cancelled']);

/**
 * Status changes the founder may make by hand on the task board (FR-TW-02: only valid transitions).
 * Completed, failed and cancelled are final: a finished task never goes back to running.
 * Moving a task to "waiting for approval" only records that it waits; approving never runs anything in Phase 3.
 */
export const TASK_TRANSITIONS: Readonly<Record<TaskStatusCode, readonly TaskStatusCode[]>> = {
  created: ['queued', 'assigned', 'running', 'waiting_for_approval', 'completed', 'cancelled'],
  queued: ['created', 'assigned', 'running', 'cancelled'],
  assigned: ['queued', 'running', 'cancelled'],
  running: ['waiting_for_approval', 'completed', 'failed', 'cancelled'],
  waiting_for_approval: ['running', 'cancelled'],
  retrying: ['running', 'failed', 'cancelled'],
  completed: [],
  failed: [],
  cancelled: [],
};

export function canMoveTask(from: string, to: string): boolean {
  const allowed = TASK_TRANSITIONS[from as TaskStatusCode];
  return Array.isArray(allowed) && (allowed as readonly string[]).includes(to);
}

/** A task is overdue when its due time has passed and it is not finished. */
export function isTaskOverdue(dueAt: string | null, statusCode: string, now: Date = new Date()): boolean {
  if (!dueAt) return false;
  if (TERMINAL_TASK_STATUSES.has(statusCode as TaskStatusCode)) return false;
  return new Date(dueAt).getTime() < now.getTime();
}

export interface UserRef {
  id: number;
  name: string;
}

export interface TaskSummary {
  uid: string;
  title: string;
  business: { code: string; name: string };
  department: LookupItem;
  status: LookupItem;
  priority: number;
  owner: UserRef | null;
  /** UTC ISO string; shown in IST. */
  dueAt: string | null;
  overdue: boolean;
  dataLabel: 'ACTUAL' | 'SAMPLE';
  createdAt: string;
  updatedAt: string;
}

export interface TaskHistoryItem {
  at: string;
  event: string;
  message: string;
}

export interface TaskDetail extends TaskSummary {
  description: string;
  requiresApproval: boolean;
  startedAt: string | null;
  completedAt: string | null;
  cancelledAt: string | null;
  createdBy: string | null;
  allowedNextStatuses: LookupItem[];
  history: TaskHistoryItem[];
}

export interface TaskMeta {
  statuses: LookupItem[];
  departments: LookupItem[];
  owners: UserRef[];
  businesses: Array<{ code: string; name: string }>;
  transitions: Record<string, string[]>;
}

export type ApprovalView = 'pending' | 'decided' | 'expired';

export interface ApprovalSummary {
  uid: string;
  title: string;
  summary: string;
  business: { code: string; name: string };
  actionType: string;
  /** pending | approved | rejected | expired | cancelled. A pending item past its expiry is reported as expired. */
  status: string;
  amount: string | null;
  currency: string | null;
  requestedBy: string;
  requestedAt: string;
  expiresAt: string | null;
  decidedBy: string | null;
  decidedAt: string | null;
  decisionNote: string | null;
  dataLabel: 'ACTUAL' | 'SAMPLE';
  canDecide: boolean;
}

export interface ActivityItem {
  at: string;
  action: string;
  actor: string;
  businessCode: string | null;
  entityType: string;
}

export interface StageCount {
  code: string;
  name: string;
  count: number;
}

export interface SectorCount {
  number: number;
  name: string;
  count: number;
  byStage: StageCount[];
}

export interface PortfolioSummary {
  total: number;
  byStage: StageCount[];
  byStatus: StageCount[];
  bySector: SectorCount[];
  internal: number;
  regulated: number;
}

export interface DashboardResponse {
  generatedAt: string;
  /** null when the user may not read approvals. */
  approvals: { pending: LabelledCount; expired: LabelledCount; top: ApprovalSummary[] } | null;
  /** null when the user may not read tasks. */
  tasks: {
    open: LabelledCount;
    overdue: LabelledCount;
    dueToday: LabelledCount;
    completed: LabelledCount;
    failed: LabelledCount;
    overdueTop: TaskSummary[];
  } | null;
  portfolio: PortfolioSummary;
  /** null when the user may not read the audit log. */
  activity: ActivityItem[] | null;
}

// ---------------------------------------------------------------------------
// Phase 4: AI Gateway (free only, Rs 0 paid spend, offline test model is the only one that runs)
// ---------------------------------------------------------------------------

/** What the screen shows for a provider. NOT CONNECTED = no key/address in the server settings. */
export type AiProviderState = 'READY (OFFLINE)' | 'DISABLED' | 'NOT CONNECTED' | 'LIVE CALLS OFF' | 'READY';

export interface AiProviderView {
  code: string;
  name: string;
  type: string;
  enabled: boolean;
  offline: boolean;
  /** Only whether a key/address exists in the server environment. The value is never sent. */
  keyPresent: boolean;
  settingName: string | null;
  state: AiProviderState;
  stateHelp: string;
  dataPolicyUrl: string | null;
  notes: string | null;
  modelCount: number;
}

export interface AiModelView {
  id: number;
  provider: string;
  providerName: string;
  modelId: string;
  name: string;
  status: string;
  free: boolean;
  local: boolean;
  paid: boolean;
  capabilities: string[];
  /** USD per 1M tokens, as text. UNVERIFIED unless verifiedOn is set. */
  inputPriceUsd: string | null;
  outputPriceUsd: string | null;
  priceLabel: 'UNVERIFIED' | 'VERIFIED';
  verifiedOn: string | null;
  priceSource: string | null;
  priceNote: string | null;
  /** Why the gateway would not use this model right now, or null if it can. */
  blockedReason: string | null;
}

export interface AiRouteView {
  taskType: string;
  label: string;
  description: string;
  capabilities: string[];
  humanReview: boolean;
  sensitive: boolean;
  /** Cheapest allowed model now (synthetic data), or null when none qualifies. */
  primary: { provider: string; model: string; name: string } | null;
  fallbacks: Array<{ provider: string; model: string; name: string }>;
}

export interface AiBudgetView {
  id: number;
  scope: 'global' | 'business' | 'agent';
  businessCode: string | null;
  agentId: number | null;
  period: 'per_task' | 'daily' | 'monthly';
  maxCostInr: string | null;
  maxTokens: number | null;
  warningPct: number;
  hardStop: boolean;
  active: boolean;
  /** Tokens counted from real gateway records in the current IST day/month (ACTUAL count of ESTIMATED tokens). */
  usedTokens: number;
  /** Cost of those calls, ESTIMATE, INR. */
  usedCostInr: string;
}

export interface AiUsageView {
  requestUid: string;
  at: string;
  taskType: string | null;
  provider: string | null;
  model: string | null;
  status: string;
  errorCode: string | null;
  dataClass: string;
  inputTokens: number;
  outputTokens: number;
  costInr: string;
  wasFallback: boolean;
  attempt: number;
  humanReview: boolean;
  promptSha256: string | null;
  promptChars: number | null;
  businessCode: string;
  approvalUid: string | null;
}

export interface AiOverview {
  generatedAt: string;
  liveCallsAllowed: boolean;
  paidSpendCapInr: string;
  usdToInrEstimate: string;
  killSwitch: { engaged: boolean; reason: string | null; engagedAt: string | null; engagedBy: string | null };
  providers: AiProviderView[];
  models: AiModelView[];
  routing: AiRouteView[];
  budgets: AiBudgetView[];
  usage: AiUsageView[];
  totals: { callsToday: number; tokensToday: number; costTodayInr: string; blockedToday: number };
  taskTypes: Array<{ code: string; label: string }>;
  dataClasses: string[];
}

export type AiRunResult =
  | {
      status: 'ok';
      requestUid: string;
      provider: string;
      model: string;
      modelName: string;
      output: Record<string, unknown>;
      requiresHumanReview: boolean;
      wasFallback: boolean;
      attempts: number;
      usage: { inputTokens: number; outputTokens: number; label: 'ESTIMATE' | 'ACTUAL' };
      cost: { amountInr: string; label: 'ESTIMATE' };
    }
  | { status: 'blocked'; requestUid: string; reason: string; message: string }
  | { status: 'needs_approval'; requestUid: string; approvalUid: string; reason: string; message: string }
  | { status: 'failed'; requestUid: string; reason: string; message: string; attempts: number };
