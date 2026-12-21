import { db, uid } from './db';
import { getSetting, setSetting } from './repo';
import { preorderShelf } from '../io/types';
import type { Preorder } from '../lib/types';

const DONE = 'preorderShelvesV1';

/**
 * One-time catch-up for libraries saved before pre-order shelves were mapped (her setup link ran earlier):
 * every book carrying a Goodreads pre-order shelf as a tag gets a tracked pre-order, unless it already has one.
 * Runs once, so a pre-order she deletes later stays deleted.
 */
export async function backfillPreorderShelves(): Promise<number> {
  if (await getSetting(DONE, false)) return 0;
  let added = 0;
  await db.transaction('rw', [db.books, db.preorders, db.settings], async () => {
    const has = new Set((await db.preorders.toArray()).map((p) => p.bookId));
    const books = await db.books.toArray();
    const now = Date.now();
    const fresh: Preorder[] = [];
    for (const b of books) {
      if (has.has(b.id)) continue;
      const kinds = b.tags.map(preorderShelf).filter(Boolean);
      if (!kinds.length) continue;
      const status = kinds.includes('ordered') ? 'ordered' : 'planned';
      fresh.push({
        id: uid(),
        bookId: b.id,
        retailer: 'From Goodreads',
        releaseDate: /^\d{4}-\d{2}-\d{2}$/.test(b.pubDate ?? '') ? b.pubDate : undefined,
        currency: 'USD',
        status,
        notes: status === 'ordered' ? 'On your Goodreads pre-order shelf. Add where you ordered it and the pickup event.' : 'On your Goodreads want-to-pre-order shelf.',
        createdAt: now + fresh.length,
      });
      if (b.shelf === 'none') await db.books.update(b.id, { shelf: 'tbr' });
    }
    await db.preorders.bulkAdd(fresh);
    added = fresh.length;
    await setSetting(DONE, true);
  });
  return added;
}
