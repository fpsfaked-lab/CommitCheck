const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MS_PER_DAY = 86_400_000;

export function isValidISODate(value: string | undefined | null): value is string {
  if (!value || !ISO_DATE_RE.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

/**
 * Parses a YYYY-MM-DD string to midnight UTC epoch milliseconds.
 * Prevents local timezone and daylight-saving-time off-by-one bugs.
 */
export function parseISODateToUTC(iso: string): number {
  const [y, m, d] = iso.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
}

/**
 * Returns whole calendar day difference: endISO - startISO.
 * Positive means endISO is after startISO (late). Negative means early.
 */
export function diffCalendarDays(startISO: string, endISO: string): number {
  if (!isValidISODate(startISO) || !isValidISODate(endISO)) return 0;
  return Math.round((parseISODateToUTC(endISO) - parseISODateToUTC(startISO)) / MS_PER_DAY);
}

/**
 * Adds (or subtracts) whole calendar days from an ISO date string.
 */
export function addCalendarDays(iso: string, days: number): string {
  const base = parseISODateToUTC(iso);
  const next = new Date(base + days * MS_PER_DAY);
  const y = next.getUTCFullYear();
  const m = String(next.getUTCMonth() + 1).padStart(2, '0');
  const d = String(next.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Returns today's local calendar date as YYYY-MM-DD.
 */
export function getTodayISO(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

const SHORT_MONTHS = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
];

export function formatShortDate(iso: string | undefined | null): string {
  if (!isValidISODate(iso)) return '—';
  const [y, m, d] = iso.split('-').map(Number);
  return `${d} ${SHORT_MONTHS[m - 1]} ${y}`;
}

export function formatCompactDate(iso: string | undefined | null): string {
  if (!isValidISODate(iso)) return '—';
  const [y, m, d] = iso.split('-').map(Number);
  return `${d} ${SHORT_MONTHS[m - 1]} ${String(y).slice(-2)}`;
}

export function formatMonthKeyLabel(monthKey: string): string {
  const [y, m] = monthKey.split('-').map(Number);
  if (!y || !m || m < 1 || m > 12) return monthKey;
  return `${SHORT_MONTHS[m - 1]} ${String(y).slice(-2)}`;
}

export function formatTimestamp(isoTimestamp: string): string {
  const dt = new Date(isoTimestamp);
  if (Number.isNaN(dt.getTime())) return '—';
  const month = SHORT_MONTHS[dt.getMonth()];
  const day = dt.getDate();
  const hours = String(dt.getHours()).padStart(2, '0');
  const mins = String(dt.getMinutes()).padStart(2, '0');
  return `${day} ${month}, ${hours}:${mins}`;
}

export function formatSignedDays(days: number | null, decimals = 0): string {
  if (days === null || !Number.isFinite(days)) return '—';
  const rounded = decimals > 0 ? Number(days.toFixed(decimals)) : Math.round(days);
  if (rounded === 0) return '0d';
  const sign = rounded > 0 ? '+' : '';
  return `${sign}${decimals > 0 ? rounded.toFixed(decimals) : rounded}d`;
}

export function formatPercent(value: number | null, decimals = 1): string {
  if (value === null || !Number.isFinite(value)) return '—';
  return `${value.toFixed(decimals)}%`;
}

export function formatCurrency(value: number | undefined | null): string {
  if (value === undefined || value === null || !Number.isFinite(value)) return '—';
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: 0,
  }).format(value);
}
