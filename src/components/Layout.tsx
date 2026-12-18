import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { BookOpen, CalendarHeart, Home, Library, Plus, Square, UserRound } from 'lucide-react';
import { Suspense, useState } from 'react';
import { db } from '../db/db';
import { useActiveSession, useNow } from '../lib/hooks';
import { modeLabel } from '../lib/labels';
import { StopSessionSheet } from './SessionSheets';

const tabs = [
  { to: '/', label: 'Home', icon: Home, end: true },
  { to: '/library', label: 'Library', icon: Library },
  { to: '/add', label: 'Add', icon: Plus, primary: true },
  { to: '/events', label: 'Events', icon: CalendarHeart },
  { to: '/me', label: 'Me', icon: UserRound },
];

export default function Layout() {
  return (
    <div className="mx-auto min-h-full max-w-lg pb-28">
      <Suspense fallback={<div className="p-8 text-center text-sm text-muted">Loading…</div>}>
        <Outlet />
      </Suspense>
      <ActiveSessionBar />
      <nav className="pb-safe fixed inset-x-0 bottom-0 z-30 border-t border-line/70 bg-card/90 backdrop-blur-lg">
        <div className="mx-auto flex max-w-lg items-end justify-around px-2 pt-1.5">
          {tabs.map(({ to, label, icon: Icon, end, primary }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              aria-label={label}
              className={({ isActive }) =>
                `flex w-16 flex-col items-center gap-0.5 pb-1.5 text-[11px] font-semibold ${isActive ? 'text-accent' : 'text-muted'}`
              }
            >
              {primary ? (
                <span className="-mt-5 mb-0.5 flex h-12 w-12 items-center justify-center rounded-full bg-accent text-accent-ink shadow-lg">
                  <Icon size={26} />
                </span>
              ) : (
                <Icon size={23} />
              )}
              <span>{label}</span>
            </NavLink>
          ))}
        </div>
      </nav>
    </div>
  );
}

function ActiveSessionBar() {
  const [active] = useActiveSession();
  const now = useNow(!!active);
  const nav = useNavigate();
  const [stopping, setStopping] = useState(false);
  const book = useLiveQuery(() => (active ? db.books.get(active.bookId) : undefined), [active?.bookId]);
  if (!active) return null;
  const secs = Math.max(0, Math.floor((now - active.start) / 1000));
  const hh = Math.floor(secs / 3600);
  const mm = String(Math.floor((secs % 3600) / 60)).padStart(2, '0');
  const ss = String(secs % 60).padStart(2, '0');
  return (
    <>
      <div className="fixed inset-x-0 bottom-[76px] z-30 mx-auto max-w-lg px-3" style={{ marginBottom: 'env(safe-area-inset-bottom)' }}>
        <div className="flex items-center gap-3 rounded-2xl bg-ink px-4 py-2.5 text-paper shadow-xl">
          <BookOpen size={20} />
          <button className="min-w-0 flex-1 text-left" onClick={() => nav(`/book/${active.bookId}`)}>
            <div className="truncate text-sm font-semibold">{book?.title ?? 'Reading'}</div>
            <div className="text-xs opacity-75">
              {modeLabel(active.mode)} · <span className="tabular-nums">{hh ? `${hh}:` : ''}{mm}:{ss}</span>
            </div>
          </button>
          <button onClick={() => setStopping(true)} className="flex items-center gap-1 rounded-full bg-accent px-3 py-1.5 text-sm font-bold text-accent-ink">
            <Square size={14} fill="currentColor" /> Stop
          </button>
        </div>
      </div>
      <StopSessionSheet open={stopping} onClose={() => setStopping(false)} />
    </>
  );
}
