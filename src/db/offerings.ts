import { db, uid } from './db';
import { authorKey, createBook, findOrCreateAuthors, setSetting } from './repo';
import type { Interest, Offering, Preorder } from '../lib/types';
import { matchBook, offeringKey, type OfferingDraft } from '../lib/offerings';
import { todayISO } from '../lib/dates';

/** Saves imported/typed drafts. Re-importing the same title + authors + events updates it and keeps her triage and order. */
export async function saveOfferingDrafts(drafts: OfferingDraft[], source: Offering['source'] = 'import'): Promise<{ added: number; updated: number }> {
  let added = 0;
  let updated = 0;
  await db.transaction('rw', [db.offerings, db.authors, db.books], async () => {
    const authors = await db.authors.toArray();
    const keyOfAuthor = new Map(authors.map((a) => [a.id, authorKey(a.name)]));
    const existing = await db.offerings.toArray();
    const byKey = new Map(existing.map((o) => [offeringKey({ title: o.title, authorKeys: o.authorIds.map((id) => keyOfAuthor.get(id) ?? id), eventIds: o.eventIds }), o]));
    const books = await db.books.toArray();
    for (const d of drafts) {
      const authorIds = await findOrCreateAuthors(d.authorNames);
      const key = offeringKey({ title: d.title, authorKeys: d.authorNames.map(authorKey), eventIds: d.eventIds });
      const { authorNames: _a, eventText: _e, ...fields } = d;
      const notes = [d.notes, d.eventText && `Event: ${d.eventText}`].filter(Boolean).join('\n') || undefined;
      const bookId = matchBook({ title: d.title, authorIds, isbn13: d.isbn13 }, books)?.id;
      const prev = byKey.get(key);
      if (prev) {
        await db.offerings.put({ ...prev, ...fields, notes: notes ?? prev.notes, authorIds, bookId: prev.bookId ?? bookId });
        updated++;
      } else {
        const o: Offering = { ...fields, notes, id: uid(), authorIds, bookId, source, createdAt: Date.now() };
        await db.offerings.add(o);
        byKey.set(key, o);
        added++;
      }
    }
  });
  return { added, updated };
}

export async function setInterest(id: string, interest: Interest | undefined) {
  await db.offerings.update(id, { interest });
}

/**
 * One tap "I ordered it": links (or adds) the book on her TBR, records an ordered pre-order picked up at the event,
 * and marks the item as wanted and ordered.
 */
export async function markOrdered(o: Offering, pickupEventId?: string): Promise<{ bookId: string; preorderId: string }> {
  let bookId = o.bookId;
  if (!bookId || !(await db.books.get(bookId))) {
    const books = await db.books.toArray();
    bookId = matchBook(o, books)?.id;
  }
  if (!bookId) {
    bookId = await createBook({
      title: o.title,
      authorIds: o.authorIds,
      isbn13: o.isbn13,
      pubDate: o.releaseDate,
      shelf: 'tbr',
    });
  }
  const p: Preorder = {
    id: uid(),
    bookId,
    seller: o.seller,
    retailer: o.seller ?? 'Author shop',
    url: o.orderUrl,
    releaseDate: o.releaseDate,
    orderDate: todayISO(),
    price: o.price,
    currency: o.currency,
    format: o.format,
    edition: o.edition,
    signed: o.signed,
    personalized: o.personalized,
    status: 'ordered',
    pickupEventId: pickupEventId ?? o.eventIds[0],
    notes: o.notes,
    createdAt: Date.now(),
  };
  await db.transaction('rw', [db.preorders, db.offerings], async () => {
    await db.preorders.add(p);
    await db.offerings.update(o.id, { preorderId: p.id, bookId, interest: 'want' });
  });
  return { bookId, preorderId: p.id };
}

/** Undo "I ordered it" (removes the pre-order it created; leaves the book). */
export async function unmarkOrdered(o: Offering) {
  await db.transaction('rw', [db.preorders, db.offerings], async () => {
    if (o.preorderId) await db.preorders.delete(o.preorderId);
    await db.offerings.update(o.id, { preorderId: undefined });
  });
}

export const capKey = (eventId: string) => `budgetCap:${eventId}`;

export async function setBudgetCap(eventId: string, cap: number | undefined) {
  if (cap == null) await db.settings.delete(capKey(eventId));
  else await setSetting(capKey(eventId), cap);
}
