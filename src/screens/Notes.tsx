import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { Quote, Search } from 'lucide-react';
import { db } from '../db/db';
import { Empty, PageHeader } from '../components/ui';
import { chapterLabel } from '../lib/chapters';

/** Every saved quote and note across all books, searchable. */
export default function Notes() {
  const notes = useLiveQuery(() => db.notes.orderBy('createdAt').reverse().toArray(), []) ?? [];
  const books = useLiveQuery(() => db.books.toArray(), []) ?? [];
  const [q, setQ] = useState('');
  const byId = new Map(books.map((b) => [b.id, b]));
  const list = notes.filter((n) => `${n.text} ${byId.get(n.bookId)?.title ?? ''} ${n.chapter ? chapterLabel(n.chapter) : ''}`.toLowerCase().includes(q.toLowerCase()));
  return (
    <div>
      <PageHeader back title="Notes & quotes" sub={`${notes.length} saved`} />
      <div className="relative mx-4 mb-3">
        <Search size={18} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
        <input className="input pl-9" placeholder="Search notes, quotes, chapters" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      {list.length === 0 && <Empty icon={<Quote size={32} />} title="No quotes yet">Save favorite lines from any book page.</Empty>}
      <div className="space-y-3 px-4">
        {list.map((n) => (
          <Link key={n.id} to={`/book/${n.bookId}`} className="card block p-4">
            <p className={n.kind === 'quote' ? 'font-serif text-[17px] italic leading-relaxed' : 'text-sm'}>{n.kind === 'quote' ? `“${n.text}”` : n.text}</p>
            <p className="mt-2 text-xs font-semibold text-muted">{[byId.get(n.bookId)?.title, n.chapter && chapterLabel(n.chapter), n.page].filter(Boolean).join(' · ')}</p>
          </Link>
        ))}
      </div>
    </div>
  );
}
