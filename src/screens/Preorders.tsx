import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { Package } from 'lucide-react';
import { db } from '../db/db';
import type { Preorder } from '../lib/types';
import { PREORDER_STATUS } from '../lib/labels';
import { countdown, prettyDate } from '../lib/dates';
import { authorNames, useAuthorsMap } from '../lib/hooks';
import { Cover, Empty, PageHeader, Segmented } from '../components/ui';
import { PreorderSheet } from '../components/BookSheets';

export default function Preorders() {
  const pres = useLiveQuery(() => db.preorders.toArray(), []) ?? [];
  const books = useLiveQuery(() => db.books.toArray(), []) ?? [];
  const authors = useAuthorsMap();
  const [tab, setTab] = useState<'open' | 'done'>('open');
  const [edit, setEdit] = useState<Preorder | null>(null);
  const byId = new Map(books.map((b) => [b.id, b]));
  const list = pres
    .filter((p) => (tab === 'open' ? p.status !== 'delivered' && p.status !== 'cancelled' : p.status === 'delivered' || p.status === 'cancelled'))
    .sort((a, b) => (a.releaseDate ?? '9999').localeCompare(b.releaseDate ?? '9999'));
  const total = list.filter((p) => p.price != null).reduce((s, p) => s + (p.price ?? 0), 0);

  return (
    <div>
      <PageHeader back title="Pre-orders" sub={tab === 'open' && total ? `$${total.toFixed(2)} committed` : undefined} />
      <div className="px-4">
        <Segmented options={[{ id: 'open', label: 'Open' }, { id: 'done', label: 'Delivered / cancelled' }]} value={tab} onChange={setTab} />
      </div>
      {list.length === 0 && <Empty icon={<Package size={32} />} title="No pre-orders here">Open any upcoming book and tap Pre-orders → Add.</Empty>}
      <div className="mt-2">
        {list.map((p) => {
          const b = byId.get(p.bookId);
          if (!b) return null;
          return (
            <div key={p.id} className="flex items-center gap-3 px-4 py-2">
              <Link to={`/book/${b.id}`}><Cover book={b} size="sm" /></Link>
              <button className="min-w-0 flex-1 text-left" onClick={() => setEdit(p)}>
                <div className="truncate font-semibold">{b.title}</div>
                <div className="truncate text-sm text-muted">{authorNames(b, authors)}</div>
                <div className="text-xs">
                  <span className="font-semibold text-accent">{p.releaseDate ? `${prettyDate(p.releaseDate)} · ${countdown(p.releaseDate)}` : 'Release TBD'}</span>
                  <span className="text-muted"> · {p.retailer}{p.price != null ? ` · ${p.currency} ${p.price.toFixed(2)}` : ''} · {PREORDER_STATUS.find((s) => s.id === p.status)?.label}</span>
                </div>
              </button>
            </div>
          );
        })}
      </div>
      {edit && <PreorderSheet bookId={edit.bookId} preorder={edit} open onClose={() => setEdit(null)} />}
    </div>
  );
}
