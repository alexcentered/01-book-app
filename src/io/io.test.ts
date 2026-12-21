import { beforeEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { db } from '../db/db';
import { detectSource, fromGeneric, fromGoodreads, fromLibby, fromStoryGraph, guessMapping, parseCSV, parseDateRanges, parseLibbyJSON } from './adapters';
import { commitImport, planImport, summarize, undoImport } from './merge';
import { exportBackup, restoreBackup, toGoodreadsCSV, toStoryGraphCSV, GOODREADS_HEADERS, STORYGRAPH_HEADERS, blobToDataURL, dataURLToBlob } from './exporters';
import { splitSeries } from './types';

const fx = (name: string) => readFileSync(join(__dirname, '__fixtures__', name), 'utf8');

async function reset() {
  await db.delete();
  await db.open();
}

describe('adapters', () => {
  it('detects platforms from headers', () => {
    expect(detectSource(parseCSV(fx('goodreads.csv')).headers)).toBe('goodreads');
    expect(detectSource(parseCSV(fx('storygraph.csv')).headers)).toBe('storygraph');
    expect(detectSource(parseCSV(fx('libby.csv')).headers)).toBe('libby');
    expect(detectSource(parseCSV(fx('hardcover-like.csv')).headers)).toBe('generic');
  });

  it('parses Goodreads: ISBN wrappers, series, shelves, ratings, owned copies', () => {
    const recs = fromGoodreads(parseCSV(fx('goodreads.csv')).rows);
    expect(recs).toHaveLength(4);
    const fw = recs[0];
    expect(fw.title).toBe('Fourth Wing');
    expect(fw.series).toBe('The Empyrean');
    expect(fw.seriesIndex).toBe(1);
    expect(fw.isbn13).toBe('9781649374042');
    expect(fw.isbn10).toBe('1649374046');
    expect(fw.rating).toBe(5);
    expect(fw.shelf).toBe('read');
    expect(fw.reads).toEqual([{ end: '2023-06-12' }]);
    expect(fw.readCount).toBe(2);
    expect(fw.tags).toEqual(['romantasy', 'favorites']);
    expect(fw.copies).toEqual([{ format: 'hardcover', source: 'home', ownership: 'owned' }]);
    expect(fw.review).toBe('Dragons!\nLoved it.');
    expect(fw.privateNotes).toBe('signed copy from launch');
    expect(fw.externalIds.goodreads).toBe('61431922');

    expect(recs[1].shelf).toBe('reading');
    expect(recs[1].rating).toBe(4);
    expect(recs[2].rating).toBeUndefined(); // Goodreads writes 0 for unrated
    expect(recs[2].shelf).toBe('up-next');
    expect(recs[2].isbn13).toBeUndefined();
    expect(recs[3].shelf).toBe('dnf');
    expect(recs[3].copies[0]).toMatchObject({ format: 'audiobook', source: 'audible' });
  });

  it('parses StoryGraph: multiple read ranges, quarter stars, moods, CWs, owned', () => {
    const recs = fromStoryGraph(parseCSV(fx('storygraph.csv')).rows);
    expect(recs).toHaveLength(3);
    const hp = recs[0];
    expect(hp.reads).toEqual([
      { start: '2023-04-20', end: '2023-04-28' },
      { start: '2023-05-05', end: '2023-05-10' },
    ]);
    expect(hp.rating).toBe(4.25);
    expect(hp.moods).toEqual(['emotional', 'funny']);
    expect(hp.contentWarnings).toEqual(['infidelity', 'grief']);
    expect(hp.tags).toContain('medium-paced');
    expect(hp.tags).toContain('beach read');
    expect(hp.copies).toEqual([{ format: 'paperback', source: 'home', ownership: 'owned' }]);
    expect(recs[1].shelf).toBe('dnf');
    expect(recs[1].copies).toEqual([]);
    expect(recs[2].shelf).toBe('tbr');
  });

  it('parses Libby CSV and JSON into borrowed Libby copies', () => {
    const csv = fromLibby(parseCSV(fx('libby.csv')).rows);
    expect(csv).toHaveLength(2);
    expect(csv[0].copies).toEqual([{ format: 'ebook', source: 'libby', ownership: 'borrowed', library: 'Los Angeles Public Library', acquiredAt: '2024-02-01' }]);
    expect(csv[1].copies[0].format).toBe('audiobook');
    const json = parseLibbyJSON(JSON.parse(fx('libby.json')));
    expect(json.map((r) => r.title)).toEqual(['Yellowface', 'Iron Widow']);
    expect(json[1].copies[0]).toMatchObject({ format: 'audiobook', library: 'LA County Library' });
  });

  it('maps generic CSVs with guessed columns and rescales 10-point ratings', () => {
    const { headers, rows } = parseCSV(fx('hardcover-like.csv'));
    const mapping = guessMapping(headers);
    expect(mapping).toMatchObject({ title: 'title', authors: 'author', isbn: 'isbn_13', shelf: 'status', rating: 'rating', dateStarted: 'date_started', dateRead: 'date_finished', owned: 'owned', format: 'binding' });
    const recs = fromGeneric(rows, mapping);
    expect(recs[0]).toMatchObject({ shelf: 'read', rating: 4.5, reads: [{ start: '2024-01-03', end: '2024-01-09' }] });
    expect(recs[0].copies[0].format).toBe('hardcover');
    expect(recs[1].shelf).toBe('tbr');
  });

  it('splits series and date ranges', () => {
    expect(splitSeries('Onyx Storm (The Empyrean, #3)')).toEqual({ title: 'Onyx Storm', series: 'The Empyrean', seriesIndex: 3 });
    expect(splitSeries('Plain Title')).toEqual({ title: 'Plain Title' });
    expect(parseDateRanges('2023/01/02')).toEqual([{ end: '2023-01-02' }]);
  });
});

describe('merge engine', () => {
  beforeEach(reset);

  it('creates books, authors, reads, copies and notes; re-import is idempotent', async () => {
    const recs = fromGoodreads(parseCSV(fx('goodreads.csv')).rows);
    const plan = await planImport(recs);
    expect(summarize(plan)).toMatchObject({ created: 4, updated: 0 });
    await commitImport(plan);

    expect(await db.books.count()).toBe(4);
    expect(await db.authors.count()).toBe(3); // Yarros deduped across two books
    const fw = (await db.books.where('isbn13').equals('9781649374042').first())!;
    const rts = await db.readThroughs.where('bookId').equals(fw.id).toArray();
    expect(rts).toHaveLength(2); // Read Count 2: one dated, one undated
    expect(rts.find((r) => r.finishedAt === '2023-06-12')).toBeTruthy();
    expect(rts.filter((r) => r.rating === 5)).toHaveLength(1);
    expect(await db.copies.where('bookId').equals(fw.id).count()).toBe(1);
    expect((await db.books.get(fw.id))!.myNotes).toBe('signed copy from launch');

    const again = await planImport(recs);
    expect(summarize(again)).toMatchObject({ created: 0, updated: 0, same: 4 });
  });

  it('merges a second platform into existing books without overwriting her data', async () => {
    await commitImport(await planImport(fromGoodreads(parseCSV(fx('goodreads.csv')).rows)));
    const sg = fromStoryGraph(parseCSV(fx('storygraph.csv')).rows);
    sg.push({ ...fromGoodreads(parseCSV(fx('goodreads.csv')).rows)[0], rating: 3, reads: [{ end: '2023-06-12' }], readCount: 1 });
    const plan = await planImport(sg);
    const fwItem = plan.find((p) => p.record.title === 'Fourth Wing')!;
    expect(fwItem.conflicts.some((c) => c.startsWith('rating'))).toBe(true);
    await commitImport(plan);
    const fw = (await db.books.where('isbn13').equals('9781649374042').first())!;
    const rated = (await db.readThroughs.where('bookId').equals(fw.id).toArray()).find((r) => r.rating != null);
    expect(rated?.rating).toBe(5); // kept hers
    expect(await db.books.count()).toBe(7);
  });

  it('undo restores the library to its pre-import state', async () => {
    await commitImport(await planImport(fromGoodreads(parseCSV(fx('goodreads.csv')).rows)));
    const before = await exportBackup();
    const undo = await commitImport(await planImport(fromStoryGraph(parseCSV(fx('storygraph.csv')).rows)));
    expect(await db.books.count()).toBe(7);
    await undoImport(undo);
    const after = await exportBackup();
    const strip = (b: typeof before) => ({ ...b.data, settings: [] });
    expect(strip(after)).toEqual(strip(before));
  });
});

describe('exports', () => {
  beforeEach(reset);

  it('Goodreads CSV round-trips through our own Goodreads importer', async () => {
    await commitImport(await planImport(fromGoodreads(parseCSV(fx('goodreads.csv')).rows)));
    const { csv, skipped } = await toGoodreadsCSV();
    expect(skipped).toBe(0);
    const parsed = parseCSV(csv);
    expect(parsed.headers).toEqual(GOODREADS_HEADERS);
    const recs = fromGoodreads(parsed.rows);
    const fw = recs.find((r) => r.title === 'Fourth Wing')!;
    expect(fw).toMatchObject({ series: 'The Empyrean', seriesIndex: 1, isbn13: '9781649374042', rating: 5, shelf: 'read', readCount: 2 });
    expect(recs.find((r) => r.title === 'Red White & Royal Blue')?.shelf).toBe('up-next');
    expect(recs.find((r) => r.title === 'Iron Flame')?.shelf).toBe('dnf');
  });

  it('StoryGraph CSV round-trips through our StoryGraph importer', async () => {
    await commitImport(await planImport(fromStoryGraph(parseCSV(fx('storygraph.csv')).rows)));
    const { csv } = await toStoryGraphCSV();
    const parsed = parseCSV(csv);
    expect(parsed.headers).toEqual(STORYGRAPH_HEADERS);
    const hp = fromStoryGraph(parsed.rows).find((r) => r.title === 'Happy Place')!;
    expect(hp.reads).toHaveLength(2);
    expect(hp.rating).toBe(4.25);
    expect(hp.moods).toEqual(['emotional', 'funny']);
  });

  it('native backup restores losslessly', async () => {
    await commitImport(await planImport(fromGoodreads(parseCSV(fx('goodreads.csv')).rows)));
    await commitImport(await planImport(fromStoryGraph(parseCSV(fx('storygraph.csv')).rows)));
    await db.events.add({ id: 'e1', name: 'Fest', dateTBD: true, status: 'going', authorIds: [], bookIds: [], source: 'manual', verified: false, createdAt: 1 });
    await db.sessions.add({ id: 's1', bookId: (await db.books.toArray())[0].id, mode: 'immersive', start: 1000, end: 61000, unit: 'percent', startPos: 0, endPos: 10 });
    const backup = JSON.parse(JSON.stringify(await exportBackup()));
    await reset();
    await restoreBackup(backup);
    const again = JSON.parse(JSON.stringify(await exportBackup()));
    expect({ ...again.data }).toEqual({ ...backup.data });
  });

  it('cover blobs survive data-URL encoding', async () => {
    const blob = new Blob([new Uint8Array([1, 2, 3, 250])], { type: 'image/jpeg' });
    const url = await blobToDataURL(blob);
    expect(url.startsWith('data:image/jpeg;base64,')).toBe(true);
    const back = dataURLToBlob(url);
    expect(back.type).toBe('image/jpeg');
    expect([...new Uint8Array(await back.arrayBuffer())]).toEqual([1, 2, 3, 250]);
  });
});

describe('Goodreads pre-order shelves', () => {
  beforeEach(reset);
  const H = 'Book Id,Title,Author,Author l-f,Additional Authors,ISBN,ISBN13,My Rating,Average Rating,Publisher,Binding,Number of Pages,Year Published,Original Publication Year,Date Read,Date Added,Bookshelves,Bookshelves with positions,Exclusive Shelf,My Review,Spoiler,Private Notes,Read Count,Owned Copies';
  const row = (id: string, title: string, shelves: string, exclusive: string) => `${id},${title},A. Writer,"Writer, A.",,,,0,4.1,,Paperback,300,2027,2027,,2026/12/01,"${shelves}",,${exclusive},,,,0,0`;
  const csv = [
    H,
    row('1', 'Ordered One', 'pre-ordered', 'to-read'),
    row('2', 'Wish One', 'want-to-preorder', 'to-read'),
    row('3', 'Shelf Is Exclusive', '', 'preorders'),
    row('4', 'Both Shelves', 'to-preorder, preorders-2027', 'to-read'),
    row('5', 'Plain', 'romance', 'to-read'),
  ].join('\n');

  it('reads which books are pre-ordered or wanted', async () => {
    const { preorderShelf } = await import('./types');
    expect(['pre-order', 'Preorders', 'pre ordered 2027', 'preordered'].map(preorderShelf)).toEqual(['ordered', 'ordered', 'ordered', 'ordered']);
    expect(['to-preorder', 'want to pre-order', 'preorder-wishlist', 'maybe-preorder'].map(preorderShelf)).toEqual(['planned', 'planned', 'planned', 'planned']);
    expect(['to-read', 'order-of-the-phoenix', ''].map(preorderShelf)).toEqual([undefined, undefined, undefined]);
    const recs = fromGoodreads(parseCSV(csv).rows);
    expect(recs.map((r) => r.preorder)).toEqual(['ordered', 'planned', 'ordered', 'ordered', undefined]);
    expect(recs[2].shelf).toBe('tbr');
  });

  it('import creates tracked pre-orders once; undo removes them', async () => {
    const undo = await commitImport(await planImport(fromGoodreads(parseCSV(csv).rows)));
    const pres = await db.preorders.toArray();
    expect(pres).toHaveLength(4);
    expect(pres.filter((p) => p.status === 'ordered')).toHaveLength(3);
    expect(pres.every((p) => p.retailer === 'From Goodreads' && p.releaseDate === undefined)).toBe(true);
    await commitImport(await planImport(fromGoodreads(parseCSV(csv).rows)));
    expect(await db.preorders.count()).toBe(4); // re-import adds none
    await undoImport({ ...undo, created: { ...undo.created } });
    expect(await db.preorders.count()).toBe(0);
  });

  it('catch-up for a library saved before the mapping: once, from shelf tags', async () => {
    const { backfillPreorderShelves } = await import('../db/preorderShelves');
    const recs = fromGoodreads(parseCSV(csv).rows).map((r) => ({ ...r, preorder: undefined })); // as the old import saved them
    await commitImport(await planImport(recs));
    expect(await db.preorders.count()).toBe(0);
    expect(await backfillPreorderShelves()).toBe(4);
    const books = await db.books.toArray();
    const status = Object.fromEntries(await Promise.all((await db.preorders.toArray()).map(async (p) => [books.find((b) => b.id === p.bookId)!.title, p.status])));
    expect(status).toEqual({ 'Ordered One': 'ordered', 'Wish One': 'planned', 'Shelf Is Exclusive': 'ordered', 'Both Shelves': 'ordered' });
    await db.preorders.clear();
    expect(await backfillPreorderShelves()).toBe(0); // only once: what she deletes stays deleted
  });
});
