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
