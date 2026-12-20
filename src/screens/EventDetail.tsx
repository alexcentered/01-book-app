import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { AlertTriangle, CalendarDays, Check, ExternalLink, MapPin, Package, Pencil, Plus, ShoppingBag, Trash2, X } from 'lucide-react';
import { db } from '../db/db';
import { findOrCreateAuthors } from '../db/repo';
import type { Book } from '../lib/types';
import { EVENT_STATUS } from '../lib/labels';
import { countdown, prettyDate, prettyRange, todayISO } from '../lib/dates';
import { eventPreorders, eventTags, sortEvents } from '../lib/lineups';
import { eventsToICS, shareOrDownload } from '../lib/ics';
import { authorNames, useAuthorsMap } from '../lib/hooks';
import { Cover, Empty, Field, PageHeader, Segmented, Sheet, confirmDelete } from '../components/ui';
import { Initials } from './Authors';
import { AvailableHere } from './Planner';
import { isOpen } from '../lib/offerings';

export default function EventDetail() {
  const { id = '' } = useParams();
  const nav = useNavigate();
  const ev = useLiveQuery(() => db.events.get(id), [id]);
  const authors = useAuthorsMap();
  const books = useLiveQuery(() => db.books.toArray(), []) ?? [];
  const copies = useLiveQuery(() => db.copies.toArray(), []) ?? [];
  const preorders = useLiveQuery(() => db.preorders.toArray(), []) ?? [];
  const allEvents = useLiveQuery(() => db.events.toArray(), []);
  const offeringsHere = useLiveQuery(() => db.offerings.where('eventIds').equals(id).toArray(), [id]) ?? [];
  const [addAuthor, setAddAuthor] = useState(false);
  const [addBook, setAddBook] = useState(false);

  if (ev === undefined) return null;
  if (ev === null) return <Empty title="Event not found" />;

  const owned = new Set(copies.filter((c) => c.ownership === 'owned' && (c.format === 'paperback' || c.format === 'hardcover')).map((c) => c.bookId));
  const pickups = preorders.filter((p) => p.pickupEventId === ev.id);
  // Open pre-orders for books by lineup authors (pickups here are listed separately).
  const lineupPreorders = eventPreorders([ev], books, preorders).filter((l) => !l.pickupAt);
  const otherEvents = sortEvents((allEvents ?? []).filter((e) => e.id !== ev.id && e.status !== 'skipped' && (e.dateTBD || !e.start || (e.end ?? e.start) >= todayISO())));
  const tags = eventTags(allEvents ?? []);
  const alsoAt = (aid: string) => otherEvents.filter((e) => e.authorIds.includes(aid));
  const lineupBooks = books.filter((b) => b.authorIds.some((a) => ev.authorIds.includes(a)));
  const bringList = ev.bookIds.map((bid) => books.find((b) => b.id === bid)).filter(Boolean) as Book[];
  // Owned physical books by lineup authors not yet on the bring list: signing candidates.
  const suggestions = lineupBooks.filter((b) => owned.has(b.id) && !ev.bookIds.includes(b.id));

  const toggleBring = (bookId: string) =>
    db.events.update(ev.id, { bookIds: ev.bookIds.includes(bookId) ? ev.bookIds.filter((x) => x !== bookId) : [...ev.bookIds, bookId] });

  return (
    <div>
      <PageHeader back title="" right={<Link to={`/event/${ev.id}/edit`} className="rounded-full p-2 active:bg-sunk" aria-label="Edit event"><Pencil size={20} /></Link>} />
      <div className="px-4">
        <h1 className="font-serif text-[28px] font-semibold leading-tight">{ev.name}</h1>
        <div className="mt-2 space-y-1 text-sm">
          <p className="flex items-center gap-2"><CalendarDays size={16} className="text-accent" />{ev.dateTBD || !ev.start ? 'Date TBD' : `${prettyRange(ev.start, ev.end)}${ev.startTime ? ` · ${ev.startTime}` : ''} · ${countdown(ev.start)}`}</p>
          <p className="flex items-center gap-2"><MapPin size={16} className="text-accent" />{[ev.venue, ev.address, ev.city].filter(Boolean).join(', ') || 'Location TBD'}</p>
          {ev.price != null && <p className="pl-6 text-muted">Tickets ${ev.price.toFixed(2)}</p>}
        </div>
        {!ev.verified && (
          <div className="mt-3 flex gap-2 rounded-xl bg-gold/15 p-3 text-sm">
            <AlertTriangle size={18} className="shrink-0 text-gold" />
            <span>Details not confirmed yet. Check the organizer's page and edit when dates or the lineup are announced.</span>
          </div>
        )}
        <div className="mt-3">
          <Segmented options={EVENT_STATUS.filter((s) => s.id !== 'none')} value={ev.status} onChange={(status) => db.events.update(ev.id, { status })} />
        </div>
        <div className="mt-3 flex gap-2">
          {ev.ticketUrl && <a href={ev.ticketUrl} target="_blank" rel="noreferrer" className="btn-primary flex-1"><ExternalLink size={16} /> Event page</a>}
          {!ev.dateTBD && ev.start && (
            <button className="btn-ghost flex-1" onClick={() => shareOrDownload(`${ev.name}.ics`, eventsToICS([ev], (a) => authors.get(a)?.name ?? ''), 'text/calendar')}>
              <CalendarDays size={16} /> Add to calendar
            </button>
          )}
        </div>
        {ev.notes && <p className="mt-4 whitespace-pre-line rounded-xl bg-sunk p-3 text-sm">{ev.notes}</p>}
      </div>

      {/* Lineup */}
      <section className="card mx-4 mt-5 p-4">
        <div className="mb-2 flex items-center justify-between">
          <h2 className="section-title">Author lineup</h2>
          <Link to={`/events/lineups?e=${[ev.id, ...otherEvents.map((e) => e.id)].join(',')}&view=overlaps`} className="ml-auto mr-3 text-sm font-semibold text-accent">Compare</Link>
          <button className="flex items-center gap-1 text-sm font-semibold text-accent" aria-label="Add author to lineup" onClick={() => setAddAuthor(true)}><Plus size={16} /> Add</button>
        </div>
        {ev.authorIds.length === 0 && <p className="text-sm text-muted">No authors added yet.</p>}
        {ev.authorIds.map((aid) => {
          const a = authors.get(aid);
          if (!a) return null;
          const theirs = books.filter((b) => b.authorIds.includes(aid));
          const have = theirs.filter((b) => owned.has(b.id)).length;
          const pre = theirs.filter((b) => preorders.some((p) => p.bookId === b.id && p.status !== 'cancelled' && p.status !== 'delivered')).length;
          return (
            <div key={aid} className="flex items-center gap-3 border-b border-line py-2 last:border-0">
              <Link to={`/author/${aid}`} className="flex min-w-0 flex-1 items-center gap-3">
                <Initials name={a.name} url={a.photoUrl} size={38} />
                <div className="min-w-0">
                  <div className="truncate font-semibold">{a.name}</div>
                  <div className="text-xs text-muted">
                    {theirs.length} in catalog · {have} owned in print{pre ? ` · ${pre} pre-ordered` : ''}
                  </div>
                  {alsoAt(aid).length > 0 && (
                    <div className="mt-0.5 text-xs font-semibold text-accent" title={alsoAt(aid).map((e) => e.name).join(', ')}>
                      Also at {alsoAt(aid).map((e) => tags.get(e.id)).join(', ')}
                    </div>
                  )}
                </div>
              </Link>
              <button aria-label={`Remove ${a.name}`} className="p-1 text-muted" onClick={() => db.events.update(ev.id, { authorIds: ev.authorIds.filter((x) => x !== aid) })}><X size={16} /></button>
            </div>
          );
        })}
      </section>

      {/* Available to pre-order */}
      <section className="card mx-4 mt-4 p-4" aria-label="Available to pre-order">
        <div className="mb-2 flex items-center justify-between">
          <h2 className="section-title">Available to pre-order ({offeringsHere.filter((o) => isOpen(o) && o.interest !== 'skip').length})</h2>
          <Link to={`/events/planner?e=${ev.id}`} className="text-sm font-semibold text-accent">Planner</Link>
        </div>
        {offeringsHere.length === 0 ? (
          <p className="text-sm text-muted">Import what authors and booksellers are offering for this event in the planner.</p>
        ) : (
          <AvailableHere items={offeringsHere} link={`/events/planner?e=${ev.id}`} nameOf={(a) => authors.get(a)?.name ?? ''} tags={tags} />
        )}
      </section>

      {/* Bring / buy */}
      <section className="card mx-4 mt-4 p-4">
        <div className="mb-2 flex items-center justify-between">
          <h2 className="section-title">Books to bring or buy</h2>
          <button className="flex items-center gap-1 text-sm font-semibold text-accent" aria-label="Add book to bring or buy" onClick={() => setAddBook(true)}><Plus size={16} /> Add</button>
        </div>
        {bringList.length === 0 && <p className="text-sm text-muted">Plan which books to get signed.</p>}
        {bringList.map((b) => {
          const mine = owned.has(b.id);
          return (
            <div key={b.id} className="flex items-center gap-3 py-1.5">
              <Link to={`/book/${b.id}`}><Cover book={b} size="xs" /></Link>
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-semibold">{b.title}</div>
                <div className="text-xs text-muted">{authorNames(b, authors)}</div>
              </div>
              <span className={mine ? 'chip text-sage' : 'chip text-accent'}>{mine ? <><Check size={12} /> Bring</> : <><ShoppingBag size={12} /> Buy</>}</span>
              <button aria-label="Remove" className="p-1 text-muted" onClick={() => toggleBring(b.id)}><X size={16} /></button>
            </div>
          );
        })}
        {suggestions.length > 0 && (
          <>
            <p className="label mt-3">You own these by lineup authors</p>
            <div className="flex flex-wrap gap-1.5">
              {suggestions.map((b) => <button key={b.id} className="chip" onClick={() => toggleBring(b.id)}><Plus size={12} /> {b.title}</button>)}
            </div>
          </>
        )}
      </section>

      {lineupPreorders.length > 0 && (
        <section className="card mx-4 mt-4 p-4" aria-label="Pre-orders from this lineup">
          <div className="mb-2 flex items-center justify-between">
            <h2 className="section-title">Pre-orders from this lineup</h2>
            <Link to="/preorders" className="text-sm font-semibold text-accent">All</Link>
          </div>
          {lineupPreorders.map(({ preorder: p }) => {
            const b = books.find((x) => x.id === p.bookId);
            if (!b) return null;
            return (
              <Link key={p.id} to={`/book/${b.id}`} className="flex items-center gap-3 py-1.5">
                <Cover book={b} size="xs" />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-semibold">{b.title}</div>
                  <div className="text-xs text-muted">
                    {[authorNames(b, authors), p.releaseDate ? `${prettyDate(p.releaseDate)} (${countdown(p.releaseDate)})` : 'release TBD', p.retailer, p.price != null && `$${p.price.toFixed(2)}`].filter(Boolean).join(' · ')}
                  </div>
                </div>
              </Link>
            );
          })}
        </section>
      )}

      {pickups.length > 0 && (
        <section className="card mx-4 mt-4 p-4">
          <h2 className="section-title mb-2">Pre-orders to pick up here</h2>
          {pickups.map((p) => {
            const b = books.find((x) => x.id === p.bookId);
            return (
              <Link key={p.id} to={`/book/${p.bookId}`} className="flex items-center gap-2 py-1 text-sm">
                <Package size={16} className="text-accent" /> {b?.title} · {p.retailer}{p.price != null ? ` · $${p.price.toFixed(2)}` : ''}
              </Link>
            );
          })}
        </section>
      )}

      <div className="mt-6 px-4">
        <button className="btn-danger w-full" onClick={async () => { if (confirmDelete(ev.name)) { await db.events.delete(ev.id); nav('/events'); } }}>
          <Trash2 size={16} /> Delete event
        </button>
      </div>

      {addAuthor && <AddAuthorSheet eventId={ev.id} current={ev.authorIds} onClose={() => setAddAuthor(false)} />}
      {addBook && (
        <Sheet open onClose={() => setAddBook(false)} title="Books to bring or buy">
          {[...lineupBooks, ...books.filter((b) => !lineupBooks.includes(b))].map((b) => (
            <button key={b.id} onClick={() => toggleBring(b.id)} className="flex w-full items-center gap-3 py-1.5 text-left">
              <Cover book={b} size="xs" />
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-semibold">{b.title}</div>
                <div className="text-xs text-muted">{authorNames(b, authors)}</div>
              </div>
              {ev.bookIds.includes(b.id) && <Check size={18} className="text-accent" />}
            </button>
          ))}
        </Sheet>
      )}
    </div>
  );
}

function AddAuthorSheet({ eventId, current, onClose }: { eventId: string; current: string[]; onClose: () => void }) {
  const all = useLiveQuery(() => db.authors.toArray(), []) ?? [];
  const [q, setQ] = useState('');
  const add = async (ids: string[]) => {
    const ev = await db.events.get(eventId);
    if (ev) await db.events.update(eventId, { authorIds: [...new Set([...ev.authorIds, ...ids])] });
  };
  const matches = all.filter((a) => !current.includes(a.id) && a.name.toLowerCase().includes(q.toLowerCase())).sort((a, b) => a.name.localeCompare(b.name));
  const exact = all.some((a) => a.name.toLowerCase() === q.trim().toLowerCase());
  return (
    <Sheet open onClose={onClose} title="Add to lineup">
      <Field label="Author name" hint="Paste several names separated by commas to add a whole lineup.">
        <input className="input" value={q} onChange={(e) => setQ(e.target.value)} autoFocus />
      </Field>
      {q.trim() && !exact && (
        <button className="btn-primary mb-3 w-full" onClick={async () => { await add(await findOrCreateAuthors(q.split(',').map((s) => s.trim()).filter(Boolean))); setQ(''); }}>
          <Plus size={16} /> Add "{q.trim()}"
        </button>
      )}
      {matches.map((a) => (
        <button key={a.id} className="flex w-full items-center gap-3 py-2 text-left" onClick={() => add([a.id])}>
          <Initials name={a.name} url={a.photoUrl} size={32} /> <span className="font-semibold">{a.name}</span>
        </button>
      ))}
    </Sheet>
  );
}
