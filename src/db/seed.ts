import { db, uid } from './db';
import type { BookEvent } from '../lib/types';
import { findOrCreateAuthors, getSetting, setSetting } from './repo';
import { SEED_EVENT_SPECS, SEED_VERSION, type SeedEventSpec } from './eventData';

/** Starter events for 01, with researched 2027 dates, venues and confirmed lineups (see eventData.ts). */
export async function seedEvents(): Promise<BookEvent[]> {
  const now = Date.now();
  const out: BookEvent[] = [];
  for (const spec of SEED_EVENT_SPECS) {
    out.push({
      ...spec.event,
      id: uid(),
      authorIds: await findOrCreateAuthors(spec.lineup),
      bookIds: [],
      source: 'seed',
      status: 'interested',
      createdAt: now,
    });
  }
  return out;
}

export async function seedIfEmpty() {
  if (await getSetting('seeded', false)) return;
  await db.transaction('rw', [db.events, db.authors, db.settings], async () => {
    await db.events.bulkAdd(await seedEvents());
    await setSetting('seeded', true);
    await setSetting('seedVersion', SEED_VERSION);
  });
}

const untouched = (current: string | undefined, v1: string | undefined) => !current || current === v1;

/** The patch that brings one v1-seeded event up to date without overwriting anything she changed. */
export function upgradePatch(e: BookEvent, spec: SeedEventSpec, lineupIds: string[]): Partial<BookEvent> {
  const s = spec.event;
  const patch: Partial<BookEvent> = {};
  if (e.name === spec.v1Name) patch.name = s.name;
  if (untouched(e.city, spec.v1.city)) patch.city = s.city;
  if (untouched(e.venue, spec.v1.venue)) patch.venue = s.venue;
  if (!e.address && s.address) patch.address = s.address;
  if (untouched(e.notes, spec.v1.notes)) patch.notes = s.notes;
  if (e.dateTBD || !e.start) Object.assign(patch, { start: s.start, end: s.end, dateTBD: s.dateTBD });
  if (!e.ticketUrl && s.ticketUrl) patch.ticketUrl = s.ticketUrl;
  if (!e.sourceUrl && s.sourceUrl) patch.sourceUrl = s.sourceUrl;
  if (e.price == null && s.price != null) patch.price = s.price;
  if (!e.verified && s.verified) patch.verified = true;
  const merged = [...new Set([...e.authorIds, ...lineupIds])];
  if (merged.length !== e.authorIds.length) patch.authorIds = merged;
  return patch;
}

/** Upgrades seeded events on phones that installed an older seed. Idempotent; never re-adds an event she deleted. */
export async function refreshSeedEvents() {
  if (!(await getSetting('seeded', false))) return;
  if ((await getSetting('seedVersion', 1)) >= SEED_VERSION) return;
  await db.transaction('rw', [db.events, db.authors, db.settings], async () => {
    const seeded = (await db.events.toArray()).filter((e) => e.source === 'seed');
    const claimed = new Set<string>();
    // Match by name first; for events she renamed, fall back to the v1 city when exactly one unclaimed seed event has it.
    const byName = (spec: SeedEventSpec) => seeded.find((x) => !claimed.has(x.id) && (x.name === spec.v1Name || x.name === spec.event.name));
    const byCity = (spec: SeedEventSpec) => {
      const named = new Set(SEED_EVENT_SPECS.flatMap((s) => [s.v1Name, s.event.name]));
      const hits = seeded.filter((x) => !claimed.has(x.id) && !named.has(x.name) && x.city === spec.v1.city);
      return hits.length === 1 ? hits[0] : undefined;
    };
    const matches = new Map<SeedEventSpec, BookEvent>();
    for (const spec of SEED_EVENT_SPECS) {
      const e = byName(spec);
      if (e) { matches.set(spec, e); claimed.add(e.id); }
    }
    for (const spec of SEED_EVENT_SPECS) {
      if (matches.has(spec)) continue;
      const e = byCity(spec);
      if (e) { matches.set(spec, e); claimed.add(e.id); }
    }
    for (const spec of SEED_EVENT_SPECS) {
      const e = matches.get(spec);
      if (!e) continue;
      const patch = upgradePatch(e, spec, await findOrCreateAuthors(spec.lineup));
      if (Object.keys(patch).length) await db.events.update(e.id, patch);
    }
    await setSetting('seedVersion', SEED_VERSION);
  });
}
