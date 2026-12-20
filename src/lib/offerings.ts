import type { Book, BookEvent, Interest, Offering, OfferingKind, OfferingStatus, Preorder } from './types';
import { daysUntil, toISODate } from './dates';
import { parseIsbn } from './isbn';
import { eventTags, sortEvents } from './lineups';
import type { Format } from './types';

// ---------- Filter / sort / group ----------

export type GroupBy = 'event' | 'author' | 'deadline' | 'none';
export type SortBy = 'deadline' | 'release' | 'price' | 'title' | 'author' | 'seller' | 'event' | 'kind';
export type SortDir = 'asc' | 'desc';
export type InterestFilter = Interest | 'untriaged';

export interface OfferingFilter {
  eventIds?: string[]; // only items at any of these events
  interest?: InterestFilter[]; // empty/undefined = all
  openOnly?: boolean; // available and deadline not passed
  closesWithinDays?: number;
  signedOnly?: boolean;
  hideOwned?: boolean;
  hideOrdered?: boolean;
  kinds?: OfferingKind[]; // empty/undefined = all
  query?: string; // title, author, seller, edition
}

export interface OfferingCtx {
  today?: Date;
  nameOf: (authorId: string) => string;
  ownedBookIds?: Set<string>;
}

export const isOrdered = (o: Pick<Offering, 'preorderId' | 'orderedAt'>) => !!o.preorderId || !!o.orderedAt;

export function isOpen(o: Offering, today = new Date()): boolean {
  if (o.status !== 'available') return false;
  const d = daysUntil(o.ordersClose, today);
  return d == null || d >= 0;
}

export function filterOfferings(items: Offering[], f: OfferingFilter, ctx: OfferingCtx): Offering[] {
  const q = f.query?.trim().toLowerCase();
  return items.filter((o) => {
    if (f.eventIds && !o.eventIds.some((e) => f.eventIds!.includes(e))) return false;
    if (f.interest?.length && !f.interest.includes(o.interest ?? 'untriaged')) return false;
    if (f.openOnly && !isOpen(o, ctx.today)) return false;
    if (f.closesWithinDays != null) {
      const d = daysUntil(o.ordersClose, ctx.today);
      if (d == null || d < 0 || d > f.closesWithinDays) return false;
    }
    if (f.kinds?.length && !f.kinds.includes(o.kind ?? 'book')) return false;
    if (f.signedOnly && !o.signed) return false;
    if (f.hideOrdered && isOrdered(o)) return false;
    if (f.hideOwned && o.bookId && ctx.ownedBookIds?.has(o.bookId)) return false;
    if (q) {
      const hay = [o.title, o.seller, o.edition, ...o.authorIds.map(ctx.nameOf)].filter(Boolean).join(' ').toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

const firstAuthor = (o: Offering, nameOf: (id: string) => string) => (o.authorIds[0] ? nameOf(o.authorIds[0]) : '');

const KIND_ORDER: Record<OfferingKind, number> = { book: 0, bundle: 1, merch: 2 };

/**
 * Sorts like tapping a column header: ascending or descending. Items missing the value go last either way;
 * ties fall back to title. `eventStart` orders the Event column by date (earliest event first).
 */
export function sortOfferings(
  items: Offering[],
  by: SortBy,
  nameOf: (id: string) => string,
  opts: { dir?: SortDir; eventStart?: (eventId: string) => string | undefined } = {},
): Offering[] {
  const sign = opts.dir === 'desc' ? -1 : 1;
  const key = (o: Offering): string | number | undefined => {
    switch (by) {
      case 'deadline': return o.ordersClose;
      case 'release': return o.releaseDate;
      case 'price': return o.price;
      case 'title': return o.title.toLowerCase();
      case 'author': return firstAuthor(o, nameOf).toLowerCase() || undefined;
      case 'seller': return o.seller?.toLowerCase() || undefined;
      case 'kind': return KIND_ORDER[o.kind ?? 'book'];
      case 'event': {
        const starts = o.eventIds.map((e) => opts.eventStart?.(e) ?? '').filter(Boolean).sort();
        return starts[0];
      }
    }
  };
  return [...items].sort((a, b) => {
    const x = key(a);
    const y = key(b);
    if (x == null || x === '') return y == null || y === '' ? a.title.localeCompare(b.title) : 1;
    if (y == null || y === '') return -1;
    if (x < y) return -sign;
    if (x > y) return sign;
    return a.title.localeCompare(b.title);
  });
}

// ---------- Her list: what she's tracking ----------

export interface ListSection {
  id: 'want' | 'maybe' | 'ordered';
  label: string;
  items: Offering[];
  total: number;
}

/** Splits what she's tracking: Want and Maybe (not ordered yet) and Ordered. Order within each is kept. */
export function myList(items: Offering[]): ListSection[] {
  const sum = (xs: Offering[]) => xs.reduce((s, o) => s + priceOf(o), 0);
  const want = items.filter((o) => o.interest === 'want' && !isOrdered(o));
  const maybe = items.filter((o) => o.interest === 'maybe' && !isOrdered(o));
  const ordered = items.filter(isOrdered);
  return [
    { id: 'want', label: 'Want', items: want, total: sum(want) },
    { id: 'maybe', label: 'Maybe', items: maybe, total: sum(maybe) },
    { id: 'ordered', label: 'Ordered', items: ordered, total: sum(ordered) },
  ];
}

/** The most urgent open deadline among items she wants or might want. */
export function nextDeadline(items: Offering[], today = new Date()): Offering | undefined {
  return items
    .filter((o) => (o.interest === 'want' || o.interest === 'maybe') && !isOrdered(o) && isOpen(o, today) && o.ordersClose)
    .sort((a, b) => a.ordersClose!.localeCompare(b.ordersClose!) || (a.interest === 'want' ? -1 : 1))[0];
}

const csvCell = (v: unknown) => {
  const s = v == null ? '' : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** Her list as a spreadsheet (opens in Numbers / Sheets / Excel). */
export function listToCSV(sections: ListSection[], nameOf: (id: string) => string, eventName: (id: string) => string): string {
  const head = ['List', 'Title', 'Author', 'Event', 'Kind', 'Format / edition', 'Signed', 'Price', 'Order by', 'Seller', 'Order link'];
  const rows = sections.flatMap((sec) =>
    sec.items.map((o) => [
      sec.label,
      o.title,
      o.authorIds.map(nameOf).filter(Boolean).join(', '),
      o.eventIds.map(eventName).filter(Boolean).join(', '),
      o.kind ?? 'book',
      [o.format, o.edition].filter(Boolean).join(' · '),
      o.signed ? 'yes' : '',
      o.price != null ? (o.priceMax ? `${o.price}-${o.priceMax}` : o.price) : '',
      o.ordersClose ?? '',
      o.seller ?? '',
      o.orderUrl ?? '',
    ]),
  );
  return [head, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n');
}

export interface OfferingGroup {
  key: string;
  label: string;
  items: Offering[];
}

export const DEADLINE_BUCKETS = ['Closing this week', 'Closing this month', 'Later', 'No deadline', 'Closed'] as const;

export function deadlineBucket(o: Offering, today = new Date()): (typeof DEADLINE_BUCKETS)[number] {
  const d = daysUntil(o.ordersClose, today);
  if (o.status !== 'available' || (d != null && d < 0)) return 'Closed';
  if (d == null) return 'No deadline';
  if (d <= 7) return 'Closing this week';
  if (d <= 31) return 'Closing this month';
  return 'Later';
}

/**
 * Groups already-sorted items. An item at several events (or with several authors) appears in each of those groups.
 * `eventOrder` limits and orders the event groups (her selected events).
 */
export function groupOfferings(
  items: Offering[],
  by: GroupBy,
  ctx: OfferingCtx & { events: BookEvent[]; eventOrder?: string[] },
): OfferingGroup[] {
  if (by === 'none') return [{ key: 'all', label: 'All', items }];
  if (by === 'deadline') {
    return DEADLINE_BUCKETS.map((b) => ({ key: b, label: b, items: items.filter((o) => deadlineBucket(o, ctx.today) === b) })).filter((g) => g.items.length);
  }
  if (by === 'event') {
    const order = ctx.eventOrder ?? sortEvents(ctx.events).map((e) => e.id);
    const name = new Map(ctx.events.map((e) => [e.id, e.name]));
    const groups = order.map((id) => ({ key: id, label: name.get(id) ?? 'Event', items: items.filter((o) => o.eventIds.includes(id)) }));
    const none = items.filter((o) => !o.eventIds.some((e) => order.includes(e)));
    return [...groups, ...(none.length ? [{ key: '_none', label: 'Not at a selected event', items: none }] : [])].filter((g) => g.items.length);
  }
  const m = new Map<string, Offering[]>();
  for (const o of items) {
    const ids = o.authorIds.length ? o.authorIds : ['_unknown'];
    for (const a of ids) m.set(a, [...(m.get(a) ?? []), o]);
  }
  return [...m.entries()]
    .map(([id, list]) => ({ key: id, label: id === '_unknown' ? 'Unknown author' : ctx.nameOf(id) || 'Unknown author', items: list }))
    .sort((a, b) => (a.key === '_unknown' ? 1 : b.key === '_unknown' ? -1 : a.label.localeCompare(b.label)));
}

// ---------- Budget ----------

export interface BudgetLine {
  eventId: string;
  want: number;
  maybe: number;
  ordered: number;
  cap?: number;
  remaining?: number; // cap - ordered - want
}

const priceOf = (x: { price?: number }) => (typeof x.price === 'number' && Number.isFinite(x.price) ? x.price : 0);
const liveOrder = (p: Preorder) => p.status !== 'cancelled';
const orderedNoRecord = (o: Offering) => !!o.orderedAt && !o.preorderId;

/**
 * Per event: planned (want / maybe, not yet ordered) and ordered (pre-orders picked up at that event).
 * The total counts each item once even when it's at several events.
 */
export function budget(
  items: Offering[],
  preorders: Preorder[],
  eventIds: string[],
  caps: Record<string, number | undefined> = {},
): { lines: BudgetLine[]; total: Omit<BudgetLine, 'eventId'> } {
  const planned = (o: Offering, i: Interest) => o.interest === i && !isOrdered(o);
  const lines = eventIds.map((eventId) => {
    const here = items.filter((o) => o.eventIds.includes(eventId));
    const want = here.filter((o) => planned(o, 'want')).reduce((s, o) => s + priceOf(o), 0);
    const maybe = here.filter((o) => planned(o, 'maybe')).reduce((s, o) => s + priceOf(o), 0);
    const ordered =
      preorders.filter((p) => p.pickupEventId === eventId && liveOrder(p)).reduce((s, p) => s + priceOf(p), 0) +
      here.filter(orderedNoRecord).reduce((s, o) => s + priceOf(o), 0);
    const cap = caps[eventId];
    return { eventId, want, maybe, ordered, cap, remaining: cap != null ? cap - ordered - want : undefined };
  });
  const sel = items.filter((o) => o.eventIds.some((e) => eventIds.includes(e)));
  const want = sel.filter((o) => planned(o, 'want')).reduce((s, o) => s + priceOf(o), 0);
  const maybe = sel.filter((o) => planned(o, 'maybe')).reduce((s, o) => s + priceOf(o), 0);
  const ordered =
    preorders.filter((p) => p.pickupEventId && eventIds.includes(p.pickupEventId) && liveOrder(p)).reduce((s, p) => s + priceOf(p), 0) +
    sel.filter(orderedNoRecord).reduce((s, o) => s + priceOf(o), 0);
  const capVals = eventIds.map((e) => caps[e]).filter((c): c is number => c != null);
  const cap = capVals.length ? capVals.reduce((a, b) => a + b, 0) : undefined;
  return { lines, total: { want, maybe, ordered, cap, remaining: cap != null ? cap - ordered - want : undefined } };
}

// ---------- Matching ----------

export const normTitle = (t: string) =>
  t
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\(.*?\)|\[.*?\]/g, ' ')
    .replace(/[^a-z0-9 ]+/g, ' ')
    .replace(/^(the|a|an) /, '')
    .replace(/\s+/g, ' ')
    .trim();

/** Indexes her books once, for matching many items (ISBN, else same title and a shared author). */
export function bookMatcher(books: Book[]) {
  const byIsbn = new Map(books.filter((b) => b.isbn13).map((b) => [b.isbn13!, b]));
  const byTitle = new Map<string, Book[]>();
  for (const b of books) {
    const t = normTitle(b.title);
    byTitle.set(t, [...(byTitle.get(t) ?? []), b]);
  }
  return (o: Pick<Offering, 'title' | 'authorIds' | 'isbn13'>): Book | undefined =>
    (o.isbn13 ? byIsbn.get(o.isbn13) : undefined) ??
    byTitle.get(normTitle(o.title))?.find((b) => !o.authorIds.length || !b.authorIds.length || b.authorIds.some((a) => o.authorIds.includes(a)));
}

/** The book in her catalog this item is (ISBN, else same title and a shared author). */
export function matchBook(o: Pick<Offering, 'title' | 'authorIds' | 'isbn13'>, books: Book[]): Book | undefined {
  return bookMatcher(books)(o);
}

/** Identity for de-duplicating re-imports: same title, authors and events. */
export function offeringKey(o: { title: string; authorKeys: string[]; eventIds: string[] }): string {
  return [normTitle(o.title), [...o.authorKeys].sort().join('+'), [...o.eventIds].sort().join('+')].join('|');
}

// ---------- Import (CSV / TSV / JSON from order forms, spreadsheets, notes apps) ----------

export const OFFERING_FIELDS = [
  { id: 'title', label: 'Title', synonyms: ['title', 'book', 'book title', 'item', 'item name', 'product', 'product name', 'name'] },
  { id: 'author', label: 'Author', synonyms: ['author', 'authors', 'author name', 'by', 'writer', 'pen name'] },
  { id: 'event', label: 'Event', synonyms: ['event', 'event name', 'events', 'festival', 'signing', 'convention', 'con'] },
  { id: 'price', label: 'Price', synonyms: ['price', 'cost', 'amount', 'total', 'price usd', 'price ($)', 'usd', '$'] },
  { id: 'edition', label: 'Edition', synonyms: ['edition', 'version', 'variant', 'special edition', 'type', 'description', 'details'] },
  { id: 'format', label: 'Format', synonyms: ['format', 'binding', 'cover', 'cover type'] },
  { id: 'signed', label: 'Signed', synonyms: ['signed', 'signed?', 'autographed', 'signature'] },
  { id: 'personalized', label: 'Personalized', synonyms: ['personalized', 'personalised', 'personalized?', 'inscribed', 'inscription'] },
  { id: 'ordersClose', label: 'Orders close', synonyms: ['deadline', 'order deadline', 'orders close', 'order by', 'close date', 'closes', 'preorder deadline', 'pre-order deadline', 'last day to order', 'due', 'due date'] },
  { id: 'ordersOpen', label: 'Orders open', synonyms: ['orders open', 'open date', 'opens', 'preorder opens', 'pre-order opens'] },
  { id: 'releaseDate', label: 'Release date', synonyms: ['release date', 'release', 'pub date', 'publication date', 'on sale', 'on sale date'] },
  { id: 'orderUrl', label: 'Order link', synonyms: ['link', 'url', 'order link', 'order form', 'form', 'preorder link', 'pre-order link', 'order url', 'shop link'] },
  { id: 'seller', label: 'Seller', synonyms: ['seller', 'shop', 'store', 'vendor', 'sold by', 'bookseller', 'retailer'] },
  { id: 'isbn', label: 'ISBN', synonyms: ['isbn', 'isbn13', 'isbn-13', 'isbn 13', 'ean'] },
  { id: 'status', label: 'Availability', synonyms: ['status', 'availability', 'stock', 'in stock', 'available'] },
  { id: 'notes', label: 'Notes', synonyms: ['notes', 'note', 'comments', 'comment', 'info'] },
] as const;

export type OfferingField = (typeof OFFERING_FIELDS)[number]['id'];
export type OfferingMapping = Partial<Record<OfferingField, string>>;

const normHeader = (s: string) => s.toLowerCase().replace(/[_]+/g, ' ').replace(/\s+/g, ' ').trim();

export function guessOfferingMapping(headers: string[]): OfferingMapping {
  const m: OfferingMapping = {};
  const used = new Set<string>();
  const claim = (f: OfferingField, h: string | undefined) => {
    if (h && !used.has(h) && !m[f]) { m[f] = h; used.add(h); }
  };
  // Exact synonyms first, then "contains" (e.g. "Order Deadline (PST)").
  for (const f of OFFERING_FIELDS) claim(f.id, headers.find((h) => (f.synonyms as readonly string[]).includes(normHeader(h))));
  for (const f of OFFERING_FIELDS)
    claim(f.id, headers.find((h) => !used.has(h) && (f.synonyms as readonly string[]).some((syn) => syn.length > 3 && normHeader(h).includes(syn))));
  return m;
}

export function parsePrice(raw?: string): { price?: number; currency?: string } {
  if (!raw) return {};
  const s = raw.trim();
  const currency = /£/.test(s) ? 'GBP' : /€/.test(s) ? 'EUR' : /CA\$|CAD/i.test(s) ? 'CAD' : /\$|usd/i.test(s) ? 'USD' : undefined;
  const m = s.replace(/,(?=\d{3}\b)/g, '').match(/\d+(?:[.,]\d{1,2})?/);
  return { price: m ? Number(m[0].replace(',', '.')) : undefined, currency };
}

export const truthy = (raw?: string) => !!raw && /^(y|yes|true|1|x|signed|personalized|personalised|✓)\b/i.test(raw.trim());

export function parseStatus(raw?: string): OfferingStatus {
  const s = (raw ?? '').toLowerCase();
  if (/sold ?out|out of stock|unavailable|^no$/.test(s)) return 'sold-out';
  if (/closed|ended|expired/.test(s)) return 'closed';
  return 'available';
}

export function parseFormat(raw?: string): Format | undefined {
  const s = (raw ?? '').toLowerCase();
  if (/hard ?(cover|back)|\bhc\b/.test(s)) return 'hardcover';
  if (/paper ?back|\bpb\b|softcover|trade/.test(s)) return 'paperback';
  if (/e-?book|kindle|digital/.test(s)) return 'ebook';
  if (/audio/.test(s)) return 'audiobook';
  return undefined;
}

/** Matches a free-text event cell to her events by tag ("BRBF"), exact name, or name containment. */
export function matchEvents(raw: string, events: BookEvent[]): string[] {
  const tags = eventTags(events);
  const parts = raw.split(/[;,|/]| & /).map((x) => x.trim().toLowerCase()).filter(Boolean);
  const out = new Set<string>();
  for (const p of parts) {
    const hit =
      events.find((e) => tags.get(e.id)?.toLowerCase() === p) ??
      events.find((e) => e.name.toLowerCase() === p) ??
      events.find((e) => e.name.toLowerCase().includes(p) || p.includes(e.name.toLowerCase().split(':')[0]));
    if (hit) out.add(hit.id);
  }
  return [...out];
}

export interface OfferingDraft {
  title: string;
  authorNames: string[];
  eventIds: string[];
  eventText?: string; // the raw cell, kept when it matched none of her events
  isbn13?: string;
  format?: Format;
  edition?: string;
  signed?: boolean;
  personalized?: boolean;
  price?: number;
  currency: string;
  ordersOpen?: string;
  ordersClose?: string;
  releaseDate?: string;
  orderUrl?: string;
  seller?: string;
  status: OfferingStatus;
  notes?: string;
  kind?: OfferingKind;
  priceMax?: number;
  sourceId?: string;
}

/** Rows from CSV/TSV, or a JSON array of objects, normalized to string cells. */
export function rowsFromJSON(json: unknown): { headers: string[]; rows: Record<string, string>[] } {
  const arr = Array.isArray(json) ? json : json && typeof json === 'object' ? (Object.values(json).find(Array.isArray) as unknown[] | undefined) ?? [] : [];
  const rows = arr
    .filter((r): r is Record<string, unknown> => !!r && typeof r === 'object')
    .map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, Array.isArray(v) ? v.join(', ') : v == null ? '' : String(v)])));
  const headers = [...new Set(rows.flatMap((r) => Object.keys(r)))];
  return { headers, rows };
}

export function parseOfferingRows(
  rows: Record<string, string>[],
  mapping: OfferingMapping,
  opts: { events: BookEvent[]; defaultEventIds: string[] },
): OfferingDraft[] {
  const get = (r: Record<string, string>, f: OfferingField) => (mapping[f] ? (r[mapping[f]!] ?? '').trim() : '');
  return rows
    .filter((r) => get(r, 'title'))
    .map((r) => {
      const eventText = get(r, 'event');
      const matched = eventText ? matchEvents(eventText, opts.events) : [];
      const { price, currency } = parsePrice(get(r, 'price'));
      const edition = get(r, 'edition');
      const signedCell = get(r, 'signed');
      return {
        title: get(r, 'title'),
        authorNames: get(r, 'author').split(/;|&| and |\//).map((x) => x.trim()).filter(Boolean),
        eventIds: matched.length ? matched : opts.defaultEventIds,
        eventText: eventText && !matched.length ? eventText : undefined,
        isbn13: parseIsbn(get(r, 'isbn')).isbn13,
        format: parseFormat(get(r, 'format')) ?? parseFormat(edition),
        edition: edition || undefined,
        signed: signedCell ? truthy(signedCell) : /\bsigned\b/i.test(edition) || undefined,
        personalized: truthy(get(r, 'personalized')) || /personali[sz]ed/i.test(edition) || undefined,
        price,
        currency: currency ?? 'USD',
        ordersOpen: toISODate(get(r, 'ordersOpen')),
        ordersClose: toISODate(get(r, 'ordersClose')),
        releaseDate: toISODate(get(r, 'releaseDate')),
        orderUrl: /^https?:\/\//i.test(get(r, 'orderUrl')) ? get(r, 'orderUrl') : undefined,
        seller: get(r, 'seller') || undefined,
        status: parseStatus(get(r, 'status')),
        notes: get(r, 'notes') || undefined,
      };
    });
}

/** A short summary like "3 events · 12 authors · 4 closing soon" for entry-point cards. */
export function plannerSummary(items: Offering[], today = new Date()) {
  const open = items.filter((o) => isOpen(o, today) && !isOrdered(o) && o.interest !== 'skip');
  const soon = open.filter((o) => {
    const d = daysUntil(o.ordersClose, today);
    return d != null && d <= 7;
  });
  return { open: open.length, closingSoon: soon.length };
}

/** Link into the planner preselecting events and/or an author search. */
export const plannerLink = (eventIds?: string[], author?: string) =>
  `/events/planner${eventIds?.length || author ? '?' : ''}${eventIds?.length ? `e=${eventIds.join(',')}` : ''}${eventIds?.length && author ? '&' : ''}${author ? `author=${encodeURIComponent(author)}` : ''}`;

