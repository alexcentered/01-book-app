import { Link } from 'react-router-dom';
import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { BookOpen, CalendarDays, Flame, Package, Play, ShoppingBag, Target } from 'lucide-react';
import { isOpen } from '../lib/offerings';
import { db } from '../db/db';
import type { Book } from '../lib/types';
import { useActiveSession, useAuthorsMap, useSetting } from '../lib/hooks';
import { bookProgress, readingStreak } from '../lib/progress';
import { countdown, daysUntil, prettyDate, prettyRange, todayISO } from '../lib/dates';
import { BookRow, BookTile, HScroll } from '../components/BookBits';
import { Empty, ModeBars, PageHeader, ProgressBar, Section } from '../components/ui';
import { StartSessionSheet } from '../components/SessionSheets';

export default function Home() {
  const authors = useAuthorsMap();
  const books = useLiveQuery(() => db.books.toArray(), []) ?? [];
  const sessions = useLiveQuery(() => db.sessions.toArray(), []) ?? [];
  const preorders = useLiveQuery(() => db.preorders.toArray(), []) ?? [];
  const events = useLiveQuery(() => db.events.toArray(), []) ?? [];
  const offerings = useLiveQuery(() => db.offerings.toArray(), []) ?? [];
  const finishedThisYear = useLiveQuery(
    () => db.readThroughs.where('finishedAt').startsWith(String(new Date().getFullYear())).filter((r) => r.outcome === 'finished').count(),
    [],
  ) ?? 0;
  const [goal] = useSetting('yearlyGoal', 50);
  const [name] = useSetting('readerName', '');
  const [active] = useActiveSession();
  const [starting, setStarting] = useState<Book | null>(null);

  const byId = new Map(books.map((b) => [b.id, b]));
  const closingSoon = offerings
    .filter((o) => (o.interest === 'want' || o.interest === 'maybe') && !o.preorderId && !o.orderedAt && isOpen(o) && (daysUntil(o.ordersClose) ?? 99) <= 7)
    .sort((a, b) => (a.ordersClose ?? '').localeCompare(b.ordersClose ?? ''));
  const reading = books.filter((b) => b.shelf === 'reading').sort((a, b) => b.updatedAt - a.updatedAt);
  const upNext = books.filter((b) => b.shelf === 'up-next').sort((a, b) => (a.upNextOrder ?? 0) - (b.upNextOrder ?? 0));
  const today = todayISO();
  const upcomingPre = preorders
    .filter((p) => p.status !== 'delivered' && p.status !== 'cancelled')
    .sort((a, b) => (a.releaseDate ?? '9999').localeCompare(b.releaseDate ?? '9999'))
    .slice(0, 6);
  const upcomingEvents = events
    .filter((e) => e.status !== 'skipped' && (e.dateTBD || (e.end ?? e.start ?? '') >= today))
    .sort((a, b) => (a.start ?? '9999').localeCompare(b.start ?? '9999'))
    .slice(0, 4);
  const streak = readingStreak(sessions);
  const hour = new Date().getHours();
  const greet = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';

  return (
    <div>
      <PageHeader title={`${greet}${name ? `, ${name}` : ''}`} sub="What are we reading today?" />

      <div className="mb-6 grid grid-cols-2 gap-3 px-4">
        <Link to="/me" className="card p-3">
          <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-muted">
            <Target size={14} /> {new Date().getFullYear()} goal
          </div>
          <div className="mt-1 font-serif text-2xl font-semibold">
            {finishedThisYear}
            <span className="text-base text-muted"> / {goal}</span>
          </div>
          <ProgressBar value={(finishedThisYear / Math.max(1, goal)) * 100} />
        </Link>
        <Link to="/me" className="card p-3">
          <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-muted">
            <Flame size={14} /> Streak
          </div>
          <div className="mt-1 font-serif text-2xl font-semibold">
            {streak}
            <span className="text-base text-muted"> day{streak === 1 ? '' : 's'}</span>
          </div>
          <div className="text-xs text-muted">{streak ? 'Keep it going' : 'Log a session to start one'}</div>
        </Link>
      </div>

      <Section title="Currently reading" action={<Link className="text-sm font-semibold text-accent" to="/library?shelf=reading">See all</Link>}>
        {reading.length === 0 ? (
          <Empty icon={<BookOpen size={32} />} title="Nothing on the go">
            <Link to="/add" className="font-semibold text-accent">Add a book</Link> or move one from your TBR.
          </Empty>
        ) : (
          <div className="space-y-3 px-4">
            {reading.map((b) => {
              const p = bookProgress(b, sessions.filter((s) => s.bookId === b.id));
              return (
                <div key={b.id} className="card overflow-hidden">
                  <BookRow
                    book={b}
                    authors={authors}
                    sub={
                      <div className="space-y-1.5">
                        <div className="flex items-center gap-2 text-xs text-muted">
                          <ProgressBar value={p.overall} /> <span className="tabular-nums">{Math.round(p.overall)}%</span>
                        </div>
                        <ModeBars byMode={p.byMode} compact />
                      </div>
                    }
                  />
                  {active?.bookId !== b.id && (
                    <button onClick={() => setStarting(b)} className="flex w-full items-center justify-center gap-1.5 border-t border-line py-2 text-sm font-semibold text-accent">
                      <Play size={14} fill="currentColor" /> Start session
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </Section>

      {upNext.length > 0 && (
        <Section title="Up next">
          <HScroll>
            {upNext.map((b) => (
              <BookTile key={b.id} book={b} authors={authors} />
            ))}
          </HScroll>
        </Section>
      )}

      {closingSoon.length > 0 && (
        <Section title="Order deadlines" action={<Link className="text-sm font-semibold text-accent" to="/events/planner?view=mine">My list</Link>}>
          <HScroll>
            {closingSoon.map((o) => (
              <Link key={o.id} to="/events/planner?view=mine" className="card w-44 shrink-0 p-3">
                <ShoppingBag size={16} className="text-ember" />
                <div className="mt-1 line-clamp-2 text-sm font-semibold">{o.title}</div>
                <div className="truncate text-xs text-muted">{o.authorIds.map((a) => authors.get(a)?.name).filter(Boolean).join(', ')}</div>
                <div className="mt-1 text-xs font-semibold text-ember">Order {countdown(o.ordersClose) === 'today' ? 'today' : `by ${prettyDate(o.ordersClose, false)} · ${countdown(o.ordersClose)}`}</div>
              </Link>
            ))}
          </HScroll>
        </Section>
      )}

      <Section title="Pre-orders" action={<Link className="text-sm font-semibold text-accent" to="/preorders">All</Link>}>
        {upcomingPre.length === 0 ? (
          <p className="px-4 text-sm text-muted">No open pre-orders. Add one from any book page.</p>
        ) : (
          <HScroll>
            {upcomingPre.map((p) => {
              const b = byId.get(p.bookId);
              if (!b) return null;
              return (
                <div key={p.id} className="w-24 shrink-0">
                  <BookTile book={b} authors={authors} badge={<span className="chip-on px-2 py-0.5 text-[10px]"><Package size={10} /> {p.status}</span>} />
                  <div className="text-[11px] font-semibold text-accent">{p.releaseDate ? countdown(p.releaseDate) : 'date TBD'}</div>
                </div>
              );
            })}
          </HScroll>
        )}
      </Section>

      <Section title="Coming up" action={<Link className="text-sm font-semibold text-accent" to="/events">Events</Link>}>
        <div className="space-y-2 px-4">
          {upcomingEvents.map((e) => (
            <Link key={e.id} to={`/event/${e.id}`} className="card flex items-center gap-3 p-3">
              <div className="flex h-12 w-12 shrink-0 flex-col items-center justify-center rounded-xl bg-accent/10 text-accent">
                {e.start && !e.dateTBD ? (
                  <>
                    <span className="text-[10px] font-bold uppercase">{prettyDate(e.start).slice(0, 3)}</span>
                    <span className="font-serif text-lg font-semibold leading-none">{Number(e.start.slice(8, 10))}</span>
                  </>
                ) : (
                  <CalendarDays size={20} />
                )}
              </div>
              <div className="min-w-0 flex-1">
                <div className="truncate font-semibold">{e.name}</div>
                <div className="truncate text-sm text-muted">
                  {[e.city, e.dateTBD ? 'Date TBD' : prettyRange(e.start, e.end)].filter(Boolean).join(' · ')}
                </div>
              </div>
              <span className="chip capitalize">{e.status === 'none' ? 'set' : e.status}</span>
            </Link>
          ))}
        </div>
      </Section>

      {starting && <StartSessionSheet book={starting} open onClose={() => setStarting(null)} />}
    </div>
  );
}
