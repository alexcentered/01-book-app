import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { CalendarDays, ExternalLink, Pencil, Plus, Star, Trash2 } from 'lucide-react';
import { db } from '../db/db';
import { deleteAuthor, mergeAuthors } from '../db/repo';
import type { Author, Book } from '../lib/types';
import { prettyRange } from '../lib/dates';
import { Cover, Empty, Field, PageHeader, Sheet, confirmDelete } from '../components/ui';
import { Initials } from './Authors';
import { AvailableHere } from './Planner';
import { plannerLink } from '../lib/offerings';
import { eventTags } from '../lib/lineups';

/** Groups answer "what do I have from this author, what am I missing, what's coming". */
function group(books: Book[], owned: Set<string>, pre: Set<string>) {
  const g: Record<string, Book[]> = { 'Pre-ordered': [], Reading: [], 'Read': [], 'Own, not read yet': [], 'Want to read': [], Undecided: [], "Don't own": [] };
  for (const b of books) {
    if (pre.has(b.id)) g['Pre-ordered'].push(b);
    else if (b.shelf === 'reading' || b.shelf === 'paused') g.Reading.push(b);
    else if (b.shelf === 'read' || b.shelf === 'dnf') g['Read'].push(b);
    else if (owned.has(b.id)) g['Own, not read yet'].push(b);
    else if (b.shelf === 'tbr' || b.shelf === 'up-next') g['Want to read'].push(b);
    else if (b.shelf === 'undecided') g.Undecided.push(b);
    else g["Don't own"].push(b);
  }
  return Object.entries(g).filter(([, v]) => v.length);
}

export default function AuthorDetail() {
  const { id = '' } = useParams();
  const nav = useNavigate();
  const author = useLiveQuery(() => db.authors.get(id), [id]);
  const books = useLiveQuery(() => db.books.where('authorIds').equals(id).toArray(), [id]) ?? [];
  const events = useLiveQuery(() => db.events.where('authorIds').equals(id).toArray(), [id]) ?? [];
  const allEvents = useLiveQuery(() => db.events.toArray(), []) ?? [];
  const offerings = useLiveQuery(() => db.offerings.where('authorIds').equals(id).toArray(), [id]) ?? [];
  const extra = useLiveQuery(async () => {
    const ids = (await db.books.where('authorIds').equals(id).toArray()).map((b) => b.id);
    const copies = await db.copies.where('bookId').anyOf(ids).toArray();
    const pres = await db.preorders.where('bookId').anyOf(ids).toArray();
    return {
      owned: new Set(copies.filter((c) => c.ownership === 'owned').map((c) => c.bookId)),
      pre: new Set(pres.filter((p) => p.status !== 'cancelled' && p.status !== 'delivered').map((p) => p.bookId)),
    };
  }, [id]);
  const [editing, setEditing] = useState(false);

  if (author === undefined) return null;
  if (author === null) return <Empty title="Author not found" />;
  const groups = extra ? group(books, extra.owned, extra.pre) : [];

  return (
    <div>
      <PageHeader back title="" right={<button className="rounded-full p-2 active:bg-sunk" aria-label="Edit author" onClick={() => setEditing(true)}><Pencil size={20} /></button>} />
      <div className="flex flex-col items-center px-4 text-center">
        <Initials name={author.name} url={author.photoUrl} size={88} />
        <h1 className="mt-2 font-serif text-2xl font-semibold">{author.name}</h1>
        <p className="text-sm text-muted">
          {books.length} book{books.length === 1 ? '' : 's'} in your catalog · {books.filter((b) => b.shelf === 'read').length} read
        </p>
        <div className="mt-3 flex gap-2">
          <button className={author.followed ? 'btn-primary' : 'btn-ghost'} onClick={() => db.authors.update(id, { followed: !author.followed })}>
            <Star size={16} fill={author.followed ? 'currentColor' : 'none'} /> {author.followed ? 'Following' : 'Follow'}
          </button>
          <button className="btn-ghost" onClick={() => nav(`/add`, { state: { q: author.name } })}><Plus size={16} /> Add a book</button>
        </div>
        {author.links.length > 0 && (
          <div className="mt-3 flex flex-wrap justify-center gap-1.5">
            {author.links.map((l) => (
              <a key={l.url} href={l.url} target="_blank" rel="noreferrer" className="chip"><ExternalLink size={12} /> {l.label}</a>
            ))}
          </div>
        )}
        {author.bio && <p className="mt-3 text-sm leading-relaxed">{author.bio}</p>}
        {author.notes && <p className="mt-2 rounded-xl bg-sunk p-3 text-left text-sm">{author.notes}</p>}
      </div>

      {groups.map(([title, list]) => (
        <section key={title} className="mt-6">
          <h2 className="section-title mb-2 px-4">{title} <span className="text-sm text-muted">{list.length}</span></h2>
          <div className="no-scrollbar flex gap-3 overflow-x-auto px-4">
            {list.map((b) => (
              <Link key={b.id} to={`/book/${b.id}`} className="w-24 shrink-0">
                <Cover book={b} size="md" />
                <div className="mt-1 line-clamp-2 text-xs font-semibold">{b.title}</div>
                {b.series && <div className="truncate text-[11px] text-muted">{b.series}{b.seriesIndex != null ? ` #${b.seriesIndex}` : ''}</div>}
              </Link>
            ))}
          </div>
        </section>
      ))}

      <section className="mt-6 px-4">
        <h2 className="section-title mb-2">Events</h2>
        {events.length === 0 ? (
          <p className="text-sm text-muted">Not on any event lineup yet. Add them from an event's page.</p>
        ) : (
          events.map((e) => (
            <Link key={e.id} to={`/event/${e.id}`} className="mb-2 flex items-center gap-3 rounded-xl bg-card p-3">
              <CalendarDays size={18} className="text-accent" />
              <div className="text-sm">
                <div className="font-semibold">{e.name}</div>
                <div className="text-xs text-muted">{[e.city, e.dateTBD ? 'Date TBD' : prettyRange(e.start, e.end)].filter(Boolean).join(' · ')}</div>
              </div>
            </Link>
          ))
        )}
      </section>

      {offerings.length > 0 && (
        <section className="card mx-4 mt-4 p-4" aria-label="Available at events">
          <h2 className="section-title mb-2">Available at events</h2>
          <AvailableHere
            items={offerings}
            link={plannerLink([...new Set(offerings.flatMap((o) => o.eventIds))], author.name)}
            nameOf={(a) => (a === id ? author.name : '')}
            tags={eventTags(allEvents)}
          />
        </section>
      )}

      {editing && <AuthorEditSheet author={author} onClose={() => setEditing(false)} onDeleted={() => nav('/authors')} />}
    </div>
  );
}

function AuthorEditSheet({ author, onClose, onDeleted }: { author: Author; onClose: () => void; onDeleted: () => void }) {
  const others = useLiveQuery(() => db.authors.toArray(), []) ?? [];
  const [a, setA] = useState<Author>(author);
  const [linkLabel, setLinkLabel] = useState('');
  const [linkUrl, setLinkUrl] = useState('');
  const [mergeId, setMergeId] = useState('');
  useEffect(() => setA(author), [author]);
  const set = (p: Partial<Author>) => setA({ ...a, ...p });
  return (
    <Sheet
      open
      onClose={onClose}
      title="Edit author"
      footer={
        <div className="flex gap-2">
          <button className="btn-danger" aria-label="Delete author" onClick={async () => { if (confirmDelete(`${author.name} (books stay)`)) { await deleteAuthor(author.id); onDeleted(); } }}><Trash2 size={16} /></button>
          <button className="btn-primary flex-1" onClick={async () => { await db.authors.put(a); onClose(); }}>Save</button>
        </div>
      }
    >
      <Field label="Name"><input className="input" value={a.name} onChange={(e) => set({ name: e.target.value })} /></Field>
      <Field label="Photo URL"><input className="input" value={a.photoUrl ?? ''} onChange={(e) => set({ photoUrl: e.target.value || undefined })} /></Field>
      <Field label="Bio"><textarea className="input min-h-[80px]" value={a.bio ?? ''} onChange={(e) => set({ bio: e.target.value || undefined })} /></Field>
      <Field label="My notes"><textarea className="input min-h-[60px]" value={a.notes ?? ''} onChange={(e) => set({ notes: e.target.value || undefined })} /></Field>
      <p className="label">Links (website, Instagram, TikTok, newsletter, shop)</p>
      {a.links.map((l, i) => (
        <div key={i} className="mb-1.5 flex items-center gap-2 text-sm">
          <span className="font-semibold">{l.label}</span>
          <span className="min-w-0 flex-1 truncate text-muted">{l.url}</span>
          <button className="text-ember" aria-label="Remove link" onClick={() => set({ links: a.links.filter((_, j) => j !== i) })}><Trash2 size={14} /></button>
        </div>
      ))}
      <div className="mb-4 flex gap-2">
        <input className="input w-28" placeholder="Label" value={linkLabel} onChange={(e) => setLinkLabel(e.target.value)} />
        <input className="input" placeholder="https://…" value={linkUrl} onChange={(e) => setLinkUrl(e.target.value)} />
        <button className="btn-ghost px-3" aria-label="Add link" onClick={() => { if (linkUrl) { set({ links: [...a.links, { label: linkLabel || 'Link', url: linkUrl }] }); setLinkLabel(''); setLinkUrl(''); } }}><Plus size={16} /></button>
      </div>
      <Field label="Merge a duplicate into this author" hint="Imports can create 'Emily Henry' and 'Henry, Emily'. Merge moves all books and events here.">
        <div className="flex gap-2">
          <select className="input" value={mergeId} onChange={(e) => setMergeId(e.target.value)}>
            <option value="">Choose duplicate…</option>
            {others.filter((o) => o.id !== author.id).sort((x, y) => x.name.localeCompare(y.name)).map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
          </select>
          <button className="btn-ghost" disabled={!mergeId} onClick={async () => { await mergeAuthors(author.id, mergeId); setMergeId(''); }}>Merge</button>
        </div>
      </Field>
    </Sheet>
  );
}
