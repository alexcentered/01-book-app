import { useState } from 'react';
import type { Mode } from '../lib/types';
import { MODE_COLOR, MODES } from '../lib/labels';
import { fmtMinutes } from '../lib/dates';

/**
 * One stacked bar of reading time per mode. Segments are separated by 2px surface gaps,
 * labels use text inks with a color swatch, and a table view is one tap away.
 */
export function ModeSplit({ minutes, pages }: { minutes: Record<Mode, number>; pages: Record<Mode, number> }) {
  const [sel, setSel] = useState<Mode | null>(null);
  const [table, setTable] = useState(false);
  const total = Object.values(minutes).reduce((a, b) => a + b, 0);
  const used = MODES.filter((m) => minutes[m.id] > 0);
  if (!total) return <p className="text-sm text-muted">Log reading sessions to see how your time splits between paper, digital, audio and immersive.</p>;
  return (
    <div>
      {!table ? (
        <>
          <div className="flex h-5 w-full gap-[2px]" role="img" aria-label="Reading time by mode">
            {used.map((m, i) => (
              <button
                key={m.id}
                aria-label={`${m.label}: ${fmtMinutes(minutes[m.id])}`}
                onClick={() => setSel(sel === m.id ? null : m.id)}
                className={`h-full ${MODE_COLOR[m.id].bg} ${i === 0 ? 'rounded-l' : ''} ${i === used.length - 1 ? 'rounded-r' : ''} ${sel && sel !== m.id ? 'opacity-40' : ''}`}
                style={{ width: `${(minutes[m.id] / total) * 100}%`, minWidth: 6 }}
              />
            ))}
          </div>
          <div className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2">
            {used.map((m) => (
              <button key={m.id} onClick={() => setSel(sel === m.id ? null : m.id)} className={`flex items-center gap-2 text-left text-sm ${sel && sel !== m.id ? 'opacity-50' : ''}`}>
                <span className={`h-3 w-3 shrink-0 rounded-sm ${MODE_COLOR[m.id].bg}`} />
                <span className="font-semibold">{m.label}</span>
                <span className="ml-auto tabular-nums text-muted">{Math.round((minutes[m.id] / total) * 100)}%</span>
              </button>
            ))}
          </div>
          {sel && (
            <p className="mt-2 rounded-lg bg-sunk px-3 py-2 text-sm">
              <b>{MODES.find((m) => m.id === sel)?.label}</b>: {fmtMinutes(minutes[sel])}
              {pages[sel] ? ` · ${Math.round(pages[sel])} pages` : ''}
            </p>
          )}
        </>
      ) : (
        <DataTable head={['Mode', 'Time', 'Pages', 'Share']} rows={used.map((m) => [m.label, fmtMinutes(minutes[m.id]), pages[m.id] ? String(Math.round(pages[m.id])) : '—', `${Math.round((minutes[m.id] / total) * 100)}%`])} />
      )}
      <TableToggle on={table} set={setTable} />
    </div>
  );
}

const MONTHS = ['J', 'F', 'M', 'A', 'M', 'J', 'J', 'A', 'S', 'O', 'N', 'D'];
const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** Books finished per month: single series, thin bars anchored to the baseline, tap for the value. */
export function MonthBars({ values }: { values: number[] }) {
  const [sel, setSel] = useState<number | null>(null);
  const [table, setTable] = useState(false);
  const max = Math.max(1, ...values);
  const ticks = max <= 4 ? Array.from({ length: max + 1 }, (_, i) => i) : [0, Math.round(max / 2), max];
  const H = 120;
  if (table)
    return (
      <div>
        <DataTable head={['Month', 'Books']} rows={values.map((v, i) => [MONTH_NAMES[i], String(v)])} />
        <TableToggle on={table} set={setTable} />
      </div>
    );
  return (
    <div>
      <div className="relative pl-6" style={{ height: H + 22 }}>
        {ticks.map((t) => (
          <div key={t} className="absolute left-0 right-0 flex items-center" style={{ bottom: 22 + (t / max) * H - 6 }}>
            <span className="w-5 text-right text-[10px] tabular-nums text-muted">{t}</span>
            <span className="ml-1 h-px flex-1 bg-line/60" />
          </div>
        ))}
        <div className="absolute bottom-0 left-6 right-0 flex items-end justify-between gap-1" style={{ height: H + 22 }}>
          {values.map((v, i) => (
            <button key={i} className="relative flex h-full flex-1 flex-col items-center justify-end" onClick={() => setSel(sel === i ? null : i)} aria-label={`${MONTH_NAMES[i]}: ${v} books`}>
              {sel === i && <span className="absolute z-10 -translate-y-1 whitespace-nowrap rounded-md bg-ink px-2 py-0.5 text-[11px] font-semibold text-paper" style={{ bottom: 22 + (v / max) * H + 4 }}>{MONTH_NAMES[i].slice(0, 3)}: {v}</span>}
              <span className={`w-full max-w-[18px] rounded-t ${sel === null || sel === i ? 'bg-accent' : 'bg-accent/35'}`} style={{ height: v ? Math.max(3, (v / max) * H) : 0 }} />
              <span className="mt-1 h-[18px] text-[10px] font-semibold text-muted">{MONTHS[i]}</span>
            </button>
          ))}
        </div>
      </div>
      <TableToggle on={table} set={setTable} />
    </div>
  );
}

/** Ranked horizontal meters (format mix, sources, ratings). One hue; labels and values in text inks. */
export function MeterList({ rows }: { rows: [string, number][] }) {
  const max = Math.max(1, ...rows.map((r) => r[1]));
  if (!rows.length) return <p className="text-sm text-muted">Nothing yet.</p>;
  return (
    <div className="space-y-2">
      {rows.map(([label, n]) => (
        <div key={label} className="flex items-center gap-3 text-sm">
          <span className="w-32 shrink-0 truncate">{label}</span>
          <span className="h-2.5 flex-1 overflow-hidden rounded-full bg-sunk">
            <span className="block h-full rounded-full bg-accent" style={{ width: `${(n / max) * 100}%` }} />
          </span>
          <span className="w-7 text-right tabular-nums text-muted">{n}</span>
        </div>
      ))}
    </div>
  );
}

function DataTable({ head, rows }: { head: string[]; rows: string[][] }) {
  return (
    <table className="w-full text-sm">
      <thead>
        <tr className="text-left text-xs uppercase text-muted">{head.map((h, i) => <th key={h} className={`pb-1 ${i ? 'text-right' : ''}`}>{h}</th>)}</tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r[0]} className="border-t border-line">{r.map((c, i) => <td key={i} className={`py-1.5 ${i ? 'text-right tabular-nums' : 'font-semibold'}`}>{c}</td>)}</tr>
        ))}
      </tbody>
    </table>
  );
}

function TableToggle({ on, set }: { on: boolean; set: (v: boolean) => void }) {
  return (
    <button className="mt-2 text-xs font-semibold text-accent" onClick={() => set(!on)}>
      {on ? 'Show chart' : 'Show as table'}
    </button>
  );
}
