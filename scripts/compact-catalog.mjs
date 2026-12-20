// Compacts an event order-form catalog (JSON export) for shipping with the app:
// drops empty fields, keeps only variant labels and prices. Same shape, so src/io/catalog.ts reads either.
// Usage: node scripts/compact-catalog.mjs <export.json> public/catalog/preorders-2027.json
import { readFileSync, writeFileSync } from 'node:fs';

const [src, dest] = process.argv.slice(2);
if (!src || !dest) throw new Error('usage: compact-catalog.mjs <in.json> <out.json>');
const empty = (v) => v == null || v === '' || (Array.isArray(v) && !v.length);
const strip = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => !empty(v)));

const raw = JSON.parse(readFileSync(src, 'utf8'));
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
console.log(`${n} items, ${out.events.length} events -> ${dest}`);
