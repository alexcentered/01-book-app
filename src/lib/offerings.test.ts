import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseCSV } from '../io/adapters';
import type { Book, BookEvent, Offering, Preorder } from './types';
import {
  budget,
  deadlineBucket,
  filterOfferings,
  groupOfferings,
  listToCSV,
  myList,
  nextDeadline,
  guessOfferingMapping,
  matchBook,
  matchEvents,
  offeringKey,
  parseOfferingRows,
  parsePrice,
  plannerSummary,
  rowsFromJSON,
  sortOfferings,
} from './offerings';
import { offeringsToICS } from './ics';

const today = new Date('2027-04-20T12:00:00');
const ev = (id: string, name: string, start: string): BookEvent => ({
  id, name, start, dateTBD: false, status: 'going', authorIds: [], bookIds: [], source: 'seed', verified: true, createdAt: 1,
});
const events = [
  ev('brbf', 'Black Romance Book Fest', '2027-06-11'),
  ev('cat', 'Cali Author Takeover: Summer Breeze Book Fest', '2027-08-06'),
  ev('lib', 'Love-In-Books Hollywood', '2027-04-02'),
];
const names: Record<string, string> = { kr: 'Kennedy Ryan', krn: 'Kelly R. Nelson', aca: 'A.C. Arthur' };
const nameOf = (id: string) => names[id] ?? '';

let n = 0;
const off = (p: Partial<Offering>): Offering => ({
  id: `o${++n}`, title: `Title ${n}`, authorIds: [], eventIds: ['brbf'], currency: 'USD', status: 'available', source: 'manual', createdAt: n, ...p,
});

const items = [
  off({ id: 'a', title: 'Before I Let Go', authorIds: ['kr'], ordersClose: '2027-04-25', price: 25, signed: true, interest: 'want', bookId: 'b1' }),
  off({ id: 'b', title: 'Reel', authorIds: ['kr'], ordersClose: '2027-05-15', price: 22.5, interest: 'maybe' }),
  off({ id: 'c', title: 'Summer', authorIds: ['krn'], eventIds: ['brbf', 'cat'], ordersClose: '2027-06-15', price: 30, interest: 'want' }),
  off({ id: 'd', title: 'Rare', authorIds: ['aca'], ordersClose: '2027-04-25', price: 45, status: 'sold-out' }),
  off({ id: 'e', title: 'No deadline', authorIds: [], eventIds: ['cat'], price: 18, interest: 'skip' }),
  off({ id: 'f', title: 'Ordered one', authorIds: ['kr'], ordersClose: '2027-04-22', price: 20, interest: 'want', preorderId: 'p1' }),
];

describe('offerings: filter / sort / group', () => {
  const ctx = { today, nameOf, ownedBookIds: new Set(['b1']) };
  const ids = (xs: Offering[]) => xs.map((x) => x.id);

  it('filters by event, interest, deadline window, signed, owned, ordered and query', () => {
    expect(ids(filterOfferings(items, { eventIds: ['cat'] }, ctx))).toEqual(['c', 'e']);
    expect(ids(filterOfferings(items, { interest: ['untriaged'] }, ctx))).toEqual(['d']);
    expect(ids(filterOfferings(items, { interest: ['want', 'maybe'] }, ctx))).toEqual(['a', 'b', 'c', 'f']);
    expect(ids(filterOfferings(items, { closesWithinDays: 7 }, ctx))).toEqual(['a', 'd', 'f']);
    expect(ids(filterOfferings(items, { openOnly: true, closesWithinDays: 30 }, ctx))).toEqual(['a', 'b', 'f']);
    expect(ids(filterOfferings(items, { signedOnly: true }, ctx))).toEqual(['a']);
    expect(ids(filterOfferings(items, { hideOwned: true, hideOrdered: true }, ctx))).toEqual(['b', 'c', 'd', 'e']);
    expect(ids(filterOfferings(items, { query: 'kennedy' }, ctx))).toEqual(['a', 'b', 'f']);
  });

  it('sorts with missing values last', () => {
    expect(ids(sortOfferings(items, 'deadline', nameOf))).toEqual(['f', 'a', 'd', 'b', 'c', 'e']);
    expect(ids(sortOfferings(items, 'price', nameOf))).toEqual(['e', 'f', 'b', 'a', 'c', 'd']);
    expect(sortOfferings(items, 'author', nameOf).at(-1)!.id).toBe('e');
  });

  it('sorts like column headers: direction, seller, kind and event date', () => {
    expect(ids(sortOfferings(items, 'price', nameOf, { dir: 'desc' }))).toEqual(['d', 'c', 'a', 'b', 'f', 'e']);
    expect(ids(sortOfferings(items, 'deadline', nameOf, { dir: 'desc' })).at(-1)).toBe('e'); // missing deadline still last
    const kinds = [off({ id: 'm', kind: 'merch' }), off({ id: 'k' }), off({ id: 'u', kind: 'bundle' })];
    expect(ids(sortOfferings(kinds, 'kind', nameOf))).toEqual(['k', 'u', 'm']);
    const sellers = [off({ id: 's2', seller: 'Zed Books' }), off({ id: 's1', seller: 'author shop' }), off({ id: 's0' })];
    expect(ids(sortOfferings(sellers, 'seller', nameOf))).toEqual(['s1', 's2', 's0']);
    const start = (id: string) => events.find((e) => e.id === id)?.start;
    expect(ids(sortOfferings(items, 'event', nameOf, { eventStart: start })).slice(-1)).toEqual(['e']); // CAT (Aug) after BRBF (Jun)
    expect(ids(sortOfferings(items, 'event', nameOf, { eventStart: start, dir: 'desc' }))[0]).toBe('e');
  });

  it('builds her list: want / maybe / ordered with totals, the next deadline, and a spreadsheet', () => {
    const list = myList(items);
    expect(list.map((sec) => [sec.id, ids(sec.items), sec.total])).toEqual([
      ['want', ['a', 'c'], 55],
      ['maybe', ['b'], 22.5],
      ['ordered', ['f'], 20],
    ]);
    expect(nextDeadline(items, today)?.id).toBe('a'); // f closes sooner but is already ordered
    const csv = listToCSV(list, nameOf, (id) => events.find((e) => e.id === id)?.name ?? '');
    const lines = csv.split('\r\n');
    expect(lines[0]).toBe('List,Title,Author,Event,Kind,Format / edition,Signed,Price,Order by,Seller,Order link');
    expect(lines[1]).toBe('Want,Before I Let Go,Kennedy Ryan,Black Romance Book Fest,book,,yes,25,2027-04-25,,');
    expect(lines[2]).toContain('"Black Romance Book Fest, Cali Author Takeover: Summer Breeze Book Fest"');
    expect(lines).toHaveLength(5);
  });

  it('groups by event (item at two events shows in both), author and deadline', () => {
    const byEvent = groupOfferings(items, 'event', { ...ctx, events });
    expect(byEvent.map((g) => [g.label, g.items.length])).toEqual([
      ['Black Romance Book Fest', 5],
      ['Cali Author Takeover: Summer Breeze Book Fest', 2],
    ]);
    const limited = groupOfferings(items, 'event', { ...ctx, events, eventOrder: ['cat'] });
    expect(limited.map((g) => g.label)).toEqual(['Cali Author Takeover: Summer Breeze Book Fest', 'Not at a selected event']);
    const byAuthor = groupOfferings(items, 'author', { ...ctx, events });
    expect(byAuthor.map((g) => [g.label, g.items.length])).toEqual([
      ['A.C. Arthur', 1],
      ['Kelly R. Nelson', 1],
      ['Kennedy Ryan', 3],
      ['Unknown author', 1],
    ]);
    const byDeadline = groupOfferings(items, 'deadline', { ...ctx, events });
    expect(byDeadline.map((g) => g.label)).toEqual(['Closing this week', 'Closing this month', 'Later', 'No deadline', 'Closed']);
    expect(deadlineBucket(items[3], today)).toBe('Closed');
  });

  it('summarizes open and closing-soon counts (skip and ordered excluded)', () => {
    expect(plannerSummary(items, today)).toEqual({ open: 3, closingSoon: 1 });
  });
});

describe('offerings: budget', () => {
  const preorders: Preorder[] = [
    { id: 'p1', bookId: 'x', retailer: 'Author shop', price: 20, currency: 'USD', status: 'ordered', pickupEventId: 'brbf', createdAt: 1 },
    { id: 'p2', bookId: 'y', retailer: 'Author shop', price: 99, currency: 'USD', status: 'cancelled', pickupEventId: 'brbf', createdAt: 1 },
  ];
  it('totals want / maybe / ordered per event against a cap, counting shared items once in the total', () => {
    const { lines, total } = budget(items, preorders, ['brbf', 'cat'], { brbf: 100 });
    expect(lines[0]).toEqual({ eventId: 'brbf', want: 55, maybe: 22.5, ordered: 20, cap: 100, remaining: 25 });
    expect(lines[1]).toMatchObject({ eventId: 'cat', want: 30, maybe: 0, ordered: 0, cap: undefined, remaining: undefined });
    expect(total).toEqual({ want: 55, maybe: 22.5, ordered: 20, cap: 100, remaining: 25 });
  });
});

describe('offerings: matching and import', () => {
  const book = (p: Partial<Book>) => ({ id: 'b', title: 'x', authorIds: [], ...p }) as Book;

  it('matches books by ISBN, else title and author', () => {
    const books = [book({ id: 'b1', title: 'Before I Let Go', authorIds: ['kr'] }), book({ id: 'b2', title: 'Reel', authorIds: ['other'], isbn13: '9780000000001' })];
    expect(matchBook({ title: 'whatever', authorIds: [], isbn13: '9780000000001' }, books)?.id).toBe('b2');
    expect(matchBook({ title: 'Before I Let Go (Signed Edition)', authorIds: ['kr'] }, books)?.id).toBe('b1');
    expect(matchBook({ title: 'Reel', authorIds: ['kr'] }, books)).toBeUndefined();
  });

  it('parses prices and event names', () => {
    expect(parsePrice('$25.00')).toEqual({ price: 25, currency: 'USD' });
    expect(parsePrice('£1,250.5')).toEqual({ price: 1250.5, currency: 'GBP' });
    expect(parsePrice('45')).toEqual({ price: 45, currency: undefined });
    expect(matchEvents('BRBF; CAT', events)).toEqual(['brbf', 'cat']);
    expect(matchEvents('love-in-books hollywood', events)).toEqual(['lib']);
    expect(matchEvents('Some Other Con', events)).toEqual([]);
  });

  it('auto-maps a messy order-form CSV and parses it', () => {
    const text = readFileSync(resolve(__dirname, '../io/__fixtures__/event-preorders.csv'), 'utf8');
    const { headers, rows } = parseCSV(text);
    const mapping = guessOfferingMapping(headers);
    expect(mapping).toMatchObject({
      title: 'Book Title', author: 'Author Name', event: 'Event', price: 'Price ($)', edition: 'Special Edition', signed: 'Signed?',
      ordersClose: 'Order Deadline (PST)', releaseDate: 'Release Date', orderUrl: 'Order Form', seller: 'Sold By', isbn: 'ISBN-13', status: 'Status',
    });
    const drafts = parseOfferingRows(rows, mapping, { events, defaultEventIds: ['lib'] });
    expect(drafts).toHaveLength(5); // the row without a title is dropped
    expect(drafts[0]).toMatchObject({
      title: 'Before I Let Go', authorNames: ['Kennedy Ryan'], eventIds: ['brbf'], price: 25, currency: 'USD', signed: true,
      format: 'hardcover', ordersClose: '2027-05-01', releaseDate: '2022-01-01', isbn13: '9781538706794', status: 'available', seller: 'Author shop',
    });
    expect(drafts[1]).toMatchObject({ eventIds: ['brbf'], price: 22.5, format: 'paperback', ordersClose: '2027-05-20' });
    expect(drafts[2]).toMatchObject({ eventIds: ['brbf', 'cat'], signed: false, ordersClose: '2027-06-15' });
    expect(drafts[3]).toMatchObject({ status: 'sold-out', signed: true, price: 45, orderUrl: undefined });
    expect(drafts[4]).toMatchObject({ eventIds: ['lib'], ordersClose: undefined }); // no event column value: uses the chosen event
  });

  it('reads JSON arrays and dedupes re-imports by title, authors and events', () => {
    const { headers, rows } = rowsFromJSON({ items: [{ title: 'A', authors: ['X', 'Y'], price: 10 }] });
    expect(headers).toEqual(['title', 'authors', 'price']);
    expect(rows[0].authors).toBe('X, Y');
    const k1 = offeringKey({ title: 'The Book (Signed)', authorKeys: ['b', 'a'], eventIds: ['e2', 'e1'] });
    const k2 = offeringKey({ title: 'book', authorKeys: ['a', 'b'], eventIds: ['e1', 'e2'] });
    expect(k1).toBe(k2);
  });
});

describe('offerings: deadline reminders', () => {
  it('makes one all-day event per deadline with 3-day and 1-day alarms, only for open want/maybe items', () => {
    const ics = offeringsToICS(items, nameOf, (id) => events.find((e) => e.id === id)?.name ?? '');
    expect(ics.match(/BEGIN:VEVENT/g)).toHaveLength(3); // a (04-25), b (05-15), c (06-15); d sold out, e skip, f ordered
    expect(ics.match(/BEGIN:VALARM/g)).toHaveLength(6);
    expect(ics).toContain('DTSTART;VALUE=DATE:20270425');
    expect(ics).toContain('TRIGGER:-P3D');
    expect(ics).toContain('SUMMARY:Order by today: Before I Let Go (Kennedy Ryan)');
    expect(ics).toContain('(maybe) Reel by Kennedy Ryan');
  });
});
