import { Link } from 'react-router-dom';
import type { ReactNode } from 'react';
import type { Author, Book } from '../lib/types';
import { authorNames } from '../lib/hooks';
import { Cover } from './ui';

export function BookTile({ book, authors, badge }: { book: Book; authors: Map<string, Author>; badge?: ReactNode }) {
  const by = authorNames(book, authors);
  return (
    <Link to={`/book/${book.id}`} className="block w-24 shrink-0">
      <div className="relative">
        <Cover book={{ ...book, author: by }} size="md" />
        {badge && <div className="absolute -right-1 -top-1">{badge}</div>}
      </div>
      <div className="mt-1.5 line-clamp-2 text-[13px] font-semibold leading-tight">{book.title}</div>
      <div className="truncate text-xs text-muted">{by}</div>
    </Link>
  );
}

export function BookRow({ book, authors, right, sub }: { book: Book; authors: Map<string, Author>; right?: ReactNode; sub?: ReactNode }) {
  const by = authorNames(book, authors);
  return (
    <Link to={`/book/${book.id}`} className="flex items-center gap-3 px-4 py-2 active:bg-sunk">
      <Cover book={{ ...book, author: by }} size="sm" />
      <div className="min-w-0 flex-1">
        <div className="line-clamp-2 font-semibold leading-snug">{book.title}</div>
        <div className="truncate text-sm text-muted">
          {by}
          {book.series ? ` · ${book.series}${book.seriesIndex != null ? ` #${book.seriesIndex}` : ''}` : ''}
        </div>
        {sub && <div className="mt-1">{sub}</div>}
      </div>
      {right}
    </Link>
  );
}

export function HScroll({ children }: { children: ReactNode }) {
  return <div className="no-scrollbar flex gap-3 overflow-x-auto px-4 pb-1">{children}</div>;
}
