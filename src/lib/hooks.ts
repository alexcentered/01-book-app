import { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db/db';
import { setSetting } from '../db/repo';
import type { ActiveSession, Author, Book } from './types';

export function useSetting<T>(key: string, fallback: T): [T, (v: T) => Promise<void>] {
  const row = useLiveQuery(() => db.settings.get(key), [key]);
  const value = row ? (row.value as T) : fallback;
  return [value, (v: T) => setSetting(key, v)];
}

export function useAuthorsMap(): Map<string, Author> {
  const authors = useLiveQuery(() => db.authors.toArray(), []) ?? [];
  return new Map(authors.map((a) => [a.id, a]));
}

export function authorNames(book: Pick<Book, 'authorIds'>, map: Map<string, Author>): string {
  return book.authorIds.map((id) => map.get(id)?.name).filter(Boolean).join(', ');
}

export function useActiveSession() {
  return useSetting<ActiveSession | null>('activeSession', null);
}

export type ThemePref = 'system' | 'light' | 'dark';

/** Theme lives in localStorage too, so index.html can paint the right theme before React loads. */
export function useTheme(): [ThemePref, (t: ThemePref) => void] {
  const [pref, setPref] = useState<ThemePref>(() => {
    try {
      return JSON.parse(localStorage.getItem('dogear-theme') || '"system"');
    } catch {
      return 'system';
    }
  });
  useEffect(() => {
    const mq = matchMedia('(prefers-color-scheme: dark)');
    const apply = () => {
      const dark = pref === 'dark' || (pref === 'system' && mq.matches);
      document.documentElement.dataset.theme = dark ? 'dark' : 'light';
      document.querySelectorAll('meta[name="theme-color"]').forEach((m) => m.setAttribute('content', dark ? '#1C1815' : '#F4EDE2'));
    };
    apply();
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [pref]);
  return [
    pref,
    (t) => {
      localStorage.setItem('dogear-theme', JSON.stringify(t));
      setPref(t);
    },
  ];
}

/** Ticks every second while a timer is visible. */
export function useNow(active = true, ms = 1000) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(t);
  }, [active, ms]);
  return now;
}
