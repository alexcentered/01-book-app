import type { Book, Mode, Session } from './types';

export const ALL_MODES: Mode[] = ['paper', 'digital', 'audio', 'immersive'];

export function sessionMinutes(s: Session): number {
  if (!s.end || s.end <= s.start) return 0;
  return (s.end - s.start) / 60000;
}

/** Where a position lands as a % of the book, using pages for page units and audio length for minutes. */
export function positionPercent(pos: number | undefined, unit: Session['unit'], book: Pick<Book, 'pages' | 'audioMinutes'>): number | undefined {
  if (pos == null || Number.isNaN(pos)) return undefined;
  if (unit === 'percent') return clamp(pos);
  if (unit === 'page') return book.pages ? clamp((pos / book.pages) * 100) : undefined;
  if (unit === 'minute') return book.audioMinutes ? clamp((pos / book.audioMinutes) * 100) : undefined;
  return undefined;
}

const clamp = (n: number) => Math.max(0, Math.min(100, n));

/** Pages covered in a session (only meaningful for page units, or % converted via page count). */
export function sessionPages(s: Session, book: Pick<Book, 'pages' | 'audioMinutes'>): number {
  if (s.startPos == null || s.endPos == null) return 0;
  const delta = s.endPos - s.startPos;
  if (delta <= 0) return 0;
  if (s.unit === 'page') return delta;
  if (s.unit === 'percent' && book.pages) return (delta / 100) * book.pages;
  return 0;
}

export interface ModeProgress {
  mode: Mode;
  percent: number; // furthest point reached in this mode
  minutes: number; // time spent in this mode
  pages: number; // pages covered in this mode
  sessions: number;
}

export interface BookProgress {
  overall: number; // furthest point across all modes
  totalMinutes: number;
  byMode: Record<Mode, ModeProgress>;
  modesUsed: Mode[];
}

/**
 * Per-mode breakdown. Immersive sessions count toward the overall position, and are tracked
 * separately so she can see how much of a book she read with audio + text together.
 */
export function bookProgress(book: Pick<Book, 'pages' | 'audioMinutes'>, sessions: Session[]): BookProgress {
  const byMode = Object.fromEntries(
    ALL_MODES.map((m) => [m, { mode: m, percent: 0, minutes: 0, pages: 0, sessions: 0 }]),
  ) as Record<Mode, ModeProgress>;
  let overall = 0;
  let totalMinutes = 0;
  const sorted = [...sessions].sort((a, b) => a.start - b.start);
  for (const s of sorted) {
    const mp = byMode[s.mode];
    const mins = sessionMinutes(s);
    mp.minutes += mins;
    mp.pages += sessionPages(s, book);
    mp.sessions += 1;
    totalMinutes += mins;
    const pct = positionPercent(s.endPos, s.unit, book);
    if (pct != null) {
      mp.percent = Math.max(mp.percent, pct);
      overall = Math.max(overall, pct);
    }
  }
  const modesUsed = ALL_MODES.filter((m) => byMode[m].sessions > 0);
  return { overall, totalMinutes, byMode, modesUsed };
}

/** Pages per hour or audio speed-adjusted pace, for the session summary. */
export function readingPace(s: Session, book: Pick<Book, 'pages' | 'audioMinutes'>): string | undefined {
  const mins = sessionMinutes(s);
  if (mins < 1) return undefined;
  const pages = sessionPages(s, book);
  if (pages > 0) return `${Math.round((pages / mins) * 60)} pages/hr`;
  if (s.unit === 'minute' && s.startPos != null && s.endPos != null && s.endPos > s.startPos)
    return `${((s.endPos - s.startPos) / mins).toFixed(2)}x listening pace`;
  return undefined;
}

/** Consecutive days (ending today or yesterday) with at least one session. */
export function readingStreak(sessions: Session[], now = new Date()): number {
  const days = new Set(sessions.map((s) => dayKey(new Date(s.start))));
  let streak = 0;
  const d = new Date(now);
  if (!days.has(dayKey(d))) d.setDate(d.getDate() - 1);
  while (days.has(dayKey(d))) {
    streak++;
    d.setDate(d.getDate() - 1);
  }
  return streak;
}

const dayKey = (d: Date) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
