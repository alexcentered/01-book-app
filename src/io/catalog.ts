import type { BookEvent, OfferingKind, OfferingStatus } from '../lib/types';
import { matchEvents, parseFormat, type OfferingDraft } from '../lib/offerings';
import { toISODate } from '../lib/dates';

/**
 * Event order-form catalogs: every seller's pre-order form for each event, with its items.
 * Two shapes carry the same data:
 *  - JSON: { events: [{ event_name, date_start, order_forms: [{ seller_name, close_date, items: [...] }] }] }
 *  - CSV: one row per item with event_name, seller_name, order_form_close_date, product_id, title…
 * A form's order_form_url (JSON form field or CSV column) becomes every item's Order link.
 * Each item becomes one offering per event (forms for different events have their own deadlines).
 */

type Json = Record<string, unknown>;
const str = (v: unknown) => (v == null ? '' : String(v).trim());
const numOrU = (v: unknown) => {
  const n = typeof v === 'number' ? v : parseFloat(str(v));
  return Number.isFinite(n) ? n : undefined;
};
const yes = (v: unknown) => v === true || /^(true|yes|1)$/i.test(str(v));
/** Only real web links become tappable (an imported file can't slip in a javascript: link). */
export const webUrl = (v: unknown) => (/^https?:\/\/\S+$/i.test(str(v)) ? str(v) : undefined);
const cleanSeller = (s: string) => s.replace(/[,;]+$/, '').replace(/\s+/g, ' ').trim();

export function isCatalogJSON(x: unknown): boolean {
  const ev = (x as Json | null)?.events;
  return Array.isArray(ev) && ev.some((e) => Array.isArray((e as Json)?.order_forms));
}

export function isCatalogCSV(headers: string[]): boolean {
  return ['event_name', 'seller_name', 'order_form_close_date', 'product_id', 'title'].every((h) => headers.includes(h));
}

interface Flat {
  eventName: string;
  eventStart?: string;
  seller: string;
  sellerType: string;
  closeDate?: string;
  formClosed: boolean;
  formDescription?: string;
  orderUrl?: string;
  itemType: string;
  productId: string;
  title: string;
  category: string;
  format: string;
  version: string;
  features: string[];
  signed: boolean;
  price?: number;
  currency: string;
  variantCount: number;
  variantMin?: number;
  variantMax?: number;
  variantLabels: string[];
  series: string;
  bookNumber: string;
  releaseDate?: string;
  quantityAvailable?: number;
  limitPerCustomer?: number;
  itemClosed: boolean;
  itemDescription: string;
  bundleContents: string[];
}

/** Picks her event for a catalog event: by name or tag, else by start date. */
function eventFor(name: string, start: string | undefined, events: BookEvent[]): string[] {
  const byName = matchEvents(name, events);
  if (byName.length) return byName.slice(0, 1);
  const byDate = start ? events.filter((e) => e.start === start) : [];
  return byDate.length === 1 ? [byDate[0].id] : [];
}

function kindOf(f: Flat): OfferingKind {
  if (f.itemType === 'bundle' || /bundle/i.test(f.category)) return 'bundle';
  return /^book$/i.test(f.category) ? 'book' : 'merch';
}

const money = (n: number) => `$${n % 1 ? n.toFixed(2) : n}`;

function toDraft(f: Flat, events: BookEvent[]): OfferingDraft & { eventText?: string } {
  const kind = kindOf(f);
  const isAuthor = f.sellerType !== 'vendor';
  const features = f.features.filter((x) => !/^signed$/i.test(x));
  const merchType = kind === 'merch' && f.format ? f.format : '';
  const edition = [f.version, ...features, merchType].filter(Boolean).join(' · ') || undefined;
  const base = f.price && f.price > 0 ? f.price : f.variantMin ?? (f.price === 0 ? 0 : undefined);
  const top = f.variantMax != null && base != null && f.variantMax > base ? f.variantMax : undefined;
  const status: OfferingStatus = f.itemClosed || f.formClosed ? 'closed' : f.quantityAvailable === 0 ? 'sold-out' : 'available';
  const notes = [
    f.itemDescription,
    f.bundleContents.length ? `Includes: ${f.bundleContents.join(', ')}` : '',
    f.series ? `Series: ${f.series}${f.bookNumber ? ` #${f.bookNumber}` : ''}` : '',
    f.variantCount ? `${f.variantCount} options${f.variantMin != null ? ` (${money(f.variantMin)}${top ? `–${money(top)}` : ''})` : ''}${f.variantLabels.length ? `: ${f.variantLabels.slice(0, 6).join(', ')}${f.variantLabels.length > 6 ? '…' : ''}` : ''}` : '',
    f.limitPerCustomer ? `Limit ${f.limitPerCustomer} per customer` : '',
    f.quantityAvailable ? `${f.quantityAvailable} available` : '',
    f.formDescription ? `From ${f.seller}'s order form: ${f.formDescription.length > 600 ? `${f.formDescription.slice(0, 600)}…` : f.formDescription}` : '',
  ].filter(Boolean);
  const eventIds = eventFor(f.eventName, f.eventStart, events);
  return {
    title: f.title,
    authorNames: isAuthor ? [f.seller] : [],
    eventIds,
    eventText: eventIds.length ? undefined : f.eventName,
    kind,
    format: kind === 'book' ? parseFormat(f.format) : undefined,
    edition,
    signed: f.signed || f.features.some((x) => /^signed$/i.test(x)) || /signed/i.test(f.version) || undefined,
    personalized: /personali[sz]ed/i.test([f.version, ...f.features, ...f.variantLabels].join(' ')) || undefined,
    price: base,
    priceMax: top,
    currency: f.currency || 'USD',
    ordersClose: toISODate(f.closeDate),
    releaseDate: toISODate(f.releaseDate),
    seller: f.seller,
    orderUrl: f.orderUrl,
    status,
    notes: notes.join('\n') || undefined,
    // Same id from the JSON or the CSV export, so either file updates the other's items.
    sourceId: `catalog:${f.eventName.toLowerCase()}|${f.seller.toLowerCase()}|${f.productId}`,
  };
}

export function catalogFromJSON(json: unknown, events: BookEvent[]): OfferingDraft[] {
  const out: OfferingDraft[] = [];
  for (const e of ((json as Json).events as Json[]) ?? []) {
    for (const form of (e.order_forms as Json[]) ?? []) {
      const seller = cleanSeller(str(form.seller_name));
      for (const it of (form.items as Json[]) ?? []) {
        const variants = Array.isArray(it.variants) ? (it.variants as Json[]) : [];
        const bundle = Array.isArray(it.bundle_contents) ? (it.bundle_contents as unknown[]) : [];
        const title = str(it.title);
        if (!title) continue;
        out.push(
          toDraft(
            {
              eventName: str(e.event_name),
              eventStart: str(e.date_start) || undefined,
              seller,
              sellerType: str(form.seller_type),
              closeDate: str(form.close_date) || undefined,
              formClosed: yes(form.preorders_closed) || yes(form.close_date_passed),
              formDescription: str(form.form_description) || undefined,
              orderUrl: webUrl(form.order_form_url),
              itemType: str(it.item_type),
              productId: str(it.product_id),
              title,
              category: str(it.category),
              format: str(it.format),
              version: str(it.version),
              features: Array.isArray(it.edition_features) ? (it.edition_features as unknown[]).map(str).filter(Boolean) : [],
              signed: yes(it.signed),
              price: numOrU(it.price),
              currency: str(it.currency),
              variantCount: numOrU(it.variant_count) ?? variants.length,
              variantMin: numOrU(it.variant_price_min),
              variantMax: numOrU(it.variant_price_max),
              variantLabels: variants.map((v) => (Array.isArray(v.attributes) ? (v.attributes as unknown[]).map(str).join(', ') : str(v.name))).filter(Boolean),
              series: str(it.series),
              bookNumber: str(it.book_number),
              releaseDate: str(it.release_date) || undefined,
              quantityAvailable: numOrU(it.quantity_available),
              limitPerCustomer: numOrU(it.limit_per_customer),
              itemClosed: yes(it.preorders_closed),
              itemDescription: str(it.item_description),
              bundleContents: bundle.map((b) => (typeof b === 'object' && b ? `${str((b as Json).title)}${(b as Json).format ? ` (${str((b as Json).format)})` : ''}` : str(b))).filter(Boolean),
            },
            events,
          ),
        );
      }
    }
  }
  return out;
}

export function catalogFromCSV(rows: Record<string, string>[], events: BookEvent[]): OfferingDraft[] {
  return rows
    .filter((r) => str(r.title))
    .map((r) => {
      const variants = str(r.variant_options).split(' | ').map((x) => x.trim()).filter(Boolean);
      const prices = variants.map((v) => numOrU(v.match(/=\s*([\d.]+)/)?.[1])).filter((n): n is number => n != null);
      return toDraft(
        {
          eventName: str(r.event_name),
          eventStart: str(r.event_start) || undefined,
          seller: cleanSeller(str(r.seller_name)),
          sellerType: str(r.seller_type),
          closeDate: str(r.order_form_close_date) || undefined,
          formClosed: false,
          formDescription: str(r.form_description) || undefined,
          orderUrl: webUrl(r.order_form_url),
          itemType: str(r.item_type),
          productId: str(r.product_id),
          title: str(r.title),
          category: str(r.category),
          format: str(r.format),
          version: str(r.version),
          features: str(r.edition_features).split(';').map((x) => x.trim()).filter(Boolean),
          signed: yes(r.signed),
          price: numOrU(r.price),
          currency: str(r.currency),
          variantCount: numOrU(r.variant_count) ?? variants.length,
          variantMin: prices.length ? Math.min(...prices) : undefined,
          variantMax: prices.length ? Math.max(...prices) : undefined,
          variantLabels: variants.map((v) => v.replace(/\s*=\s*[\d.]+\s*\w*$/, '')),
          series: str(r.series),
          bookNumber: str(r.book_number),
          releaseDate: str(r.release_date) || undefined,
          quantityAvailable: numOrU(r.quantity_available),
          limitPerCustomer: numOrU(r.limit_per_customer),
          itemClosed: yes(r.item_preorders_closed),
          itemDescription: '',
          bundleContents: str(r.bundle_contents).split(' | ').map((x) => x.trim()).filter(Boolean),
        },
        events,
      );
    });
}
