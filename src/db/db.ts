import Dexie, { type EntityTable } from 'dexie';
import type { Author, Book, BookEvent, Copy, Note, Preorder, ReadThrough, Session, Setting } from '../lib/types';

export class DogEarDB extends Dexie {
  books!: EntityTable<Book, 'id'>;
  authors!: EntityTable<Author, 'id'>;
  copies!: EntityTable<Copy, 'id'>;
  preorders!: EntityTable<Preorder, 'id'>;
  readThroughs!: EntityTable<ReadThrough, 'id'>;
  sessions!: EntityTable<Session, 'id'>;
  events!: EntityTable<BookEvent, 'id'>;
  notes!: EntityTable<Note, 'id'>;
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
  }
}

export const db = new DogEarDB();

export const TABLES = [
  'books',
  'authors',
  'copies',
  'preorders',
  'readThroughs',
  'sessions',
  'events',
  'notes',
  'settings',
] as const;
export type TableName = (typeof TABLES)[number];

export const uid = (): string =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : Math.random().toString(36).slice(2) + Date.now().toString(36);
