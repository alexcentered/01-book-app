import { differenceInCalendarDays, format, parseISO, isValid } from 'date-fns';

export const todayISO = (d: Date = new Date()) => format(d, 'yyyy-MM-dd');

/** Parse loose dates seen in exports: 2024/05/14, 2024-05-14, 05/14/2024, 2024, 2024-05, epoch ms. */
export function toISODate(input: unknown): string | undefined {
  if (input == null || input === '') return undefined;
  if (typeof input === 'number') {
    const d = new Date(input < 1e12 ? input * 1000 : input);
    return isValid(d) ? todayISO(d) : undefined;
  }
  const s = String(input).trim();
  if (!s) return undefined;
  let m = s.match(/^(\d{4})[/-](\d{1,2})[/-](\d{1,2})/);
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (m) return `${m[3]}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}`;
  m = s.match(/^(\d{4})-(\d{2})$/);
  if (m) return `${m[1]}-${m[2]}`;
  m = s.match(/^(\d{4})$/);
  if (m) return m[1];
  if (/^\d{10,13}$/.test(s)) return toISODate(Number(s));
  const d = new Date(s);
  return isValid(d) ? todayISO(d) : undefined;
}

/** Safe Date from yyyy / yyyy-mm / yyyy-mm-dd. */
export function isoToDate(iso?: string): Date | undefined {
  if (!iso) return undefined;
  const full = iso.length === 4 ? `${iso}-01-01` : iso.length === 7 ? `${iso}-01` : iso;
  const d = parseISO(full);
  return isValid(d) ? d : undefined;
}

export function prettyDate(iso?: string, withYear = true): string {
  const d = isoToDate(iso);
  if (!d || !iso) return '';
  if (iso.length === 4) return iso;
  if (iso.length === 7) return format(d, 'MMM yyyy');
  return format(d, withYear ? 'MMM d, yyyy' : 'MMM d');
}

export function prettyRange(start?: string, end?: string): string {
  if (!start) return '';
  if (!end || end === start) return prettyDate(start);
  const a = isoToDate(start);
  const b = isoToDate(end);
  if (a && b && a.getFullYear() === b.getFullYear()) {
    if (a.getMonth() === b.getMonth()) return `${format(a, 'MMM d')} – ${format(b, 'd, yyyy')}`;
    return `${format(a, 'MMM d')} – ${format(b, 'MMM d, yyyy')}`;
  }
  return `${prettyDate(start)} – ${prettyDate(end)}`;
}

export function daysUntil(iso?: string, now = new Date()): number | undefined {
  const d = isoToDate(iso);
  return d ? differenceInCalendarDays(d, now) : undefined;
}

export function countdown(iso?: string): string {
  const n = daysUntil(iso);
  if (n == null) return '';
  if (n === 0) return 'today';
  if (n === 1) return 'tomorrow';
  if (n === -1) return 'yesterday';
  return n > 0 ? `in ${n} days` : `${-n} days ago`;
}

export function fmtMinutes(min: number): string {
  const m = Math.round(min);
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  const r = m % 60;
  return r ? `${h}h ${r}m` : `${h}h`;
}

/** Value for <input type="datetime-local"> */
export const toLocalInput = (ms: number) => format(new Date(ms), "yyyy-MM-dd'T'HH:mm");
export const fromLocalInput = (s: string) => new Date(s).getTime();
