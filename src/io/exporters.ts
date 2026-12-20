import Papa from 'papaparse';
import { db, migrateLegacy, TABLES, type TableName } from '../db/db';
import type { Author, Book, Copy, ReadThrough } from '../lib/types';
import { formatLabel } from '../lib/labels';

// ---------- Native backup (full fidelity) ----------

export const BACKUP_FORMAT = '01-book-app-backup';
const TRANSIENT_SETTINGS = new Set(['activeSession', 'lastImportUndo']);

export async function blobToDataURL(blob: Blob): Promise<string> {
  const buf = new Uint8Array(await blob.arrayBuffer());
  let bin = '';
  for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  return `data:${blob.type || 'application/octet-stream'};base64,${btoa(bin)}`;
}

export function dataURLToBlob(url: string): Blob {
  const [head, data] = url.split(',');
  const type = head.match(/data:([^;]+)/)?.[1] ?? 'application/octet-stream';
  const bin = atob(data);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type });
}

export interface Backup {
  format: typeof BACKUP_FORMAT | 'dog-ear-backup';
  version: 1;
  exportedAt: string;
  data: Record<TableName, unknown[]>;
}

export async function exportBackup(): Promise<Backup> {
  const data = {} as Record<TableName, unknown[]>;
  for (const t of TABLES) {
    let rows = (await db.table(t).toArray()) as Record<string, unknown>[];
    if (t === 'settings') rows = rows.filter((r) => !TRANSIENT_SETTINGS.has(String(r.key)));
    if (t === 'books') {
      rows = await Promise.all(
        rows.map(async (b) => (b.customCover instanceof Blob ? { ...b, customCover: await blobToDataURL(b.customCover) } : b)),
      );
    }
    data[t] = rows;
  }
  return { format: BACKUP_FORMAT, version: 1, exportedAt: new Date().toISOString(), data };
}

export function isBackup(json: unknown): json is Backup {
  return !!json && typeof json === 'object' && ((json as Backup).format === BACKUP_FORMAT || (json as Backup).format === 'dog-ear-backup');
}

/** Replace everything with the backup's contents (a restore). */
export async function restoreBackup(backup: Backup) {
  await db.transaction('rw', TABLES.map((t) => db.table(t)), async () => {
    const legacy = migrateLegacy(
      (backup.data.books ?? []) as { id: string }[],
      (backup.data.readThroughs ?? []) as { id: string }[],
    );
    for (const t of TABLES) {
      await db.table(t).clear();
      let rows = (t === 'books' ? legacy.books : t === 'readThroughs' ? legacy.rts : backup.data[t] ?? []) as Record<string, unknown>[];
      if (t === 'books') rows = rows.map((b) => (typeof b.customCover === 'string' ? { ...b, customCover: dataURLToBlob(b.customCover) } : b));
      await db.table(t).bulkAdd(rows);
    }
  });
}

// ---------- Shared helpers for platform CSVs ----------

interface Ctx {
  authors: Map<string, Author>;
  rts: Map<string, ReadThrough[]>;
  copies: Map<string, Copy[]>;
}

async function context(): Promise<{ books: Book[]; ctx: Ctx }> {
  const [books, authors, rts, copies] = await Promise.all([db.books.toArray(), db.authors.toArray(), db.readThroughs.toArray(), db.copies.toArray()]);
  const group = <T extends { bookId: string }>(xs: T[]) => xs.reduce((m, x) => m.set(x.bookId, [...(m.get(x.bookId) ?? []), x]), new Map<string, T[]>());
  return { books, ctx: { authors: new Map(authors.map((a) => [a.id, a])), rts: group(rts), copies: group(copies) } };
}

const slash = (iso?: string) => (iso && iso.length === 10 ? iso.replace(/-/g, '/') : '');
const lastName = (n: string) => {
  const parts = n.trim().split(/\s+/);
  return parts.length > 1 ? `${parts.pop()}, ${parts.join(' ')}` : n;
};
const sortedReads = (rts: ReadThrough[]) => [...rts].sort((a, b) => (a.finishedAt ?? a.startedAt ?? '').localeCompare(b.finishedAt ?? b.startedAt ?? ''));
const latestRated = (rts: ReadThrough[]) => [...sortedReads(rts)].reverse().find((r) => r.rating != null || r.review);

function binding(copies: Copy[]): string {
  const c = copies[0];
  if (!c) return '';
  if (c.format === 'ebook') return c.source === 'kindle' ? 'Kindle Edition' : 'ebook';
  if (c.format === 'audiobook') return c.source === 'audible' ? 'Audible Audio' : 'Audiobook';
  return formatLabel(c.format);
}

// ---------- Goodreads-compatible CSV (StoryGraph, Hardcover, Fable and others all import this) ----------

export const GOODREADS_HEADERS = [
  'Book Id', 'Title', 'Author', 'Author l-f', 'Additional Authors', 'ISBN', 'ISBN13', 'My Rating', 'Average Rating', 'Publisher',
  'Binding', 'Number of Pages', 'Year Published', 'Original Publication Year', 'Date Read', 'Date Added', 'Bookshelves',
  'Bookshelves with positions', 'Exclusive Shelf', 'My Review', 'Spoiler', 'Private Notes', 'Read Count', 'Owned Copies',
];

const GR_SHELF: Record<string, string> = { read: 'read', reading: 'currently-reading', paused: 'currently-reading', tbr: 'to-read', 'up-next': 'to-read', undecided: 'to-read', dnf: 'did-not-finish' };

export async function toGoodreadsCSV(): Promise<{ csv: string; skipped: number }> {
  const { books, ctx } = await context();
  let skipped = 0;
  const rows = books.flatMap((b) => {
    const exclusive = GR_SHELF[b.shelf];
    if (!exclusive) {
      skipped++;
      return [];
    }
    const names = b.authorIds.map((id) => ctx.authors.get(id)?.name ?? '').filter(Boolean);
    const rts = ctx.rts.get(b.id) ?? [];
    const finished = sortedReads(rts).filter((r) => r.outcome === 'finished');
    const rated = latestRated(rts);
    const copies = ctx.copies.get(b.id) ?? [];
    const shelves = [...b.tags, ...(b.shelf === 'up-next' ? ['up-next'] : []), ...(b.shelf === 'undecided' ? ['undecided'] : [])];
    const year = b.pubDate?.slice(0, 4) ?? '';
    return [{
      'Book Id': b.externalIds.goodreads ?? '',
      Title: b.series ? `${b.title} (${b.series}${b.seriesIndex != null ? `, #${b.seriesIndex}` : ''})` : b.title,
      Author: names[0] ?? '',
      'Author l-f': names[0] ? lastName(names[0]) : '',
      'Additional Authors': names.slice(1).join(', '),
      ISBN: `="${b.isbn10 ?? ''}"`,
      ISBN13: `="${b.isbn13 ?? ''}"`,
      'My Rating': rated?.rating != null ? Math.round(rated.rating) : 0,
      'Average Rating': '',
      Publisher: b.publisher ?? '',
      Binding: binding(copies),
      'Number of Pages': b.pages ?? '',
      'Year Published': year,
      'Original Publication Year': year,
      'Date Read': slash(finished.at(-1)?.finishedAt),
      'Date Added': slash(new Date(b.createdAt).toISOString().slice(0, 10)),
      Bookshelves: [exclusive, ...shelves].join(', '),
      'Bookshelves with positions': '',
      'Exclusive Shelf': exclusive,
      'My Review': rated?.review ?? '',
      Spoiler: '',
      'Private Notes': b.myNotes ?? '',
      'Read Count': finished.length || (b.shelf === 'read' ? 1 : 0),
      'Owned Copies': copies.filter((c) => c.ownership === 'owned').length,
    }];
  });
  return { csv: Papa.unparse({ fields: GOODREADS_HEADERS, data: rows.map((r) => GOODREADS_HEADERS.map((h) => (r as Record<string, unknown>)[h])) }), skipped };
}

// ---------- StoryGraph-format CSV ----------

export const STORYGRAPH_HEADERS = [
  'Title', 'Authors', 'Contributors', 'ISBN/UID', 'Format', 'Read Status', 'Date Added', 'Last Date Read', 'Dates Read', 'Read Count',
  'Moods', 'Pace', 'Character- or Plot-Driven?', 'Strong Character Development?', 'Loveable Characters?', 'Diverse Characters?',
  'Flawed Characters?', 'Star Rating', 'Review', 'Content Warnings', 'Content Warning Description', 'Tags', 'Owned?',
];

const SG_STATUS: Record<string, string> = { read: 'read', reading: 'currently-reading', paused: 'paused', tbr: 'to-read', 'up-next': 'to-read', undecided: 'to-read', dnf: 'did-not-finish' };
const SG_FORMAT: Record<string, string> = { paperback: 'paperback', hardcover: 'hardcover', ebook: 'digital', audiobook: 'audio' };

export async function toStoryGraphCSV(): Promise<{ csv: string; skipped: number }> {
  const { books, ctx } = await context();
  let skipped = 0;
  const rows = books.flatMap((b) => {
    const status = SG_STATUS[b.shelf];
    if (!status) {
      skipped++;
      return [];
    }
    const rts = sortedReads(ctx.rts.get(b.id) ?? []);
    const done = rts.filter((r) => r.finishedAt);
    const rated = latestRated(rts);
    const copies = ctx.copies.get(b.id) ?? [];
    return [[
      b.title,
      b.authorIds.map((id) => ctx.authors.get(id)?.name ?? '').filter(Boolean).join(', '),
      '',
      b.isbn13 ?? b.isbn10 ?? b.asin ?? '',
      copies[0] ? SG_FORMAT[copies[0].format] : '',
      status,
      slash(new Date(b.createdAt).toISOString().slice(0, 10)),
      slash(done.at(-1)?.finishedAt),
      done.map((r) => (r.startedAt ? `${slash(r.startedAt)}-${slash(r.finishedAt)}` : slash(r.finishedAt))).join(', '),
      done.length || (b.shelf === 'read' ? 1 : 0),
      b.moods.join(', '),
      '', '', '', '', '', '',
      rated?.rating ?? '',
      rated?.review ?? '',
      b.contentWarnings.join('; '),
      '',
      [...b.tags, ...b.tropes].join(', '),
      copies.some((c) => c.ownership === 'owned') ? 'Yes' : 'No',
    ]];
  });
  return { csv: Papa.unparse({ fields: STORYGRAPH_HEADERS, data: rows }), skipped };
}
