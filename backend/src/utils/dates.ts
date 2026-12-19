/**
 * Calendar dates are plain "YYYY-MM-DD" strings in the mess timezone.
 * They are never converted through JS Date in local time, so there are no timezone-boundary bugs.
 */
const RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const pad = (n: number, l = 2) => String(n).padStart(l, '0');

export const daysInMonth = (year: number, month: number): number => new Date(Date.UTC(year, month, 0)).getUTCDate();

export function isValidDateStr(s: string): boolean {
  const m = RE.exec(s);
  if (!m) return false;
  const y = +m[1], mo = +m[2], d = +m[3];
  return mo >= 1 && mo <= 12 && d >= 1 && d <= daysInMonth(y, mo);
}

export const monthRange = (year: number, month: number) => ({
  start: `${pad(year, 4)}-${pad(month)}-01`,
  end: `${pad(year, 4)}-${pad(month)}-${pad(daysInMonth(year, month))}`,
});

export function addDays(s: string, n: number): string {
  const [y, m, d] = s.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + n));
  return `${pad(dt.getUTCFullYear(), 4)}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`;
}

/** Inclusive list of dates. Returns [] when start > end. */
export function eachDate(start: string, end: string): string[] {
  const out: string[] = [];
  for (let cur = start; cur <= end; cur = addDays(cur, 1)) out.push(cur);
  return out;
}

export const maxDate = (a: string, b: string) => (a >= b ? a : b);
export const minDate = (a: string, b: string) => (a <= b ? a : b);

/** Today's calendar date in the given IANA timezone. */
export function todayInTz(timeZone: string, now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

export const monthKeyOf = (date: string) => ({ year: +date.slice(0, 4), month: +date.slice(5, 7) });
