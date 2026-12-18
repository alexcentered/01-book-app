import { useEffect, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { db, uid } from '../db/db';
import type { BookEvent } from '../lib/types';
import { EVENT_STATUS } from '../lib/labels';
import { Field, PageHeader, Segmented, Toggle } from '../components/ui';

const blank = (): BookEvent => ({
  id: uid(),
  name: '',
  dateTBD: false,
  status: 'interested',
  authorIds: [],
  bookIds: [],
  source: 'manual',
  verified: true,
  createdAt: Date.now(),
});

export default function EventEdit() {
  const { id } = useParams();
  const nav = useNavigate();
  const loc = useLocation();
  const [e, setE] = useState<BookEvent | null>(null);

  useEffect(() => {
    if (id) db.events.get(id).then((x) => setE(x ?? blank()));
    else setE({ ...blank(), ...((loc.state as { draft?: Partial<BookEvent> })?.draft ?? {}) });
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!e) return null;
  const set = (p: Partial<BookEvent>) => setE({ ...e, ...p });
  const save = async () => {
    if (!e.name.trim()) return alert('Give the event a name.');
    const clean = { ...e, dateTBD: e.dateTBD || !e.start };
    await db.events.put(clean);
    nav(`/event/${e.id}`, { replace: true });
  };

  return (
    <div>
      <PageHeader back title={id ? 'Edit event' : 'New event'} right={<button className="btn-primary" onClick={save}>Save</button>} />
      <div className="px-4">
        <Field label="Name"><input className="input" value={e.name} onChange={(x) => set({ name: x.target.value })} placeholder="Black Romance Book Fest" autoFocus={!id} /></Field>
        <Toggle label="Date not announced yet (TBD)" checked={e.dateTBD} onChange={(dateTBD) => set({ dateTBD })} />
        {!e.dateTBD && (
          <div className="grid grid-cols-2 gap-2">
            <Field label="Start date"><input type="date" className="input" value={e.start ?? ''} onChange={(x) => set({ start: x.target.value || undefined })} /></Field>
            <Field label="End date"><input type="date" className="input" value={e.end ?? ''} onChange={(x) => set({ end: x.target.value || undefined })} /></Field>
            <Field label="Start time"><input type="time" className="input" value={e.startTime ?? ''} onChange={(x) => set({ startTime: x.target.value || undefined })} /></Field>
          </div>
        )}
        <Field label="City"><input className="input" value={e.city ?? ''} onChange={(x) => set({ city: x.target.value || undefined })} placeholder="Atlanta, GA" /></Field>
        <Field label="Venue"><input className="input" value={e.venue ?? ''} onChange={(x) => set({ venue: x.target.value || undefined })} /></Field>
        <Field label="Address"><input className="input" value={e.address ?? ''} onChange={(x) => set({ address: x.target.value || undefined })} /></Field>
        <div className="grid grid-cols-2 gap-2">
          <Field label="Ticket price"><input className="input" inputMode="decimal" value={e.price ?? ''} onChange={(x) => set({ price: x.target.value === '' ? undefined : Number(x.target.value) })} /></Field>
          <Field label="Priority">
            <select className="input" value={e.priority ?? 'normal'} onChange={(x) => set({ priority: x.target.value as BookEvent['priority'] })}>
              <option value="high">High</option>
              <option value="normal">Normal</option>
              <option value="low">Low</option>
            </select>
          </Field>
        </div>
        <Field label="Tickets / event link"><input className="input" value={e.ticketUrl ?? ''} onChange={(x) => set({ ticketUrl: x.target.value || undefined })} placeholder="https://…" /></Field>
        <p className="label">My status</p>
        <Segmented options={EVENT_STATUS} value={e.status} onChange={(status) => set({ status })} />
        <div className="mt-3">
          <Toggle label="Details verified (from organizer)" checked={e.verified} onChange={(verified) => set({ verified })} />
          <Field label="Notes"><textarea className="input min-h-[100px]" value={e.notes ?? ''} onChange={(x) => set({ notes: x.target.value || undefined })} placeholder="Parking, who I'm going with, what to wear, tote bag…" /></Field>
        </div>
        <p className="mb-6 text-xs text-muted">Add the author lineup and books to bring from the event page after saving.</p>
      </div>
    </div>
  );
}
