import { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Camera, Link2, Loader2, RotateCcw, Trash2 } from 'lucide-react';
import { db, uid } from '../db/db';
import { findOrCreateAuthors, updateBook } from '../db/repo';
import type { Book, Copy, Note, Preorder, ReadThrough } from '../lib/types';
import { FORMATS, MOOD_SUGGESTIONS, OUTCOMES, OWNERSHIP, PREORDER_STATUS, SOURCES, TROPE_SUGGESTIONS } from '../lib/labels';
import { coverCandidates, resizeImage } from '../lib/metadata';
import { parseIsbn } from '../lib/isbn';
import { chapterLabel, compareChapters, nextChapter, normalizeChapter } from '../lib/chapters';
import { Field, Segmented, Sheet, Stars, TagInput, Toggle, confirmDelete } from './ui';

const num = (v: string) => (v === '' ? undefined : Number(v));

export function BookEditSheet({ book, open, onClose }: { book: Book; open: boolean; onClose: () => void }) {
  const authors = useLiveQuery(() => db.authors.bulkGet(book.authorIds), [book.authorIds.join()]) ?? [];
  const [b, setB] = useState<Book>(book);
  const [authorText, setAuthorText] = useState('');
  useEffect(() => {
    if (open) {
      setB(book);
      setAuthorText(authors.map((a) => a?.name).filter(Boolean).join(', '));
    }
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const set = (p: Partial<Book>) => setB({ ...b, ...p });
  const save = async () => {
    const names = authorText.split(',').map((s) => s.trim()).filter(Boolean);
    const authorIds = await findOrCreateAuthors(names);
    const ids = parseIsbn(b.isbn13 || b.isbn10);
    await updateBook(book.id, { ...b, authorIds, isbn13: ids.isbn13 ?? b.isbn13, isbn10: ids.isbn10 ?? b.isbn10 });
    onClose();
  };
  return (
    <Sheet open={open} onClose={onClose} title="Edit details" footer={<button className="btn-primary w-full" onClick={save}>Save</button>}>
      <Field label="Title"><input className="input" value={b.title} onChange={(e) => set({ title: e.target.value })} /></Field>
      <Field label="Subtitle"><input className="input" value={b.subtitle ?? ''} onChange={(e) => set({ subtitle: e.target.value || undefined })} /></Field>
      <Field label="Author(s)" hint="Comma separated. New names create author pages."><input className="input" value={authorText} onChange={(e) => setAuthorText(e.target.value)} /></Field>
      <div className="grid grid-cols-3 gap-2">
        <div className="col-span-2"><Field label="Series"><input className="input" value={b.series ?? ''} onChange={(e) => set({ series: e.target.value || undefined })} /></Field></div>
        <Field label="#"><input className="input" inputMode="decimal" value={b.seriesIndex ?? ''} onChange={(e) => set({ seriesIndex: num(e.target.value) })} /></Field>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Field label="Pages"><input className="input" inputMode="numeric" value={b.pages ?? ''} onChange={(e) => set({ pages: num(e.target.value) })} /></Field>
        <Field label="Audio length (min)"><input className="input" inputMode="numeric" value={b.audioMinutes ?? ''} onChange={(e) => set({ audioMinutes: num(e.target.value) })} /></Field>
        <Field label="ISBN-13"><input className="input" inputMode="numeric" value={b.isbn13 ?? ''} onChange={(e) => set({ isbn13: e.target.value || undefined })} /></Field>
        <Field label="ASIN"><input className="input" value={b.asin ?? ''} onChange={(e) => set({ asin: e.target.value || undefined })} /></Field>
        <Field label="Release date"><input className="input" value={b.pubDate ?? ''} placeholder="yyyy-mm-dd" onChange={(e) => set({ pubDate: e.target.value || undefined })} /></Field>
        <Field label="Publisher"><input className="input" value={b.publisher ?? ''} onChange={(e) => set({ publisher: e.target.value || undefined })} /></Field>
      </div>
      <Field label="Tropes"><TagInput value={b.tropes} onChange={(tropes) => set({ tropes })} suggestions={TROPE_SUGGESTIONS} /></Field>
      <Field label="Moods"><TagInput value={b.moods} onChange={(moods) => set({ moods })} suggestions={MOOD_SUGGESTIONS} /></Field>
      <Field label="Genres"><TagInput value={b.genres} onChange={(genres) => set({ genres })} suggestions={['romance', 'romantasy', 'fantasy', 'contemporary', 'thriller', 'mystery', 'historical', 'literary', 'ya', 'nonfiction', 'memoir', 'sci-fi', 'horror', 'poetry']} /></Field>
      <Field label="Tags / custom shelves"><TagInput value={b.tags} onChange={(tags) => set({ tags })} suggestions={['favorites', 'reread', 'book club', 'buddy read', 'signed', 'annotated', 'gift', 'arc']} /></Field>
      <Field label="Content warnings"><TagInput value={b.contentWarnings} onChange={(contentWarnings) => set({ contentWarnings })} /></Field>
      <Field label="Description"><textarea className="input min-h-[120px]" value={b.description ?? ''} onChange={(e) => set({ description: e.target.value || undefined })} /></Field>
    </Sheet>
  );
}

export function CoverSheet({ book, author, open, onClose }: { book: Book; author?: string; open: boolean; onClose: () => void }) {
  const [cands, setCands] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [url, setUrl] = useState('');
  useEffect(() => {
    if (!open) return;
    setLoading(true);
    coverCandidates(book.title, author, book.isbn13)
      .then(setCands)
      .finally(() => setLoading(false));
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const choose = async (coverUrl: string) => {
    await updateBook(book.id, { coverUrl, customCover: undefined });
    onClose();
  };
  const upload = async (file?: File) => {
    if (!file) return;
    const blob = await resizeImage(file);
    await updateBook(book.id, { customCover: blob });
    onClose();
  };
  return (
    <Sheet open={open} onClose={onClose} title="Change cover">
      <div className="mb-4 flex gap-2">
        <label className="btn-primary flex-1 cursor-pointer">
          <Camera size={16} /> Photo / upload
          <input type="file" accept="image/*" className="hidden" onChange={(e) => upload(e.target.files?.[0])} />
        </label>
        {book.customCover && (
          <button className="btn-ghost" onClick={() => updateBook(book.id, { customCover: undefined }).then(onClose)}>
            <RotateCcw size={16} /> Reset
          </button>
        )}
      </div>
      <Field label="Paste an image link">
        <div className="flex gap-2">
          <input className="input" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://…" />
          <button className="btn-ghost px-3" disabled={!url} onClick={() => choose(url)} aria-label="Use link"><Link2 size={18} /></button>
        </div>
      </Field>
      <p className="label">Other editions</p>
      {loading && <Loader2 className="mx-auto my-6 animate-spin text-muted" />}
      <div className="grid grid-cols-3 gap-3">
        {cands.map((c) => (
          <button key={c} onClick={() => choose(c)} className={`aspect-[2/3] overflow-hidden rounded-md bg-sunk shadow-book ${c === book.coverUrl ? 'ring-2 ring-accent' : ''}`}>
            <img src={c} alt="" className="h-full w-full object-cover" loading="lazy" onError={(e) => ((e.currentTarget.parentElement as HTMLElement).style.display = 'none')} />
          </button>
        ))}
      </div>
      {!loading && cands.length === 0 && <p className="text-sm text-muted">No alternatives found online. Snap a photo of your copy instead.</p>}
    </Sheet>
  );
}

export function CopySheet({ bookId, copy, open, onClose }: { bookId: string; copy?: Copy; open: boolean; onClose: () => void }) {
  const [c, setC] = useState<Copy | null>(null);
  useEffect(() => {
    if (open) setC(copy ? { ...copy } : { id: uid(), bookId, format: 'paperback', source: 'home', ownership: 'owned', createdAt: Date.now() });
  }, [open, copy, bookId]);
  if (!c) return null;
  const set = (p: Partial<Copy>) => setC({ ...c, ...p });
  const borrowed = c.ownership === 'borrowed';
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={copy ? 'Edit copy' : 'Add a copy'}
      footer={
        <div className="flex gap-2">
          {copy && <button className="btn-danger" aria-label="Delete copy" onClick={async () => { if (confirmDelete('this copy')) { await db.copies.delete(c.id); onClose(); } }}><Trash2 size={16} /></button>}
          <button className="btn-primary flex-1" onClick={async () => { await db.copies.put(c); onClose(); }}>Save</button>
        </div>
      }
    >
      <p className="label">Format</p>
      <Segmented options={FORMATS} value={c.format} onChange={(format) => set({ format })} />
      <p className="label mt-3">Where</p>
      <Segmented options={SOURCES.filter((s) => s.formats.includes(c.format))} value={c.source} onChange={(source) => set({ source })} />
      <p className="label mt-3">Ownership</p>
      <Segmented options={OWNERSHIP} value={c.ownership} onChange={(ownership) => set({ ownership })} />
      <div className="mt-3 grid grid-cols-2 gap-2">
        {(borrowed || c.source === 'libby' || c.source === 'library' || c.source === 'hoopla') && (
          <Field label="Library"><input className="input" value={c.library ?? ''} onChange={(e) => set({ library: e.target.value || undefined })} placeholder="LA Public Library" /></Field>
        )}
        {borrowed && <Field label="Due date"><input type="date" className="input" value={c.dueDate ?? ''} onChange={(e) => set({ dueDate: e.target.value || undefined })} /></Field>}
        <Field label="Acquired"><input type="date" className="input" value={c.acquiredAt ?? ''} onChange={(e) => set({ acquiredAt: e.target.value || undefined })} /></Field>
        <Field label="Price paid"><input className="input" inputMode="decimal" value={c.price ?? ''} onChange={(e) => set({ price: num(e.target.value) })} /></Field>
      </div>
      {c.format !== 'ebook' && c.format !== 'audiobook' && (
        <>
          <Field label="Shelf location"><input className="input" value={c.location ?? ''} onChange={(e) => set({ location: e.target.value || undefined })} placeholder="Living room, shelf 2" /></Field>
          <Toggle label="Signed" checked={!!c.signed} onChange={(signed) => set({ signed })} />
          <Field label="Special edition"><input className="input" value={c.specialEdition ?? ''} onChange={(e) => set({ specialEdition: e.target.value || undefined })} placeholder="Sprayed edges, Fairyloot, annotated…" /></Field>
        </>
      )}
      <Field label="Notes"><input className="input" value={c.notes ?? ''} onChange={(e) => set({ notes: e.target.value || undefined })} /></Field>
    </Sheet>
  );
}

export function PreorderSheet({ bookId, preorder, defaultRelease, open, onClose }: { bookId: string; preorder?: Preorder; defaultRelease?: string; open: boolean; onClose: () => void }) {
  const events = useLiveQuery(() => db.events.toArray(), []) ?? [];
  const [p, setP] = useState<Preorder | null>(null);
  useEffect(() => {
    if (open) setP(preorder ? { ...preorder } : { id: uid(), bookId, retailer: '', currency: 'USD', status: 'ordered', releaseDate: defaultRelease, createdAt: Date.now() });
  }, [open, preorder, bookId, defaultRelease]);
  if (!p) return null;
  const set = (x: Partial<Preorder>) => setP({ ...p, ...x });
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={preorder ? 'Edit pre-order' : 'Add a pre-order'}
      footer={
        <div className="flex gap-2">
          {preorder && <button className="btn-danger" aria-label="Delete pre-order" onClick={async () => { if (confirmDelete('this pre-order')) { await db.preorders.delete(p.id); onClose(); } }}><Trash2 size={16} /></button>}
          <button className="btn-primary flex-1" onClick={async () => { await db.preorders.put({ ...p, retailer: p.retailer || 'Unspecified' }); onClose(); }}>Save</button>
        </div>
      }
    >
      <Field label="Where (store / site)"><input className="input" value={p.retailer} onChange={(e) => set({ retailer: e.target.value })} placeholder="Barnes & Noble, indie store, author shop, Beventi…" list="retailers" /></Field>
      <datalist id="retailers">
        {['Barnes & Noble', 'Amazon', 'Bookshop.org', 'Target', 'Books-A-Million', 'Author website', 'Beventi', 'Indie bookstore', 'Fairyloot', 'Illumicrate', 'Owlcrate', 'Apple Books', 'Audible', 'Libro.fm', 'Kobo'].map((r) => <option key={r} value={r} />)}
      </datalist>
      <Field label="Who (seller / author / store name)"><input className="input" value={p.seller ?? ''} onChange={(e) => set({ seller: e.target.value || undefined })} /></Field>
      <Field label="Link"><input className="input" value={p.url ?? ''} onChange={(e) => set({ url: e.target.value || undefined })} placeholder="https://…" /></Field>
      <div className="grid grid-cols-2 gap-2">
        <Field label="Release date (when)"><input type="date" className="input" value={p.releaseDate ?? ''} onChange={(e) => set({ releaseDate: e.target.value || undefined })} /></Field>
        <Field label="Ordered on"><input type="date" className="input" value={p.orderDate ?? ''} onChange={(e) => set({ orderDate: e.target.value || undefined })} /></Field>
        <Field label="Price"><input className="input" inputMode="decimal" value={p.price ?? ''} onChange={(e) => set({ price: num(e.target.value) })} /></Field>
        <Field label="Currency"><input className="input" value={p.currency} onChange={(e) => set({ currency: e.target.value.toUpperCase() })} /></Field>
        <Field label="Order #"><input className="input" value={p.orderNo ?? ''} onChange={(e) => set({ orderNo: e.target.value || undefined })} /></Field>
        <Field label="Format">
          <select className="input" value={p.format ?? ''} onChange={(e) => set({ format: (e.target.value || undefined) as Preorder['format'] })}>
            <option value="">—</option>
            {FORMATS.map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}
          </select>
        </Field>
      </div>
      <p className="label">Status</p>
      <Segmented options={PREORDER_STATUS} value={p.status} onChange={(status) => set({ status })} />
      <div className="mt-3">
        <Field label="Edition"><input className="input" value={p.edition ?? ''} onChange={(e) => set({ edition: e.target.value || undefined })} placeholder="Special edition, sprayed edges, exclusive cover…" /></Field>
        <Toggle label="Signed" checked={!!p.signed} onChange={(signed) => set({ signed })} />
        <Toggle label="Personalized" checked={!!p.personalized} onChange={(personalized) => set({ personalized })} />
        <Field label="Pick up at event">
          <select className="input" value={p.pickupEventId ?? ''} onChange={(e) => set({ pickupEventId: e.target.value || undefined })}>
            <option value="">Shipped / not at an event</option>
            {events.map((ev) => <option key={ev.id} value={ev.id}>{ev.name}</option>)}
          </select>
        </Field>
        <Field label="Notes"><textarea className="input" value={p.notes ?? ''} onChange={(e) => set({ notes: e.target.value || undefined })} /></Field>
      </div>
    </Sheet>
  );
}

export function ReadThroughSheet({ bookId, rt, open, onClose }: { bookId: string; rt?: ReadThrough; open: boolean; onClose: () => void }) {
  const [r, setR] = useState<ReadThrough | null>(null);
  useEffect(() => {
    if (open) setR(rt ? { ...rt } : { id: uid(), bookId, outcome: 'finished', createdAt: Date.now() });
  }, [open, rt, bookId]);
  if (!r) return null;
  const set = (x: Partial<ReadThrough>) => setR({ ...r, ...x });
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={rt ? 'Edit read' : 'Log a read'}
      footer={
        <div className="flex gap-2">
          {rt && <button className="btn-danger" aria-label="Delete read" onClick={async () => { if (confirmDelete('this read-through')) { await db.readThroughs.delete(r.id); onClose(); } }}><Trash2 size={16} /></button>}
          <button className="btn-primary flex-1" onClick={async () => { await db.readThroughs.put(r); onClose(); }}>Save</button>
        </div>
      }
    >
      <p className="label">Outcome</p>
      <Segmented options={OUTCOMES} value={r.outcome} onChange={(outcome) => set({ outcome })} />
      <div className="mt-3 grid grid-cols-2 gap-2">
        <Field label="Started"><input type="date" className="input" value={r.startedAt ?? ''} onChange={(e) => set({ startedAt: e.target.value || undefined })} /></Field>
        <Field label="Finished"><input type="date" className="input" value={r.finishedAt ?? ''} onChange={(e) => set({ finishedAt: e.target.value || undefined })} /></Field>
      </div>
      <p className="label">Rating</p>
      <Stars value={r.rating} onChange={(rating) => set({ rating })} />
      <div className="mt-3">
        <Field label="Review"><textarea className="input min-h-[120px]" value={r.review ?? ''} onChange={(e) => set({ review: e.target.value || undefined })} placeholder="What did you think?" /></Field>
      </div>
    </Sheet>
  );
}

export function NoteSheet({ bookId, note, chapter, open, onClose }: { bookId: string; note?: Note; chapter?: string; open: boolean; onClose: () => void }) {
  const [n, setN] = useState<Note | null>(null);
  const existing = useLiveQuery(() => db.notes.where('bookId').equals(bookId).toArray(), [bookId]) ?? [];
  const known = [...new Set(existing.map((x) => normalizeChapter(x.chapter)).filter((c): c is string => !!c))].sort(compareChapters);
  const next = nextChapter(known);
  useEffect(() => {
    if (open) setN(note ? { ...note } : { id: uid(), bookId, kind: 'note', chapter, text: '', createdAt: Date.now() });
  }, [open, note, bookId, chapter]);
  if (!n) return null;
  const save = async () => {
    await db.notes.put({ ...n, chapter: normalizeChapter(n.chapter) });
    onClose();
  };
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={note ? 'Edit note' : 'Add a note or quote'}
      footer={
        <div className="flex gap-2">
          {note && <button className="btn-danger" aria-label="Delete note" onClick={async () => { if (confirmDelete('this note')) { await db.notes.delete(n.id); onClose(); } }}><Trash2 size={16} /></button>}
          <button className="btn-primary flex-1" disabled={!n.text.trim()} onClick={save}>Save</button>
        </div>
      }
    >
      <Segmented options={[{ id: 'note', label: 'Note' }, { id: 'quote', label: 'Quote' }, { id: 'annotation', label: 'Annotation' }]} value={n.kind} onChange={(kind) => setN({ ...n, kind: kind as Note['kind'] })} />
      <div className="mt-3">
        <Field label="Chapter" hint="Number or name: 12, Prologue, Part 2 · 3. Leave empty for a general note.">
          <input className="input" list="chapter-options" inputMode="text" value={n.chapter ?? ''} onChange={(e) => setN({ ...n, chapter: e.target.value || undefined })} placeholder={next ? `e.g. ${next}` : 'e.g. 1'} />
        </Field>
        <datalist id="chapter-options">
          {[...known, ...(next ? [next] : [])].map((c) => <option key={c} value={c} />)}
        </datalist>
        {(known.length > 0 || next) && (
          <div className="-mt-1 mb-3 flex flex-wrap gap-1.5">
            {[...known.slice(-4), ...(next ? [next] : [])].map((c) => (
              <button key={c} type="button" className={normalizeChapter(n.chapter) === c ? 'chip-on' : 'chip'} onClick={() => setN({ ...n, chapter: c })}>
                {c === next && !known.includes(c) ? `+ ${chapterLabel(c)}` : chapterLabel(c)}
              </button>
            ))}
          </div>
        )}
        <Field label="Page / timestamp"><input className="input" value={n.page ?? ''} onChange={(e) => setN({ ...n, page: e.target.value || undefined })} /></Field>
        <Field label="Text"><textarea className="input min-h-[140px] font-serif" value={n.text} onChange={(e) => setN({ ...n, text: e.target.value })} autoFocus /></Field>
      </div>
    </Sheet>
  );
}
