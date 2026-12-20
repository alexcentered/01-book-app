export type ID = string;

/** Where a book sits in her reading life. `none` = in the catalog but not shelved. */
export type Shelf = 'tbr' | 'up-next' | 'reading' | 'paused' | 'read' | 'dnf' | 'undecided' | 'none';

/** Physical / file form of a copy. */
export type Format = 'hardcover' | 'paperback' | 'ebook' | 'audiobook';

/** Where a copy lives or comes from. */
export type Source =
  | 'home'
  | 'kindle'
  | 'apple-books'
  | 'kobo'
  | 'nook'
  | 'google-play'
  | 'libby'
  | 'hoopla'
  | 'library'
  | 'kindle-unlimited'
  | 'audible'
  | 'spotify'
  | 'libro-fm'
  | 'everand'
  | 'other';

export type Ownership = 'owned' | 'borrowed' | 'subscription' | 'wishlist';

/** How she took the book in during a session. `immersive` = audio + text at the same time. */
export type Mode = 'paper' | 'digital' | 'audio' | 'immersive';

export type PosUnit = 'page' | 'percent' | 'minute';

export interface Book {
  id: ID;
  title: string;
  subtitle?: string;
  authorIds: ID[];
  series?: string;
  seriesIndex?: number;
  isbn13?: string;
  isbn10?: string;
  asin?: string;
  pubDate?: string; // yyyy, yyyy-mm or yyyy-mm-dd
  publisher?: string;
  pages?: number;
  audioMinutes?: number;
  genres: string[];
  tropes: string[];
  moods: string[];
  contentWarnings: string[];
  tags: string[];
  description?: string;
  coverUrl?: string;
  customCover?: Blob;
  shelf: Shelf;
  spice?: number; // 0-5, a property of the book (single source)
  myNotes?: string; // her free-form notes on the book (also used for `undecided`)
  upNextOrder?: number;
  favorite?: boolean;
  externalIds: Record<string, string>;
  createdAt: number;
  updatedAt: number;
}

export interface AuthorLink {
  label: string;
  url: string;
}

export interface Author {
  id: ID;
  name: string;
  photoUrl?: string;
  bio?: string;
  links: AuthorLink[];
  followed: boolean;
  notes?: string;
  createdAt: number;
}

export interface Copy {
  id: ID;
  bookId: ID;
  format: Format;
  source: Source;
  ownership: Ownership;
  library?: string; // which library system for Libby / physical library loans
  location?: string; // shelf in her home
  signed?: boolean;
  specialEdition?: string; // e.g. sprayed edges, annotated, Illumicrate
  acquiredAt?: string;
  price?: number;
  dueDate?: string;
  notes?: string;
  createdAt: number;
}

export type PreorderStatus = 'planned' | 'ordered' | 'shipped' | 'delivered' | 'cancelled';

export interface Preorder {
  id: ID;
  bookId: ID;
  seller?: string; // who
  retailer: string; // where
  url?: string;
  releaseDate?: string; // when
  orderDate?: string;
  price?: number;
  currency: string;
  format?: Format;
  edition?: string;
  signed?: boolean;
  personalized?: boolean;
  orderNo?: string;
  status: PreorderStatus;
  pickupEventId?: ID;
  notes?: string;
  createdAt: number;
}

export type ReadOutcome = 'reading' | 'finished' | 'dnf' | 'paused';

export interface ReadThrough {
  id: ID;
  bookId: ID;
  startedAt?: string; // yyyy-mm-dd
  finishedAt?: string;
  outcome: ReadOutcome;
  rating?: number; // 0.25 steps, 0-5
  review?: string;
  createdAt: number;
}

export interface Session {
  id: ID;
  bookId: ID;
  readThroughId?: ID;
  copyId?: ID;
  mode: Mode;
  start: number; // epoch ms
  end?: number; // epoch ms
  unit: PosUnit;
  startPos?: number;
  endPos?: number;
  speed?: number; // audio playback speed
  notes?: string;
}

export type EventStatus = 'none' | 'interested' | 'going' | 'attended' | 'skipped';

export interface BookEvent {
  id: ID;
  name: string;
  city?: string;
  venue?: string;
  address?: string;
  start?: string; // yyyy-mm-dd
  end?: string;
  startTime?: string; // HH:mm
  dateTBD: boolean;
  ticketUrl?: string;
  price?: number;
  status: EventStatus;
  priority?: 'high' | 'normal' | 'low';
  authorIds: ID[];
  bookIds: ID[]; // books to bring / buy / get signed
  source: 'manual' | 'link' | 'ics' | 'seed';
  sourceUrl?: string;
  verified: boolean;
  notes?: string;
  createdAt: number;
}

export interface Note {
  id: ID;
  bookId: ID;
  kind: 'note' | 'quote' | 'annotation';
  chapter?: string; // e.g. "12", "Prologue", "Part 2 · Ch 3"
  page?: string;
  text: string;
  createdAt: number;
}

export type OfferingStatus = 'available' | 'sold-out' | 'closed';
export type Interest = 'want' | 'maybe' | 'skip';

/** Something she *could* pre-order for an event (an author's order form item, a bookseller title, a special edition). */
export type OfferingKind = 'book' | 'bundle' | 'merch';

export interface Offering {
  id: ID;
  title: string;
  authorIds: ID[];
  eventIds: ID[];
  bookId?: ID; // linked when it matches a book in her catalog
  isbn13?: string;
  format?: Format;
  edition?: string; // special edition, sprayed edges, exclusive cover…
  signed?: boolean;
  personalized?: boolean;
  price?: number;
  currency: string;
  ordersOpen?: string; // yyyy-mm-dd
  ordersClose?: string; // yyyy-mm-dd: the order deadline
  releaseDate?: string;
  orderUrl?: string;
  seller?: string; // author shop, event bookseller, store
  status: OfferingStatus;
  interest?: Interest;
  preorderId?: ID; // set once she orders a book (links to its pre-order)
  orderedAt?: number; // set once she orders a bundle or merch (no book record)
  kind?: OfferingKind; // undefined = book
  priceMax?: number; // top of the range when options cost different amounts
  sourceId?: string; // stable id from an order-form catalog, for re-imports
  notes?: string;
  source: 'manual' | 'import' | 'catalog';
  createdAt: number;
}

export interface Setting {
  key: string;
  value: unknown;
}

export interface ActiveSession {
  bookId: ID;
  mode: Mode;
  copyId?: ID;
  start: number;
  unit: PosUnit;
  startPos?: number;
  speed?: number;
}
