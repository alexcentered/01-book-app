// Compacts an event order-form catalog (JSON export) for shipping with the app:
// drops empty fields, keeps only variant labels and prices. Same shape, so src/io/catalog.ts reads either.
// Optional order-links CSV (event_name, seller_name, order_form_url, ...) adds each form's order_form_url,
// matched on the form id in the link, else on event + seller.
// Usage: node scripts/compact-catalog.mjs <export.json> public/catalog/preorders-2027.json [order-links.csv]
import { readFileSync, writeFileSync } from 'node:fs';

const [src, dest, linksFile] = process.argv.slice(2);
if (!src || !dest) throw new Error('usage: compact-catalog.mjs <in.json> <out.json>');
const empty = (v) => v == null || v === '' || (Array.isArray(v) && !v.length);
const strip = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => !empty(v)));

const raw = JSON.parse(readFileSync(src, 'utf8'));

// Links: keyed by the form id at the end of the URL, and by "event|seller" as a fallback.
const links = new Map();
if (linksFile) {
  for (const line of readFileSync(linksFile, 'utf8').split(/\r?\n/).slice(1)) {
    const url = line.match(/https:\/\/[^\s,"]+/)?.[0];
    if (!url) continue;
    links.set(url.split('/').pop(), url);
    const [event, ...rest] = line.slice(0, line.indexOf(url) - 1).split(',');
    links.set(`${event}|${rest.join(',').replace(/^"|"$/g, '')}`.toLowerCase(), url);
  }
}
const linkFor = (e, f) => links.get(f.order_form_uid) ?? links.get(`${e.event_name}|${f.seller_name}`.toLowerCase()) ?? f.order_form_url;
const out = {
  notes: raw.notes,
  events: raw.events.map((e) =>
    strip({
      event_name: e.event_name,
      event_nickname: e.event_nickname,
      city: e.city,
      date_start: e.date_start,
      date_end: e.date_end,
      order_forms: e.order_forms.map((f) =>
        strip({
          ...f,
          order_form_url: linkFor(e, f),
          items: f.items.map((it) =>
            strip({
              ...it,
              edition_features: it.edition_features,
              variants: (it.variants ?? []).map((v) => strip({ attributes: v.attributes, price: v.price })),
              bundle_contents: (it.bundle_contents ?? []).map((b) => strip({ title: b.title, format: b.format })),
            }),
          ),
        }),
      ),
    }),
  ),
};
writeFileSync(dest, JSON.stringify(out));
const n = out.events.reduce((s, e) => s + e.order_forms.reduce((t, f) => t + f.items.length, 0), 0);
const forms = out.events.flatMap((e) => e.order_forms);
console.log(`${n} items, ${out.events.length} events, ${forms.filter((f) => f.order_form_url).length}/${forms.length} forms with order links -> ${dest}`);
