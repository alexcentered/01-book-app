import { db, uid } from './db';
import type { Author, Book, ReadThrough, Shelf } from '../lib/types';
import { todayISO } from '../lib/dates';

/** Canonical key for matching author names: "Henry, Emily" and "Emily Henry" match. */
export function authorKey(name: string): string {
  let n = name.trim();
  const comma = n.match(/^([^,]+),\s*([^,]+)$/);
  if (comma) n = `${comma[2]} ${comma[1]}`;
  return n
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9 ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function cleanAuthorName(name: string): string {
  const comma = name.trim().match(/^([^,]+),\s*([^,]+)$/);
  return (comma ? `${comma[2]} ${comma[1]}` : name).replace(/\s+/g, ' ').trim();
}

export async function findOrCreateAuthors(names: string[]): Promise<string[]> {
  const ids: string[] = [];
  const all = await db.authors.toArray();
  const byKey = new Map(all.map((a) => [authorKey(a.name), a.id]));
  for (const raw of names) {
    if (!raw || !raw.trim()) continue;
    const key = authorKey(raw);
    let id = byKey.get(key);
    if (!id) {
      id = uid();
      const author: Author = { id, name: cleanAuthorName(raw), links: [], followed: false, createdAt: Date.now() };
      await db.authors.add(author);
      byKey.set(key, id);
    }
    if (!ids.includes(id)) ids.push(id);
  }
  return ids;
}

export function blankBook(title: string): Book {
  const now = Date.now();
  return {
    id: uid(),
    title,
    authorIds: [],
    genres: [],
    tropes: [],
    moods: [],
    contentWarnings: [],
    tags: [],
    shelf: 'none',
    externalIds: {},
    createdAt: now,
    updatedAt: now,
  };
}

export async function createBook(data: Partial<Book> & { title: string }, authorNames: string[] = []): Promise<string> {
  const authorIds = authorNames.length ? await findOrCreateAuthors(authorNames) : data.authorIds ?? [];
  const book: Book = { ...blankBook(data.title), ...data, authorIds };
  await db.books.add(book);
  if (book.shelf !== 'none') await applyShelfSideEffects(book.id, 'none', book.shelf);
  return book.id;
}

export async function updateBook(id: string, patch: Partial<Book>) {
  await db.books.update(id, { ...patch, updatedAt: Date.now() });
}

export async function deleteBook(id: string) {
  await db.transaction('rw', [db.books, db.copies, db.preorders, db.readThroughs, db.sessions, db.notes, db.events], async () => {
    await db.copies.where('bookId').equals(id).delete();
    await db.preorders.where('bookId').equals(id).delete();
    await db.readThroughs.where('bookId').equals(id).delete();
    await db.sessions.where('bookId').equals(id).delete();
    await db.notes.where('bookId').equals(id).delete();
    const evs = await db.events.where('bookIds').equals(id).toArray();
    for (const e of evs) await db.events.update(e.id, { bookIds: e.bookIds.filter((b) => b !== id) });
    await db.books.delete(id);
  });
}

export async function deleteAuthor(id: string) {
  await db.transaction('rw', [db.authors, db.books, db.events], async () => {
    const books = await db.books.where('authorIds').equals(id).toArray();
    for (const b of books) await db.books.update(b.id, { authorIds: b.authorIds.filter((a) => a !== id) });
    const evs = await db.events.where('authorIds').equals(id).toArray();
    for (const e of evs) await db.events.update(e.id, { authorIds: e.authorIds.filter((a) => a !== id) });
    await db.authors.delete(id);
  });
}

/** Merge author `fromId` into `intoId` (fix duplicates created by imports). */
export async function mergeAuthors(intoId: string, fromId: string) {
  if (intoId === fromId) return;
  await db.transaction('rw', [db.authors, db.books, db.events], async () => {
    const swap = (ids: string[]) => Array.from(new Set(ids.map((a) => (a === fromId ? intoId : a))));
    for (const b of await db.books.where('authorIds').equals(fromId).toArray()) await db.books.update(b.id, { authorIds: swap(b.authorIds) });
    for (const e of await db.events.where('authorIds').equals(fromId).toArray()) await db.events.update(e.id, { authorIds: swap(e.authorIds) });
    await db.authors.delete(fromId);
  });
}

export async function openReadThrough(bookId: string): Promise<ReadThrough | undefined> {
  const rts = await db.readThroughs.where('bookId').equals(bookId).toArray();
  return rts
    .filter((r) => r.outcome === 'reading' || r.outcome === 'paused')
    .sort((a, b) => b.createdAt - a.createdAt)[0];
}

export async function ensureReadThrough(bookId: string): Promise<ReadThrough> {
  const open = await openReadThrough(bookId);
  if (open) return open;
  const rt: ReadThrough = { id: uid(), bookId, startedAt: todayISO(), outcome: 'reading', createdAt: Date.now() };
  await db.readThroughs.add(rt);
  return rt;
}

/** Moving a book between shelves keeps read-throughs consistent, like StoryGraph / Goodreads do. */
async function applyShelfSideEffects(bookId: string, from: Shelf, to: Shelf) {
  if (from === to) return;
  if (to === 'reading') {
    const rt = await ensureReadThrough(bookId);
    if (rt.outcome !== 'reading') await db.readThroughs.update(rt.id, { outcome: 'reading' });
  } else if (to === 'paused') {
    const rt = await openReadThrough(bookId);
    if (rt) await db.readThroughs.update(rt.id, { outcome: 'paused' });
  } else if (to === 'read' || to === 'dnf') {
    const open = await openReadThrough(bookId);
    const outcome = to === 'read' ? 'finished' : 'dnf';
    if (open) await db.readThroughs.update(open.id, { outcome, finishedAt: todayISO() });
    else if (from !== 'none' || to === 'read')
      await db.readThroughs.add({ id: uid(), bookId, finishedAt: todayISO(), outcome, createdAt: Date.now() });
  }
}

export async function setShelf(bookId: string, shelf: Shelf) {
  const book = await db.books.get(bookId);
  if (!book) return;
  await db.transaction('rw', [db.books, db.readThroughs], async () => {
    await applyShelfSideEffects(bookId, book.shelf, shelf);
    const patch: Partial<Book> = { shelf, updatedAt: Date.now() };
    if (shelf === 'up-next' && book.upNextOrder == null) patch.upNextOrder = Date.now();
    await db.books.update(bookId, patch);
  });
}

export async function getSetting<T>(key: string, fallback: T): Promise<T> {
  const row = await db.settings.get(key);
  return row ? (row.value as T) : fallback;
}

export async function setSetting(key: string, value: unknown) {
  await db.settings.put({ key, value });
}
