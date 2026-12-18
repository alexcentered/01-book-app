import { parseIsbn } from './isbn';
import { toISODate } from './dates';

/** A lookup result from Google Books or Open Library, ready to become a Book. */
export interface LookupResult {
  key: string;
  source: 'google' | 'openlibrary';
  title: string;
  subtitle?: string;
  authors: string[];
  isbn13?: string;
  isbn10?: string;
  pubDate?: string;
  publisher?: string;
  pages?: number;
  description?: string;
  genres: string[];
  coverUrl?: string;
  externalIds: Record<string, string>;
}

const TIMEOUT = 12000;

async function getJSON(url: string): Promise<any> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), TIMEOUT);
  try {
    const res = await fetch(url, { signal: ctrl.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(t);
  }
}

export function googleCover(links?: Record<string, string>): string | undefined {
  const raw = links?.thumbnail ?? links?.smallThumbnail;
  if (!raw) return undefined;
  return raw.replace(/^http:/, 'https:').replace('&edge=curl', '').replace(/zoom=\d/, 'zoom=1');
}

export function fromGoogle(item: any): LookupResult | undefined {
  const v = item?.volumeInfo;
  if (!v?.title) return undefined;
  const ids: { isbn13?: string; isbn10?: string } = {};
  for (const id of v.industryIdentifiers ?? []) {
    if (id.type === 'ISBN_13') ids.isbn13 = id.identifier;
    if (id.type === 'ISBN_10') ids.isbn10 = id.identifier;
  }
  const norm = parseIsbn(ids.isbn13 ?? ids.isbn10);
  return {
    key: `g:${item.id}`,
    source: 'google',
    title: v.title,
    subtitle: v.subtitle,
    authors: v.authors ?? [],
    isbn13: norm.isbn13,
    isbn10: norm.isbn10 ?? ids.isbn10,
    pubDate: toISODate(v.publishedDate),
    publisher: v.publisher,
    pages: v.pageCount || undefined,
    description: v.description,
    genres: (v.categories ?? []).flatMap((c: string) => c.split('/').map((x) => x.trim())).filter(Boolean),
    coverUrl: googleCover(v.imageLinks),
    externalIds: { googleBooks: item.id },
  };
}

export function fromOpenLibrary(doc: any, preferIsbn?: string): LookupResult | undefined {
  if (!doc?.title) return undefined;
  const isbns: string[] = doc.isbn ?? [];
  const pick = preferIsbn && isbns.includes(preferIsbn) ? preferIsbn : isbns.find((i) => i.length === 13 && i.startsWith('978')) ?? isbns[0];
  const norm = parseIsbn(pick);
  return {
    key: `ol:${doc.key}`,
    source: 'openlibrary',
    title: doc.title,
    subtitle: doc.subtitle,
    authors: doc.author_name ?? [],
    isbn13: norm.isbn13,
    isbn10: norm.isbn10,
    pubDate: doc.first_publish_year ? String(doc.first_publish_year) : undefined,
    publisher: doc.publisher?.[0],
    pages: doc.number_of_pages_median || undefined,
    genres: (doc.subject ?? []).slice(0, 6),
    coverUrl: doc.cover_i ? `https://covers.openlibrary.org/b/id/${doc.cover_i}-L.jpg` : undefined,
    externalIds: { openlibrary: String(doc.key).replace('/works/', '') },
  };
}

const OL_FIELDS = 'key,title,subtitle,author_name,first_publish_year,isbn,cover_i,number_of_pages_median,publisher,subject';

async function searchGoogle(q: string): Promise<LookupResult[]> {
  const data = await getJSON(`https://www.googleapis.com/books/v1/volumes?q=${encodeURIComponent(q)}&maxResults=20&printType=books`);
  return (data.items ?? []).map(fromGoogle).filter(Boolean) as LookupResult[];
}

async function searchOpenLibrary(q: string, isbn?: string): Promise<LookupResult[]> {
  const param = isbn ? `isbn=${isbn}` : `q=${encodeURIComponent(q)}`;
  const data = await getJSON(`https://openlibrary.org/search.json?${param}&limit=20&fields=${OL_FIELDS}`);
  return (data.docs ?? []).map((d: any) => fromOpenLibrary(d, isbn)).filter(Boolean) as LookupResult[];
}

/**
 * Search by free text or ISBN. Google Books first (best covers + descriptions), Open Library as
 * fallback and supplement, so a quota hit or outage on one never dead-ends her.
 */
export async function searchBooks(query: string): Promise<{ results: LookupResult[]; errors: string[] }> {
  const q = query.trim();
  if (!q) return { results: [], errors: [] };
  const isbn = parseIsbn(q).isbn13;
  const errors: string[] = [];
  const [g, o] = await Promise.allSettled([
    searchGoogle(isbn ? `isbn:${isbn}` : q),
    searchOpenLibrary(q, isbn),
  ]);
  const results: LookupResult[] = [];
  if (g.status === 'fulfilled') results.push(...g.value);
  else errors.push('Google Books unavailable');
  if (o.status === 'fulfilled') results.push(...o.value);
  else errors.push('Open Library unavailable');
  return { results: dedupe(results), errors };
}

function dedupe(list: LookupResult[]): LookupResult[] {
  const seen = new Map<string, LookupResult>();
  for (const r of list) {
    const k = r.isbn13 ?? `${r.title.toLowerCase()}|${(r.authors[0] ?? '').toLowerCase()}`;
    const prev = seen.get(k);
    if (!prev) seen.set(k, r);
    else {
      // Fill gaps from the other source.
      seen.set(k, {
        ...prev,
        coverUrl: prev.coverUrl ?? r.coverUrl,
        pages: prev.pages ?? r.pages,
        description: prev.description ?? r.description,
        externalIds: { ...r.externalIds, ...prev.externalIds },
      });
    }
  }
  return [...seen.values()];
}

/** Cover candidates for the "change cover" picker: other editions of the same title. */
export async function coverCandidates(title: string, author?: string, isbn13?: string): Promise<string[]> {
  const urls = new Set<string>();
  if (isbn13) urls.add(`https://covers.openlibrary.org/b/isbn/${isbn13}-L.jpg?default=false`);
  const q = `${title} ${author ?? ''}`.trim();
  const [g, o] = await Promise.allSettled([
    searchGoogle(author ? `intitle:${title} inauthor:${author}` : `intitle:${title}`),
    getJSON(`https://openlibrary.org/search.json?q=${encodeURIComponent(q)}&limit=12&fields=cover_i`),
  ]);
  if (g.status === 'fulfilled') g.value.forEach((r) => r.coverUrl && urls.add(r.coverUrl));
  if (o.status === 'fulfilled')
    for (const d of o.value.docs ?? []) if (d.cover_i) urls.add(`https://covers.openlibrary.org/b/id/${d.cover_i}-L.jpg`);
  return [...urls].slice(0, 24);
}

/** Resize a photo/upload to a reasonable cover blob (keeps IndexedDB small). */
export async function resizeImage(file: Blob, maxSide = 900): Promise<Blob> {
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bmp.width * scale);
  canvas.height = Math.round(bmp.height * scale);
  canvas.getContext('2d')!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  return await new Promise((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error('encode failed'))), 'image/jpeg', 0.85));
}
