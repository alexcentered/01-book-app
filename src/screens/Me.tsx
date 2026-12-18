import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { ArrowLeftRight, ChevronLeft, ChevronRight, Network, Package, Quote, Settings as Cog, Share2, Users } from 'lucide-react';
import { db } from '../db/db';
import { useSetting } from '../lib/hooks';
import { yearStats } from '../lib/stats';
import { fmtMinutes } from '../lib/dates';
import { MODES, formatLabel, sourceLabel } from '../lib/labels';
import { readingStreak } from '../lib/progress';
import { Cover, PageHeader, ProgressBar, Stars } from '../components/ui';
import { MeterList, ModeSplit, MonthBars } from '../components/Charts';

export default function Me() {
  const [year, setYear] = useState(new Date().getFullYear());
  const [goal, setGoal] = useSetting('yearlyGoal', 50);
  const [lastBackup] = useSetting<string | null>('lastBackupAt', null);
  const books = useLiveQuery(() => db.books.toArray(), []);
  const authors = useLiveQuery(() => db.authors.toArray(), []);
  const rts = useLiveQuery(() => db.readThroughs.toArray(), []);
  const sessions = useLiveQuery(() => db.sessions.toArray(), []);
  const copies = useLiveQuery(() => db.copies.toArray(), []);
  const s = useMemo(
    () => (books && authors && rts && sessions && copies ? yearStats(year, { books, authors, rts, sessions, copies }) : null),
    [year, books, authors, rts, sessions, copies],
  );
  const streak = readingStreak(sessions ?? []);
  const backupStale = !lastBackup || Date.now() - new Date(lastBackup).getTime() > 30 * 86400000;
  if (!s) return null;
  const topMode = MODES.filter((m) => s.minutesByMode[m.id] > 0).sort((a, b) => s.minutesByMode[b.id] - s.minutesByMode[a.id])[0];

  const share = async () => {
    const text = [
      `My ${year} in books`,
      `${s.finished} books finished · ${s.pagesFinished.toLocaleString()} pages`,
      s.totalMinutes ? `${fmtMinutes(s.totalMinutes)} logged${topMode ? `, mostly ${topMode.label.toLowerCase()}` : ''}` : '',
      s.favorite ? `Favorite: ${s.favorite.book.title} (${s.favorite.rating}★)` : '',
      s.topAuthors[0] ? `Most-read author: ${s.topAuthors[0][0]}` : '',
      s.topTropes[0] ? `Top trope: ${s.topTropes[0][0]}` : '',
    ].filter(Boolean).join('\n');
    if (navigator.share) await navigator.share({ text }).catch(() => {});
    else await navigator.clipboard?.writeText(text);
  };

  return (
    <div>
      <PageHeader
        title="Me"
        right={<Link to="/settings" className="rounded-full p-2 text-muted active:bg-sunk" aria-label="Settings"><Cog size={22} /></Link>}
      />

      {backupStale && (
        <Link to="/io" className="mx-4 mb-4 block rounded-xl bg-gold/15 p-3 text-sm">
          <b>Back up your library.</b> It lives on this phone only. {lastBackup ? 'Last backup was over a month ago.' : 'No backup yet.'} Tap to save one to Files.
        </Link>
      )}

      <div className="mb-4 grid grid-cols-3 gap-2 px-4">
        {[
          { to: '/notes', icon: Quote, label: 'Quotes' },
          { to: '/preorders', icon: Package, label: 'Pre-orders' },
          { to: '/authors', icon: Users, label: 'Authors' },
          { to: '/map', icon: Network, label: 'Connections' },
          { to: '/io', icon: ArrowLeftRight, label: 'Import / export' },
          { to: '/settings', icon: Cog, label: 'Settings' },
        ].map(({ to, icon: Icon, label }) => (
          <Link key={to} to={to} className="card flex flex-col items-center gap-1 py-3 text-xs font-semibold">
            <Icon size={20} className="text-accent" /> {label}
          </Link>
        ))}
      </div>

      <div className="mb-3 flex items-center justify-center gap-4">
        <button aria-label="Previous year" className="rounded-full p-1.5 active:bg-sunk" onClick={() => setYear(year - 1)}><ChevronLeft size={20} /></button>
        <span className="font-serif text-xl font-semibold">{year}</span>
        <button aria-label="Next year" className="rounded-full p-1.5 active:bg-sunk disabled:opacity-30" disabled={year >= new Date().getFullYear()} onClick={() => setYear(year + 1)}><ChevronRight size={20} /></button>
      </div>

      {/* Recap card */}
      <div className="mx-4 overflow-hidden rounded-3xl bg-ink p-5 text-paper shadow-xl">
        <div className="flex items-start justify-between">
          <div>
            <p className="text-xs font-bold uppercase tracking-widest opacity-70">{year} in books</p>
            <p className="mt-1 font-serif text-5xl font-semibold">{s.finished}</p>
            <p className="text-sm opacity-80">books finished{s.dnf ? ` · ${s.dnf} DNF` : ''}</p>
          </div>
          <button onClick={share} className="rounded-full bg-paper/15 p-2" aria-label="Share recap"><Share2 size={18} /></button>
        </div>
        <div className="mt-4 grid grid-cols-3 gap-3 text-center">
          <Mini value={s.pagesFinished.toLocaleString()} label="pages" />
          <Mini value={fmtMinutes(s.totalMinutes)} label="logged" />
          <Mini value={s.daysRead ? String(s.daysRead) : '—'} label="days read" />
        </div>
        {year === new Date().getFullYear() && (
          <div className="mt-4">
            <div className="mb-1 flex justify-between text-xs opacity-80">
              <span>Goal: {goal} books</span>
              <span>{Math.round((s.finished / Math.max(1, goal)) * 100)}% · {streak} day streak</span>
            </div>
            <div className="h-1.5 overflow-hidden rounded-full bg-paper/20"><div className="h-full rounded-full bg-paper" style={{ width: `${Math.min(100, (s.finished / Math.max(1, goal)) * 100)}%` }} /></div>
          </div>
        )}
        {s.favorite && (
          <Link to={`/book/${s.favorite.book.id}`} className="mt-4 flex items-center gap-3 rounded-2xl bg-paper/10 p-3">
            <Cover book={s.favorite.book} size="xs" />
            <div className="min-w-0 text-sm">
              <div className="text-xs opacity-70">Top rated</div>
              <div className="truncate font-semibold">{s.favorite.book.title}</div>
            </div>
            <span className="ml-auto font-serif text-lg">{s.favorite.rating}★</span>
          </Link>
        )}
      </div>

      {year === new Date().getFullYear() && (
        <div className="card mx-4 mt-4 flex items-center gap-3 p-4">
          <label className="text-sm font-semibold" htmlFor="goal">Yearly goal</label>
          <input id="goal" className="input w-24" inputMode="numeric" value={goal} onChange={(e) => setGoal(Number(e.target.value) || 0)} />
          <div className="flex-1"><ProgressBar value={(s.finished / Math.max(1, goal)) * 100} /></div>
        </div>
      )}

      <Card title="How you read" sub="Time logged per mode">
        <ModeSplit minutes={s.minutesByMode} pages={s.pagesByMode} />
      </Card>

      <Card title="Books finished by month">
        <MonthBars values={s.finishedByMonth} />
      </Card>

      <Card title="Ratings" sub={s.avgRating ? `Average ${s.avgRating.toFixed(2)}★${s.avgSpice ? ` · spice ${s.avgSpice.toFixed(1)}/5` : ''}` : undefined}>
        <MeterList rows={[5, 4, 3, 2, 1].map((n) => [`${n} star${n > 1 ? 's' : ''}`, s.ratingBuckets[n - 1]] as [string, number])} />
        {s.avgRating != null && <div className="mt-2"><Stars value={Math.round(s.avgRating * 4) / 4} size={16} /></div>}
      </Card>

      <Card title="Formats" sub="Copies of books you read or finished">
        <MeterList rows={s.formatMix.map(([f, n]) => [formatLabel(f), n])} />
      </Card>

      <Card title="Where your books came from">
        <MeterList rows={s.sourceMix.map(([src, n]) => [sourceLabel(src), n])} />
      </Card>

      {s.topAuthors.length > 0 && (
        <Card title="Most-read authors">
          <MeterList rows={s.topAuthors} />
        </Card>
      )}

      {(s.topTropes.length > 0 || s.topMoods.length > 0 || s.topGenres.length > 0) && (
        <Card title="Your taste">
          {[['Tropes', s.topTropes], ['Moods', s.topMoods], ['Genres', s.topGenres]].map(([label, list]) =>
            (list as [string, number][]).length ? (
              <div key={label as string} className="mb-3">
                <p className="label">{label as string}</p>
                <div className="flex flex-wrap gap-1.5">
                  {(list as [string, number][]).map(([t, n]) => <span key={t} className="chip">{t} <span className="text-muted">{n}</span></span>)}
                </div>
              </div>
            ) : null,
          )}
        </Card>
      )}
      <div className="h-4" />
    </div>
  );
}

function Mini({ value, label }: { value: string; label: string }) {
  return (
    <div className="rounded-2xl bg-paper/10 py-2">
      <div className="font-serif text-lg font-semibold">{value}</div>
      <div className="text-[11px] opacity-70">{label}</div>
    </div>
  );
}

function Card({ title, sub, children }: { title: string; sub?: string; children: React.ReactNode }) {
  return (
    <section className="card mx-4 mt-4 p-4">
      <h2 className="section-title">{title}</h2>
      {sub && <p className="mb-3 text-xs text-muted">{sub}</p>}
      {!sub && <div className="mb-3" />}
      {children}
    </section>
  );
}
