import type { Format, Ownership, Shelf, Source } from '../lib/types';

/** Platform-neutral book record that every importer produces and the merge engine consumes. */
export interface ImportRecord {
  title: string;
  subtitle?: string;
  authors: string[];
  isbn13?: string;
  isbn10?: string;
  asin?: string;
  series?: string;
  seriesIndex?: number;
  publisher?: string;
  pages?: number;
  pubDate?: string;
  coverUrl?: string;
  shelf?: Shelf;
  rating?: number;
  spice?: number;
  review?: string;
  privateNotes?: string;
  dateAdded?: string;
  /** One entry per read-through. */
  reads: { start?: string; end?: string }[];
  readCount?: number;
  tags: string[];
  moods: string[];
  tropes: string[];
  genres: string[];
  contentWarnings: string[];
  copies: { format: Format; source: Source; ownership: Ownership; library?: string; acquiredAt?: string }[];
  externalIds: Record<string, string>;
  /** On a pre-order shelf: 'ordered' (pre-ordered) or 'planned' (wants to pre-order). */
  preorder?: 'ordered' | 'planned';
}

export type ImportSource = 'goodreads' | 'storygraph' | 'libby' | 'generic' | 'native';

export const emptyRecord = (title: string): ImportRecord => ({
  title,
  authors: [],
  reads: [],
  tags: [],
  moods: [],
  tropes: [],
  genres: [],
  contentWarnings: [],
  copies: [],
  externalIds: {},
});

/** Map common shelf / status words from any platform onto our shelves. */
export function normalizeShelf(raw?: string): Shelf | undefined {
  if (!raw) return undefined;
  const s = raw.toLowerCase().trim().replace(/[\s_]+/g, '-');
  if (!s) return undefined;
  if (['read', 'finished', 'completed', 'done', 'have-read'].includes(s)) return 'read';
  if (['currently-reading', 'reading', 'in-progress', 'current', 'started', 'listening'].includes(s)) return 'reading';
  if (['to-read', 'want-to-read', 'tbr', 'wishlist', 'want-to-listen', 'planned', 'want'].includes(s)) return 'tbr';
  if (['up-next', 'next'].includes(s)) return 'up-next';
  if (s.includes('dnf') || s.includes('did-not-finish') || s.includes('abandon') || s === 'stopped') return 'dnf';
  if (s.includes('pause') || s.includes('on-hold')) return 'paused';
  if (s.includes('undecided') || s.includes('maybe')) return 'undecided';
  return undefined;
}

/**
 * A shelf about pre-orders ("pre-order", "preorders", "pre-ordered 2027"…): 'planned' when it reads like a wish
 * ("to-preorder", "want to pre-order", "preorder wishlist"), else 'ordered'.
 */
export function preorderShelf(raw?: string): 'ordered' | 'planned' | undefined {
  const s = (raw ?? '').toLowerCase().replace(/[\s_]+/g, '-');
  if (!/pre-?order/.test(s)) return undefined;
  return /(^|-)(to|want|wants|wish|wishlist|maybe|plan|planned|planning|future|someday)(-|$)|to-?pre/.test(s) ? 'planned' : 'ordered';
}

export function splitList(raw?: string, seps = /[,;|]/): string[] {
  if (!raw) return [];
  return raw
    .split(seps)
    .map((s) => s.trim())
    .filter(Boolean);
}

/** "Fourth Wing (The Empyrean, #1)" → title + series + index. */
export function splitSeries(title: string): { title: string; series?: string; seriesIndex?: number } {
  const m = title.match(/^(.*?)\s*\(([^()]+?),?\s*#(\d+(?:\.\d+)?)\)\s*$/);
  if (!m) return { title: title.trim() };
  return { title: m[1].trim(), series: m[2].trim(), seriesIndex: Number(m[3]) };
}

export const toNum = (v: unknown): number | undefined => {
  if (v == null || v === '') return undefined;
  const n = Number(String(v).replace(/[^0-9.\-]/g, ''));
  return Number.isFinite(n) ? n : undefined;
};
