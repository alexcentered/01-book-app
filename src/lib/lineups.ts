import type { Book, BookEvent, Copy, Preorder } from './types';

export const isOpenPreorder = (p: Preorder) => p.status !== 'delivered' && p.status !== 'cancelled';

const isPast = (e: BookEvent, today: string) => !e.dateTBD && !!e.start && (e.end ?? e.start) < today;

/** Dated events first in date order, then TBD events (high priority first), then by name. */
export function sortEvents(events: BookEvent[]): BookEvent[] {
  const key = (e: BookEvent) => (e.dateTBD || !e.start ? '9999' : e.start);
  return [...events].sort(
    (a, b) => key(a).localeCompare(key(b)) || Number(b.priority === 'high') - Number(a.priority === 'high') || a.name.localeCompare(b.name),
  );
}

/** Default lens: everything she might still attend (upcoming or TBD, not skipped). */
export function defaultSelection(events: BookEvent[], today: string): string[] {
  return sortEvents(events)
    .filter((e) => !isPast(e, today) && e.status !== 'skipped')
    .map((e) => e.id);
}

/** Short badge for an event: "Love and Books" -> "LB", "LA Times Festival of Books" -> "LATFB". */
export function eventTag(e: Pick<BookEvent, 'name'>): string {
  const words = e.name.split(':')[0].replace(/[^\p{L}\p{N}\s&]/gu, ' ').split(/\s+/).filter(Boolean);
  const caps = words.filter((w) => !/^(and|of|the|a|an|&|for|in|at)$/i.test(w));
  const tag = caps.map((w) => (/^[A-Z]{2,4}$/.test(w) ? w : w[0].toUpperCase())).join('');
  return (tag || e.name.slice(0, 3)).slice(0, 6);
}

export interface LineupRow {
  authorId: string;
  eventIds: string[]; // selected events this author appears at, in event order
  catalog: number; // books by them in her catalog
  ownedPrint: number; // owned physical copies (signable)
  openPreorders: Preorder[];
}

/** Authors across the selected events, most-overlapping first. */
export function lineupRows(
  events: BookEvent[],
  data: { books: Book[]; copies: Copy[]; preorders: Preorder[] },
  nameOf: (authorId: string) => string = (a) => a,
): LineupRow[] {
  const ordered = sortEvents(events);
  const byAuthor = new Map<string, string[]>();
  for (const e of ordered) for (const a of new Set(e.authorIds)) byAuthor.set(a, [...(byAuthor.get(a) ?? []), e.id]);
  const owned = new Set(
    data.copies.filter((c) => c.ownership === 'owned' && (c.format === 'paperback' || c.format === 'hardcover')).map((c) => c.bookId),
  );
  const rows: LineupRow[] = [];
  for (const [authorId, eventIds] of byAuthor) {
    const theirs = data.books.filter((b) => b.authorIds.includes(authorId));
    const ids = new Set(theirs.map((b) => b.id));
    rows.push({
      authorId,
      eventIds,
      catalog: theirs.length,
      ownedPrint: theirs.filter((b) => owned.has(b.id)).length,
      openPreorders: data.preorders.filter((p) => ids.has(p.bookId) && isOpenPreorder(p)),
    });
  }
  return rows.sort((a, b) => b.eventIds.length - a.eventIds.length || nameOf(a.authorId).localeCompare(nameOf(b.authorId)));
}

/** Pairs of selected events that share authors, most shared first. */
export function sharedPairs(events: BookEvent[]): { a: BookEvent; b: BookEvent; authorIds: string[] }[] {
  const ordered = sortEvents(events);
  const out: { a: BookEvent; b: BookEvent; authorIds: string[] }[] = [];
  for (let i = 0; i < ordered.length; i++)
    for (let j = i + 1; j < ordered.length; j++) {
      const setB = new Set(ordered[j].authorIds);
      const shared = [...new Set(ordered[i].authorIds)].filter((x) => setB.has(x));
      if (shared.length) out.push({ a: ordered[i], b: ordered[j], authorIds: shared });
    }
  return out.sort((x, y) => y.authorIds.length - x.authorIds.length);
}

export interface EventPreorder {
  preorder: Preorder;
  pickupAt?: string; // event id, when she marked it for pickup at a selected event
  authorAt: string[]; // selected events where one of the book's authors appears
}

/** Open pre-orders connected to the selected events: picked up there, or by an author on a lineup. */
export function eventPreorders(events: BookEvent[], books: Book[], preorders: Preorder[]): EventPreorder[] {
  const ordered = sortEvents(events);
  const selected = new Set(ordered.map((e) => e.id));
  const bookById = new Map(books.map((b) => [b.id, b]));
  const out: EventPreorder[] = [];
  for (const p of preorders) {
    if (!isOpenPreorder(p)) continue;
    const book = bookById.get(p.bookId);
    const authorAt = book ? ordered.filter((e) => book.authorIds.some((a) => e.authorIds.includes(a))).map((e) => e.id) : [];
    const pickupAt = p.pickupEventId && selected.has(p.pickupEventId) ? p.pickupEventId : undefined;
    if (pickupAt || authorAt.length) out.push({ preorder: p, pickupAt, authorAt });
  }
  return out.sort((a, b) => (a.preorder.releaseDate ?? '9999').localeCompare(b.preorder.releaseDate ?? '9999'));
}

/** Unique tags for a set of events (adds 2, 3… when initials collide). */
export function eventTags(events: BookEvent[]): Map<string, string> {
  const seen = new Map<string, number>();
  const out = new Map<string, string>();
  for (const e of sortEvents(events)) {
    const t = eventTag(e);
    const n = (seen.get(t) ?? 0) + 1;
    seen.set(t, n);
    out.set(e.id, n > 1 ? `${t}${n}` : t);
  }
  return out;
}
