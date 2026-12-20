import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { format } from 'date-fns';
import { CalendarDays, ChevronDown, ChevronUp, Clock, Headphones, Heart, MoreHorizontal, Package, Pencil, Play, Plus, Quote, Trash2 } from 'lucide-react';
import { db } from '../db/db';
import { deleteBook, setShelf, updateBook } from '../db/repo';
import type { Copy, Note, Preorder, ReadThrough, Session } from '../lib/types';
import { MODE_COLOR, MODES, OUTCOMES, PREORDER_STATUS, SHELVES, formatLabel, modeLabel, sourceLabel } from '../lib/labels';
import { authorNames, useActiveSession, useAuthorsMap } from '../lib/hooks';
import { bookProgress, readingPace, sessionMinutes } from '../lib/progress';
import { countdown, daysUntil, fmtMinutes, prettyDate, prettyRange, todayISO } from '../lib/dates';
import { Cover, Empty, ModeBars, PageHeader, ProgressBar, Spice, Stars, confirmDelete } from '../components/ui';
import { BookEditSheet, CopySheet, CoverSheet, NoteSheet, PreorderSheet, ReadThroughSheet } from '../components/BookSheets';
import { SessionEditSheet, StartSessionSheet } from '../components/SessionSheets';
import { chapterLabel, groupByChapter, lastChapter } from '../lib/chapters';

type SheetState =
  | { kind: 'edit' }
  | { kind: 'cover' }
  | { kind: 'copy'; copy?: Copy }
  | { kind: 'preorder'; preorder?: Preorder }
  | { kind: 'read'; rt?: ReadThrough }
  | { kind: 'note'; note?: Note; chapter?: string }
  | { kind: 'session'; session?: Session }
  | { kind: 'start' }
  | null;

export default function BookDetail() {
  const { id = '' } = useParams();
  const nav = useNavigate();
  const book = useLiveQuery(() => db.books.get(id), [id]);
  const authors = useAuthorsMap();
  const copies = useLiveQuery(() => db.copies.where('bookId').equals(id).toArray(), [id]) ?? [];
  const preorders = useLiveQuery(() => db.preorders.where('bookId').equals(id).toArray(), [id]) ?? [];
  const pickupEvents = useLiveQuery(() => db.events.toArray(), []) ?? [];
  const rts = useLiveQuery(() => db.readThroughs.where('bookId').equals(id).toArray(), [id]) ?? [];
  const sessions = useLiveQuery(() => db.sessions.where('bookId').equals(id).toArray(), [id]) ?? [];
  const notes = useLiveQuery(() => db.notes.where('bookId').equals(id).toArray(), [id]) ?? [];
  const related = useLiveQuery(async () => {
    const b = await db.books.get(id);
    if (!b) return { books: [], events: [] };
    const others = b.authorIds.length ? await db.books.where('authorIds').anyOf(b.authorIds).toArray() : [];
    const evByAuthor = b.authorIds.length ? await db.events.where('authorIds').anyOf(b.authorIds).toArray() : [];
    const evByBook = await db.events.where('bookIds').equals(id).toArray();
    const events = [...new Map([...evByBook, ...evByAuthor].map((e) => [e.id, e])).values()];
    return { books: others.filter((o) => o.id !== id), events };
  }, [id]);
  const [active] = useActiveSession();
  const [sheet, setSheet] = useState<SheetState>(null);
  const [showDesc, setShowDesc] = useState(false);
  const [menu, setMenu] = useState(false);
  const [noteDraft, setNoteDraft] = useState<string | null>(null);

  if (book === undefined) return null;
  if (book === null) return <Empty title="Book not found" />;

  const by = authorNames(book, authors);
  const progress = bookProgress(book, sessions);
  const latestRt = [...rts].sort((a, b) => b.createdAt - a.createdAt)[0];
  const releaseIn = daysUntil(book.pubDate);
  const upcoming = releaseIn != null && releaseIn > 0 && (book.pubDate?.length ?? 0) >= 10;
  const sortedSessions = [...sessions].sort((a, b) => b.start - a.start);
  const close = () => setSheet(null);

  return (
    <div>
      <PageHeader
        back
        title=""
        right={
          <div className="relative">
            <button className="rounded-full p-2 active:bg-sunk" aria-label="More" onClick={() => setMenu(!menu)}>
              <MoreHorizontal size={22} />
            </button>
            {menu && (
              <div className="card absolute right-0 top-11 z-30 w-48 overflow-hidden p-1 text-sm">
                <button className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left active:bg-sunk" onClick={() => { setMenu(false); setSheet({ kind: 'edit' }); }}><Pencil size={15} /> Edit details</button>
                <button className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left active:bg-sunk" onClick={() => { setMenu(false); setSheet({ kind: 'cover' }); }}><Pencil size={15} /> Change cover</button>
                <button className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-ember active:bg-sunk" onClick={async () => { setMenu(false); if (confirmDelete(`"${book.title}" and all its sessions`)) { await deleteBook(book.id); nav('/library'); } }}><Trash2 size={15} /> Delete book</button>
              </div>
            )}
          </div>
        }
      />

      <div className="flex gap-4 px-4">
        <button onClick={() => setSheet({ kind: 'cover' })} aria-label="Change cover">
          <Cover book={{ ...book, author: by }} size="lg" />
        </button>
        <div className="min-w-0 flex-1 pt-1">
          <h1 className="font-serif text-2xl font-semibold leading-tight">{book.title}</h1>
          {book.subtitle && <p className="mt-0.5 text-sm text-muted">{book.subtitle}</p>}
          <div className="mt-1 flex flex-wrap gap-x-1 text-[15px]">
            {book.authorIds.map((aid, i) => (
              <Link key={aid} to={`/author/${aid}`} className="font-semibold text-accent">
                {authors.get(aid)?.name}
                {i < book.authorIds.length - 1 ? ',' : ''}
              </Link>
            ))}
          </div>
          {book.series && (
            <p className="mt-1 text-sm text-muted">
              {book.series}
              {book.seriesIndex != null ? ` #${book.seriesIndex}` : ''}
            </p>
          )}
          <p className="mt-1 text-xs text-muted">
            {[book.pages && `${book.pages} pages`, book.audioMinutes && fmtMinutes(book.audioMinutes) + ' audio', book.pubDate && (upcoming ? `Releases ${prettyDate(book.pubDate)}` : prettyDate(book.pubDate))].filter(Boolean).join(' · ')}
          </p>
          {upcoming && <span className="chip-on mt-2">Out {countdown(book.pubDate)}</span>}
          {(latestRt?.rating != null || book.spice) && (
            <div className="mt-2 flex items-center gap-2">
              {latestRt?.rating != null && <Stars value={latestRt.rating} size={16} />}
              {book.spice ? <Spice value={book.spice} size={14} /> : null}
            </div>
          )}
          <button onClick={() => updateBook(book.id, { favorite: !book.favorite })} className={`mt-2 inline-flex items-center gap-1 text-xs font-semibold ${book.favorite ? 'text-ember' : 'text-muted'}`}>
            <Heart size={14} fill={book.favorite ? 'currentColor' : 'none'} /> {book.favorite ? 'Favorite' : 'Mark favorite'}
          </button>
        </div>
      </div>

      {/* Shelf */}
      <div className="no-scrollbar mt-4 flex gap-1.5 overflow-x-auto px-4">
        {SHELVES.filter((s) => s.id !== 'none').map((s) => (
          <button key={s.id} className={book.shelf === s.id ? 'chip-on' : 'chip'} onClick={() => setShelf(book.id, book.shelf === s.id ? 'none' : s.id)}>
            {s.short}
          </button>
        ))}
      </div>
      {/* My take: spice + free-form notes, on every book */}
      <section className="card mx-4 mt-3 p-4" aria-label="My take">
        <div className="flex items-center justify-between">
          <h2 className="section-title">Spice</h2>
          <div className="flex items-center gap-2">
            <Spice value={book.spice} onChange={(spice) => updateBook(book.id, { spice })} size={22} />
            <span className="w-8 text-right text-xs font-semibold text-muted">{book.spice ? `${book.spice}/5` : 'none'}</span>
          </div>
        </div>
        <label htmlFor="my-notes" className="label mt-3">{book.shelf === 'undecided' ? 'My notes · why undecided?' : 'My notes'}</label>
        <textarea
          id="my-notes"
          className="input min-h-[80px]"
          value={noteDraft ?? book.myNotes ?? ''}
          onChange={(e) => setNoteDraft(e.target.value)}
          onBlur={() => { if (noteDraft != null) updateBook(book.id, { myNotes: noteDraft.trim() ? noteDraft : undefined }); setNoteDraft(null); }}
          placeholder={book.shelf === 'undecided' ? 'Heard mixed reviews on the ending, wait for the paperback, ask Jas…' : 'Anything about this book: who recommended it, which edition to get, how you felt…'}
        />
      </section>

      {/* Reading actions */}
      <div className="mt-4 flex gap-2 px-4">
        {active?.bookId === book.id ? (
          <span className="btn flex-1 bg-ink text-paper"><Clock size={16} /> Session running</span>
        ) : (
          <button className="btn-primary flex-1" onClick={() => setSheet({ kind: 'start' })} disabled={!!active}>
            <Play size={16} fill="currentColor" /> {active ? 'Another session is running' : 'Start reading session'}
          </button>
        )}
        <button className="btn-ghost" onClick={() => setSheet({ kind: 'session' })}><Plus size={16} /> Past session</button>
      </div>

      {/* Progress */}
      {progress.modesUsed.length > 0 && (
        <div className="card mx-4 mt-4 p-4">
          <div className="mb-2 flex items-center justify-between">
            <h2 className="section-title">Progress</h2>
            <span className="font-serif text-xl font-semibold">{Math.round(progress.overall)}%</span>
          </div>
          <ProgressBar value={progress.overall} />
          <div className="mt-3"><ModeBars byMode={progress.byMode} /></div>
          <div className="mt-3 grid grid-cols-2 gap-2 text-sm">
            {MODES.filter((m) => progress.byMode[m.id].sessions).map((m) => (
              <div key={m.id} className="rounded-xl bg-sunk p-2">
                <div className="flex items-center gap-1.5 text-xs font-bold"><span className={`h-2.5 w-2.5 rounded-sm ${MODE_COLOR[m.id].bg}`} />{m.label}</div>
                <div className="font-semibold">{fmtMinutes(progress.byMode[m.id].minutes)}</div>
                <div className="text-xs text-muted">
                  {progress.byMode[m.id].sessions} session{progress.byMode[m.id].sessions === 1 ? '' : 's'}
                  {progress.byMode[m.id].pages ? ` · ${Math.round(progress.byMode[m.id].pages)} pages` : ''}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Copies */}
      <Block title="How you have it" onAdd={() => setSheet({ kind: 'copy' })}>
        {copies.length === 0 ? (
          <p className="text-sm text-muted">Not in your collection yet. Add a paperback, Kindle copy, Libby loan, Audible…</p>
        ) : (
          <div className="space-y-2">
            {copies.map((c) => (
              <button key={c.id} onClick={() => setSheet({ kind: 'copy', copy: c })} className="flex w-full items-center gap-3 rounded-xl bg-sunk p-3 text-left">
                {c.format === 'audiobook' ? <Headphones size={18} className="text-sage" /> : <span className={`h-4 w-3 rounded-sm ${c.format === 'ebook' ? 'bg-sky' : 'bg-accent'}`} />}
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-semibold">{formatLabel(c.format)} · {sourceLabel(c.source)}</div>
                  <div className="truncate text-xs text-muted">
                    {[c.ownership, c.library, c.signed && 'signed', c.specialEdition, c.location, c.dueDate && `due ${prettyDate(c.dueDate)}`].filter(Boolean).join(' · ')}
                  </div>
                </div>
              </button>
            ))}
          </div>
        )}
      </Block>

      {/* Pre-orders */}
      <Block title="Pre-orders" onAdd={() => setSheet({ kind: 'preorder' })}>
        {preorders.length === 0 ? (
          <p className="text-sm text-muted">{upcoming ? 'Not pre-ordered yet. Track who, where, when and price here.' : 'No pre-orders.'}</p>
        ) : (
          preorders.map((p) => (
            <button key={p.id} onClick={() => setSheet({ kind: 'preorder', preorder: p })} className="mb-2 flex w-full items-start gap-3 rounded-xl bg-sunk p-3 text-left">
              <Package size={18} className="mt-0.5 text-accent" />
              <div className="min-w-0 flex-1 text-sm">
                <div className="font-semibold">{p.retailer}{p.seller ? ` · ${p.seller}` : ''}</div>
                <div className="text-xs text-muted">
                  {[PREORDER_STATUS.find((s) => s.id === p.status)?.label, p.releaseDate && `releases ${prettyDate(p.releaseDate)} (${countdown(p.releaseDate)})`, p.price != null && `${p.currency} ${p.price.toFixed(2)}`, p.signed && 'signed', p.edition].filter(Boolean).join(' · ')}
                </div>
                {p.pickupEventId && (
                  <div className="mt-0.5 text-xs font-semibold text-accent">Pick up at {pickupEvents.find((e) => e.id === p.pickupEventId)?.name ?? 'an event'}</div>
                )}
              </div>
            </button>
          ))
        )}
      </Block>

      {/* Reads */}
      <Block title="Your reads" onAdd={() => setSheet({ kind: 'read' })}>
        {rts.length === 0 ? (
          <p className="text-sm text-muted">No reads logged.</p>
        ) : (
          [...rts].sort((a, b) => (b.finishedAt ?? b.startedAt ?? '').localeCompare(a.finishedAt ?? a.startedAt ?? '')).map((r, i, arr) => (
            <button key={r.id} onClick={() => setSheet({ kind: 'read', rt: r })} className="mb-2 w-full rounded-xl bg-sunk p-3 text-left">
              <div className="flex items-center justify-between text-sm">
                <span className="font-semibold">{arr.length > 1 ? `Read #${arr.length - i} · ` : ''}{OUTCOMES.find((o) => o.id === r.outcome)?.label}</span>
                <span className="text-xs text-muted">{prettyRange(r.startedAt, r.finishedAt) || prettyDate(r.finishedAt)}</span>
              </div>
              {r.rating != null && (
                <div className="mt-1 flex items-center gap-2">
                  <Stars value={r.rating} size={14} />
                </div>
              )}
              {r.review && <p className="mt-1 line-clamp-3 text-sm">{r.review}</p>}
              {!r.rating && r.outcome === 'finished' && <p className="mt-1 text-xs font-semibold text-accent">Tap to rate & review</p>}
            </button>
          ))
        )}
      </Block>

      {/* Sessions */}
      <Block title="Sessions" onAdd={() => setSheet({ kind: 'session' })}>
        {sortedSessions.length === 0 ? (
          <p className="text-sm text-muted">Start a timer or log a past session to see paper vs digital vs audio vs immersive progress.</p>
        ) : (
          <div className="divide-y divide-line">
            {sortedSessions.map((s) => (
              <button key={s.id} onClick={() => setSheet({ kind: 'session', session: s })} className="flex w-full items-center gap-3 py-2 text-left">
                <span className={`h-8 w-1.5 rounded-full ${MODE_COLOR[s.mode].bg}`} />
                <div className="min-w-0 flex-1 text-sm">
                  <div className="font-semibold">
                    {modeLabel(s.mode)} · {fmtMinutes(sessionMinutes(s))}
                    {s.startPos != null || s.endPos != null ? <span className="font-normal text-muted"> · {posRange(s)}</span> : null}
                  </div>
                  <div className="truncate text-xs text-muted">
                    {format(new Date(s.start), 'EEE MMM d, h:mm a')}
                    {s.end ? ` – ${format(new Date(s.end), 'h:mm a')}` : ''}
                    {readingPace(s, book) ? ` · ${readingPace(s, book)}` : ''}
                    {s.notes ? ` · ${s.notes}` : ''}
                  </div>
                </div>
                <Pencil size={14} className="text-muted" />
              </button>
            ))}
          </div>
        )}
      </Block>

      {/* Chapter notes & quotes */}
      <Block title="Chapter notes" onAdd={() => setSheet({ kind: 'note', chapter: lastChapter(notes) })}>
        {notes.length === 0 ? (
          <p className="text-sm text-muted">Jot thoughts chapter by chapter, and save lines you loved.</p>
        ) : (
          groupByChapter(notes).map((g) => (
            <div key={g.chapter ?? '_general'} className="mb-3 last:mb-0">
              <div className="mb-1.5 flex items-center justify-between">
                <h3 className="text-xs font-bold uppercase tracking-wide text-muted">{chapterLabel(g.chapter)} <span className="font-semibold normal-case">· {g.items.length}</span></h3>
                <button className="text-xs font-semibold text-accent" aria-label={`Add note to ${chapterLabel(g.chapter)}`} onClick={() => setSheet({ kind: 'note', chapter: g.chapter })}>+ Note</button>
              </div>
              {[...g.items].sort((a, b) => a.createdAt - b.createdAt).map((n) => (
                <button key={n.id} onClick={() => setSheet({ kind: 'note', note: n })} className="mb-2 w-full rounded-xl bg-sunk p-3 text-left">
                  {n.kind === 'quote' && <Quote size={14} className="mb-1 text-accent" />}
                  <p className={`whitespace-pre-line text-sm ${n.kind === 'quote' ? 'font-serif italic' : ''}`}>{n.text}</p>
                  {(n.page || n.kind === 'annotation') && <p className="mt-1 text-xs text-muted">{[n.kind === 'annotation' && 'Annotation', n.page].filter(Boolean).join(' · ')}</p>}
                </button>
              ))}
            </div>
          ))
        )}
      </Block>

      {/* Tags */}
      {(book.tropes.length + book.moods.length + book.genres.length + book.tags.length + book.contentWarnings.length > 0) && (
        <div className="mx-4 mt-4 space-y-2">
          <ChipRow label="Tropes" items={book.tropes} />
          <ChipRow label="Moods" items={book.moods} />
          <ChipRow label="Genres" items={book.genres} />
          <ChipRow label="Tags" items={book.tags} />
          <ChipRow label="Content warnings" items={book.contentWarnings} />
        </div>
      )}

      {book.description && (
        <div className="mx-4 mt-4">
          <h2 className="section-title mb-1">About</h2>
          <p className={`whitespace-pre-line text-sm leading-relaxed ${showDesc ? '' : 'line-clamp-5'}`}>{book.description.replace(/<[^>]+>/g, '')}</p>
          <button className="mt-1 flex items-center gap-1 text-sm font-semibold text-accent" onClick={() => setShowDesc(!showDesc)}>
            {showDesc ? <>Less <ChevronUp size={14} /></> : <>More <ChevronDown size={14} /></>}
          </button>
        </div>
      )}

      {/* Connections */}
      {related && (related.books.length > 0 || related.events.length > 0) && (
        <div className="mt-6">
          {related.books.length > 0 && (
            <>
              <h2 className="section-title mb-2 px-4">More by {by.split(',')[0]}</h2>
              <div className="no-scrollbar flex gap-3 overflow-x-auto px-4">
                {related.books.map((b) => (
                  <Link key={b.id} to={`/book/${b.id}`} className="w-20 shrink-0">
                    <Cover book={b} size="sm" className="!w-20" />
                    <div className="mt-1 line-clamp-2 text-xs font-semibold">{b.title}</div>
                    <div className="text-[11px] text-muted">{SHELVES.find((s) => s.id === b.shelf)?.short}</div>
                  </Link>
                ))}
              </div>
            </>
          )}
          {related.events.length > 0 && (
            <div className="mt-4 px-4">
              <h2 className="section-title mb-2">At events</h2>
              {related.events.map((e) => (
                <Link key={e.id} to={`/event/${e.id}`} className="mb-2 flex items-center gap-3 rounded-xl bg-card p-3">
                  <CalendarDays size={18} className="text-accent" />
                  <div className="min-w-0 flex-1 text-sm">
                    <div className="font-semibold">{e.name}</div>
                    <div className="text-xs text-muted">{[e.city, e.dateTBD ? 'Date TBD' : prettyRange(e.start, e.end), e.bookIds.includes(book.id) ? 'bringing this book' : 'author attending'].filter(Boolean).join(' · ')}</div>
                  </div>
                </Link>
              ))}
            </div>
          )}
        </div>
      )}

      <p className="mt-6 px-4 text-center text-xs text-muted">
        {[book.isbn13 && `ISBN ${book.isbn13}`, book.publisher, `Added ${prettyDate(todayISO(new Date(book.createdAt)))}`].filter(Boolean).join(' · ')}
      </p>

      {sheet?.kind === 'edit' && <BookEditSheet book={book} open onClose={close} />}
      {sheet?.kind === 'cover' && <CoverSheet book={book} author={by.split(',')[0]} open onClose={close} />}
      {sheet?.kind === 'copy' && <CopySheet bookId={book.id} copy={sheet.copy} open onClose={close} />}
      {sheet?.kind === 'preorder' && <PreorderSheet bookId={book.id} preorder={sheet.preorder} defaultRelease={upcoming ? book.pubDate : undefined} open onClose={close} />}
      {sheet?.kind === 'read' && <ReadThroughSheet bookId={book.id} rt={sheet.rt} open onClose={close} />}
      {sheet?.kind === 'note' && <NoteSheet bookId={book.id} note={sheet.note} chapter={sheet.chapter} open onClose={close} />}
      {sheet?.kind === 'session' && <SessionEditSheet book={book} session={sheet.session} open onClose={close} />}
      {sheet?.kind === 'start' && <StartSessionSheet book={book} open onClose={close} />}
    </div>
  );
}

function posRange(s: Session): string {
  const f = (v: number) => (s.unit === 'percent' ? `${v}%` : s.unit === 'page' ? `p. ${v}` : `${v} min`);
  if (s.startPos == null) return `to ${f(s.endPos!)}`;
  if (s.endPos == null) return `from ${f(s.startPos)}`;
  return `${f(s.startPos)} → ${f(s.endPos)}`;
}

function Block({ title, onAdd, children }: { title: string; onAdd: () => void; children: React.ReactNode }) {
  return (
    <section className="card mx-4 mt-4 p-4">
      <div className="mb-2 flex items-center justify-between">
        <h2 className="section-title">{title}</h2>
        <button onClick={onAdd} className="flex items-center gap-1 text-sm font-semibold text-accent" aria-label={`Add to ${title}`}>
          <Plus size={16} /> Add
        </button>
      </div>
      {children}
    </section>
  );
}

function ChipRow({ label, items }: { label: string; items: string[] }) {
  if (!items.length) return null;
  return (
    <div>
      <p className="label">{label}</p>
      <div className="flex flex-wrap gap-1.5">
        {items.map((t) => (
          <Link key={t} to={`/library`} className="chip">{t}</Link>
        ))}
      </div>
    </div>
  );
}
