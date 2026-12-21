import { db, uid } from '../db/db';
import { authorKey, blankBook, findOrCreateAuthors, setSetting } from '../db/repo';
import type { Book, Copy, Preorder, ReadOutcome, ReadThrough } from '../lib/types';
import type { ImportRecord } from './types';
import { isoToDate } from '../lib/dates';

export interface PlanItem {
  record: ImportRecord;
  action: 'new' | 'update' | 'same';
  bookId?: string;
  changes: string[];
  conflicts: string[];
}

export interface UndoInfo {
  at: number;
  label: string;
  created: { books: string[]; authors: string[]; copies: string[]; readThroughs: string[]; notes: string[]; preorders?: string[] };
  bookPreimages: Book[];
  rtPreimages: ReadThrough[];
}

const titleKey = (title: string, author?: string) =>
  `${title.toLowerCase().replace(/^(the|a|an) /, '').replace(/[^a-z0-9]+/g, '')}|${author ? authorKey(author).split(' ').pop() : ''}`;

/** Collapse duplicate rows inside one import file (same ISBN or title+author). */
export function dedupeRecords(records: ImportRecord[]): ImportRecord[] {
  const out = new Map<string, ImportRecord>();
  for (const r of records) {
    const k = r.isbn13 ?? titleKey(r.title, r.authors[0]);
    const prev = out.get(k);
    if (!prev) out.set(k, { ...r, copies: [...r.copies], reads: [...r.reads], tags: [...r.tags] });
    else {
      prev.reads.push(...r.reads);
      for (const c of r.copies) if (!prev.copies.some((p) => p.format === c.format && p.source === c.source)) prev.copies.push(c);
      prev.tags = [...new Set([...prev.tags, ...r.tags])];
      prev.rating ??= r.rating;
      prev.review ??= r.review;
    }
  }
  return [...out.values()];
}

interface Index {
  byIsbn: Map<string, Book>;
  byAsin: Map<string, Book>;
  byExt: Map<string, Book>;
  byTitle: Map<string, Book>;
}

async function buildIndex(): Promise<Index> {
  const books = await db.books.toArray();
  const authors = new Map((await db.authors.toArray()).map((a) => [a.id, a.name]));
  const idx: Index = { byIsbn: new Map(), byAsin: new Map(), byExt: new Map(), byTitle: new Map() };
  for (const b of books) {
    if (b.isbn13) idx.byIsbn.set(b.isbn13, b);
    if (b.isbn10) idx.byIsbn.set(b.isbn10, b);
    if (b.asin) idx.byAsin.set(b.asin, b);
    for (const [k, v] of Object.entries(b.externalIds)) idx.byExt.set(`${k}:${v}`, b);
    idx.byTitle.set(titleKey(b.title, authors.get(b.authorIds[0])), b);
  }
  return idx;
}

function match(r: ImportRecord, idx: Index): Book | undefined {
  return (
    (r.isbn13 && idx.byIsbn.get(r.isbn13)) ||
    (r.isbn10 && idx.byIsbn.get(r.isbn10)) ||
    (r.asin && idx.byAsin.get(r.asin)) ||
    Object.entries(r.externalIds).map(([k, v]) => idx.byExt.get(`${k}:${v}`)).find(Boolean) ||
    idx.byTitle.get(titleKey(r.title, r.authors[0])) ||
    undefined
  );
}

const outcomeFor = (r: ImportRecord): ReadOutcome =>
  r.shelf === 'dnf' ? 'dnf' : r.shelf === 'reading' ? 'reading' : r.shelf === 'paused' ? 'paused' : 'finished';

/** The read-throughs a record implies (dated reads, plus undated ones from read count). */
function impliedReads(r: ImportRecord): { start?: string; end?: string }[] {
  const reads = [...r.reads];
  if ((r.shelf === 'read' || r.shelf === 'dnf') && (r.readCount ?? 1) > reads.length) {
    const extra = Math.max(1, r.readCount ?? 1) - reads.length;
    for (let i = 0; i < extra; i++) reads.push({});
  }
  if (r.shelf === 'reading' && !reads.length) reads.push({});
  if (!reads.length && r.rating != null) reads.push({});
  return reads;
}

/** Fields we fill on an existing book only where it's empty: never overwrite her edits. */
const FILLABLE = ['isbn13', 'isbn10', 'asin', 'series', 'seriesIndex', 'publisher', 'pages', 'pubDate', 'subtitle'] as const;

function canFillCover(existing: Book, record: ImportRecord): boolean {
  if (!record.coverUrl || existing.customCover) return false;
  const defaultCover = `https://covers.openlibrary.org/b/isbn/${existing.isbn13}-L.jpg?default=false`;
  return record.coverUrl !== existing.coverUrl && (!existing.coverUrl || existing.coverUrl === defaultCover);
}

export async function planImport(records: ImportRecord[]): Promise<PlanItem[]> {
  const idx = await buildIndex();
  const allRts = await db.readThroughs.toArray();
  const allCopies = await db.copies.toArray();
  return dedupeRecords(records).map((record) => {
    const existing = match(record, idx);
    if (!existing) return { record, action: 'new', changes: [], conflicts: [] } satisfies PlanItem;
    const changes: string[] = [];
    const conflicts: string[] = [];
    if (canFillCover(existing, record)) changes.push('coverUrl');
    for (const f of FILLABLE) if (existing[f] == null && record[f] != null) changes.push(f);
    if (existing.shelf === 'none' && record.shelf && record.shelf !== 'none') changes.push('shelf');
    else if (record.shelf && record.shelf !== 'none' && record.shelf !== existing.shelf) conflicts.push(`shelf: yours "${existing.shelf}", file "${record.shelf}"`);
    const rts = allRts.filter((r) => r.bookId === existing.id);
    const missingReads = diffReads(rts, impliedReads(record));
    if (missingReads.length) changes.push(`${missingReads.length} read${missingReads.length > 1 ? 's' : ''}`);
    const latest = rts.sort((a, b) => (b.finishedAt ?? '').localeCompare(a.finishedAt ?? ''))[0];
    if (record.rating != null && latest && latest.rating == null) changes.push('rating');
    else if (record.rating != null && latest?.rating != null && latest.rating !== record.rating) conflicts.push(`rating: yours ${latest.rating}, file ${record.rating}`);
    const copies = allCopies.filter((c) => c.bookId === existing.id);
    const newCopies = record.copies.filter((c) => !copies.some((x) => x.format === c.format && x.source === c.source));
    if (newCopies.length) changes.push(`${newCopies.length} cop${newCopies.length > 1 ? 'ies' : 'y'}`);
    const newTags = [...record.tags, ...record.moods, ...record.contentWarnings].filter((t) => ![...existing.tags, ...existing.moods, ...existing.contentWarnings].includes(t));
    if (newTags.length) changes.push('tags');
    const extKeys = Object.keys(record.externalIds).filter((k) => !existing.externalIds[k]);
    if (extKeys.length) changes.push('ids');
    return { record, action: changes.length ? 'update' : 'same', bookId: existing.id, changes, conflicts } satisfies PlanItem;
  });
}

/** Reads in the file that aren't already logged (matched by finish date, counting undated ones). */
function diffReads(existing: ReadThrough[], incoming: { start?: string; end?: string }[]) {
  const pool = existing.map((r) => r.finishedAt ?? '');
  const missing: { start?: string; end?: string }[] = [];
  for (const r of incoming) {
    const i = pool.indexOf(r.end ?? '');
    if (i >= 0) pool.splice(i, 1);
    else missing.push(r);
  }
  return missing;
}

export interface CommitOptions {
  preferImported?: boolean; // resolve conflicts in favor of the file
  label?: string;
}

export async function commitImport(plan: PlanItem[], opts: CommitOptions = {}): Promise<UndoInfo> {
  const undo: UndoInfo = {
    at: Date.now(),
    label: opts.label ?? 'Import',
    created: { books: [], authors: [], copies: [], readThroughs: [], notes: [], preorders: [] },
    bookPreimages: [],
    rtPreimages: [],
  };
  const authorIdsBefore = new Set((await db.authors.toArray()).map((a) => a.id));

  await db.transaction('rw', [db.books, db.authors, db.copies, db.readThroughs, db.notes, db.preorders], async () => {
    for (const item of plan) {
      if (item.action === 'same') continue;
      const r = item.record;
      const authorIds = await findOrCreateAuthors(r.authors);
      let book: Book;
      if (item.action === 'new') {
        const created = isoToDate(r.dateAdded)?.getTime() ?? Date.now();
        book = {
          ...blankBook(r.title),
          subtitle: r.subtitle,
          authorIds,
          series: r.series,
          seriesIndex: r.seriesIndex,
          isbn13: r.isbn13,
          isbn10: r.isbn10,
          asin: r.asin,
          publisher: r.publisher,
          pages: r.pages,
          pubDate: r.pubDate,
          coverUrl: r.coverUrl ?? (r.isbn13 ? `https://covers.openlibrary.org/b/isbn/${r.isbn13}-L.jpg?default=false` : undefined),
          shelf: r.shelf ?? 'none',
          tags: [...new Set(r.tags)],
          moods: [...new Set(r.moods)],
          tropes: [...new Set(r.tropes)],
          genres: [...new Set(r.genres)],
          contentWarnings: [...new Set(r.contentWarnings)],
          externalIds: { ...r.externalIds },
          spice: r.spice,
          myNotes: r.privateNotes,
          createdAt: Number.isFinite(created) ? created : Date.now(),
        };
        await db.books.add(book);
        undo.created.books.push(book.id);
      } else {
        const existing = (await db.books.get(item.bookId!))!;
        undo.bookPreimages.push(structuredCloneSafe(existing));
        const patch: Partial<Book> = { updatedAt: Date.now() };
        if (canFillCover(existing, r)) patch.coverUrl = r.coverUrl;
        for (const f of FILLABLE) if (existing[f] == null && r[f] != null) (patch as Record<string, unknown>)[f] = r[f];
        if (r.shelf && r.shelf !== 'none' && (existing.shelf === 'none' || opts.preferImported)) patch.shelf = r.shelf;
        patch.tags = [...new Set([...existing.tags, ...r.tags])];
        patch.moods = [...new Set([...existing.moods, ...r.moods])];
        patch.contentWarnings = [...new Set([...existing.contentWarnings, ...r.contentWarnings])];
        patch.authorIds = existing.authorIds.length ? existing.authorIds : authorIds;
        patch.externalIds = { ...r.externalIds, ...existing.externalIds };
        if (r.spice != null && (existing.spice == null || opts.preferImported)) patch.spice = r.spice;
        if (r.privateNotes && !(existing.myNotes ?? '').includes(r.privateNotes))
          patch.myNotes = existing.myNotes ? `${existing.myNotes}\n\n${r.privateNotes}` : r.privateNotes;
        await db.books.update(existing.id, patch);
        book = { ...existing, ...patch };
      }

      // A pre-order shelf: track it, once per book (re-imports never add a second one).
      if (r.preorder && !(await db.preorders.where('bookId').equals(book.id).count())) {
        const p: Preorder = {
          id: uid(),
          bookId: book.id,
          retailer: 'From Goodreads',
          releaseDate: /^\d{4}-\d{2}-\d{2}$/.test(r.pubDate ?? '') ? r.pubDate : undefined,
          currency: 'USD',
          status: r.preorder,
          notes: r.preorder === 'ordered' ? 'On your Goodreads pre-order shelf. Add where you ordered it and the pickup event.' : 'On your Goodreads want-to-pre-order shelf.',
          createdAt: Date.now(),
        };
        await db.preorders.add(p);
        undo.created.preorders!.push(p.id);
      }

      // Read-throughs
      const rts = await db.readThroughs.where('bookId').equals(book.id).toArray();
      const missing = diffReads(rts, impliedReads(r));
      const outcome = outcomeFor(r);
      const sortedMissing = [...missing].sort((a, b) => (a.end ?? '').localeCompare(b.end ?? ''));
      for (const [i, read] of sortedMissing.entries()) {
        const isLatest = i === sortedMissing.length - 1 && !rts.length;
        const rt: ReadThrough = {
          id: uid(),
          bookId: book.id,
          startedAt: read.start,
          finishedAt: outcome === 'reading' || outcome === 'paused' ? undefined : read.end,
          outcome: i === sortedMissing.length - 1 ? outcome : 'finished',
          rating: isLatest ? r.rating : undefined,
          review: isLatest ? r.review : undefined,
          createdAt: Date.now() + i,
        };
        await db.readThroughs.add(rt);
        undo.created.readThroughs.push(rt.id);
      }
      if (rts.length && (r.rating != null || r.review)) {
        const latest = [...rts].sort((a, b) => (b.finishedAt ?? '').localeCompare(a.finishedAt ?? ''))[0];
        const patch: Partial<ReadThrough> = {};
        if (r.rating != null && (latest.rating == null || opts.preferImported)) patch.rating = r.rating;
        if (r.review && !latest.review) patch.review = r.review;
        if (Object.keys(patch).length) {
          undo.rtPreimages.push({ ...latest });
          await db.readThroughs.update(latest.id, patch);
        }
      }

      // Copies
      const copies = await db.copies.where('bookId').equals(book.id).toArray();
      for (const c of r.copies) {
        if (copies.some((x) => x.format === c.format && x.source === c.source)) continue;
        const copy: Copy = { id: uid(), bookId: book.id, ...c, createdAt: Date.now() };
        await db.copies.add(copy);
        undo.created.copies.push(copy.id);
      }

    }
  });

  undo.created.authors = (await db.authors.toArray()).map((a) => a.id).filter((id) => !authorIdsBefore.has(id));
  await setSetting('lastImportUndo', undo);
  return undo;
}

export async function undoImport(undo: UndoInfo) {
  await db.transaction('rw', [db.books, db.authors, db.copies, db.readThroughs, db.notes, db.sessions, db.preorders], async () => {
    await db.preorders.bulkDelete(undo.created.preorders ?? []);
    await db.copies.bulkDelete(undo.created.copies);
    await db.readThroughs.bulkDelete(undo.created.readThroughs);
    await db.notes.bulkDelete(undo.created.notes);
    await db.books.bulkDelete(undo.created.books);
    await db.books.bulkPut(undo.bookPreimages);
    await db.readThroughs.bulkPut(undo.rtPreimages);
    // Only remove authors that nothing references any more.
    for (const id of undo.created.authors) {
      if ((await db.books.where('authorIds').equals(id).count()) === 0) await db.authors.delete(id);
    }
  });
  await setSetting('lastImportUndo', null);
}

function structuredCloneSafe<T>(v: T): T {
  // Blobs survive structuredClone; fall back to a shallow copy where it's unavailable.
  try {
    return structuredClone(v);
  } catch {
    return { ...v };
  }
}

export function summarize(plan: PlanItem[]) {
  return {
    total: plan.length,
    created: plan.filter((p) => p.action === 'new').length,
    updated: plan.filter((p) => p.action === 'update').length,
    same: plan.filter((p) => p.action === 'same').length,
    conflicts: plan.filter((p) => p.conflicts.length).length,
  };
}
