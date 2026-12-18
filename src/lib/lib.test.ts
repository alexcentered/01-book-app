import { describe, expect, it } from 'vitest';
import { isbn10to13, isbn13to10, parseIsbn } from './isbn';
import { bookProgress, readingStreak, sessionPages } from './progress';
import { toISODate } from './dates';
import { draftFromLink, eventsToICS, parseICS } from './ics';
import type { BookEvent, Session } from './types';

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
