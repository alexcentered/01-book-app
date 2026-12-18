import { db, uid } from './db';
import type { BookEvent } from '../lib/types';
import { getSetting, setSetting } from './repo';

/**
 * Starter events requested for 01. Dates are deliberately TBD / unverified:
 * the research pass could only confirm two of them, and both 2026 editions have already passed.
 * She edits these as organizers announce dates.
 */
export function seedEvents(): BookEvent[] {
  const now = Date.now();
  const base = { authorIds: [], bookIds: [], dateTBD: true, verified: false, source: 'seed' as const, status: 'interested' as const, createdAt: now };
  return [
    {
      ...base,
      id: uid(),
      name: 'Love & Books',
      city: 'Los Angeles, CA',
      priority: 'high',
      notes: 'Romance reader event. Date, venue and author lineup not confirmed yet. Add them when announced.',
    },
    {
      ...base,
      id: uid(),
      name: 'Black Romance Book Fest',
      city: 'Atlanta, GA',
      priority: 'high',
      notes:
        'Celebrates Black romance with author panels, signings and reader experiences. The 2026 edition was listed for May 29–31, 2026 (Dunwoody / Atlanta area). Next date TBD.',
    },
    {
      ...base,
      id: uid(),
      name: 'Cali Author Takeover',
      city: 'San Pedro, CA',
      priority: 'high',
      notes: 'Author signing event. Date, venue and lineup not confirmed yet.',
    },
    {
      ...base,
      id: uid(),
      name: 'LA Times Festival of Books',
      city: 'Los Angeles, CA',
      venue: 'USC campus',
      priority: 'low',
      notes: 'Large free general book festival, usually in April at USC. The 2026 edition ran Apr 18–19, 2026. 2027 dates TBD.',
    },
  ];
}

export async function seedIfEmpty() {
  if (await getSetting('seeded', false)) return;
  await db.events.bulkAdd(seedEvents());
  await setSetting('seeded', true);
}
