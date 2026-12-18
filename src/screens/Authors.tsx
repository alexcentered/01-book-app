import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { Search, Star } from 'lucide-react';
import { db } from '../db/db';
import { Empty, PageHeader } from '../components/ui';

export function Initials({ name, url, size = 44 }: { name: string; url?: string; size?: number }) {
  if (url) return <img src={url} alt={name} className="shrink-0 rounded-full object-cover" style={{ width: size, height: size }} />;
  const init = name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]).join('').toUpperCase();
  return (
    <span className="flex shrink-0 items-center justify-center rounded-full bg-accent/15 font-serif font-semibold text-accent" style={{ width: size, height: size, fontSize: size * 0.38 }}>
      {init}
    </span>
  );
}

export default function Authors() {
  const authors = useLiveQuery(() => db.authors.toArray(), []) ?? [];
  const books = useLiveQuery(() => db.books.toArray(), []) ?? [];
  const events = useLiveQuery(() => db.events.toArray(), []) ?? [];
  const [q, setQ] = useState('');
  const stats = useMemo(() => {
    const m = new Map<string, { books: number; read: number; events: number }>();
    for (const a of authors) m.set(a.id, { books: 0, read: 0, events: 0 });
    for (const b of books) for (const id of b.authorIds) { const s = m.get(id); if (s) { s.books++; if (b.shelf === 'read') s.read++; } }
    for (const e of events) for (const id of e.authorIds) { const s = m.get(id); if (s) s.events++; }
    return m;
  }, [authors, books, events]);
  const list = authors
    .filter((a) => a.name.toLowerCase().includes(q.toLowerCase()))
    .sort((a, b) => Number(b.followed) - Number(a.followed) || (stats.get(b.id)?.books ?? 0) - (stats.get(a.id)?.books ?? 0) || a.name.localeCompare(b.name));
  return (
    <div>
      <PageHeader back title="Authors" sub={`${authors.length} authors`} />
      <div className="relative mx-4 mb-2">
        <Search size={18} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
        <input className="input pl-9" placeholder="Search authors" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      {list.length === 0 && <Empty title="No authors yet">Authors appear as you add books or event lineups.</Empty>}
      {list.map((a) => {
        const s = stats.get(a.id)!;
        return (
          <Link key={a.id} to={`/author/${a.id}`} className="flex items-center gap-3 px-4 py-2.5 active:bg-sunk">
            <Initials name={a.name} url={a.photoUrl} />
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1 font-semibold">
                {a.name} {a.followed && <Star size={13} className="text-gold" fill="currentColor" />}
              </div>
              <div className="text-xs text-muted">
                {s.books} book{s.books === 1 ? '' : 's'} · {s.read} read{s.events ? ` · ${s.events} event${s.events === 1 ? '' : 's'}` : ''}
              </div>
            </div>
          </Link>
        );
      })}
    </div>
  );
}
