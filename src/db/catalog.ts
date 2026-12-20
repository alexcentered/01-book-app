import { db } from './db';
import { getSetting, setSetting } from './repo';
import { saveOfferingDrafts } from './offerings';
import { catalogFromJSON } from '../io/catalog';

/** The event order-form catalog shipped with the app (public/catalog). Bump the version when the file changes. */
export const CATALOG_FILE = 'catalog/preorders-2027.json';
export const CATALOG_VERSION = 2; // 2: order-form links

/**
 * Loads the shipped catalog once per version. Re-loads update items in place and keep her Want / Maybe / Skip
 * and orders. Items dropped from a newer catalog are removed unless she triaged or ordered them (then marked closed).
 */
export async function loadBundledCatalog(fetchJson: () => Promise<unknown> = defaultFetch): Promise<{ added: number; updated: number } | null> {
  if ((await getSetting('catalogVersion', 0)) >= CATALOG_VERSION) return null;
  const json = await fetchJson();
  const drafts = catalogFromJSON(json, await db.events.toArray()).filter((d) => d.eventIds.length);
  if (!drafts.length) return null;
  const result = await saveOfferingDrafts(drafts, 'catalog');
  const keep = new Set(drafts.map((d) => d.sourceId));
  const stale = (await db.offerings.toArray()).filter((o) => o.source === 'catalog' && o.sourceId && !keep.has(o.sourceId));
  for (const o of stale) {
    if (o.interest || o.preorderId || o.orderedAt) await db.offerings.update(o.id, { status: 'closed' });
    else await db.offerings.delete(o.id);
  }
  await setSetting('catalogVersion', CATALOG_VERSION);
  return result;
}

async function defaultFetch(): Promise<unknown> {
  const res = await fetch(`${import.meta.env.BASE_URL}${CATALOG_FILE}`, { cache: 'no-cache' });
  if (!res.ok) throw new Error(`catalog ${res.status}`);
  return res.json();
}
