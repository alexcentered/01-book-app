import { useCallback, useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { Barcode, Check, Loader2, PenLine, Search } from 'lucide-react';
import { db, uid } from '../db/db';
import { createBook } from '../db/repo';
import { searchBooks, type LookupResult } from '../lib/metadata';
import type { Format, Ownership, Shelf, Source } from '../lib/types';
import { FORMATS, OWNERSHIP, SHELVES, SOURCES } from '../lib/labels';
import { parseIsbn } from '../lib/isbn';
import { Cover, Field, PageHeader, Segmented, Sheet } from '../components/ui';
import Scanner from '../components/Scanner';

type Tab = 'search' | 'scan' | 'manual';

export default function Add() {
  const [tab, setTab] = useState<Tab>('search');
  const [q, setQ] = useState('');
  const [loading, setLoading] = useState(false);
  const [results, setResults] = useState<LookupResult[]>([]);
  const [errors, setErrors] = useState<string[]>([]);
  const [picked, setPicked] = useState<LookupResult | null>(null);
  const existing = useLiveQuery(() => db.books.toArray(), []) ?? [];
  const nav = useNavigate();
  const loc = useLocation();
  const initialQ = (loc.state as { q?: string } | null)?.q;

  useEffect(() => {
    if (initialQ) {
      setQ(initialQ);
      run(initialQ);
    }
  }, [initialQ]); // eslint-disable-line react-hooks/exhaustive-deps

  const run = async (query: string) => {
    setLoading(true);
    setResults([]);
    const r = await searchBooks(query);
    setResults(r.results);
    setErrors(r.errors);
    setLoading(false);
  };

  const onDetect = useCallback((isbn: string) => {
    setTab('search');
    setQ(isbn);
    run(isbn);
  }, []);

  const inLibrary = (r: LookupResult) =>
    existing.find((b) => (r.isbn13 && b.isbn13 === r.isbn13) || b.title.toLowerCase() === r.title.toLowerCase());

  return (
    <div>
      <PageHeader title="Add a book" />
      <div className="px-4">
        <Segmented<Tab>
          options={[
            { id: 'search', label: 'Search' },
            { id: 'scan', label: 'Scan barcode' },
            { id: 'manual', label: 'Enter manually' },
          ]}
          value={tab}
          onChange={setTab}
        />
      </div>

      {tab === 'search' && (
        <div className="mt-3">
          <form
            className="flex gap-2 px-4"
            onSubmit={(e) => {
              e.preventDefault();
              run(q);
            }}
          >
            <input className="input" placeholder="Title, author or ISBN" value={q} onChange={(e) => setQ(e.target.value)} enterKeyHint="search" autoFocus />
            <button className="btn-primary px-3" aria-label="Search books">
              {loading ? <Loader2 size={18} className="animate-spin" /> : <Search size={18} />}
            </button>
          </form>
          {errors.length > 0 && <p className="mt-2 px-4 text-xs text-muted">{errors.join(' · ')}. Showing what we could find.</p>}
          <div className="mt-2">
            {results.map((r) => {
              const have = inLibrary(r);
              return (
                <button key={r.key} onClick={() => (have ? nav(`/book/${have.id}`) : setPicked(r))} className="flex w-full items-center gap-3 px-4 py-2 text-left active:bg-sunk">
                  <Cover book={{ title: r.title, coverUrl: r.coverUrl, author: r.authors[0] }} size="sm" />
                  <div className="min-w-0 flex-1">
                    <div className="line-clamp-2 font-semibold leading-snug">{r.title}</div>
                    <div className="truncate text-sm text-muted">{r.authors.join(', ')}</div>
                    <div className="text-xs text-muted">
                      {[r.pubDate?.slice(0, 4), r.pages && `${r.pages} pages`, r.source === 'google' ? 'Google Books' : 'Open Library'].filter(Boolean).join(' · ')}
                    </div>
                  </div>
                  {have && <span className="chip text-sage"><Check size={12} /> In library</span>}
                </button>
              );
            })}
            {!loading && results.length === 0 && q && <p className="px-4 py-6 text-center text-sm text-muted">No results yet. Try another spelling, or add it manually.</p>}
          </div>
        </div>
      )}

      {tab === 'scan' && (
        <div className="mt-3">
          <Scanner onDetect={onDetect} />
          <p className="mt-3 flex items-center justify-center gap-1.5 text-sm text-muted">
            <Barcode size={16} /> Scans ISBN barcodes (978 / 979)
          </p>
        </div>
      )}

      {tab === 'manual' && <ManualForm onPick={setPicked} />}

      {picked && <AddSheet result={picked} onClose={() => setPicked(null)} onAdded={(id) => nav(`/book/${id}`)} />}
    </div>
  );
}

function ManualForm({ onPick }: { onPick: (r: LookupResult) => void }) {
  const [f, setF] = useState({ title: '', authors: '', isbn: '', pages: '', pubDate: '', series: '', coverUrl: '' });
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });
  return (
    <form
      className="mt-3 px-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (!f.title.trim()) return;
        const ids = parseIsbn(f.isbn);
        onPick({
          key: 'manual',
          source: 'google',
          title: f.title.trim(),
          authors: f.authors.split(',').map((a) => a.trim()).filter(Boolean),
          isbn13: ids.isbn13,
          isbn10: ids.isbn10,
          pages: f.pages ? Number(f.pages) : undefined,
          pubDate: f.pubDate || undefined,
          genres: [],
          coverUrl: f.coverUrl || undefined,
          externalIds: ids.asin ? { asin: ids.asin } : {},
          subtitle: f.series || undefined,
        });
      }}
    >
      <Field label="Title *"><input className="input" value={f.title} onChange={set('title')} required /></Field>
      <Field label="Author(s)" hint="Separate several with commas"><input className="input" value={f.authors} onChange={set('authors')} /></Field>
      <div className="grid grid-cols-2 gap-2">
        <Field label="ISBN or ASIN"><input className="input" value={f.isbn} onChange={set('isbn')} inputMode="numeric" /></Field>
        <Field label="Pages"><input className="input" value={f.pages} onChange={set('pages')} inputMode="numeric" /></Field>
      </div>
      <Field label="Release / publication date" hint="Upcoming books are fine: use the release date"><input type="date" className="input" value={f.pubDate} onChange={set('pubDate')} /></Field>
      <Field label="Cover image URL (optional)"><input className="input" value={f.coverUrl} onChange={set('coverUrl')} placeholder="https://…" /></Field>
      <button className="btn-primary w-full"><PenLine size={16} /> Continue</button>
    </form>
  );
}

/** Choose shelf + how she has it, then save. */
export function AddSheet({ result, onClose, onAdded }: { result: LookupResult; onClose: () => void; onAdded: (id: string) => void }) {
  const [shelf, setShelf] = useState<Shelf>('tbr');
  const [hasCopy, setHasCopy] = useState(false);
  const [format, setFormat] = useState<Format>('paperback');
  const [source, setSource] = useState<Source>('home');
  const [ownership, setOwnership] = useState<Ownership>('owned');
  const [saving, setSaving] = useState(false);
  const isManual = result.key === 'manual';

  const save = async () => {
    setSaving(true);
    const id = await createBook(
      {
        title: result.title,
        subtitle: isManual ? undefined : result.subtitle,
        series: isManual ? result.subtitle : undefined,
        isbn13: result.isbn13,
        isbn10: result.isbn10,
        asin: result.externalIds.asin,
        pubDate: result.pubDate,
        publisher: result.publisher,
        pages: result.pages,
        description: result.description,
        genres: result.genres.map((g) => g.toLowerCase()).slice(0, 6),
        coverUrl: result.coverUrl,
        shelf,
        externalIds: result.externalIds,
      },
      result.authors,
    );
    if (hasCopy) await db.copies.add({ id: uid(), bookId: id, format, source, ownership, createdAt: Date.now() });
    onAdded(id);
  };

  return (
    <Sheet open onClose={onClose} title="Add to library" footer={<button className="btn-primary w-full" disabled={saving} onClick={save}>Add book</button>}>
      <div className="mb-4 flex gap-3">
        <Cover book={{ title: result.title, coverUrl: result.coverUrl, author: result.authors[0] }} size="md" />
        <div>
          <div className="font-serif text-lg font-semibold leading-snug">{result.title}</div>
          <div className="text-sm text-muted">{result.authors.join(', ')}</div>
        </div>
      </div>
      <p className="label">Shelf</p>
      <div className="mb-4 flex flex-wrap gap-1.5">
        {SHELVES.filter((s) => s.id !== 'none').map((s) => (
          <button key={s.id} className={shelf === s.id ? 'chip-on' : 'chip'} onClick={() => setShelf(s.id)}>{s.short}</button>
        ))}
      </div>
      <label className="mb-3 flex items-center gap-2 text-sm font-semibold">
        <input type="checkbox" className="h-5 w-5" checked={hasCopy} onChange={(e) => setHasCopy(e.target.checked)} /> I have a copy (or access to one)
      </label>
      {hasCopy && (
        <>
          <p className="label">Format</p>
          <Segmented options={FORMATS} value={format} onChange={(f) => { setFormat(f); const s = SOURCES.find((x) => x.formats.includes(f)); if (s && !SOURCES.find((x) => x.id === source)?.formats.includes(f)) setSource(s.id); }} />
          <p className="label mt-3">Where</p>
          <Segmented options={SOURCES.filter((s) => s.formats.includes(format))} value={source} onChange={(s) => { setSource(s); setOwnership(s === 'libby' || s === 'library' || s === 'hoopla' ? 'borrowed' : s === 'kindle-unlimited' || s === 'spotify' || s === 'everand' ? 'subscription' : 'owned'); }} />
          <p className="label mt-3">Ownership</p>
          <Segmented options={OWNERSHIP} value={ownership} onChange={setOwnership} />
        </>
      )}
    </Sheet>
  );
}
