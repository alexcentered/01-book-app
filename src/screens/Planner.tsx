import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { BellRing, Check, ExternalLink, FileUp, PackageCheck, Plus, Search, ShoppingBag, Trash2, Undo2 } from 'lucide-react';
import { db, uid } from '../db/db';
import { markOrdered, saveOfferingDrafts, setBudgetCap, setInterest, unmarkOrdered } from '../db/offerings';
import { findOrCreateAuthors } from '../db/repo';
import { useAuthorsMap } from '../lib/hooks';
import { countdown, daysUntil, prettyDate, todayISO } from '../lib/dates';
import { defaultSelection, eventTags, sortEvents } from '../lib/lineups';
import {
  OFFERING_FIELDS,
  budget,
  filterOfferings,
  groupOfferings,
  guessOfferingMapping,
  isOpen,
  isOrdered,
  parseOfferingRows,
  rowsFromJSON,
  sortOfferings,
  type GroupBy,
  type InterestFilter,
  type OfferingDraft,
  type OfferingMapping,
  type SortBy,
} from '../lib/offerings';
import { offeringsToICS, shareOrDownload } from '../lib/ics';
import { parseCSV } from '../io/adapters';
import { catalogFromCSV, catalogFromJSON, isCatalogCSV, isCatalogJSON } from '../io/catalog';
import { FORMATS } from '../lib/labels';
import type { Book, BookEvent, Interest, Offering, OfferingKind } from '../lib/types';
import { Cover, Empty, Field, PageHeader, Segmented, Sheet, Toggle, confirmDelete } from '../components/ui';

const money = (n: number) => `$${n.toFixed(n % 1 ? 2 : 0)}`;
const priceText = (o: Pick<Offering, 'price' | 'priceMax'>) => (o.price == null ? '' : o.priceMax ? `${money(o.price)}–${money(o.priceMax)}` : money(o.price));
const KINDS: { id: OfferingKind; label: string }[] = [
  { id: 'book', label: 'Books' },
  { id: 'bundle', label: 'Bundles' },
  { id: 'merch', label: 'Merch' },
];
const PAGE = 60;
const INTERESTS: { id: InterestFilter; label: string }[] = [
  { id: 'want', label: 'Want' },
  { id: 'maybe', label: 'Maybe' },
  { id: 'untriaged', label: 'Untriaged' },
  { id: 'skip', label: 'Skip' },
];
type Window = 'any' | '7' | '30';

/** What she can pre-order for her events: triage, budget, deadlines and one-tap "I ordered it". */
export default function Planner() {
  const events = useLiveQuery(() => db.events.toArray(), []);
  const offerings = useLiveQuery(() => db.offerings.toArray(), []) ?? [];
  const preorders = useLiveQuery(() => db.preorders.toArray(), []) ?? [];
  const books = useLiveQuery(() => db.books.toArray(), []) ?? [];
  const copies = useLiveQuery(() => db.copies.toArray(), []) ?? [];
  const capRows = useLiveQuery(() => db.settings.where('key').startsWith('budgetCap:').toArray(), []) ?? [];
  const authors = useAuthorsMap();
  const [params, setParams] = useSearchParams();
  const [selected, setSelected] = useState<string[] | null>(null);
  const [interest, setInterestFilter] = useState<InterestFilter[]>(['want', 'maybe', 'untriaged']);
  const [openOnly, setOpenOnly] = useState(true);
  const [win, setWin] = useState<Window>('any');
  const [signedOnly, setSignedOnly] = useState(false);
  const [hideOwned, setHideOwned] = useState(false);
  const [hideOrdered, setHideOrdered] = useState(false);
  const [kinds, setKinds] = useState<OfferingKind[]>(['book', 'bundle', 'merch']);
  const [limit, setLimit] = useState(PAGE);
  const [q, setQ] = useState('');
  const [groupBy, setGroupBy] = useState<GroupBy>('event');
  const [sortBy, setSortBy] = useState<SortBy>('deadline');
  const [editing, setEditing] = useState<Offering | 'new' | null>(null);
  const [importing, setImporting] = useState(false);
  const [ordering, setOrdering] = useState<Offering | null>(null);

  useEffect(() => {
    if (!events || selected) return;
    const fromUrl = params.get('e')?.split(',').filter((id) => events.some((e) => e.id === id));
    setSelected(fromUrl?.length ? fromUrl : defaultSelection(events, todayISO()));
    const a = params.get('author');
    if (a) setQ(a);
  }, [events, params, selected]);

  const all = useMemo(() => sortEvents(events ?? []), [events]);
  const tags = useMemo(() => eventTags(all), [all]);
  const nameOf = (id: string) => authors.get(id)?.name ?? '';
  const chosenIds = useMemo(() => all.filter((e) => selected?.includes(e.id)).map((e) => e.id), [all, selected]);
  const owned = useMemo(() => new Set(copies.filter((c) => c.ownership === 'owned' && (c.format === 'paperback' || c.format === 'hardcover')).map((c) => c.bookId)), [copies]);
  const caps = useMemo(() => Object.fromEntries(capRows.map((r) => [r.key.slice('budgetCap:'.length), r.value as number])), [capRows]);
  const bookById = useMemo(() => new Map(books.map((b) => [b.id, b])), [books]);

  const atChosen = useMemo(() => offerings.filter((o) => o.eventIds.some((e) => chosenIds.includes(e))), [offerings, chosenIds]);
  const shown = useMemo(() => {
    const f = filterOfferings(
      atChosen,
      { interest, openOnly, closesWithinDays: win === 'any' ? undefined : Number(win), signedOnly, hideOwned, hideOrdered, query: q, kinds },
      { nameOf, ownedBookIds: owned },
    );
    return sortOfferings(f, sortBy, nameOf);
  }, [atChosen, interest, openOnly, win, signedOnly, hideOwned, hideOrdered, q, kinds, sortBy, authors, owned]); // eslint-disable-line react-hooks/exhaustive-deps
  // Back to the first page when she changes what's shown (not on every data refresh).
  useEffect(() => setLimit(PAGE), [selected, interest, openOnly, win, signedOnly, hideOwned, hideOrdered, q, kinds, sortBy, groupBy]);
  const groups = useMemo(
    () => groupOfferings(shown, groupBy, { nameOf, events: all, eventOrder: chosenIds }),
    [shown, groupBy, all, chosenIds, authors], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const money$ = useMemo(() => budget(atChosen, preorders, chosenIds, caps), [atChosen, preorders, chosenIds, caps]);
  // Budget rows only for events with something planned, ordered or capped.
  const active = (l: (typeof money$.lines)[number]) => l.want + l.maybe + l.ordered > 0 || l.cap != null || atChosen.some((o) => o.eventIds.includes(l.eventId));
  const openCount = atChosen.filter((o) => isOpen(o) && !isOrdered(o)).length;
  const soonCount = atChosen.filter((o) => isOpen(o) && !isOrdered(o) && o.interest !== 'skip' && (daysUntil(o.ordersClose) ?? 99) <= 7).length;

  if (!events || !selected) return null;

  const setSel = (ids: string[]) => {
    setSelected(ids);
    setParams({ e: ids.join(',') }, { replace: true });
  };
  const toggleEvent = (id: string) => setSel(selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id]);
  const toggleInterest = (id: InterestFilter) => setInterestFilter(interest.includes(id) ? interest.filter((x) => x !== id) : [...interest, id]);

  const ordered = async (o: Offering) => {
    const here = o.eventIds.filter((e) => chosenIds.includes(e));
    if (o.eventIds.length > 1 && here.length !== 1) return setOrdering(o);
    await markOrdered(o, here[0] ?? o.eventIds[0]);
  };

  const reminders = async () => {
    const ics = offeringsToICS(atChosen, nameOf, (id) => all.find((e) => e.id === id)?.name ?? '');
    if (!ics.includes('BEGIN:VEVENT')) return alert('Mark items Want or Maybe that have an order deadline, then try again.');
    await shareOrDownload('preorder-deadlines.ics', ics, 'text/calendar');
  };

  return (
    <div>
      <PageHeader
        back
        title="Pre-order planner"
        sub={`${openCount} available · ${soonCount} closing within a week`}
        right={
          <button className="btn-primary px-3 py-2" onClick={() => setEditing('new')} aria-label="Add an item">
            <Plus size={16} /> Add
          </button>
        }
      />

      {/* Events */}
      <section className="px-4" aria-label="Events to plan for">
        <div className="mb-1.5 flex items-center justify-between">
          <p className="label mb-0">Events ({chosenIds.length} of {all.length})</p>
          <div className="flex gap-3 text-xs font-semibold text-accent">
            <button onClick={() => setSel(defaultSelection(all, todayISO()))}>Upcoming</button>
            <button onClick={() => setSel(all.map((e) => e.id))}>All</button>
          </div>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {all.map((e) => {
            const on = selected.includes(e.id);
            const n = offerings.filter((o) => o.eventIds.includes(e.id) && isOpen(o)).length;
            return (
              <button key={e.id} className={on ? 'chip-on' : 'chip'} aria-pressed={on} onClick={() => toggleEvent(e.id)}>
                {on && <Check size={12} />}
                <span className="font-bold">{tags.get(e.id)}</span>
                <span className="max-w-[9rem] truncate font-normal">{e.name}</span>
                <span className="font-normal opacity-70">{n}</span>
              </button>
            );
          })}
        </div>
        <div className="mt-3 flex gap-2">
          <button className="btn-ghost flex-1 px-3" onClick={() => setImporting(true)}><FileUp size={16} /> Import file</button>
          <button className="btn-ghost flex-1 px-3" onClick={reminders}><BellRing size={16} /> Deadline reminders</button>
        </div>
      </section>

      {money$.lines.some(active) && <BudgetCard lines={money$.lines.filter(active)} total={money$.total} tags={tags} events={all} />}

      {/* Filters */}
      <section className="mt-4 space-y-2 px-4" aria-label="Filters">
        <div className="no-scrollbar flex gap-1.5 overflow-x-auto pb-1">
          {KINDS.map((k) => {
            const on = kinds.includes(k.id);
            const n = atChosen.filter((o) => (o.kind ?? 'book') === k.id).length;
            return (
              <button key={k.id} className={on ? 'chip-on' : 'chip'} aria-pressed={on} onClick={() => setKinds(on ? kinds.filter((x) => x !== k.id) : [...kinds, k.id])}>
                {k.label} {n}
              </button>
            );
          })}
        </div>
        <div className="no-scrollbar flex gap-1.5 overflow-x-auto pb-1">
          {INTERESTS.map((i) => {
            const on = interest.includes(i.id);
            const n = atChosen.filter((o) => (o.interest ?? 'untriaged') === i.id).length;
            return (
              <button key={i.id} className={on ? 'chip-on' : 'chip'} aria-pressed={on} onClick={() => toggleInterest(i.id)}>
                {i.label} {n}
              </button>
            );
          })}
        </div>
        <div className="no-scrollbar flex gap-1.5 overflow-x-auto pb-1">
          <button className={openOnly ? 'chip-on' : 'chip'} aria-pressed={openOnly} onClick={() => setOpenOnly(!openOnly)}>Open only</button>
          {(['7', '30'] as const).map((w) => (
            <button key={w} className={win === w ? 'chip-on' : 'chip'} aria-pressed={win === w} onClick={() => setWin(win === w ? 'any' : w)}>
              Closing ≤{w}d
            </button>
          ))}
          <button className={signedOnly ? 'chip-on' : 'chip'} aria-pressed={signedOnly} onClick={() => setSignedOnly(!signedOnly)}>Signed</button>
          <button className={hideOwned ? 'chip-on' : 'chip'} aria-pressed={hideOwned} onClick={() => setHideOwned(!hideOwned)}>Hide owned</button>
          <button className={hideOrdered ? 'chip-on' : 'chip'} aria-pressed={hideOrdered} onClick={() => setHideOrdered(!hideOrdered)}>Hide ordered</button>
        </div>
        <div className="relative">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
          <input className="input pl-9" placeholder="Author, title, shop" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search items" />
        </div>
        <div className="flex items-center gap-2">
          <span className="label mb-0 shrink-0">Group</span>
          <Segmented<GroupBy>
            options={[
              { id: 'event', label: 'Event' },
              { id: 'author', label: 'Author' },
              { id: 'deadline', label: 'Deadline' },
              { id: 'none', label: 'None' },
            ]}
            value={groupBy}
            onChange={setGroupBy}
          />
        </div>
        <div className="flex items-center gap-2">
          <label htmlFor="planner-sort" className="label mb-0 shrink-0">Sort</label>
          <select id="planner-sort" className="input py-1.5 text-sm" value={sortBy} onChange={(e) => setSortBy(e.target.value as SortBy)}>
            <option value="deadline">Order deadline</option>
            <option value="release">Release date</option>
            <option value="price">Price</option>
            <option value="title">Title</option>
            <option value="author">Author</option>
          </select>
        </div>
      </section>

      {/* Items */}
      <section className="mt-3 px-4 pb-6" aria-label="Available items">
        <p className="mb-1 text-xs text-muted">{shown.length} of {atChosen.length} shown</p>
        {offerings.length === 0 ? (
          <Empty icon={<ShoppingBag size={32} />} title="Nothing to plan yet">
            Import a spreadsheet or CSV of what authors and booksellers are offering (title, author, price, deadline, link), or add items one by one.
          </Empty>
        ) : shown.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted">Nothing matches these filters.</p>
        ) : (
          paginate(groups, limit).map((g) => (
            <div key={g.key} className="mt-3">
              {groupBy !== 'none' && (
                <h2 className="section-title mb-1 flex items-baseline gap-2">
                  {groupBy === 'event' && tags.get(g.key) && <span className="chip px-2 py-0 text-[11px] font-bold">{tags.get(g.key)}</span>}
                  <span className="min-w-0 flex-1 truncate">{g.label}</span>
                  <span className="text-sm font-normal text-muted">{g.total}</span>
                </h2>
              )}
              {g.items.map((o) => (
                <OfferingRow
                  key={`${g.key}-${o.id}`}
                  o={o}
                  book={o.bookId ? bookById.get(o.bookId) : undefined}
                  nameOf={nameOf}
                  tags={tags}
                  owned={!!o.bookId && owned.has(o.bookId)}
                  onEdit={() => setEditing(o)}
                  onOrdered={() => ordered(o)}
                  hideAuthor={groupBy === 'author'}
                />
              ))}
            </div>
          ))
        )}
        {shownRows(groups) > limit && (
          <button className="btn-ghost mt-4 w-full" onClick={() => setLimit(limit + PAGE * 2)}>
            Show more ({shownRows(groups) - limit} left)
          </button>
        )}
      </section>

      <OfferingSheet open={!!editing} offering={editing === 'new' ? undefined : editing ?? undefined} defaultEventIds={chosenIds} events={all} onClose={() => setEditing(null)} />
      <ImportOfferingsSheet open={importing} events={all} defaultEventIds={chosenIds.length === 1 ? chosenIds : []} onClose={() => setImporting(false)} />
      <Sheet open={!!ordering} onClose={() => setOrdering(null)} title="Pick it up at…">
        {ordering?.eventIds.map((id) => (
          <button
            key={id}
            className="mb-2 flex w-full items-center gap-2 rounded-xl bg-card px-3 py-3 text-left"
            onClick={async () => { await markOrdered(ordering, id); setOrdering(null); }}
          >
            <span className="chip px-2 py-0 font-bold">{tags.get(id)}</span>
            <span className="flex-1">{all.find((e) => e.id === id)?.name}</span>
          </button>
        ))}
      </Sheet>
    </div>
  );
}

function BudgetCard({ lines, total, tags, events }: { lines: ReturnType<typeof budget>['lines']; total: ReturnType<typeof budget>['total']; tags: Map<string, string>; events: BookEvent[] }) {
  const [editingCap, setEditingCap] = useState<string | null>(null);
  const [capText, setCapText] = useState('');
  const save = async (id: string) => {
    const v = capText.trim() === '' ? undefined : Number(capText.replace(/[$,]/g, ''));
    await setBudgetCap(id, v != null && Number.isFinite(v) ? v : undefined);
    setEditingCap(null);
  };
  return (
    <section className="card mx-4 mt-4 p-4" aria-label="Budget">
      <div className="mb-2 flex items-baseline justify-between">
        <h2 className="section-title">Budget</h2>
        <span className="text-xs text-muted">
          {money(total.ordered)} ordered · {money(total.want)} want · {money(total.maybe)} maybe
        </span>
      </div>
      {lines.map((l) => {
        const spent = l.ordered + l.want;
        const pct = l.cap ? Math.min(100, (spent / l.cap) * 100) : 0;
        const orderedPct = l.cap ? Math.min(100, (l.ordered / l.cap) * 100) : 0;
        const over = l.remaining != null && l.remaining < 0;
        return (
          <div key={l.eventId} className="border-b border-line py-2 last:border-0" data-testid={`budget-${tags.get(l.eventId)}`}>
            <div className="flex items-center gap-2 text-sm">
              <span className="chip px-2 py-0 text-[11px] font-bold">{tags.get(l.eventId)}</span>
              <span className="min-w-0 flex-1 truncate text-muted">{events.find((e) => e.id === l.eventId)?.name}</span>
              {editingCap === l.eventId ? (
                <span className="flex items-center gap-1">
                  <input
                    autoFocus
                    className="input w-20 px-2 py-1 text-sm"
                    inputMode="decimal"
                    aria-label="Budget cap"
                    value={capText}
                    onChange={(e) => setCapText(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && save(l.eventId)}
                  />
                  <button className="text-xs font-semibold text-accent" onClick={() => save(l.eventId)}>Save</button>
                </span>
              ) : (
                <button className="text-xs font-semibold text-accent" onClick={() => { setEditingCap(l.eventId); setCapText(l.cap != null ? String(l.cap) : ''); }}>
                  {l.cap != null ? `Cap ${money(l.cap)}` : 'Set cap'}
                </button>
              )}
            </div>
            <div className="mt-1 text-xs">
              <span className="font-semibold">{money(l.ordered)}</span> <span className="text-muted">ordered</span>
              <span className="text-muted"> · </span>
              <span className="font-semibold">{money(l.want)}</span> <span className="text-muted">want</span>
              <span className="text-muted"> · </span>
              <span className="font-semibold">{money(l.maybe)}</span> <span className="text-muted">maybe</span>
              {l.remaining != null && (
                <span className={`float-right font-semibold ${over ? 'text-ember' : 'text-sage'}`}>
                  {over ? `${money(-l.remaining)} over` : `${money(l.remaining)} left`}
                </span>
              )}
            </div>
            {l.cap != null && l.cap > 0 && (
              <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-sunk" aria-hidden="true">
                <div className="relative h-full" style={{ width: `${pct}%` }}>
                  <div className={`absolute inset-0 rounded-full ${over ? 'bg-ember/50' : 'bg-accent/40'}`} />
                  <div className={`absolute inset-y-0 left-0 rounded-full ${over ? 'bg-ember' : 'bg-accent'}`} style={{ width: `${pct ? (orderedPct / pct) * 100 : 0}%` }} />
                </div>
              </div>
            )}
          </div>
        );
      })}
    </section>
  );
}

/** One item a seller offers: triage chips, "I ordered it", order link. Reused on event and author pages. */
export function OfferingRow({
  o,
  book,
  nameOf,
  tags,
  owned,
  onEdit,
  onOrdered,
  hideAuthor,
}: {
  o: Offering;
  book?: Book;
  nameOf: (id: string) => string;
  tags: Map<string, string>;
  owned?: boolean;
  onEdit?: () => void;
  onOrdered?: () => void;
  hideAuthor?: boolean;
}) {
  const days = daysUntil(o.ordersClose);
  const closed = o.status !== 'available' || (days != null && days < 0);
  const soon = !closed && days != null && days <= 7;
  const by = o.authorIds.map(nameOf).filter(Boolean).join(', ');
  const pick = (i: Interest) => setInterest(o.id, o.interest === i ? undefined : i);
  return (
    <article aria-label={o.title} className={`border-b border-line py-2.5 last:border-0 ${o.interest === 'skip' ? 'opacity-55' : ''}`}>
      <div className="flex gap-3">
        {book && (
          <Link to={`/book/${book.id}`} aria-label={`Open ${book.title}`}>
            <Cover book={book} size="xs" />
          </Link>
        )}
        <button className="min-w-0 flex-1 text-left" onClick={onEdit} aria-label={`Edit ${o.title}`}>
          <div className="flex items-baseline gap-2">
            <span className="min-w-0 flex-1 truncate font-semibold">{o.title}</span>
            {o.price != null && <span className="shrink-0 font-semibold">{priceText(o)}</span>}
          </div>
          <div className="truncate text-xs text-muted">
            {[!hideAuthor && by, o.kind === 'bundle' ? 'Bundle' : o.kind === 'merch' ? 'Merch' : FORMATS.find((f) => f.id === o.format)?.label, o.edition, o.signed && !/\bsigned\b/i.test(o.edition ?? '') && 'Signed', o.personalized && !/personali[sz]ed/i.test(o.edition ?? '') && 'Personalized', o.seller].filter(Boolean).join(' · ')}
          </div>
          <div className="mt-0.5 flex flex-wrap items-center gap-1 text-xs">
            {o.eventIds.map((id) => (
              <span key={id} className={`chip px-1.5 py-0 text-[10px] font-bold ${o.eventIds.length > 1 ? 'text-accent' : ''}`}>{tags.get(id)}</span>
            ))}
            {o.status === 'sold-out' ? (
              <span className="font-semibold text-muted">Sold out</span>
            ) : o.status === 'closed' ? (
              <span className="font-semibold text-muted">Orders closed</span>
            ) : o.ordersClose ? (
              <span className={soon ? 'font-semibold text-ember' : closed ? 'text-muted' : 'text-ink'}>
                {closed ? `Closed ${prettyDate(o.ordersClose, false)}` : `Order by ${prettyDate(o.ordersClose, false)} · ${countdown(o.ordersClose)}`}
              </span>
            ) : (
              <span className="text-muted">No deadline listed</span>
            )}
            {o.releaseDate && <span className="text-muted">· out {prettyDate(o.releaseDate, false)}</span>}
            {owned && <span className="font-semibold text-sage">· you own it</span>}
          </div>
        </button>
      </div>
      <div className="mt-1.5 flex items-center gap-1.5">
        {(['want', 'maybe', 'skip'] as const).map((i) => (
          <button key={i} className={`${o.interest === i ? 'chip-on' : 'chip'} px-2.5`} aria-pressed={o.interest === i} onClick={() => pick(i)} aria-label={`${i[0].toUpperCase()}${i.slice(1)}: ${o.title}`}>
            {i[0].toUpperCase() + i.slice(1)}
          </button>
        ))}
        <span className="flex-1" />
        {o.orderUrl && (
          <a href={o.orderUrl} target="_blank" rel="noreferrer" className="chip px-2.5" aria-label={`Order page for ${o.title}`}>
            <ExternalLink size={12} /> Order
          </a>
        )}
        {o.preorderId ? (
          <Link to={`/book/${o.bookId}`} className="chip border-sage px-2.5 text-sage">
            <PackageCheck size={12} /> Ordered
          </Link>
        ) : o.orderedAt ? (
          <button className="chip border-sage px-2.5 text-sage" onClick={onEdit} aria-label={`Ordered: ${o.title}`}>
            <PackageCheck size={12} /> Ordered
          </button>
        ) : (
          onOrdered && !closed && (
            <button className="chip px-2.5" onClick={onOrdered} aria-label={`I ordered ${o.title}`}>
              <Check size={12} /> I ordered it
            </button>
          )
        )}
      </div>
    </article>
  );
}

const num = (v: string) => (v.trim() === '' ? undefined : Number(v.replace(/[$,]/g, '')));

/** Add or edit one item by hand. */
export function OfferingSheet({ open, offering, defaultEventIds, events, onClose }: { open: boolean; offering?: Offering; defaultEventIds: string[]; events: BookEvent[]; onClose: () => void }) {
  const authorsMap = useAuthorsMap();
  const [o, setO] = useState<Offering | null>(null);
  const [authorText, setAuthorText] = useState('');
  useEffect(() => {
    if (!open) return;
    const base: Offering = offering
      ? { ...offering }
      : { id: uid(), title: '', authorIds: [], eventIds: defaultEventIds.slice(0, 1), currency: 'USD', status: 'available', source: 'manual', createdAt: Date.now() };
    setO(base);
    setAuthorText(base.authorIds.map((id) => authorsMap.get(id)?.name ?? '').filter(Boolean).join(', '));
  }, [open, offering]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!o) return null;
  const set = (x: Partial<Offering>) => setO({ ...o, ...x });
  const save = async () => {
    if (!o.title.trim()) return alert('Add a title first.');
    const authorIds = await findOrCreateAuthors(authorText.split(/,|;|&/).map((x) => x.trim()).filter(Boolean));
    await db.offerings.put({ ...o, title: o.title.trim(), authorIds });
    onClose();
  };
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={offering ? 'Edit item' : 'Add an item'}
      footer={
        <div className="flex gap-2">
          {offering && (
            <button className="btn-danger" aria-label="Delete item" onClick={async () => { if (confirmDelete('this item')) { await db.offerings.delete(o.id); onClose(); } }}>
              <Trash2 size={16} />
            </button>
          )}
          <button className="btn-primary flex-1" onClick={save}>Save</button>
        </div>
      }
    >
      <Field label="Title"><input className="input" value={o.title} onChange={(e) => set({ title: e.target.value })} /></Field>
      <Field label="Author(s)" hint="Separate several with commas"><input className="input" value={authorText} onChange={(e) => setAuthorText(e.target.value)} list="planner-authors" /></Field>
      <datalist id="planner-authors">{[...authorsMap.values()].slice(0, 400).map((a) => <option key={a.id} value={a.name} />)}</datalist>
      <Field label="Available at">
        <div className="flex flex-wrap gap-1.5">
          {events.map((e) => {
            const on = o.eventIds.includes(e.id);
            return (
              <button key={e.id} type="button" className={on ? 'chip-on' : 'chip'} aria-pressed={on} onClick={() => set({ eventIds: on ? o.eventIds.filter((x) => x !== e.id) : [...o.eventIds, e.id] })}>
                {e.name}
              </button>
            );
          })}
        </div>
      </Field>
      <div className="grid grid-cols-2 gap-2">
        <Field label="Price"><input className="input" inputMode="decimal" value={o.price ?? ''} onChange={(e) => set({ price: num(e.target.value) })} /></Field>
        <Field label="Format">
          <select className="input" value={o.format ?? ''} onChange={(e) => set({ format: (e.target.value || undefined) as Offering['format'] })}>
            <option value="">—</option>
            {FORMATS.map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}
          </select>
        </Field>
        <Field label="Orders close"><input type="date" className="input" value={o.ordersClose ?? ''} onChange={(e) => set({ ordersClose: e.target.value || undefined })} /></Field>
        <Field label="Release date"><input type="date" className="input" value={o.releaseDate ?? ''} onChange={(e) => set({ releaseDate: e.target.value || undefined })} /></Field>
      </div>
      <Field label="Edition"><input className="input" value={o.edition ?? ''} onChange={(e) => set({ edition: e.target.value || undefined })} placeholder="Sprayed edges, special cover, bundle…" /></Field>
      <Field label="Sold by"><input className="input" value={o.seller ?? ''} onChange={(e) => set({ seller: e.target.value || undefined })} placeholder="Author shop, event bookseller…" /></Field>
      <Field label="Order link"><input className="input" value={o.orderUrl ?? ''} onChange={(e) => set({ orderUrl: e.target.value || undefined })} placeholder="https://…" /></Field>
      <Toggle label="Signed" checked={!!o.signed} onChange={(signed) => set({ signed })} />
      <Toggle label="Personalized" checked={!!o.personalized} onChange={(personalized) => set({ personalized })} />
      <p className="label">Availability</p>
      <Segmented
        options={[
          { id: 'available', label: 'Available' },
          { id: 'sold-out', label: 'Sold out' },
          { id: 'closed', label: 'Closed' },
        ]}
        value={o.status}
        onChange={(status) => set({ status })}
      />
      <div className="mt-3">
        <Field label="Notes"><textarea className="input" value={o.notes ?? ''} onChange={(e) => set({ notes: e.target.value || undefined })} /></Field>
      </div>
      {(offering?.preorderId || offering?.orderedAt) && (
        <button className="btn-ghost w-full" onClick={async () => { await unmarkOrdered(offering); onClose(); }}>
          <Undo2 size={16} /> Not ordered after all
        </button>
      )}
    </Sheet>
  );
}

interface Pending {
  name: string;
  headers: string[];
  rows: Record<string, string>[];
  mapping: OfferingMapping;
  catalog?: OfferingDraft[]; // an event order-form catalog: no column matching needed
}

/** CSV / TSV / JSON (or pasted spreadsheet rows) to items, with a column check and preview. */
function ImportOfferingsSheet({ open, events, defaultEventIds, onClose }: { open: boolean; events: BookEvent[]; defaultEventIds: string[]; onClose: () => void }) {
  const [eventIds, setEventIds] = useState<string[]>(defaultEventIds);
  const [pending, setPending] = useState<Pending | null>(null);
  const [paste, setPaste] = useState('');
  const [result, setResult] = useState<string | null>(null);
  useEffect(() => {
    if (open) { setEventIds(defaultEventIds); setPending(null); setPaste(''); setResult(null); }
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const load = (name: string, text: string) => {
    const t = text.trim();
    let headers: string[];
    let rows: Record<string, string>[];
    if (t.startsWith('[') || t.startsWith('{')) {
      try {
        const parsed = JSON.parse(t);
        if (isCatalogJSON(parsed)) return setPending({ name, headers: [], rows: [], mapping: {}, catalog: catalogFromJSON(parsed, events) });
        ({ headers, rows } = rowsFromJSON(parsed));
      } catch {
        return alert('That JSON could not be read.');
      }
    } else {
      ({ headers, rows } = parseCSV(t));
    }
    if (!rows.length) return alert('No rows found.');
    if (isCatalogCSV(headers)) return setPending({ name, headers, rows, mapping: {}, catalog: catalogFromCSV(rows, events) });
    setPending({ name, headers, rows, mapping: guessOfferingMapping(headers) });
  };

  const drafts: OfferingDraft[] = pending?.catalog ?? (pending ? parseOfferingRows(pending.rows, pending.mapping, { events, defaultEventIds: eventIds }) : []);
  const unplaced = drafts.filter((d) => !d.eventIds.length).length;

  const commit = async () => {
    const { added, updated } = await saveOfferingDrafts(drafts.filter((d) => d.eventIds.length), pending?.catalog ? 'catalog' : 'import');
    setResult(`Imported: ${added} new, ${updated} updated`);
    setPending(null);
  };

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Import items"
      footer={
        pending ? (
          <div className="flex gap-2">
            <button className="btn-ghost" onClick={() => setPending(null)}>Back</button>
            <button className="btn-primary flex-1" disabled={!drafts.length || !(pending.catalog || pending.mapping.title) || unplaced === drafts.length} onClick={commit}>
              Import {drafts.length - unplaced} items
            </button>
          </div>
        ) : result ? (
          <button className="btn-primary w-full" onClick={onClose}>Done</button>
        ) : undefined
      }
    >
      {result && <p className="mb-3 rounded-xl bg-sage/15 px-3 py-2 text-sm font-semibold text-sage">{result}</p>}
      <Field label="For events" hint="Used when a row has no event column (or it matches none of your events)">
        <div className="flex flex-wrap gap-1.5">
          {events.map((e) => {
            const on = eventIds.includes(e.id);
            return (
              <button key={e.id} type="button" className={on ? 'chip-on' : 'chip'} aria-pressed={on} onClick={() => setEventIds(on ? eventIds.filter((x) => x !== e.id) : [...eventIds, e.id])}>
                {e.name}
              </button>
            );
          })}
        </div>
      </Field>
      {!pending ? (
        <>
          <label className="btn-primary w-full cursor-pointer">
            <FileUp size={16} /> Choose a file
            <input
              type="file"
              accept=".csv,.tsv,.txt,.json,text/csv,text/tab-separated-values,application/json"
              className="hidden"
              aria-label="Choose a file of items"
              onChange={async (e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) load(f.name, await f.text()); }}
            />
          </label>
          <p className="my-3 text-center text-xs text-muted">or paste rows copied from a spreadsheet (with a header row)</p>
          <textarea className="input h-28 font-mono text-xs" value={paste} onChange={(e) => setPaste(e.target.value)} aria-label="Pasted rows" placeholder={'Title\tAuthor\tPrice\tDeadline\tLink'} />
          <button className="btn-ghost mt-2 w-full" disabled={!paste.trim()} onClick={() => load('pasted rows', paste)}>Read pasted rows</button>
          <p className="mt-3 text-xs text-muted">
            Columns it understands: {OFFERING_FIELDS.map((f) => f.label).join(', ')}. Only Title is required. Dates like 5/1/2027 and prices like $25.00 are fine.
          </p>
        </>
      ) : (
        <>
          {pending.catalog ? (
            <CatalogSummary name={pending.name} drafts={pending.catalog} events={events} />
          ) : (
          <>
          <p className="mb-2 text-sm font-semibold">Match the columns · {pending.name}</p>
          {OFFERING_FIELDS.map((f) => (
            <div key={f.id} className="mb-1.5 flex items-center gap-2">
              <label htmlFor={`map-${f.id}`} className="w-28 shrink-0 text-sm">{f.label}</label>
              <select
                id={`map-${f.id}`}
                className="input py-1.5 text-sm"
                value={pending.mapping[f.id] ?? ''}
                onChange={(e) => setPending({ ...pending, mapping: { ...pending.mapping, [f.id]: e.target.value || undefined } })}
              >
                <option value="">—</option>
                {pending.headers.map((h) => <option key={h} value={h}>{h}</option>)}
              </select>
            </div>
          ))}
          </>
          )}
          <p className="mt-3 text-sm">
            <span className="font-semibold">{drafts.length} items</span>
            {unplaced > 0 && <span className="text-ember"> · {unplaced} with no event (pick one above)</span>}
          </p>
          <ul className="mt-1 space-y-1 text-xs text-muted">
            {drafts.slice(0, 4).map((d, i) => (
              <li key={i} className="truncate">
                <span className="font-semibold text-ink">{d.title}</span>
                {d.authorNames.length ? ` · ${d.authorNames.join(', ')}` : ''}
                {d.price != null ? ` · ${money(d.price)}` : ''}
                {d.ordersClose ? ` · by ${prettyDate(d.ordersClose, false)}` : ''}
              </li>
            ))}
          </ul>
        </>
      )}
    </Sheet>
  );
}

/** Compact list for event and author pages: what's still open there, want/maybe first. */
export function AvailableHere({ items, link, nameOf, tags }: { items: Offering[]; link: string; nameOf: (id: string) => string; tags: Map<string, string> }) {
  const rank = (o: Offering) => (o.interest === 'want' ? 0 : o.interest === 'maybe' ? 1 : o.interest ? 3 : 2);
  const open = items
    .filter((o) => isOpen(o) && o.interest !== 'skip')
    .sort((a, b) => rank(a) - rank(b) || (a.ordersClose ?? '9999').localeCompare(b.ordersClose ?? '9999'));
  return (
    <>
      {open.length === 0 ? (
        <p className="text-sm text-muted">Nothing open right now.</p>
      ) : (
        open.slice(0, 5).map((o) => (
          <Link key={o.id} to={link} className="flex items-center gap-2 border-b border-line py-1.5 text-sm last:border-0">
            <span className="min-w-0 flex-1">
              <span className="block truncate font-semibold">{o.title}</span>
              <span className="block truncate text-xs text-muted">
                {[o.authorIds.map(nameOf).filter(Boolean).join(', '), o.edition, o.eventIds.map((id) => tags.get(id)).join(' + ')].filter(Boolean).join(' · ')}
              </span>
            </span>
            {o.interest && <span className="chip px-2 py-0 text-[10px]">{o.interest}</span>}
            {o.price != null && <span className="font-semibold">{priceText(o)}</span>}
            {o.ordersClose && <span className={`text-xs ${(daysUntil(o.ordersClose) ?? 99) <= 7 ? 'font-semibold text-ember' : 'text-muted'}`}>{countdown(o.ordersClose)}</span>}
          </Link>
        ))
      )}
      {open.length > 5 && <Link to={link} className="mt-1 block text-sm font-semibold text-accent">All {open.length} in the planner</Link>}
    </>
  );
}

/** Total rows across groups (an item at two events counts in each). */
const shownRows = (groups: { items: Offering[] }[]) => groups.reduce((n, g) => n + g.items.length, 0);

/** Renders at most `limit` rows across groups, so thousands of items stay fast on a phone. */
function paginate<G extends { items: Offering[] }>(groups: G[], limit: number): (G & { total: number })[] {
  const out: (G & { total: number })[] = [];
  let left = limit;
  for (const g of groups) {
    if (left <= 0) break;
    out.push({ ...g, total: g.items.length, items: g.items.slice(0, left) });
    left -= g.items.length;
  }
  return out;
}

function CatalogSummary({ name, drafts, events }: { name: string; drafts: OfferingDraft[]; events: BookEvent[] }) {
  const sellers = new Set(drafts.map((d) => d.seller)).size;
  const byEvent = events.map((e) => ({ e, n: drafts.filter((d) => d.eventIds.includes(e.id)).length })).filter((x) => x.n);
  const unmatched = [...new Set(drafts.filter((d) => !d.eventIds.length).map((d) => d.eventText))];
  const count = (k: string) => drafts.filter((d) => (d.kind ?? 'book') === k).length;
  return (
    <div className="text-sm">
      <p className="font-semibold">Event order-form catalog · {name}</p>
      <p className="mt-1 text-muted">
        {drafts.length} items from {sellers} sellers: {count('book')} books, {count('bundle')} bundles, {count('merch')} merch.
      </p>
      <ul className="mt-2 space-y-1">
        {byEvent.map(({ e, n }) => (
          <li key={e.id} className="flex justify-between"><span className="truncate">{e.name}</span><span className="font-semibold">{n}</span></li>
        ))}
      </ul>
      {unmatched.length > 0 && <p className="mt-2 text-ember">Not in your events (skipped): {unmatched.join(', ')}. Add the event first to include them.</p>}
      <p className="mt-2 text-xs text-muted">Items you already marked Want, Maybe or Skip, or ordered, keep those marks.</p>
    </div>
  );
}
