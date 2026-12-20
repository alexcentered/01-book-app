import Dexie, { type EntityTable } from 'dexie';
import type { Author, Book, BookEvent, Copy, Note, Offering, Preorder, ReadThrough, Session, Setting } from '../lib/types';

export class BookAppDB extends Dexie {
  books!: EntityTable<Book, 'id'>;
  authors!: EntityTable<Author, 'id'>;
  copies!: EntityTable<Copy, 'id'>;
  preorders!: EntityTable<Preorder, 'id'>;
  readThroughs!: EntityTable<ReadThrough, 'id'>;
  sessions!: EntityTable<Session, 'id'>;
  events!: EntityTable<BookEvent, 'id'>;
  notes!: EntityTable<Note, 'id'>;
  offerings!: EntityTable<Offering, 'id'>;
  settings!: EntityTable<Setting, 'key'>;

  constructor(name = 'dogear') {
    super(name);
    this.version(1).stores({
      books: 'id, title, shelf, *authorIds, isbn13, isbn10, asin, *tags, updatedAt, createdAt',
      authors: 'id, name, followed',
      copies: 'id, bookId, format, source, ownership',
      preorders: 'id, bookId, releaseDate, status',
      readThroughs: 'id, bookId, finishedAt, outcome',
      sessions: 'id, bookId, readThroughId, start, mode',
      events: 'id, start, status, *authorIds, *bookIds',
      notes: 'id, bookId, createdAt',
      settings: 'key',
    });
    // v2: spice moves from read-throughs onto the book; shelfNote becomes myNotes.
    this.version(2)
      .stores({ notes: 'id, bookId, createdAt, chapter' })
      .upgrade(async (tx) => {
        const rts = (await tx.table('readThroughs').toArray()) as LegacyRow[];
        const books = (await tx.table('books').toArray()) as LegacyRow[];
        const migrated = migrateLegacy(books, rts);
        await tx.table('books').bulkPut(migrated.books);
        await tx.table('readThroughs').bulkPut(migrated.rts);
      });
    // v3: what she could pre-order for events (the pre-order planner).
    this.version(3).stores({ offerings: 'id, *eventIds, *authorIds, ordersClose, interest, status, bookId' });
  }
}

export const db = new BookAppDB();

export const TABLES = [
  'books',
  'authors',
  'copies',
  'preorders',
  'readThroughs',
  'sessions',
  'events',
  'notes',
  'offerings',
  'settings',
] as const;
export type TableName = (typeof TABLES)[number];

export const uid = (): string =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : Math.random().toString(36).slice(2) + Date.now().toString(36);

type LegacyRow = Record<string, unknown> & { id: string };

/** Moves legacy fields (shelfNote, read-through spice) onto the current shape. Used by the v2 upgrade and backup restore. */
export function migrateLegacy<B extends LegacyRow, R extends LegacyRow>(books: B[], rts: R[]): { books: B[]; rts: R[] } {
  const spiceByBook = new Map<string, { spice: number; at: string }>();
  for (const r of rts) {
    if (typeof r.spice !== 'number') continue;
    const at = String(r.finishedAt ?? r.startedAt ?? '');
    const prev = spiceByBook.get(String(r.bookId));
    if (!prev || at >= prev.at) spiceByBook.set(String(r.bookId), { spice: r.spice, at });
  }
  const outBooks = books.map((b) => {
    const next: LegacyRow = { ...b };
    if (typeof next.shelfNote === 'string' && next.myNotes == null) next.myNotes = next.shelfNote;
    delete next.shelfNote;
    const sp = spiceByBook.get(b.id);
    if (sp && next.spice == null) next.spice = sp.spice;
    return next as B;
  });
  const outRts = rts.map((r) => {
    const next: LegacyRow = { ...r };
    delete next.spice;
    return next as R;
  });
  return { books: outBooks, rts: outRts };
}
