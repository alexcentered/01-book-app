import type { BookEvent, Offering } from './types';
import { uid } from '../db/db';

const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/,/g, '\\,').replace(/;/g, '\\;');
const ymd = (iso: string) => iso.replace(/-/g, '');

function addDays(iso: string, n: number): string {
  const d = new Date(`${iso}T12:00:00`);
  d.setDate(d.getDate() + n);
  return d.toISOString().slice(0, 10);
}

/** All-day (or timed) VEVENTs; events with TBD dates are skipped because calendars need a date. */
export function eventsToICS(events: BookEvent[], authorName: (id: string) => string = () => ''): string {
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//01-book-app//Book Events//EN', 'CALSCALE:GREGORIAN'];
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
  for (const e of events) {
    if (e.dateTBD || !e.start || e.start.length < 10) continue;
    lines.push('BEGIN:VEVENT', `UID:${e.id}@dogear`, `DTSTAMP:${stamp}`);
    if (e.startTime) {
      lines.push(`DTSTART:${ymd(e.start)}T${e.startTime.replace(':', '')}00`);
      lines.push(`DTEND:${ymd(e.end ?? e.start)}T${e.startTime.replace(':', '')}00`);
    } else {
      lines.push(`DTSTART;VALUE=DATE:${ymd(e.start)}`, `DTEND;VALUE=DATE:${ymd(addDays(e.end ?? e.start, 1))}`);
    }
    lines.push(`SUMMARY:${esc(e.name)}`);
    const loc = [e.venue, e.address, e.city].filter(Boolean).join(', ');
    if (loc) lines.push(`LOCATION:${esc(loc)}`);
    const lineup = e.authorIds.map(authorName).filter(Boolean).join(', ');
    const desc = [lineup && `Authors: ${lineup}`, e.notes].filter(Boolean).join('\n');
    if (desc) lines.push(`DESCRIPTION:${esc(desc)}`);
    if (e.ticketUrl) lines.push(`URL:${e.ticketUrl}`);
    lines.push('END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return lines.join('\r\n');
}

/**
 * Order-deadline reminders: one all-day event per orders-close date for items she wants (or might want)
 * and hasn't ordered, with alerts 3 days and 1 day before.
 */
export function offeringsToICS(
  items: Offering[],
  authorName: (id: string) => string = () => '',
  eventName: (id: string) => string = () => '',
): string {
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//01-book-app//Pre-order deadlines//EN', 'CALSCALE:GREGORIAN', 'X-WR-CALNAME:Pre-order deadlines'];
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
  const due = items.filter(
    (o) => (o.interest === 'want' || o.interest === 'maybe') && !o.preorderId && !o.orderedAt && o.status === 'available' && o.ordersClose && o.ordersClose.length >= 10,
  );
  const byDate = new Map<string, Offering[]>();
  for (const o of due) byDate.set(o.ordersClose!, [...(byDate.get(o.ordersClose!) ?? []), o]);
  for (const [date, list] of [...byDate.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    const first = list[0];
    const by = first.authorIds.map(authorName).filter(Boolean).join(', ');
    const summary =
      list.length === 1 ? `Order by today: ${first.title}${by ? ` (${by})` : ''}` : `Order by today: ${list.length} pre-orders`;
    const desc = list
      .map((o) => {
        const who = o.authorIds.map(authorName).filter(Boolean).join(', ');
        const where = o.eventIds.map(eventName).filter(Boolean).join(', ');
        const price = o.price != null ? ` · $${o.price.toFixed(2)}` : '';
        return `${o.interest === 'maybe' ? '(maybe) ' : ''}${o.title}${who ? ` by ${who}` : ''}${o.edition ? ` · ${o.edition}` : ''}${price}${where ? ` · for ${where}` : ''}${o.orderUrl ? `\n  ${o.orderUrl}` : ''}`;
      })
      .join('\n');
    lines.push(
      'BEGIN:VEVENT',
      `UID:deadline-${date}@01-book-app`,
      `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${ymd(date)}`,
      `DTEND;VALUE=DATE:${ymd(addDays(date, 1))}`,
      `SUMMARY:${esc(summary)}`,
      `DESCRIPTION:${esc(desc)}`,
    );
    if (list.length === 1 && first.orderUrl) lines.push(`URL:${first.orderUrl}`);
    for (const [trigger, label] of [['-P3D', 'in 3 days'], ['-P1D', 'tomorrow']] as const) {
      lines.push('BEGIN:VALARM', 'ACTION:DISPLAY', `TRIGGER:${trigger}`, `DESCRIPTION:${esc(`Pre-order deadline ${label}: ${summary.replace('Order by today: ', '')}`)}`, 'END:VALARM');
    }
    lines.push('END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return lines.join('\r\n');
}

function unfold(text: string): string[] {
  return text.replace(/\r\n[ \t]/g, '').replace(/\n[ \t]/g, '').split(/\r?\n/);
}

const unesc = (s: string) => s.replace(/\\n/gi, '\n').replace(/\\([,;\\])/g, '$1');

function icsDate(v: string): { date?: string; time?: string } {
  const m = v.match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2}))?/);
  if (!m) return {};
  return { date: `${m[1]}-${m[2]}-${m[3]}`, time: m[4] ? `${m[4]}:${m[5]}` : undefined };
}

/** Parse an .ics file (e.g. "Add to calendar" downloads from event sites) into draft events. */
export function parseICS(text: string): BookEvent[] {
  const out: BookEvent[] = [];
  let cur: Record<string, { value: string; params: string }> | null = null;
  for (const line of unfold(text)) {
    if (line === 'BEGIN:VEVENT') cur = {};
    else if (line === 'END:VEVENT' && cur) {
      const s = icsDate(cur.DTSTART?.value ?? '');
      let e = icsDate(cur.DTEND?.value ?? '');
      if (e.date && cur.DTEND?.params.includes('VALUE=DATE') && e.date !== s.date) e = { date: addDays(e.date, -1) };
      const loc = cur.LOCATION ? unesc(cur.LOCATION.value) : '';
      const parts = loc.split(',').map((x) => x.trim()).filter(Boolean);
      out.push({
        id: uid(),
        name: unesc(cur.SUMMARY?.value ?? 'Untitled event'),
        venue: parts.length > 1 ? parts[0] : undefined,
        city: parts.length > 1 ? parts.slice(-2).join(', ') : parts[0],
        address: parts.length > 2 ? parts.slice(1, -2).join(', ') || undefined : undefined,
        start: s.date,
        end: e.date && e.date !== s.date ? e.date : undefined,
        startTime: s.time,
        dateTBD: !s.date,
        ticketUrl: cur.URL?.value,
        status: 'interested',
        authorIds: [],
        bookIds: [],
        source: 'ics',
        verified: true,
        notes: cur.DESCRIPTION ? unesc(cur.DESCRIPTION.value) : undefined,
        createdAt: Date.now(),
      });
      cur = null;
    } else if (cur) {
      const i = line.indexOf(':');
      if (i < 0) continue;
      const [name, ...params] = line.slice(0, i).split(';');
      cur[name.toUpperCase()] = { value: line.slice(i + 1), params: params.join(';').toUpperCase() };
    }
  }
  return out;
}

/** Pre-fill an event from a pasted link without fetching it (event sites' terms forbid scraping). */
export function draftFromLink(url: string): Partial<BookEvent> {
  try {
    const u = new URL(url.trim());
    const slug = u.pathname.split('/').filter(Boolean).pop() ?? '';
    const name = decodeURIComponent(slug)
      .replace(/[-_]+/g, ' ')
      .replace(/\b[0-9a-f]{6,}\b/gi, '')
      .replace(/\s+/g, ' ')
      .trim()
      .replace(/\b\w/g, (c) => c.toUpperCase());
    return { name: name || u.hostname, ticketUrl: u.toString(), sourceUrl: u.toString(), source: 'link' };
  } catch {
    return {};
  }
}

export function download(filename: string, content: string | Blob, type = 'text/plain') {
  const blob = typeof content === 'string' ? new Blob([content], { type }) : content;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    URL.revokeObjectURL(a.href);
    a.remove();
  }, 1000);
}

/** Use the iOS share sheet (Save to Files, AirDrop, Messages) when available, else download. */
export async function shareOrDownload(filename: string, content: string | Blob, type: string) {
  const blob = typeof content === 'string' ? new Blob([content], { type }) : content;
  const file = new File([blob], filename, { type });
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: filename });
      return;
    } catch (e) {
      if ((e as Error).name === 'AbortError') return;
    }
  }
  download(filename, blob, type);
}
