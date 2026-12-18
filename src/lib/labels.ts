import type { EventStatus, Format, Mode, Ownership, PreorderStatus, ReadOutcome, Shelf, Source } from './types';

export const SHELVES: { id: Shelf; label: string; short: string }[] = [
  { id: 'reading', label: 'Currently reading', short: 'Reading' },
  { id: 'up-next', label: 'Up next', short: 'Up next' },
  { id: 'tbr', label: 'Want to read (TBR)', short: 'TBR' },
  { id: 'undecided', label: 'Undecided', short: 'Undecided' },
  { id: 'paused', label: 'Paused', short: 'Paused' },
  { id: 'read', label: 'Read', short: 'Read' },
  { id: 'dnf', label: 'Did not finish', short: 'DNF' },
  { id: 'none', label: 'Not shelved', short: 'Unshelved' },
];
export const shelfLabel = (s: Shelf) => SHELVES.find((x) => x.id === s)?.short ?? s;

export const FORMATS: { id: Format; label: string }[] = [
  { id: 'paperback', label: 'Paperback' },
  { id: 'hardcover', label: 'Hardcover' },
  { id: 'ebook', label: 'Ebook' },
  { id: 'audiobook', label: 'Audiobook' },
];
export const formatLabel = (f: Format) => FORMATS.find((x) => x.id === f)?.label ?? f;

export const SOURCES: { id: Source; label: string; formats: Format[] }[] = [
  { id: 'home', label: 'Home library', formats: ['paperback', 'hardcover'] },
  { id: 'library', label: 'Public library (physical)', formats: ['paperback', 'hardcover', 'audiobook'] },
  { id: 'libby', label: 'Libby', formats: ['ebook', 'audiobook'] },
  { id: 'hoopla', label: 'Hoopla', formats: ['ebook', 'audiobook'] },
  { id: 'kindle', label: 'Kindle', formats: ['ebook'] },
  { id: 'kindle-unlimited', label: 'Kindle Unlimited', formats: ['ebook', 'audiobook'] },
  { id: 'apple-books', label: 'Apple Books', formats: ['ebook', 'audiobook'] },
  { id: 'kobo', label: 'Kobo', formats: ['ebook', 'audiobook'] },
  { id: 'nook', label: 'Nook', formats: ['ebook'] },
  { id: 'google-play', label: 'Google Play Books', formats: ['ebook', 'audiobook'] },
  { id: 'audible', label: 'Audible', formats: ['audiobook'] },
  { id: 'spotify', label: 'Spotify', formats: ['audiobook'] },
  { id: 'libro-fm', label: 'Libro.fm', formats: ['audiobook'] },
  { id: 'everand', label: 'Everand', formats: ['ebook', 'audiobook'] },
  { id: 'other', label: 'Other', formats: ['paperback', 'hardcover', 'ebook', 'audiobook'] },
];
export const sourceLabel = (s: Source) => SOURCES.find((x) => x.id === s)?.label ?? s;

export const OWNERSHIP: { id: Ownership; label: string }[] = [
  { id: 'owned', label: 'Owned' },
  { id: 'borrowed', label: 'Borrowed' },
  { id: 'subscription', label: 'Subscription' },
  { id: 'wishlist', label: 'Wishlist' },
];

export const MODES: { id: Mode; label: string; hint: string }[] = [
  { id: 'paper', label: 'Paper', hint: 'Physical book' },
  { id: 'digital', label: 'Digital', hint: 'Ebook / e-reader' },
  { id: 'audio', label: 'Audio', hint: 'Listening' },
  { id: 'immersive', label: 'Immersive', hint: 'Audio + text together' },
];
export const modeLabel = (m: Mode) => MODES.find((x) => x.id === m)?.label ?? m;
/** Tailwind classes per mode, used consistently in bars, chips and charts. */
export const MODE_COLOR: Record<Mode, { bg: string; text: string; hex: string }> = {
  paper: { bg: 'bg-m-paper', text: 'text-m-paper', hex: 'rgb(var(--m-paper))' },
  digital: { bg: 'bg-m-digital', text: 'text-m-digital', hex: 'rgb(var(--m-digital))' },
  audio: { bg: 'bg-m-audio', text: 'text-m-audio', hex: 'rgb(var(--m-audio))' },
  immersive: { bg: 'bg-m-immersive', text: 'text-m-immersive', hex: 'rgb(var(--m-immersive))' },
};

export const PREORDER_STATUS: { id: PreorderStatus; label: string }[] = [
  { id: 'planned', label: 'Planning to order' },
  { id: 'ordered', label: 'Ordered' },
  { id: 'shipped', label: 'Shipped' },
  { id: 'delivered', label: 'Delivered' },
  { id: 'cancelled', label: 'Cancelled' },
];

export const EVENT_STATUS: { id: EventStatus; label: string }[] = [
  { id: 'none', label: 'Not set' },
  { id: 'interested', label: 'Interested' },
  { id: 'going', label: 'Going' },
  { id: 'attended', label: 'Attended' },
  { id: 'skipped', label: 'Skipped' },
];

export const OUTCOMES: { id: ReadOutcome; label: string }[] = [
  { id: 'reading', label: 'In progress' },
  { id: 'finished', label: 'Finished' },
  { id: 'paused', label: 'Paused' },
  { id: 'dnf', label: 'DNF' },
];

/** Popular romance / romantasy tropes as quick-pick suggestions; free text is always allowed. */
export const TROPE_SUGGESTIONS = [
  'enemies to lovers', 'friends to lovers', 'second chance', 'forced proximity', 'fake dating', 'grumpy x sunshine',
  'slow burn', 'only one bed', 'forbidden love', 'workplace', 'small town', 'found family', 'he falls first',
  'touch her and die', 'marriage of convenience', 'age gap', 'sports romance', 'fae', 'chosen one', 'morally grey',
  'secret identity', 'love triangle', 'single parent', 'billionaire', 'mafia', 'dark romance', 'rom-com',
];
export const MOOD_SUGGESTIONS = [
  'adventurous', 'challenging', 'dark', 'emotional', 'funny', 'hopeful', 'informative', 'inspiring', 'lighthearted',
  'mysterious', 'reflective', 'relaxing', 'sad', 'tense', 'steamy', 'cozy',
];
