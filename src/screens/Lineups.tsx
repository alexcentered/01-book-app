import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { Check, Package, Search, Users } from 'lucide-react';
import { db } from '../db/db';
import { authorNames, useAuthorsMap } from '../lib/hooks';
import { countdown, prettyDate, prettyRange, todayISO } from '../lib/dates';
import { PREORDER_STATUS } from '../lib/labels';
import { defaultSelection, eventPreorders, eventTags, lineupRows, sharedPairs, sortEvents } from '../lib/lineups';
import { Cover, Empty, PageHeader, Segmented } from '../components/ui';
import { Initials } from './Authors';

type View = 'all' | 'overlaps';

/** Browse author lineups across events: who is where, who overlaps, and every related pre-order. */
export default function Lineups() {
  const events = useLiveQuery(() => db.events.toArray(), []);
  const books = useLiveQuery(() => db.books.toArray(), []) ?? [];
  const copies = useLiveQuery(() => db.copies.toArray(), []) ?? [];
  const preorders = useLiveQuery(() => db.preorders.toArray(), []) ?? [];
  const authors = useAuthorsMap();
  const [params, setParams] = useSearchParams();
  const [selected, setSelected] = useState<string[] | null>(null);
  const [view, setView] = useState<View>('all');
  const [q, setQ] = useState('');

  // Initial selection: ?e=id,id from an event page, else upcoming + TBD.
  useEffect(() => {
    if (!events || selected) return;
    const fromUrl = params.get('e')?.split(',').filter((id) => events.some((e) => e.id === id));
    setSelected(fromUrl?.length ? fromUrl : defaultSelection(events, todayISO()));
    if (params.get('view') === 'overlaps') setView('overlaps');
  }, [events, params, selected]);

  const all = useMemo(() => sortEvents(events ?? []), [events]);
  const chosen = useMemo(() => all.filter((e) => selected?.includes(e.id)), [all, selected]);
  const tags = useMemo(() => eventTags(all), [all]);
  const nameOf = (id: string) => authors.get(id)?.name ?? '';
  const rows = useMemo(() => lineupRows(chosen, { books, copies, preorders }, nameOf), [chosen, books, copies, preorders, authors]); // eslint-disable-line react-hooks/exhaustive-deps
  const overlaps = rows.filter((r) => r.eventIds.length > 1);
  const needle = q.trim().toLowerCase();
  const shown = (view === 'overlaps' ? overlaps : rows).filter((r) => !needle || nameOf(r.authorId).toLowerCase().includes(needle));
  const pairs = useMemo(() => sharedPairs(chosen), [chosen]);
  const linked = useMemo(() => eventPreorders(chosen, books, preorders), [chosen, books, preorders]);
  const bookById = new Map(books.map((b) => [b.id, b]));
  const committed = linked.reduce((s, l) => s + (l.preorder.price ?? 0), 0);

  if (!events || !selected) return null;

  const toggle = (id: string) => {
    const next = selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id];
    setSelected(next);
    setParams({ e: next.join(','), ...(view === 'overlaps' ? { view } : {}) }, { replace: true });
  };

  return (
    <div>
      <PageHeader back title="Lineups" sub="Who's where, who overlaps, what's pre-ordered" />

      {/* Event picker */}
      <section className="px-4" aria-label="Events to compare">
        <div className="mb-1.5 flex items-center justify-between">
          <p className="label mb-0">Events ({chosen.length} of {all.length})</p>
          <div className="flex gap-3 text-xs font-semibold text-accent">
            <button onClick={() => { const ids = defaultSelection(all, todayISO()); setSelected(ids); setParams({ e: ids.join(',') }, { replace: true }); }}>Upcoming</button>
            <button onClick={() => { const ids = all.map((e) => e.id); setSelected(ids); setParams({ e: ids.join(',') }, { replace: true }); }}>All</button>
          </div>
        </div>
        {all.length === 0 && <Empty icon={<Users size={32} />} title="No events yet">Add events and their author lineups to compare them here.</Empty>}
        <div className="flex flex-wrap gap-1.5">
          {all.map((e) => {
            const on = selected.includes(e.id);
            return (
              <button key={e.id} className={on ? 'chip-on' : 'chip'} aria-pressed={on} onClick={() => toggle(e.id)}>
                {on && <Check size={12} />}
                <span className="font-bold">{tags.get(e.id)}</span>
                <span className="max-w-[9rem] truncate font-normal">{e.name}</span>
                <span className="font-normal opacity-70">{e.authorIds.length}</span>
              </button>
            );
          })}
        </div>
      </section>

      {chosen.length > 0 && (
        <>
          {/* Summary */}
          <div className="mx-4 mt-4 grid grid-cols-3 gap-2 text-center">
            <Stat n={rows.length} label="authors" />
            <Stat n={overlaps.length} label="at 2+ events" />
            <Stat n={linked.length} label="pre-orders" />
          </div>

          {/* Shared lineups */}
          {pairs.length > 0 && (
            <section className="card mx-4 mt-4 p-4">
              <h2 className="section-title mb-2">Shared lineups</h2>
              {pairs.slice(0, 6).map((p) => (
                <div key={`${p.a.id}-${p.b.id}`} className="flex items-center gap-2 border-b border-line py-1.5 text-sm last:border-0">
                  <span className="chip px-2 py-0 font-bold">{tags.get(p.a.id)}</span>
                  <span className="text-muted">+</span>
                  <span className="chip px-2 py-0 font-bold">{tags.get(p.b.id)}</span>
                  <span className="min-w-0 flex-1 truncate text-muted">{p.authorIds.map(nameOf).join(', ')}</span>
                  <span className="font-semibold">{p.authorIds.length}</span>
                </div>
              ))}
            </section>
          )}

          {/* Authors */}
          <section className="mt-5 px-4" aria-label="Authors">
            <Segmented<View>
              options={[
                { id: 'all', label: `All authors ${rows.length}` },
                { id: 'overlaps', label: `Overlaps ${overlaps.length}` },
              ]}
              value={view}
              onChange={setView}
            />
            {rows.length > 6 && (
              <div className="relative mt-2">
                <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
                <input className="input pl-9" placeholder="Find an author" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Find an author" />
              </div>
            )}
            {shown.length === 0 && (
              <p className="py-6 text-center text-sm text-muted">
                {view === 'overlaps' ? 'No author is on more than one of these lineups yet.' : 'These events have no lineup yet. Add authors from each event page.'}
              </p>
            )}
            <div className="mt-2">
              {shown.map((r) => {
                const a = authors.get(r.authorId);
                if (!a) return null;
                return (
                  <div key={r.authorId} className="flex items-center gap-3 border-b border-line py-2.5 last:border-0">
                    <Link to={`/author/${r.authorId}`} className="flex min-w-0 flex-1 items-center gap-3">
                      <Initials name={a.name} url={a.photoUrl} size={40} />
                      <div className="min-w-0">
                        <div className="truncate font-semibold">{a.name}</div>
                        <div className="text-xs text-muted">
                          {r.catalog} in catalog · {r.ownedPrint} owned in print
                          {r.openPreorders.length ? <span className="font-semibold text-accent"> · {r.openPreorders.length} pre-ordered</span> : null}
                        </div>
                      </div>
                    </Link>
                    <div className="flex max-w-[45%] flex-wrap justify-end gap-1">
                      {r.eventIds.map((id) => (
                        <Link key={id} to={`/event/${id}`} className={`chip px-2 py-0 text-[11px] font-bold ${r.eventIds.length > 1 ? 'text-accent' : ''}`}>
                          {tags.get(id)}
                        </Link>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Pre-orders */}
          <section className="card mx-4 mt-5 p-4" aria-label="Pre-orders for these events">
            <div className="mb-2 flex items-center justify-between">
              <h2 className="section-title">Pre-orders</h2>
              <Link to="/preorders" className="text-sm font-semibold text-accent">All pre-orders</Link>
            </div>
            {linked.length === 0 ? (
              <p className="text-sm text-muted">No open pre-orders from these lineups. Open any upcoming book to add one.</p>
            ) : (
              <>
                {committed > 0 && <p className="mb-2 text-xs text-muted">${committed.toFixed(2)} committed</p>}
                {linked.map(({ preorder: p, pickupAt, authorAt }) => {
                  const b = bookById.get(p.bookId);
                  if (!b) return null;
                  return (
                    <Link key={p.id} to={`/book/${b.id}`} className="flex items-center gap-3 py-1.5">
                      <Cover book={b} size="xs" />
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm font-semibold">{b.title}</div>
                        <div className="truncate text-xs text-muted">{authorNames(b, authors)}</div>
                        <div className="text-xs">
                          <span className="font-semibold text-accent">{p.releaseDate ? `${prettyDate(p.releaseDate)} · ${countdown(p.releaseDate)}` : 'Release TBD'}</span>
                          <span className="text-muted"> · {p.retailer} · {PREORDER_STATUS.find((s) => s.id === p.status)?.label}</span>
                        </div>
                      </div>
                      <div className="flex flex-col items-end gap-1">
                        {pickupAt && <span className="chip px-2 py-0 text-[11px]"><Package size={10} /> pickup {tags.get(pickupAt)}</span>}
                        {authorAt.length > 0 && <span className="chip px-2 py-0 text-[11px]">author at {authorAt.map((id) => tags.get(id)).join(', ')}</span>}
                      </div>
                    </Link>
                  );
                })}
              </>
            )}
          </section>

          {/* Legend */}
          <section className="mx-4 mt-4 text-xs text-muted" aria-label="Event key">
            {chosen.map((e) => (
              <p key={e.id}>
                <span className="font-bold text-ink">{tags.get(e.id)}</span> {e.name}
                {e.city ? ` · ${e.city}` : ''} · {e.dateTBD || !e.start ? 'Date TBD' : prettyRange(e.start, e.end)}
              </p>
            ))}
          </section>
        </>
      )}
    </div>
  );
}

function Stat({ n, label }: { n: number; label: string }) {
  return (
    <div className="rounded-xl bg-card p-2 shadow-sm">
      <div className="font-serif text-2xl font-semibold">{n}</div>
      <div className="text-[11px] text-muted">{label}</div>
    </div>
  );
}
