import { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Play, Trash2 } from 'lucide-react';
import { db, uid } from '../db/db';
import { ensureReadThrough, setSetting, setShelf } from '../db/repo';
import type { Book, Mode, PosUnit, Session } from '../lib/types';
import { MODES, formatLabel, sourceLabel } from '../lib/labels';
import { useActiveSession } from '../lib/hooks';
import { fromLocalInput, toLocalInput } from '../lib/dates';
import { positionPercent } from '../lib/progress';
import { Field, Segmented, Sheet, confirmDelete } from './ui';

const UNITS: { id: PosUnit; label: string }[] = [
  { id: 'page', label: 'Page' },
  { id: 'percent', label: '%' },
  { id: 'minute', label: 'Minute' },
];

export const defaultUnit = (m: Mode): PosUnit => (m === 'audio' ? 'minute' : m === 'digital' ? 'percent' : 'page');

const modeForFormat = (f?: string): Mode | undefined =>
  f === 'audiobook' ? 'audio' : f === 'ebook' ? 'digital' : f === 'paperback' || f === 'hardcover' ? 'paper' : undefined;

async function lastPosition(bookId: string, unit: PosUnit): Promise<number | undefined> {
  const ss = await db.sessions.where('bookId').equals(bookId).toArray();
  return ss
    .filter((s) => s.unit === unit && s.endPos != null)
    .sort((a, b) => (b.end ?? b.start) - (a.end ?? a.start))[0]?.endPos;
}

export function StartSessionSheet({ book, open, onClose }: { book: Book; open: boolean; onClose: () => void }) {
  const copies = useLiveQuery(() => db.copies.where('bookId').equals(book.id).toArray(), [book.id]) ?? [];
  const [, setActive] = useActiveSession();
  const [mode, setMode] = useState<Mode>('paper');
  const [copyId, setCopyId] = useState<string>('');
  const [unit, setUnit] = useState<PosUnit>('page');
  const [startPos, setStartPos] = useState<string>('');
  const [speed, setSpeed] = useState('1');

  useEffect(() => {
    if (!open) return;
    const first = copies[0];
    const m = modeForFormat(first?.format) ?? 'paper';
    setMode(m);
    setCopyId(first?.id ?? '');
    setUnit(defaultUnit(m));
  }, [open, copies.length]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!open) return;
    lastPosition(book.id, unit).then((p) => setStartPos(p != null ? String(p) : '0'));
  }, [open, unit, book.id]);

  const start = async () => {
    const rt = await ensureReadThrough(book.id);
    if (book.shelf !== 'reading') await setShelf(book.id, 'reading');
    await setActive({
      bookId: book.id,
      mode,
      copyId: copyId || undefined,
      start: Date.now(),
      unit,
      startPos: startPos === '' ? undefined : Number(startPos),
      speed: mode === 'audio' || mode === 'immersive' ? Number(speed) || 1 : undefined,
    });
    await setSetting('activeReadThrough', rt.id);
    onClose();
  };

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Start reading"
      footer={
        <button className="btn-primary w-full" onClick={start}>
          <Play size={16} fill="currentColor" /> Start timer
        </button>
      }
    >
      <Field label="How are you reading?">
        <div className="grid grid-cols-2 gap-2">
          {MODES.map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => {
                setMode(m.id);
                setUnit(defaultUnit(m.id));
              }}
              className={`rounded-xl border p-3 text-left ${mode === m.id ? 'border-accent bg-accent/10' : 'border-line bg-card'}`}
            >
              <div className="font-semibold">{m.label}</div>
              <div className="text-xs text-muted">{m.hint}</div>
            </button>
          ))}
        </div>
      </Field>
      {copies.length > 0 && (
        <Field label="Which copy">
          <select className="input" value={copyId} onChange={(e) => setCopyId(e.target.value)}>
            <option value="">Not specified</option>
            {copies.map((c) => (
              <option key={c.id} value={c.id}>
                {formatLabel(c.format)} · {sourceLabel(c.source)}
              </option>
            ))}
          </select>
        </Field>
      )}
      <Field label="Track position by">
        <Segmented options={UNITS} value={unit} onChange={setUnit} />
      </Field>
      <Field label={`Starting ${unit}`} hint="Pre-filled from where you left off.">
        <input className="input" inputMode="decimal" value={startPos} onChange={(e) => setStartPos(e.target.value)} placeholder="0" />
      </Field>
      {(mode === 'audio' || mode === 'immersive') && (
        <Field label="Playback speed">
          <Segmented
            options={['1', '1.25', '1.5', '1.75', '2', '2.5', '3'].map((s) => ({ id: s, label: `${s}x` }))}
            value={speed}
            onChange={setSpeed}
          />
        </Field>
      )}
    </Sheet>
  );
}

export function StopSessionSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [active, setActive] = useActiveSession();
  const book = useLiveQuery(() => (active ? db.books.get(active.bookId) : undefined), [active?.bookId]);
  const [endPos, setEndPos] = useState('');
  const [notes, setNotes] = useState('');
  const [finished, setFinished] = useState(false);

  useEffect(() => {
    if (open) {
      setEndPos(active?.startPos != null ? String(active.startPos) : '');
      setNotes('');
      setFinished(false);
    }
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!active) return null;
  const pct = book ? positionPercent(endPos === '' ? undefined : Number(endPos), active.unit, book) : undefined;

  const save = async () => {
    const rt = await ensureReadThrough(active.bookId);
    const s: Session = {
      id: uid(),
      bookId: active.bookId,
      readThroughId: rt.id,
      copyId: active.copyId,
      mode: active.mode,
      start: active.start,
      end: Date.now(),
      unit: active.unit,
      startPos: active.startPos,
      endPos: endPos === '' ? undefined : Number(endPos),
      speed: active.speed,
      notes: notes || undefined,
    };
    await db.sessions.add(s);
    await setActive(null);
    if (finished) await setShelf(active.bookId, 'read');
    onClose();
  };

  const discard = async () => {
    if (!window.confirm('Discard this session without saving?')) return;
    await setActive(null);
    onClose();
  };

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Log this session"
      footer={
        <div className="flex gap-2">
          <button className="btn-ghost" onClick={discard}>
            Discard
          </button>
          <button className="btn-primary flex-1" onClick={save}>
            Save session
          </button>
        </div>
      }
    >
      <p className="mb-3 text-sm text-muted">{book?.title}</p>
      <Field label={`Where did you stop? (${active.unit})`} hint={pct != null ? `${Math.round(pct)}% of the book` : undefined}>
        <input className="input" inputMode="decimal" value={endPos} onChange={(e) => setEndPos(e.target.value)} autoFocus />
      </Field>
      <Field label="Session notes">
        <textarea className="input min-h-[80px]" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Thoughts, feelings, screaming into the void…" />
      </Field>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={finished} onChange={(e) => setFinished(e.target.checked)} className="h-5 w-5 accent-[rgb(var(--accent))]" />
        I finished the book
      </label>
    </Sheet>
  );
}

/** Add a past session or edit/delete an existing one: start/stop times, mode, positions, all editable. */
export function SessionEditSheet({ book, session, open, onClose }: { book: Book; session?: Session; open: boolean; onClose: () => void }) {
  const copies = useLiveQuery(() => db.copies.where('bookId').equals(book.id).toArray(), [book.id]) ?? [];
  const [s, setS] = useState<Session | null>(null);

  useEffect(() => {
    if (!open) return;
    const now = Date.now();
    setS(session ? { ...session } : { id: uid(), bookId: book.id, mode: 'paper', unit: 'page', start: now - 30 * 60000, end: now });
  }, [open, session, book.id]);

  if (!s) return null;
  const set = (p: Partial<Session>) => setS({ ...s, ...p });
  const num = (v: string) => (v === '' ? undefined : Number(v));

  const save = async () => {
    if (s.end != null && s.end < s.start) return alert('Stop time is before start time.');
    if (!s.readThroughId) s.readThroughId = (await ensureReadThrough(book.id)).id;
    await db.sessions.put(s);
    onClose();
  };
  const remove = async () => {
    if (!confirmDelete('this session')) return;
    await db.sessions.delete(s.id);
    onClose();
  };

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={session ? 'Edit session' : 'Add a past session'}
      footer={
        <div className="flex gap-2">
          {session && (
            <button className="btn-danger" onClick={remove} aria-label="Delete session">
              <Trash2 size={16} />
            </button>
          )}
          <button className="btn-primary flex-1" onClick={save}>
            Save
          </button>
        </div>
      }
    >
      <Field label="Mode">
        <Segmented options={MODES.map((m) => ({ id: m.id, label: m.label }))} value={s.mode} onChange={(mode) => set({ mode })} />
      </Field>
      <div className="grid grid-cols-2 gap-2">
        <Field label="Started">
          <input type="datetime-local" className="input text-sm" value={toLocalInput(s.start)} onChange={(e) => set({ start: fromLocalInput(e.target.value) })} />
        </Field>
        <Field label="Stopped">
          <input type="datetime-local" className="input text-sm" value={s.end ? toLocalInput(s.end) : ''} onChange={(e) => set({ end: e.target.value ? fromLocalInput(e.target.value) : undefined })} />
        </Field>
      </div>
      <Field label="Position unit">
        <Segmented options={UNITS} value={s.unit} onChange={(unit) => set({ unit })} />
      </Field>
      <div className="grid grid-cols-2 gap-2">
        <Field label="From">
          <input className="input" inputMode="decimal" value={s.startPos ?? ''} onChange={(e) => set({ startPos: num(e.target.value) })} />
        </Field>
        <Field label="To">
          <input className="input" inputMode="decimal" value={s.endPos ?? ''} onChange={(e) => set({ endPos: num(e.target.value) })} />
        </Field>
      </div>
      {copies.length > 0 && (
        <Field label="Copy">
          <select className="input" value={s.copyId ?? ''} onChange={(e) => set({ copyId: e.target.value || undefined })}>
            <option value="">Not specified</option>
            {copies.map((c) => (
              <option key={c.id} value={c.id}>
                {formatLabel(c.format)} · {sourceLabel(c.source)}
              </option>
            ))}
          </select>
        </Field>
      )}
      {(s.mode === 'audio' || s.mode === 'immersive') && (
        <Field label="Playback speed">
          <input className="input" inputMode="decimal" value={s.speed ?? ''} onChange={(e) => set({ speed: num(e.target.value) })} placeholder="1.0" />
        </Field>
      )}
      <Field label="Notes">
        <textarea className="input min-h-[70px]" value={s.notes ?? ''} onChange={(e) => set({ notes: e.target.value || undefined })} />
      </Field>
    </Sheet>
  );
}
