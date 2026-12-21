import Papa from 'papaparse';
import { parseIsbn } from '../lib/isbn';
import { toISODate } from '../lib/dates';
import type { Format, Source } from '../lib/types';
import { emptyRecord, normalizeShelf, splitList, splitSeries, toNum, type ImportRecord, type ImportSource, preorderShelf } from './types';

export type Row = Record<string, string>;

export function parseCSV(text: string): { headers: string[]; rows: Row[] } {
  const res = Papa.parse<Row>(text.replace(/^\uFEFF/, ''), { header: true, skipEmptyLines: 'greedy', transformHeader: (h) => h.trim() });
  return { headers: res.meta.fields ?? [], rows: res.data };
}

export function detectSource(headers: string[]): ImportSource {
  const h = new Set(headers.map((x) => x.toLowerCase()));
  if (h.has('exclusive shelf') && h.has('my rating')) return 'goodreads';
  if (h.has('read status') && (h.has('isbn/uid') || h.has('star rating'))) return 'storygraph';
  if (h.has('activity') && h.has('library') && (h.has('timestamp') || h.has('date'))) return 'libby';
  return 'generic';
}

// ---------- Goodreads ----------

function bindingToCopy(binding: string): { format: Format; source: Source } {
  const b = binding.toLowerCase();
  if (b.includes('audible')) return { format: 'audiobook', source: 'audible' };
  if (b.includes('audio')) return { format: 'audiobook', source: 'other' };
  if (b.includes('kindle')) return { format: 'ebook', source: 'kindle' };
  if (b.includes('nook')) return { format: 'ebook', source: 'nook' };
  if (b.includes('kobo')) return { format: 'ebook', source: 'kobo' };
  if (b.includes('ebook') || b.includes('e-book') || b.includes('digital')) return { format: 'ebook', source: 'other' };
  if (b.includes('hardcover') || b.includes('hardback')) return { format: 'hardcover', source: 'home' };
  return { format: 'paperback', source: 'home' };
}

export function fromGoodreads(rows: Row[]): ImportRecord[] {
  return rows
    .filter((r) => r['Title'])
    .map((r) => {
      const { title, series, seriesIndex } = splitSeries(r['Title']);
      const rec = emptyRecord(title);
      rec.series = series;
      rec.seriesIndex = seriesIndex;
      rec.authors = [r['Author'], ...splitList(r['Additional Authors'], /,/)].filter(Boolean);
      const ids = { ...parseIsbn(r['ISBN']), ...parseIsbn(r['ISBN13']) };
      rec.isbn13 = ids.isbn13;
      rec.isbn10 = parseIsbn(r['ISBN']).isbn10 ?? ids.isbn10;
      if (r['Book Id']) rec.externalIds.goodreads = r['Book Id'];
      const jacket = r['Cover URL']?.trim();
      if (jacket && /^https:\/\/[^\s]+$/i.test(jacket)) rec.coverUrl = jacket;
      const rating = toNum(r['My Rating']);
      rec.rating = rating ? rating : undefined;
      rec.publisher = r['Publisher'] || undefined;
      rec.pages = toNum(r['Number of Pages']) || undefined;
      rec.pubDate = toISODate(r['Original Publication Year'] || r['Year Published']);
      rec.dateAdded = toISODate(r['Date Added']);
      const exclusive = r['Exclusive Shelf'];
      rec.shelf = normalizeShelf(exclusive) ?? 'none';
      const shelves = splitList(r['Bookshelves'], /,/).filter((s) => s !== exclusive);
      for (const s of shelves) {
        const mapped = normalizeShelf(s);
        if (mapped === 'up-next' || mapped === 'undecided') rec.shelf = rec.shelf === 'tbr' ? mapped : rec.shelf;
        else rec.tags.push(s.toLowerCase());
      }
      if (!normalizeShelf(exclusive) && exclusive) rec.tags.push(exclusive.toLowerCase());
      // Her pre-order shelves become tracked pre-orders; "ordered" wins over "want to".
      const pre = [exclusive, ...shelves].map(preorderShelf).filter(Boolean);
      if (pre.length) {
        rec.preorder = pre.includes('ordered') ? 'ordered' : 'planned';
        if (rec.shelf === 'none') rec.shelf = 'tbr';
      }
      rec.review = r['My Review'] ? r['My Review'].replace(/<br\s*\/?>/gi, '\n').trim() : undefined;
      rec.privateNotes = r['Private Notes'] || undefined;
      rec.readCount = toNum(r['Read Count']);
      const dateRead = toISODate(r['Date Read']);
      if (dateRead) rec.reads.push({ end: dateRead });
      const owned = toNum(r['Owned Copies']) ?? 0;
      if (owned > 0) rec.copies.push({ ...bindingToCopy(r['Binding'] ?? ''), ownership: 'owned' });
      return rec;
    });
}

// ---------- StoryGraph ----------

function sgFormat(f: string): { format: Format; source: Source } | undefined {
  const s = f.toLowerCase();
  if (!s) return undefined;
  if (s.includes('audio')) return { format: 'audiobook', source: 'other' };
  if (s.includes('digital') || s.includes('ebook')) return { format: 'ebook', source: 'other' };
  if (s.includes('hard')) return { format: 'hardcover', source: 'home' };
  return { format: 'paperback', source: 'home' };
}

/** "2023/01/05-2023/01/10, 2024/02/01-2024/02/04" → read-throughs. */
export function parseDateRanges(raw?: string): { start?: string; end?: string }[] {
  if (!raw) return [];
  return raw
    .split(/,\s*/)
    .map((part) => {
      const m = part.match(/^\s*([\d/.-]{8,10})?\s*(?:-|–|to)\s*([\d/.-]{8,10})?\s*$/);
      if (m) return { start: toISODate(m[1]?.replace(/\./g, '/')), end: toISODate(m[2]?.replace(/\./g, '/')) };
      return { end: toISODate(part.trim()) };
    })
    .filter((r) => r.start || r.end);
}

export function fromStoryGraph(rows: Row[]): ImportRecord[] {
  return rows
    .filter((r) => r['Title'])
    .map((r) => {
      const rec = emptyRecord(r['Title'].trim());
      rec.authors = splitList(r['Authors'], /,/);
      const uid = r['ISBN/UID'] ?? '';
      const ids = parseIsbn(uid);
      Object.assign(rec, { isbn13: ids.isbn13, isbn10: ids.isbn10, asin: ids.asin });
      if (uid && !ids.isbn13 && !ids.isbn10 && !ids.asin) rec.externalIds.storygraph = uid;
      rec.shelf = normalizeShelf(r['Read Status']) ?? 'none';
      rec.dateAdded = toISODate(r['Date Added']);
      rec.reads = parseDateRanges(r['Dates Read']);
      const last = toISODate(r['Last Date Read']);
      if (!rec.reads.length && last) rec.reads.push({ end: last });
      rec.readCount = toNum(r['Read Count']);
      rec.rating = toNum(r['Star Rating']) || undefined;
      rec.review = r['Review'] || undefined;
      rec.moods = splitList(r['Moods']).map((m) => m.toLowerCase());
      const pace = r['Pace']?.trim();
      if (pace) rec.tags.push(`${pace.toLowerCase()}-paced`);
      rec.contentWarnings = splitList(r['Content Warnings']).map((m) => m.toLowerCase());
      rec.tags.push(...splitList(r['Tags']).map((t) => t.toLowerCase()));
      const owned = (r['Owned?'] ?? '').toLowerCase().startsWith('y');
      const fmt = sgFormat(r['Format'] ?? '');
      if (owned && fmt) rec.copies.push({ ...fmt, ownership: 'owned' });
      else if (owned) rec.copies.push({ format: 'paperback', source: 'home', ownership: 'owned' });
      return rec;
    });
}

// ---------- Libby ----------

const pick = (o: Record<string, unknown>, ...keys: string[]): unknown => {
  for (const k of keys) {
    const hit = Object.keys(o).find((x) => x.toLowerCase() === k);
    if (hit && o[hit] != null && o[hit] !== '') return o[hit];
  }
  return undefined;
};
const text = (v: unknown): string => (v && typeof v === 'object' && 'text' in (v as object) ? String((v as { text: unknown }).text) : v == null ? '' : String(v));

/**
 * Libby's "Export Timeline" (CSV or JSON). Only loans you've returned appear in it. Each title becomes a
 * borrowed Libby copy tagged "libby"; she decides afterwards which ones she finished.
 */
export function fromLibby(entries: Record<string, unknown>[]): ImportRecord[] {
  const groups = new Map<string, ImportRecord>();
  for (const e of entries) {
    const title = text(pick(e, 'title')).trim();
    if (!title) continue;
    const author = text(pick(e, 'author', 'creator')).trim();
    const isbn = parseIsbn(text(pick(e, 'isbn')));
    const key = isbn.isbn13 ?? `${title.toLowerCase()}|${author.toLowerCase()}`;
    const activity = text(pick(e, 'activity')).toLowerCase();
    const when = toISODate(pick(e, 'timestamp', 'date') as string);
    const library = text(pick(e, 'library')) || undefined;
    const fmtRaw = `${text(pick(e, 'format'))} ${text(pick(e, 'details'))}`.toLowerCase();
    const format: Format = fmtRaw.includes('audio') ? 'audiobook' : 'ebook';
    let rec = groups.get(key);
    if (!rec) {
      rec = emptyRecord(title);
      rec.authors = author ? [author] : [];
      rec.isbn13 = isbn.isbn13;
      rec.isbn10 = isbn.isbn10;
      rec.publisher = text(pick(e, 'publisher')) || undefined;
      rec.tags = ['libby'];
      groups.set(key, rec);
    }
    if (activity.includes('borrow') || !rec.copies.length) {
      const existing = rec.copies.find((c) => c.format === format);
      if (!existing) rec.copies.push({ format, source: 'libby', ownership: 'borrowed', library, acquiredAt: activity.includes('borrow') ? when : undefined });
      else if (activity.includes('borrow') && when && (!existing.acquiredAt || when < existing.acquiredAt)) existing.acquiredAt = when;
    }
  }
  return [...groups.values()];
}

export function parseLibbyJSON(json: unknown): ImportRecord[] {
  const list = Array.isArray(json) ? json : ((json as { timeline?: unknown[] })?.timeline ?? []);
  return fromLibby(list as Record<string, unknown>[]);
}

// ---------- Generic (Hardcover, Fable, Bookly, Libib, spreadsheets…) ----------

export const TARGET_FIELDS = [
  { id: 'title', label: 'Title', synonyms: ['title', 'book title', 'name', 'book'] },
  { id: 'authors', label: 'Author(s)', synonyms: ['author', 'authors', 'author name', 'creators', 'writer', 'author(s)'] },
  { id: 'isbn', label: 'ISBN', synonyms: ['isbn', 'isbn13', 'isbn 13', 'isbn-13', 'isbn10', 'isbn_13', 'ean', 'upc'] },
  { id: 'asin', label: 'ASIN', synonyms: ['asin'] },
  { id: 'shelf', label: 'Status / shelf', synonyms: ['status', 'shelf', 'read status', 'reading status', 'exclusive shelf', 'state'] },
  { id: 'rating', label: 'Rating (0–5)', synonyms: ['rating', 'my rating', 'stars', 'star rating', 'score'] },
  { id: 'spice', label: 'Spice (0–5)', synonyms: ['spice', 'spice rating', 'heat', 'steam'] },
  { id: 'dateStarted', label: 'Date started', synonyms: ['date started', 'started', 'start date', 'started at', 'began'] },
  { id: 'dateRead', label: 'Date finished', synonyms: ['date read', 'date finished', 'finished', 'finished at', 'end date', 'completed', 'read at', 'last date read'] },
  { id: 'dateAdded', label: 'Date added', synonyms: ['date added', 'added', 'created', 'added at', 'created at'] },
  { id: 'review', label: 'Review', synonyms: ['review', 'my review', 'notes', 'comments'] },
  { id: 'tags', label: 'Tags / shelves', synonyms: ['tags', 'bookshelves', 'shelves', 'lists', 'collections', 'genres'] },
  { id: 'pages', label: 'Pages', synonyms: ['pages', 'number of pages', 'page count', 'num pages', 'length'] },
  { id: 'publisher', label: 'Publisher', synonyms: ['publisher'] },
  { id: 'pubDate', label: 'Published', synonyms: ['publish date', 'published', 'publication date', 'year published', 'release date', 'original publication year'] },
  { id: 'series', label: 'Series', synonyms: ['series', 'series name'] },
  { id: 'seriesIndex', label: 'Series #', synonyms: ['series number', 'series #', 'series index', 'position', 'volume'] },
  { id: 'format', label: 'Format', synonyms: ['format', 'binding', 'edition', 'media type'] },
  { id: 'owned', label: 'Owned (yes/no)', synonyms: ['owned', 'owned?', 'owned copies', 'own'] },
  { id: 'moods', label: 'Moods', synonyms: ['moods', 'mood'] },
  { id: 'tropes', label: 'Tropes', synonyms: ['tropes', 'trope'] },
] as const;

export type TargetField = (typeof TARGET_FIELDS)[number]['id'];
export type Mapping = Partial<Record<TargetField, string>>;

export function guessMapping(headers: string[]): Mapping {
  const m: Mapping = {};
  const norm = (s: string) => s.toLowerCase().replace(/[_]+/g, ' ').trim();
  for (const f of TARGET_FIELDS) {
    const hit = headers.find((h) => (f.synonyms as readonly string[]).includes(norm(h)));
    if (hit) m[f.id] = hit;
  }
  return m;
}

export function fromGeneric(rows: Row[], mapping: Mapping): ImportRecord[] {
  const get = (r: Row, f: TargetField) => (mapping[f] ? (r[mapping[f]!] ?? '').trim() : '');
  return rows
    .filter((r) => get(r, 'title'))
    .map((r) => {
      const split = splitSeries(get(r, 'title'));
      const rec = emptyRecord(split.title);
      rec.series = get(r, 'series') || split.series;
      rec.seriesIndex = toNum(get(r, 'seriesIndex')) ?? split.seriesIndex;
      rec.authors = splitList(get(r, 'authors'), /,|&| and /);
      const ids = parseIsbn(get(r, 'isbn'));
      Object.assign(rec, { isbn13: ids.isbn13, isbn10: ids.isbn10 });
      rec.asin = get(r, 'asin') || ids.asin || undefined;
      rec.shelf = normalizeShelf(get(r, 'shelf')) ?? 'none';
      let rating = toNum(get(r, 'rating'));
      if (rating != null && rating > 5) rating = rating > 10 ? rating / 20 : rating / 2; // 10- or 100-point scales
      rec.rating = rating || undefined;
      rec.spice = toNum(get(r, 'spice')) || undefined;
      const start = toISODate(get(r, 'dateStarted'));
      const end = toISODate(get(r, 'dateRead'));
      if (start || end) rec.reads.push({ start, end });
      rec.dateAdded = toISODate(get(r, 'dateAdded'));
      rec.review = get(r, 'review') || undefined;
      rec.tags = splitList(get(r, 'tags')).map((t) => t.toLowerCase()).filter((t) => !normalizeShelf(t));
      rec.pages = toNum(get(r, 'pages')) || undefined;
      rec.publisher = get(r, 'publisher') || undefined;
      rec.pubDate = toISODate(get(r, 'pubDate'));
      rec.moods = splitList(get(r, 'moods')).map((t) => t.toLowerCase());
      rec.tropes = splitList(get(r, 'tropes')).map((t) => t.toLowerCase());
      const ownedRaw = get(r, 'owned').toLowerCase();
      const owned = ownedRaw === 'yes' || ownedRaw === 'true' || ownedRaw === 'y' || (toNum(ownedRaw) ?? 0) > 0;
      if (owned) rec.copies.push({ ...bindingToCopy(get(r, 'format')), ownership: 'owned' });
      return rec;
    });
}
