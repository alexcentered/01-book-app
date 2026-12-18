import { beforeEach, describe, expect, it } from 'vitest';
import { db, TABLES, uid } from './db';
import { getSetting, setSetting } from './repo';
import { refreshSeedEvents, seedIfEmpty } from './seed';
import { BRBF_2027_AUTHORS, SEED_EVENT_SPECS, SEED_VERSION } from './eventData';
import type { BookEvent } from '../lib/types';
import { lineupRows } from '../lib/lineups';

async function reset() {
  await db.transaction('rw', TABLES.map((t) => db.table(t)), async () => {
    for (const t of TABLES) await db.table(t).clear();
  });
}

/** What a phone that installed the first release holds: four TBD placeholders with no lineups. */
async function installV1() {
  const base = { authorIds: [], bookIds: [], dateTBD: true, verified: false, source: 'seed' as const, status: 'interested' as const, createdAt: 1 };
  const v1: BookEvent[] = SEED_EVENT_SPECS.map((s) => ({ ...base, id: uid(), name: s.v1Name, city: s.v1.city, venue: s.v1.venue, notes: s.v1.notes, priority: s.event.priority }));
  await db.events.bulkAdd(v1);
  await setSetting('seeded', true);
  return v1;
}

describe('event seed', () => {
  beforeEach(reset);

  it('fresh install gets dated events with confirmed lineups', async () => {
    await seedIfEmpty();
    const events = await db.events.toArray();
    expect(events.map((e) => e.name).sort()).toEqual([
      'Black Romance Book Fest',
      'Cali Author Takeover: Summer Breeze Book Fest',
      'LA Times Festival of Books',
      'Love-In-Books Hollywood',
    ]);
    const brbf = events.find((e) => e.name === 'Black Romance Book Fest')!;
    expect(brbf).toMatchObject({ start: '2027-06-11', end: '2027-06-13', dateTBD: false, verified: true });
    expect(brbf.authorIds).toHaveLength(BRBF_2027_AUTHORS.length);
    expect(BRBF_2027_AUTHORS.length).toBeGreaterThan(200);
    expect(await getSetting('seedVersion', 0)).toBe(SEED_VERSION);
    // Kelly R. Nelson is confirmed at both Love-In-Books and Cali: a real overlap.
    const rows = lineupRows(events, { books: [], copies: [], preorders: [] });
    const kelly = (await db.authors.toArray()).find((a) => a.name === 'Kelly R. Nelson')!;
    expect(rows.find((r) => r.authorId === kelly.id)?.eventIds).toHaveLength(2);
    // Lineup authors are not auto-followed.
    expect((await db.authors.toArray()).every((a) => !a.followed)).toBe(true);
  });

  it('upgrades an installed v1 seed without touching her edits', async () => {
    const v1 = await installV1();
    const lib = v1.find((e) => e.name === 'Love & Books')!;
    const brbf = v1.find((e) => e.name === 'Black Romance Book Fest')!;
    const cali = v1.find((e) => e.name === 'Cali Author Takeover')!;
    const mine = { id: uid(), name: 'Denyce Lawton', links: [], followed: true, createdAt: 1 };
    await db.authors.add(mine);
    await db.events.update(brbf.id, { status: 'going', notes: 'Rooming with Jas', authorIds: [mine.id], bookIds: ['b1'] });
    await db.events.update(cali.id, { start: '2027-08-07', dateTBD: false, name: 'Cali Takeover (my name)' });
    await db.events.delete(v1.find((e) => e.name === 'LA Times Festival of Books')!.id);

    await refreshSeedEvents();

    const after = new Map((await db.events.toArray()).map((e) => [e.id, e]));
    expect(after.size).toBe(3); // deleted event is not re-added
    expect(after.get(lib.id)).toMatchObject({ name: 'Love-In-Books Hollywood', start: '2027-04-02', verified: true, venue: 'Hilton Los Angeles/Universal City' });
    const b = after.get(brbf.id)!;
    expect(b).toMatchObject({ status: 'going', notes: 'Rooming with Jas', bookIds: ['b1'], start: '2027-06-11' });
    expect(b.authorIds[0]).toBe(mine.id); // her author kept, deduped against the lineup
    expect(b.authorIds).toHaveLength(BRBF_2027_AUTHORS.length);
    const c = after.get(cali.id)!;
    expect(c).toMatchObject({ name: 'Cali Takeover (my name)', start: '2027-08-07' }); // her name and date kept
    expect(c.authorIds).toHaveLength(1);
    expect((await db.authors.get(mine.id))!.followed).toBe(true);

    const snapshot = JSON.stringify(await db.events.toArray());
    const authorCount = await db.authors.count();
    await setSetting('seedVersion', 1);
    await refreshSeedEvents(); // idempotent even if forced to run again
    expect(JSON.stringify(await db.events.toArray())).toBe(snapshot);
    expect(await db.authors.count()).toBe(authorCount);
  });

  it('does nothing on a fresh install or an up-to-date phone', async () => {
    await refreshSeedEvents();
    expect(await db.events.count()).toBe(0);
    await seedIfEmpty();
    const before = JSON.stringify(await db.events.toArray());
    await refreshSeedEvents();
    expect(JSON.stringify(await db.events.toArray())).toBe(before);
  });
});
