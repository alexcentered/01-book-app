import { beforeEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { catalogFromCSV, catalogFromJSON, isCatalogCSV, isCatalogJSON, webUrl } from './catalog';
import { parseCSV } from './adapters';
import type { BookEvent } from '../lib/types';
import { db, TABLES } from '../db/db';
import { seedIfEmpty } from '../db/seed';
import { CATALOG_VERSION, loadBundledCatalog } from '../db/catalog';
import { markOrdered, setInterest } from '../db/offerings';
import { budget } from '../lib/offerings';
import { setSetting } from '../db/repo';

const ev = (id: string, name: string, start: string): BookEvent => ({
  id, name, start, dateTBD: false, status: 'going', authorIds: [], bookIds: [], source: 'seed', verified: true, createdAt: 1,
});
const events = [
  ev('lib', 'Love-In-Books Hollywood', '2027-04-02'),
  ev('brbf', 'Black Romance Book Fest', '2027-06-11'),
  ev('cat', 'Cali Author Takeover: Summer Breeze Book Fest', '2027-08-06'),
];

const sample = {
  events: [
    {
      event_name: 'Love-In-Books', date_start: '2027-04-02',
      order_forms: [
        {
          seller_name: 'A.Blossom', seller_type: 'seller', close_date: '2027-01-31', preorders_closed: false, form_description: 'Pick up only.',
          items: [
            { item_type: 'product', product_id: 1, title: 'Between A Soul Tie', category: 'Book', format: 'Paperback', edition_features: [], signed: false, price: 20, currency: 'USD' },
            { item_type: 'product', product_id: 2, title: 'Fancy One', category: 'Book', format: 'Hardback', version: 'Special Edition', edition_features: ['Sprayed Edges', 'Signed'], signed: false, price: 45, currency: 'USD', quantity_available: 0 },
            { item_type: 'product', product_id: 3, title: 'Tee', category: 'Merchandize', format: 'Apparel', price: 0, variant_count: 2, variant_price_min: 28, variant_price_max: 32, variants: [{ attributes: ['Lilac: S'], price: 28 }, { attributes: ['Lilac: 5X'], price: 32 }], currency: 'USD' },
            { item_type: 'bundle', product_id: 4, title: 'Series Bundle', category: 'Bundle', price: 90, currency: 'USD', bundle_contents: [{ title: 'Book One', format: 'Paperback' }, { title: 'Book Two', format: 'Paperback' }] },
          ],
        },
      ],
    },
    {
      event_name: 'Black Romance Book Fest', date_start: '2027-06-11',
      order_forms: [{ seller_name: 'Pinstory LLC,', seller_type: 'vendor', close_date: '2027-05-28', items: [{ item_type: 'product', product_id: 9, title: 'Pin', category: 'Merchandize', format: 'Accessories', price: 8, currency: 'USD' }] }],
    },
    { event_name: 'Some Other Fest', date_start: '2027-10-01', order_forms: [{ seller_name: 'X', seller_type: 'seller', close_date: '2027-09-01', items: [{ product_id: 5, title: 'Elsewhere', category: 'Book', price: 10 }] }] },
  ],
};

describe('order-form catalogs', () => {
  it('detects both shapes', () => {
    expect(isCatalogJSON(sample)).toBe(true);
    expect(isCatalogJSON([{ title: 'x' }])).toBe(false);
    expect(isCatalogCSV(['event_name', 'seller_name', 'order_form_close_date', 'product_id', 'title', 'price'])).toBe(true);
    expect(isCatalogCSV(['Title', 'Author'])).toBe(false);
  });

  it('maps forms and items to offerings with kinds, deadlines, editions, variants and status', () => {
    const d = catalogFromJSON(sample, events);
    expect(d).toHaveLength(6);
    expect(d[0]).toMatchObject({ title: 'Between A Soul Tie', authorNames: ['A.Blossom'], eventIds: ['lib'], kind: 'book', format: 'paperback', price: 20, ordersClose: '2027-01-31', seller: 'A.Blossom', status: 'available' });
    expect(d[0].notes).toContain("A.Blossom's order form: Pick up only.");
    expect(d[1]).toMatchObject({ format: 'hardcover', edition: 'Special Edition · Sprayed Edges', signed: true, status: 'sold-out' });
    expect(d[2]).toMatchObject({ kind: 'merch', edition: 'Apparel', price: 28, priceMax: 32 });
    expect(d[2].notes).toContain('2 options ($28–$32): Lilac: S, Lilac: 5X');
    expect(d[3]).toMatchObject({ kind: 'bundle', price: 90 });
    expect(d[3].notes).toContain('Includes: Book One (Paperback), Book Two (Paperback)');
    expect(d[4]).toMatchObject({ authorNames: [], seller: 'Pinstory LLC', eventIds: ['brbf'], kind: 'merch' }); // vendors aren't authors
    expect(d[5]).toMatchObject({ eventIds: [], eventText: 'Some Other Fest' });
    expect(new Set(d.map((x) => x.sourceId)).size).toBe(6);
  });

  it('order links: a form link reaches every item; only web links count', () => {
    const withLink = { events: [{ ...sample.events[0], order_forms: sample.events[0].order_forms.map((f) => ({ ...f, order_form_url: 'https://beventi.co/orderform/abc123' })) }] };
    const d = catalogFromJSON(withLink, events);
    expect(d.length).toBeGreaterThan(0);
    expect(d.every((x) => x.orderUrl === 'https://beventi.co/orderform/abc123')).toBe(true);
    expect(catalogFromJSON(sample, events).every((x) => x.orderUrl === undefined)).toBe(true);
    expect(webUrl('javascript:alert(1)')).toBeUndefined();
    expect(webUrl('beventi.co/x')).toBeUndefined();
    expect(webUrl(' https://beventi.co/orderform/x ')).toBe('https://beventi.co/orderform/x');
  });

  it('the CSV export gives the same items and ids as the JSON', () => {
    const csv = [
      'event_name,event_start,seller_name,seller_type,order_form_close_date,item_type,title,category,format,version,edition_features,signed,price,currency,variant_count,variant_options,bundle_contents,product_id,form_description,item_preorders_closed,quantity_available',
      'Love-In-Books,2027-04-02,A.Blossom,seller,2027-01-31,product,Fancy One,Book,Hardback,Special Edition,Sprayed Edges; Signed,False,45,USD,0,,,2,Pick up only.,False,0',
      'Love-In-Books,2027-04-02,A.Blossom,seller,2027-01-31,product,Tee,Merchandize,Apparel,,,False,0,USD,2,Lilac: S = 28 USD | Lilac: 5X = 32 USD,,3,Pick up only.,False,',
    ].join('\n');
    const { headers, rows } = parseCSV(csv);
    expect(isCatalogCSV(headers)).toBe(true);
    const fromCsv = catalogFromCSV(rows, events);
    const fromJson = catalogFromJSON(sample, events);
    expect(fromCsv[0]).toMatchObject({ sourceId: fromJson[1].sourceId, edition: 'Special Edition · Sprayed Edges', signed: true, status: 'sold-out', format: 'hardcover' });
    expect(fromCsv[1]).toMatchObject({ sourceId: fromJson[2].sourceId, price: 28, priceMax: 32, kind: 'merch' });
  });
});

describe('shipped 2027 catalog', () => {
  const shipped = JSON.parse(readFileSync(resolve(__dirname, '../../public/catalog/preorders-2027.json'), 'utf8'));

  beforeEach(async () => {
    await db.transaction('rw', TABLES.map((t) => db.table(t)), async () => {
      for (const t of TABLES) await db.table(t).clear();
    });
    await seedIfEmpty();
  });

  it('every item lands on a seeded event', async () => {
    const d = catalogFromJSON(shipped, await db.events.toArray());
    expect(d).toHaveLength(2460);
    expect(d.filter((x) => !x.eventIds.length)).toHaveLength(0);
    expect(new Set(d.map((x) => x.sourceId)).size).toBe(2460);
    expect(d.filter((x) => x.kind === 'book')).toHaveLength(1891);
    expect(d.filter((x) => x.kind === 'bundle')).toHaveLength(336);
    // Every item carries its seller's order form for that event.
    expect(d.filter((x) => !/^https:\/\/beventi\.co\/orderform\/\w+$/.test(x.orderUrl ?? ''))).toHaveLength(0);
    const forms = new Set(d.map((x) => x.orderUrl));
    expect(forms.size).toBe(133);
    const blossom = d.filter((x) => x.seller === 'A.Blossom');
    expect(new Set(blossom.map((x) => `${x.eventIds[0]}→${x.orderUrl}`)).size).toBe(2); // one form per event
  });

  it('a catalog update adds the order links to items she already triaged', async () => {
    const noLinks = JSON.parse(JSON.stringify(shipped));
    for (const e of noLinks.events) for (const f of e.order_forms) delete f.order_form_url;
    await loadBundledCatalog(async () => noLinks);
    const first = (await db.offerings.toArray()).find((o) => o.price)!;
    expect(first.orderUrl).toBeUndefined();
    await setInterest(first.id, 'want');
    await setSetting('catalogVersion', CATALOG_VERSION - 1); // her phone still has the earlier catalog
    expect(await loadBundledCatalog(async () => shipped)).toEqual({ added: 0, updated: 2460 });
    const after = (await db.offerings.get(first.id))!;
    expect(after.interest).toBe('want');
    expect(after.orderUrl).toMatch(/^https:\/\/beventi\.co\/orderform\//);
  });

  it('loads once, re-loads in place keeping her triage and orders', async () => {
    const r1 = await loadBundledCatalog(async () => shipped);
    expect(r1).toEqual({ added: 2460, updated: 0 });
    expect(await loadBundledCatalog(async () => shipped)).toBeNull(); // same version: skipped
    const all = await db.offerings.toArray();
    const book = all.find((o) => o.kind !== 'bundle' && o.kind !== 'merch' && o.price)!;
    const tee = all.find((o) => o.kind === 'merch' && o.price)!;
    await setInterest(book.id, 'maybe');
    await markOrdered(tee);
    await setSetting('catalogVersion', 0); // as if a newer catalog shipped
    const r2 = await loadBundledCatalog(async () => shipped);
    expect(r2).toEqual({ added: 0, updated: 2460 });
    expect(await db.offerings.count()).toBe(2460);
    expect((await db.offerings.get(book.id))!.interest).toBe('maybe');
    const t2 = (await db.offerings.get(tee.id))!;
    expect(t2.orderedAt).toBeTruthy();
    expect(await db.books.count()).toBe(0); // merch "ordered" adds no book
    const brbf = (await db.events.toArray()).find((e) => e.name === 'Black Romance Book Fest')!;
    const lines = budget(await db.offerings.toArray(), [], tee.eventIds).lines;
    expect(lines[0].ordered).toBe(tee.price);
    expect(brbf).toBeTruthy();
  });
});
