import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { LayoutGrid, List, Search, SlidersHorizontal, Users } from 'lucide-react';
import { db } from '../db/db';
import type { Format, Shelf, Source } from '../lib/types';
import { FORMATS, SHELVES, SOURCES, shelfLabel } from '../lib/labels';
import { authorNames, useAuthorsMap, useSetting } from '../lib/hooks';
import { BookRow } from '../components/BookBits';
import { Cover, Empty, PageHeader, Segmented, Sheet, Spice, Stars } from '../components/ui';

type Have = 'all' | 'owned' | 'borrowed' | 'not-owned' | 'preorder' | 'wishlist';
type Sort = 'recent' | 'title' | 'author' | 'rating' | 'pub';

export default function Library() {
  const [params, setParams] = useSearchParams();
  const shelf = (params.get('shelf') as Shelf | 'all') ?? 'all';
  const [q, setQ] = useState('');
  const [view, setView] = useSetting<'grid' | 'list'>('libraryView', 'grid');
  const [have, setHave] = useState<Have>('all');
  const [format, setFormat] = useState<Format | 'all'>('all');
  const [source, setSource] = useState<Source | 'all'>('all');
  const [tag, setTag] = useState<string>('all');
  const [minSpice, setMinSpice] = useState(0);
  const [sort, setSort] = useState<Sort>('recent');
  const [filtersOpen, setFiltersOpen] = useState(false);

  const authors = useAuthorsMap();
  const books = useLiveQuery(() => db.books.toArray(), []) ?? [];
  const copies = useLiveQuery(() => db.copies.toArray(), []) ?? [];
  const preorders = useLiveQuery(() => db.preorders.toArray(), []) ?? [];
  const rts = useLiveQuery(() => db.readThroughs.toArray(), []) ?? [];

  const idx = useMemo(() => {
    const copiesBy = new Map<string, typeof copies>();
    copies.forEach((c) => copiesBy.set(c.bookId, [...(copiesBy.get(c.bookId) ?? []), c]));
    const pre = new Set(preorders.filter((p) => p.status !== 'cancelled' && p.status !== 'delivered').map((p) => p.bookId));
    const rating = new Map<string, { rating?: number; spice?: number }>();
    [...rts].sort((a, b) => a.createdAt - b.createdAt).forEach((r) => {
      const prev = rating.get(r.bookId) ?? {};
      rating.set(r.bookId, { rating: r.rating ?? prev.rating, spice: r.spice ?? prev.spice });
    });
    return { copiesBy, pre, rating };
  }, [copies, preorders, rts]);

  const allTags = useMemo(() => [...new Set(books.flatMap((b) => [...b.tags, ...b.genres]))].sort(), [books]);

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    let list = books.filter((b) => {
      if (shelf !== 'all' && b.shelf !== shelf) return false;
      const cs = idx.copiesBy.get(b.id) ?? [];
      if (have === 'owned' && !cs.some((c) => c.ownership === 'owned')) return false;
      if (have === 'borrowed' && !cs.some((c) => c.ownership === 'borrowed' || c.ownership === 'subscription')) return false;
      if (have === 'not-owned' && cs.some((c) => c.ownership === 'owned')) return false;
      if (have === 'preorder' && !idx.pre.has(b.id)) return false;
      if (have === 'wishlist' && !cs.some((c) => c.ownership === 'wishlist')) return false;
      if (format !== 'all' && !cs.some((c) => c.format === format)) return false;
      if (source !== 'all' && !cs.some((c) => c.source === source)) return false;
      if (tag !== 'all' && !b.tags.includes(tag) && !b.genres.includes(tag)) return false;
      if (minSpice && (idx.rating.get(b.id)?.spice ?? 0) < minSpice) return false;
      if (needle) {
        const hay = `${b.title} ${b.subtitle ?? ''} ${b.series ?? ''} ${authorNames(b, authors)} ${b.isbn13 ?? ''} ${b.tropes.join(' ')} ${b.tags.join(' ')}`.toLowerCase();
        if (!hay.includes(needle)) return false;
      }
      return true;
    });
    const by = (f: (b: (typeof list)[number]) => string | number) => (a: any, b: any) => (f(a) < f(b) ? -1 : f(a) > f(b) ? 1 : 0);
    if (sort === 'recent') list = list.sort((a, b) => b.updatedAt - a.updatedAt);
    if (sort === 'title') list = list.sort(by((b) => b.title.toLowerCase().replace(/^(the|a|an) /, '')));
    if (sort === 'author') list = list.sort(by((b) => (authors.get(b.authorIds[0])?.name.split(' ').pop() ?? '').toLowerCase()));
    if (sort === 'rating') list = list.sort((a, b) => (idx.rating.get(b.id)?.rating ?? -1) - (idx.rating.get(a.id)?.rating ?? -1));
    if (sort === 'pub') list = list.sort((a, b) => (b.pubDate ?? '').localeCompare(a.pubDate ?? ''));
    return list;
  }, [books, shelf, have, format, source, tag, minSpice, q, sort, idx, authors]);

  const activeFilters = [have !== 'all', format !== 'all', source !== 'all', tag !== 'all', minSpice > 0].filter(Boolean).length;
  const counts = useMemo(() => {
    const m = new Map<string, number>();
    books.forEach((b) => m.set(b.shelf, (m.get(b.shelf) ?? 0) + 1));
    return m;
  }, [books]);

  return (
    <div>
      <PageHeader
        title="Library"
        sub={`${filtered.length} of ${books.length} books`}
        right={
          <div className="flex gap-1">
            <Link to="/authors" className="rounded-full p-2 text-muted active:bg-sunk" aria-label="Authors">
              <Users size={22} />
            </Link>
            <button className="rounded-full p-2 text-muted active:bg-sunk" aria-label="Toggle view" onClick={() => setView(view === 'grid' ? 'list' : 'grid')}>
              {view === 'grid' ? <List size={22} /> : <LayoutGrid size={22} />}
            </button>
          </div>
        }
      />
      <div className="sticky top-[76px] z-10 space-y-2 bg-paper/90 px-4 pb-2 backdrop-blur-md">
        <div className="flex gap-2">
          <div className="relative flex-1">
            <Search size={18} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
            <input className="input pl-9" placeholder="Title, author, series, trope…" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          <button onClick={() => setFiltersOpen(true)} className={`btn ${activeFilters ? 'bg-accent text-accent-ink' : 'bg-sunk'} px-3`} aria-label="Filters">
            <SlidersHorizontal size={18} /> {activeFilters || ''}
          </button>
        </div>
        <div className="no-scrollbar flex gap-1.5 overflow-x-auto">
          <button className={shelf === 'all' ? 'chip-on' : 'chip'} onClick={() => setParams({})}>
            All {books.length}
          </button>
          {SHELVES.map((s) => (
            <button key={s.id} className={shelf === s.id ? 'chip-on' : 'chip'} onClick={() => setParams({ shelf: s.id })}>
              {s.short} {counts.get(s.id) ?? 0}
            </button>
          ))}
        </div>
      </div>

      {filtered.length === 0 ? (
        <Empty title={books.length ? 'No books match' : 'Your shelves are empty'}>
          {books.length ? 'Try clearing a filter.' : <Link to="/add" className="font-semibold text-accent">Add your first book, or import from Goodreads / StoryGraph in Me → Import.</Link>}
        </Empty>
      ) : view === 'grid' ? (
        <div className="grid grid-cols-3 gap-x-3 gap-y-4 px-4 pt-2">
          {filtered.map((b) => {
            const r = idx.rating.get(b.id);
            return (
              <Link key={b.id} to={`/book/${b.id}`} className="min-w-0">
                <Cover book={{ ...b, author: authorNames(b, authors) }} size="xl" className="!w-full" />
                <div className="mt-1 line-clamp-2 text-[12px] font-semibold leading-tight">{b.title}</div>
                <div className="flex items-center gap-1 text-[11px] text-muted">
                  {shelf === 'all' && <span>{shelfLabel(b.shelf)}</span>}
                  {r?.rating != null && <span className="text-gold">★ {r.rating}</span>}
                  {idx.pre.has(b.id) && <span className="text-accent">pre-order</span>}
                </div>
              </Link>
            );
          })}
        </div>
      ) : (
        <div className="pt-1">
          {filtered.map((b) => {
            const r = idx.rating.get(b.id);
            return (
              <BookRow
                key={b.id}
                book={b}
                authors={authors}
                sub={
                  <div className="flex items-center gap-2 text-xs text-muted">
                    <span className="chip px-2 py-0.5">{shelfLabel(b.shelf)}</span>
                    {r?.rating != null && <Stars value={r.rating} size={12} />}
                    {r?.spice ? <Spice value={r.spice} size={11} /> : null}
                  </div>
                }
              />
            );
          })}
        </div>
      )}

      <Sheet open={filtersOpen} onClose={() => setFiltersOpen(false)} title="Filter & sort" footer={
        <div className="flex gap-2">
          <button className="btn-ghost" onClick={() => { setHave('all'); setFormat('all'); setSource('all'); setTag('all'); setMinSpice(0); }}>Reset</button>
          <button className="btn-primary flex-1" onClick={() => setFiltersOpen(false)}>Show {filtered.length} books</button>
        </div>
      }>
        <p className="label">Have it?</p>
        <Segmented<Have>
          options={[
            { id: 'all', label: 'Any' },
            { id: 'owned', label: 'Own' },
            { id: 'not-owned', label: "Don't own" },
            { id: 'borrowed', label: 'Borrowed / sub' },
            { id: 'preorder', label: 'Pre-ordered' },
            { id: 'wishlist', label: 'Wishlist' },
          ]}
          value={have}
          onChange={setHave}
        />
        <p className="label mt-4">Format</p>
        <Segmented<Format | 'all'> options={[{ id: 'all', label: 'Any' }, ...FORMATS]} value={format} onChange={setFormat} />
        <p className="label mt-4">Where</p>
        <Segmented<Source | 'all'> options={[{ id: 'all', label: 'Anywhere' }, ...SOURCES]} value={source} onChange={setSource} />
        {allTags.length > 0 && (
          <>
            <p className="label mt-4">Tag / genre</p>
            <Segmented options={[{ id: 'all', label: 'Any' }, ...allTags.map((t) => ({ id: t, label: t }))]} value={tag} onChange={setTag} />
          </>
        )}
        <p className="label mt-4">Minimum spice</p>
        <Spice value={minSpice} onChange={(v) => setMinSpice(v ?? 0)} />
        <p className="label mt-4">Sort by</p>
        <Segmented<Sort>
          options={[
            { id: 'recent', label: 'Recently updated' },
            { id: 'title', label: 'Title' },
            { id: 'author', label: 'Author' },
            { id: 'rating', label: 'My rating' },
            { id: 'pub', label: 'Publication date' },
          ]}
          value={sort}
          onChange={setSort}
        />
      </Sheet>
    </div>
  );
}
