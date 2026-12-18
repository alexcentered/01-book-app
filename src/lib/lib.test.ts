import { describe, expect, it } from 'vitest';
import { isbn10to13, isbn13to10, parseIsbn } from './isbn';
import { bookProgress, readingStreak, sessionPages } from './progress';
import { toISODate } from './dates';
import { draftFromLink, eventsToICS, parseICS } from './ics';
import type { Book, BookEvent, Copy, Preorder, Session } from './types';
import { defaultSelection, eventPreorders, eventTag, lineupRows, sharedPairs } from './lineups';
import { chapterLabel, groupByChapter, lastChapter, nextChapter, normalizeChapter } from './chapters';

describe('isbn', () => {
  it('converts and validates', () => {
    expect(isbn10to13('1649374046')).toBe('9781649374042');
    expect(isbn13to10('9781649374042')).toBe('1649374046');
    expect(parseIsbn('="9781649374042"')).toEqual({ isbn13: '9781649374042', isbn10: '1649374046' });
    expect(parseIsbn('978-1-64937-404-2').isbn13).toBe('9781649374042');
    expect(parseIsbn('B0BX2Z5YV1')).toEqual({ asin: 'B0BX2Z5YV1' });
    expect(parseIsbn('="")')).toEqual({});
    expect(parseIsbn('1234567890')).toEqual({});
  });
});

describe('dates', () => {
  it('parses export date styles', () => {
    expect(toISODate('2023/6/2')).toBe('2023-06-02');
    expect(toISODate('06/02/2023')).toBe('2023-06-02');
    expect(toISODate('2023')).toBe('2023');
    expect(toISODate('')).toBeUndefined();
  });
});

describe('progress by mode', () => {
  const book = { pages: 400, audioMinutes: 600 };
  const s = (p: Partial<Session>): Session => ({ id: Math.random().toString(), bookId: 'b', mode: 'paper', start: 0, end: 30 * 60000, unit: 'page', ...p });

  it('tracks paper, audio and immersive separately and overall as furthest point', () => {
    const sessions = [
      s({ mode: 'paper', unit: 'page', startPos: 0, endPos: 100 }),
      s({ mode: 'audio', unit: 'minute', startPos: 0, endPos: 300, start: 1e7, end: 1e7 + 60 * 60000 }),
      s({ mode: 'immersive', unit: 'percent', startPos: 50, endPos: 60, start: 2e7, end: 2e7 + 20 * 60000 }),
    ];
    const p = bookProgress(book, sessions);
    expect(p.byMode.paper.percent).toBe(25);
    expect(p.byMode.audio.percent).toBe(50);
    expect(p.byMode.immersive.percent).toBe(60);
    expect(p.overall).toBe(60);
    expect(p.byMode.paper.pages).toBe(100);
    expect(p.byMode.immersive.pages).toBe(40);
    expect(p.totalMinutes).toBe(110);
    expect(p.modesUsed).toEqual(['paper', 'audio', 'immersive']);
  });

  it('ignores negative ranges and computes streaks', () => {
    expect(sessionPages(s({ startPos: 50, endPos: 10 }), book)).toBe(0);
    const day = 86400000;
    const now = new Date('2026-12-18T15:00:00');
    const at = (d: number) => s({ start: now.getTime() - d * day });
    expect(readingStreak([at(0), at(1), at(2), at(4)], now)).toBe(3);
    expect(readingStreak([at(1), at(2)], now)).toBe(2);
    expect(readingStreak([at(3)], now)).toBe(0);
  });
});

describe('ics', () => {
  const ev: BookEvent = {
    id: 'x', name: 'Love & Books; LA', city: 'Los Angeles, CA', venue: 'The Hall', start: '2027-03-06', end: '2027-03-07', dateTBD: false,
    status: 'going', authorIds: ['a'], bookIds: [], source: 'manual', verified: true, createdAt: 0, ticketUrl: 'https://example.com/t',
  };
  it('exports all-day events and parses them back', () => {
    const ics = eventsToICS([ev, { ...ev, id: 'tbd', dateTBD: true }], () => 'Emily Henry');
    expect(ics).toContain('DTSTART;VALUE=DATE:20270306');
    expect(ics).toContain('DTEND;VALUE=DATE:20270308');
    expect(ics).toContain('SUMMARY:Love & Books\\; LA');
    expect(ics.match(/BEGIN:VEVENT/g)).toHaveLength(1);
    const back = parseICS(ics);
    expect(back[0]).toMatchObject({ name: 'Love & Books; LA', start: '2027-03-06', end: '2027-03-07', venue: 'The Hall', ticketUrl: 'https://example.com/t' });
    expect(back[0].notes).toContain('Emily Henry');
  });
  it('drafts an event from a pasted link without fetching', () => {
    expect(draftFromLink('https://beventi.co/events/romantasycon-2027')).toMatchObject({ name: 'Romantasycon 2027', source: 'link' });
  });
});

describe('lineups & overlaps', () => {
  const ev = (id: string, name: string, authorIds: string[], start?: string, extra: Partial<BookEvent> = {}): BookEvent => ({
    id, name, authorIds, bookIds: [], start, dateTBD: !start, status: 'interested', priority: 'normal', source: 'manual', verified: false, createdAt: 0, ...extra,
  } as BookEvent);
  const events = [
    ev('la', 'Love and Books', ['a1', 'a2', 'a3'], undefined, { priority: 'high' }),
    ev('atl', 'Black Romance Book Fest', ['a1', 'a4'], '2027-05-28'),
    ev('sp', 'Cali Author Takeover', ['a1', 'a2'], '2027-03-06'),
    ev('old', 'Old Fest', ['a1'], '2020-01-01'),
    ev('skip', 'Skipped Fest', ['a2'], '2027-09-01', { status: 'skipped' }),
  ];
  const book = (id: string, authorIds: string[]) => ({ id, title: id, authorIds } as Book);
  const books = [book('b1', ['a1']), book('b2', ['a2']), book('b3', ['a9'])];
  const pre = (id: string, bookId: string, extra: Partial<Preorder> = {}) => ({ id, bookId, retailer: 'x', currency: 'USD', status: 'ordered', createdAt: 0, ...extra } as Preorder);

  it('defaults to upcoming + TBD, excluding past and skipped', () => {
    expect(defaultSelection(events, '2026-12-18')).toEqual(['sp', 'atl', 'la']);
  });

  it('ranks authors by overlap and counts catalog, owned print and open pre-orders', () => {
    const sel = events.filter((e) => ['la', 'atl', 'sp'].includes(e.id));
    const rows = lineupRows(sel, {
      books,
      copies: [{ id: 'c', bookId: 'b1', format: 'paperback', source: 'home', ownership: 'owned', createdAt: 0 } as Copy],
      preorders: [pre('p1', 'b1'), pre('p2', 'b1', { status: 'delivered' })],
    });
    expect(rows.map((r) => [r.authorId, r.eventIds.length])).toEqual([['a1', 3], ['a2', 2], ['a3', 1], ['a4', 1]]);
    expect(rows[0]).toMatchObject({ eventIds: ['sp', 'atl', 'la'], catalog: 1, ownedPrint: 1 });
    expect(rows[0].openPreorders.map((p) => p.id)).toEqual(['p1']);
  });

  it('finds shared pairs and event-linked pre-orders', () => {
    const sel = events.filter((e) => ['la', 'atl', 'sp'].includes(e.id));
    const pairs = sharedPairs(sel);
    expect(pairs[0]).toMatchObject({ a: { id: 'sp' }, b: { id: 'la' }, authorIds: ['a1', 'a2'] });
    const linked = eventPreorders(sel, books, [pre('p1', 'b1'), pre('p3', 'b3', { pickupEventId: 'atl' }), pre('p4', 'b3'), pre('p5', 'b2', { status: 'cancelled' })]);
    expect(linked.map((l) => l.preorder.id).sort()).toEqual(['p1', 'p3']);
    expect(linked.find((l) => l.preorder.id === 'p3')).toMatchObject({ pickupAt: 'atl', authorAt: [] });
  });

  it('makes short event tags', () => {
    expect(eventTag({ name: 'Love and Books' })).toBe('LB');
    expect(eventTag({ name: 'LA Times Festival of Books' })).toBe('LATFB');
    expect(eventTag({ name: 'Cali Author Takeover: Summer Breeze Book Fest' })).toBe('CAT');
  });
});

describe('chapters', () => {
  it('normalizes, orders and groups chapter notes', () => {
    expect(normalizeChapter(' Ch. 12 ')).toBe('12');
    expect(normalizeChapter('Chapter 3')).toBe('3');
    const notes = [
      { chapter: '10', createdAt: 1 }, { chapter: 'Epilogue', createdAt: 2 }, { chapter: undefined, createdAt: 3 },
      { chapter: 'ch 2', createdAt: 4 }, { chapter: 'Prologue', createdAt: 5 }, { chapter: '2', createdAt: 6 },
    ];
    expect(groupByChapter(notes).map((g) => [g.chapter, g.items.length])).toEqual([['Prologue', 1], ['2', 2], ['10', 1], ['Epilogue', 1], [undefined, 1]]);
    expect(chapterLabel('2')).toBe('Chapter 2');
    expect(chapterLabel(undefined)).toBe('General');
    expect(lastChapter(notes)).toBe('2');
    expect(nextChapter(['2', '10', 'Epilogue'])).toBe('11');
  });
});
