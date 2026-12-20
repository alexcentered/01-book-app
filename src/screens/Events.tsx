import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { addMonths, endOfMonth, format, startOfMonth, subMonths } from 'date-fns';
import { CalendarDays, ChevronLeft, ChevronRight, Download, FileUp, Link2, MapPin, Plus, ShoppingBag, Users } from 'lucide-react';
import { db } from '../db/db';
import type { BookEvent } from '../lib/types';
import { prettyDate, prettyRange, todayISO } from '../lib/dates';
import { draftFromLink, eventsToICS, parseICS, shareOrDownload } from '../lib/ics';
import { Empty, Field, PageHeader, Segmented, Sheet } from '../components/ui';
import { defaultSelection, eventPreorders, lineupRows } from '../lib/lineups';
import { plannerSummary } from '../lib/offerings';

type Tab = 'upcoming' | 'tbd' | 'past' | 'calendar';

export function EventCard({ e }: { e: BookEvent }) {
  const tbd = e.dateTBD || !e.start;
  return (
    <Link to={`/event/${e.id}`} className="card flex items-center gap-3 p-3">
      <div className="flex h-14 w-14 shrink-0 flex-col items-center justify-center rounded-xl bg-accent/10 text-accent">
        {tbd ? (
          <>
            <CalendarDays size={18} />
            <span className="text-[10px] font-bold">TBD</span>
          </>
        ) : (
          <>
            <span className="text-[11px] font-bold uppercase">{prettyDate(e.start).slice(0, 3)}</span>
            <span className="font-serif text-xl font-semibold leading-none">{Number(e.start!.slice(8, 10)) || ''}</span>
          </>
        )}
      </div>
      <div className="min-w-0 flex-1">
        <div className="truncate font-semibold">{e.name}</div>
        <div className="flex items-center gap-1 truncate text-sm text-muted">
          <MapPin size={12} /> {e.city ?? 'Location TBD'}
          {!tbd && ` · ${prettyRange(e.start, e.end)}`}
        </div>
        <div className="mt-1 flex gap-1.5 text-[11px]">
          {e.status !== 'none' && <span className={e.status === 'going' ? 'chip-on px-2 py-0' : 'chip px-2 py-0'}>{e.status}</span>}
          {e.authorIds.length > 0 && <span className="chip px-2 py-0"><Users size={10} /> {e.authorIds.length}</span>}
          {!e.verified && <span className="chip px-2 py-0 text-gold">unverified</span>}
          {e.priority === 'high' && <span className="chip px-2 py-0 text-accent">priority</span>}
        </div>
      </div>
    </Link>
  );
}

export default function Events() {
  const events = useLiveQuery(() => db.events.toArray(), []) ?? [];
  const authors = useLiveQuery(() => db.authors.toArray(), []) ?? [];
  const books = useLiveQuery(() => db.books.toArray(), []) ?? [];
  const preorders = useLiveQuery(() => db.preorders.toArray(), []) ?? [];
  const offerings = useLiveQuery(() => db.offerings.toArray(), []) ?? [];
  const planner = plannerSummary(offerings);
  const onList = offerings.filter((o) => o.interest === 'want' || o.interest === 'maybe' || o.preorderId || o.orderedAt).length;
  const [tab, setTab] = useState<Tab>('upcoming');
  const [month, setMonth] = useState(new Date());
  const [linkOpen, setLinkOpen] = useState(false);
  const [link, setLink] = useState('');
  const nav = useNavigate();
  const today = todayISO();

  const lineupStats = useMemo(() => {
    const ids = new Set(defaultSelection(events, today));
    const sel = events.filter((e) => ids.has(e.id));
    const rows = lineupRows(sel, { books: [], copies: [], preorders: [] });
    return { authors: rows.length, overlaps: rows.filter((r) => r.eventIds.length > 1).length, preorders: eventPreorders(sel, books, preorders).length };
  }, [events, books, preorders, today]);

  const lists = useMemo(() => {
    const dated = events.filter((e) => !e.dateTBD && e.start);
    return {
      upcoming: dated.filter((e) => (e.end ?? e.start!) >= today).sort((a, b) => a.start!.localeCompare(b.start!)),
      tbd: events.filter((e) => e.dateTBD || !e.start).sort((a, b) => (a.priority === 'high' ? -1 : 0) - (b.priority === 'high' ? -1 : 0)),
      past: dated.filter((e) => (e.end ?? e.start!) < today).sort((a, b) => b.start!.localeCompare(a.start!)),
    };
  }, [events, today]);

  const importIcs = async (file?: File) => {
    if (!file) return;
    const parsed = parseICS(await file.text());
    if (!parsed.length) return alert('No events found in that file.');
    await db.events.bulkAdd(parsed);
    alert(`Imported ${parsed.length} event${parsed.length === 1 ? '' : 's'}.`);
    if (parsed.length === 1) nav(`/event/${parsed[0].id}`);
  };

  const exportIcs = () => {
    const names = new Map(authors.map((a) => [a.id, a.name]));
    const ics = eventsToICS(events.filter((e) => e.status === 'going' || e.status === 'interested'), (id) => names.get(id) ?? '');
    shareOrDownload('book-events.ics', ics, 'text/calendar');
  };

  return (
    <div>
      <PageHeader
        title="Events"
        sub="Signings, festivals, book clubs"
        right={
          <Link to="/event/new" className="btn-primary px-3 py-2" aria-label="New event">
            <Plus size={18} />
          </Link>
        }
      />
      <div className="mb-3 flex gap-2 px-4">
        <button className="btn-ghost flex-1 px-2 text-xs" onClick={() => setLinkOpen(true)}><Link2 size={14} /> Paste link</button>
        <label className="btn-ghost flex-1 cursor-pointer px-2 text-xs">
          <FileUp size={14} /> Import .ics
          <input type="file" accept=".ics,text/calendar" className="hidden" onChange={(e) => importIcs(e.target.files?.[0])} />
        </label>
        <button className="btn-ghost flex-1 px-2 text-xs" onClick={exportIcs}><Download size={14} /> To calendar</button>
      </div>
      <Link to="/events/lineups" className="card mx-4 mb-3 flex items-center gap-3 p-3">
        <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-accent/10 text-accent"><Users size={20} /></span>
        <span className="min-w-0 flex-1">
          <span className="block font-semibold">Lineups & overlaps</span>
          <span className="block truncate text-xs text-muted">
            {lineupStats.authors} authors · {lineupStats.overlaps} at 2+ events · {lineupStats.preorders} related pre-orders
          </span>
        </span>
        <ChevronRight size={18} className="text-muted" />
      </Link>
      <Link to="/events/planner" className="card mx-4 mb-3 flex items-center gap-3 p-3">
        <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-accent/10 text-accent"><ShoppingBag size={20} /></span>
        <span className="min-w-0 flex-1">
          <span className="block font-semibold">Pre-order planner</span>
          <span className="block truncate text-xs text-muted">
            {offerings.length ? (
              <>
                {planner.open} available
                {onList > 0 && <> · {onList} on your list</>}
                {planner.closingSoon > 0 && <span className="font-semibold text-ember"> · {planner.closingSoon} closing this week</span>}
              </>
            ) : (
              'What you can order for your events: import a list'
            )}
          </span>
        </span>
        <ChevronRight size={18} className="text-muted" />
      </Link>
      <div className="px-4">
        <Segmented<Tab>
          options={[
            { id: 'upcoming', label: `Upcoming ${lists.upcoming.length}` },
            { id: 'tbd', label: `Date TBD ${lists.tbd.length}` },
            { id: 'past', label: `Past ${lists.past.length}` },
            { id: 'calendar', label: 'Calendar' },
          ]}
          value={tab}
          onChange={setTab}
        />
      </div>

      {tab !== 'calendar' ? (
        <div className="mt-3 space-y-2 px-4">
          {lists[tab].length === 0 && <Empty icon={<CalendarDays size={32} />} title="No events here">Add one with the + button, paste a link, or import a calendar file.</Empty>}
          {lists[tab].map((e) => <EventCard key={e.id} e={e} />)}
        </div>
      ) : (
        <MonthView month={month} setMonth={setMonth} events={events} />
      )}

      <Sheet open={linkOpen} onClose={() => setLinkOpen(false)} title="Add from a link" footer={
        <button className="btn-primary w-full" disabled={!link} onClick={() => { const d = draftFromLink(link); setLinkOpen(false); setLink(''); nav('/event/new', { state: { draft: d } }); }}>Continue</button>
      }>
        <Field label="Event page link" hint="Paste a link from Beventi, Eventbrite, Instagram, etc. We pre-fill the name and save the link. Add the date and lineup from the page.">
          <input className="input" value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://beventi.co/…" autoFocus />
        </Field>
      </Sheet>
    </div>
  );
}

function MonthView({ month, setMonth, events }: { month: Date; setMonth: (d: Date) => void; events: BookEvent[] }) {
  const start = startOfMonth(month);
  const end = endOfMonth(month);
  const lead = start.getDay();
  const days = end.getDate();
  const key = (d: number) => format(new Date(month.getFullYear(), month.getMonth(), d), 'yyyy-MM-dd');
  const on = (iso: string) => events.filter((e) => !e.dateTBD && e.start && e.start <= iso && (e.end ?? e.start) >= iso);
  const today = todayISO();
  const inMonth = events.filter((e) => !e.dateTBD && e.start && e.start <= key(days) && (e.end ?? e.start) >= key(1));
  return (
    <div className="mt-3 px-4">
      <div className="mb-2 flex items-center justify-between">
        <button className="rounded-full p-2 active:bg-sunk" aria-label="Previous month" onClick={() => setMonth(subMonths(month, 1))}><ChevronLeft size={20} /></button>
        <span className="font-serif text-lg font-semibold">{format(month, 'MMMM yyyy')}</span>
        <button className="rounded-full p-2 active:bg-sunk" aria-label="Next month" onClick={() => setMonth(addMonths(month, 1))}><ChevronRight size={20} /></button>
      </div>
      <div className="grid grid-cols-7 gap-1 text-center text-xs">
        {['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((d, i) => <div key={i} className="font-bold text-muted">{d}</div>)}
        {Array.from({ length: lead }).map((_, i) => <div key={`l${i}`} />)}
        {Array.from({ length: days }).map((_, i) => {
          const iso = key(i + 1);
          const has = on(iso);
          return (
            <div key={iso} className={`flex aspect-square flex-col items-center justify-center rounded-lg ${has.length ? 'bg-accent text-accent-ink' : 'bg-card'} ${iso === today ? 'ring-2 ring-ink' : ''}`}>
              <span className="font-semibold">{i + 1}</span>
            </div>
          );
        })}
      </div>
      <div className="mt-4 space-y-2">
        {inMonth.map((e) => <EventCard key={e.id} e={e} />)}
      </div>
    </div>
  );
}
