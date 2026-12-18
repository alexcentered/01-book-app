import type { Author, Book, Copy, Format, Mode, ReadThrough, Session, Source } from './types';
import { sessionMinutes, sessionPages } from './progress';

export interface YearStats {
  year: number;
  finished: number;
  dnf: number;
  pagesFinished: number;
  minutesByMode: Record<Mode, number>;
  pagesByMode: Record<Mode, number>;
  totalMinutes: number;
  finishedByMonth: number[];
  ratingBuckets: number[]; // index 0 = 0.25–1, …, 4 = 4.25–5
  avgRating?: number;
  avgSpice?: number;
  formatMix: [Format, number][];
  sourceMix: [Source, number][];
  topAuthors: [string, number][];
  topGenres: [string, number][];
  topTropes: [string, number][];
  topMoods: [string, number][];
  favorite?: { book: Book; rating: number };
  longest?: Book;
  daysRead: number;
}

const count = <K,>(items: K[]) => {
  const m = new Map<K, number>();
  for (const i of items) m.set(i, (m.get(i) ?? 0) + 1);
  return [...m.entries()].sort((a, b) => b[1] - a[1]);
};

export function yearStats(
  year: number,
  data: { books: Book[]; authors: Author[]; rts: ReadThrough[]; sessions: Session[]; copies: Copy[] },
): YearStats {
  const y = String(year);
  const byId = new Map(data.books.map((b) => [b.id, b]));
  const authorName = new Map(data.authors.map((a) => [a.id, a.name]));
  const finishedRts = data.rts.filter((r) => r.outcome === 'finished' && r.finishedAt?.startsWith(y));
  const finishedBooks = [...new Set(finishedRts.map((r) => r.bookId))].map((id) => byId.get(id)).filter(Boolean) as Book[];
  const sessions = data.sessions.filter((s) => new Date(s.start).getFullYear() === year);
  const zero = () => ({ paper: 0, digital: 0, audio: 0, immersive: 0 }) as Record<Mode, number>;
  const minutesByMode = zero();
  const pagesByMode = zero();
  for (const s of sessions) {
    minutesByMode[s.mode] += sessionMinutes(s);
    const b = byId.get(s.bookId);
    if (b) pagesByMode[s.mode] += sessionPages(s, b);
  }
  const finishedByMonth = Array(12).fill(0);
  for (const r of finishedRts) if (r.finishedAt && r.finishedAt.length >= 7) finishedByMonth[Number(r.finishedAt.slice(5, 7)) - 1]++;
  const rated = finishedRts.filter((r) => r.rating != null);
  const ratingBuckets = [0, 0, 0, 0, 0];
  for (const r of rated) ratingBuckets[Math.min(4, Math.max(0, Math.ceil(r.rating!) - 1))]++;
  const spiced = finishedBooks.filter((b) => b.spice != null);
  const fav = [...rated].sort((a, b) => b.rating! - a.rating!)[0];
  const activeIds = new Set([...finishedBooks.map((b) => b.id), ...sessions.map((s) => s.bookId)]);
  const copies = data.copies.filter((c) => activeIds.has(c.bookId));
  return {
    year,
    finished: finishedRts.length,
    dnf: data.rts.filter((r) => r.outcome === 'dnf' && r.finishedAt?.startsWith(y)).length,
    pagesFinished: finishedBooks.reduce((s, b) => s + (b.pages ?? 0), 0),
    minutesByMode,
    pagesByMode,
    totalMinutes: Object.values(minutesByMode).reduce((a, b) => a + b, 0),
    finishedByMonth,
    ratingBuckets,
    avgRating: rated.length ? rated.reduce((s, r) => s + r.rating!, 0) / rated.length : undefined,
    avgSpice: spiced.length ? spiced.reduce((s, b) => s + b.spice!, 0) / spiced.length : undefined,
    formatMix: count(copies.map((c) => c.format)),
    sourceMix: count(copies.map((c) => c.source)),
    topAuthors: count(finishedBooks.flatMap((b) => b.authorIds.map((a) => authorName.get(a) ?? '?'))).slice(0, 5),
    topGenres: count(finishedBooks.flatMap((b) => b.genres)).slice(0, 8),
    topTropes: count(finishedBooks.flatMap((b) => b.tropes)).slice(0, 8),
    topMoods: count(finishedBooks.flatMap((b) => b.moods)).slice(0, 8),
    favorite: fav ? { book: byId.get(fav.bookId)!, rating: fav.rating! } : undefined,
    longest: [...finishedBooks].sort((a, b) => (b.pages ?? 0) - (a.pages ?? 0))[0],
    daysRead: new Set(sessions.map((s) => new Date(s.start).toDateString())).size,
  };
}
