import { useState } from 'react';
import { CheckCircle2, ChevronDown, Database, Download, FileUp, Loader2, RotateCcw, Upload } from 'lucide-react';
import { db } from '../db/db';
import { setSetting } from '../db/repo';
import { useSetting } from '../lib/hooks';
import { eventsToICS, shareOrDownload } from '../lib/ics';
import { prettyDate, todayISO } from '../lib/dates';
import { TARGET_FIELDS, detectSource, fromGeneric, fromGoodreads, fromLibby, fromStoryGraph, guessMapping, parseCSV, parseLibbyJSON, type Mapping, type Row } from '../io/adapters';
import { commitImport, planImport, summarize, undoImport, type PlanItem, type UndoInfo } from '../io/merge';
import { exportBackup, isBackup, restoreBackup, toGoodreadsCSV, toStoryGraphCSV } from '../io/exporters';
import type { ImportRecord, ImportSource } from '../io/types';
import { PageHeader, Sheet, Toggle } from '../components/ui';

const SOURCE_NAME: Record<ImportSource, string> = { goodreads: 'Goodreads', storygraph: 'StoryGraph', libby: 'Libby timeline', generic: 'Spreadsheet / other app', native: '01-book-app backup' };

const GUIDES: { name: string; how: string }[] = [
  { name: 'Goodreads', how: 'Website → My Books → Import and export → Export Library. Download the CSV when it is ready.' },
  { name: 'StoryGraph', how: 'Profile icon → Manage Account → Export StoryGraph Library. Download the CSV.' },
  { name: 'Libby', how: 'Shelf → Timeline → Actions → Export Timeline → choose CSV (or JSON). Only returned loans are included.' },
  { name: 'Hardcover, Fable, Bookly, Libib, Bookshelf', how: 'Use the app\'s CSV export if it has one, or export your Goodreads library there first. 01-book-app guesses the columns, and you confirm them.' },
  { name: 'Kindle, Audible, Spotify, Apple Books', how: 'These don\'t offer a reading-history export. Add the books by search, then mark the copy as Kindle, Audible or Spotify. If Kindle syncs to Goodreads, import the Goodreads CSV.' },
];

interface Pending {
  source: ImportSource;
  fileName: string;
  headers?: string[];
  rows?: Row[];
  mapping?: Mapping;
  records?: ImportRecord[];
}

export default function ImportExport() {
  const [lastBackup] = useSetting<string | null>('lastBackupAt', null);
  const [undo] = useSetting<UndoInfo | null>('lastImportUndo', null);
  const [pending, setPending] = useState<Pending | null>(null);
  const [plan, setPlan] = useState<PlanItem[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [preferImported, setPreferImported] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const [showGuides, setShowGuides] = useState(false);

  const onFile = async (file?: File) => {
    if (!file) return;
    setDone(null);
    const text = await file.text();
    if (file.name.endsWith('.json') || text.trim().startsWith('{') || text.trim().startsWith('[')) {
      let json: unknown;
      try {
        json = JSON.parse(text);
      } catch {
        return alert('That JSON file could not be read.');
      }
      if (isBackup(json)) {
        if (!window.confirm(`Restore this backup from ${prettyDate(json.exportedAt.slice(0, 10))}? It REPLACES everything currently in the app.`)) return;
        setBusy(true);
        await restoreBackup(json);
        setBusy(false);
        setDone('Backup restored.');
        return;
      }
      const records = parseLibbyJSON(json);
      if (!records.length) return alert('No books found in that file.');
      return preview({ source: 'libby', fileName: file.name, records });
    }
    const { headers, rows } = parseCSV(text);
    if (!rows.length) return alert('No rows found in that file.');
    const source = detectSource(headers);
    if (source === 'generic') {
      setPending({ source, fileName: file.name, headers, rows, mapping: guessMapping(headers) });
      return;
    }
    const records = source === 'goodreads' ? fromGoodreads(rows) : source === 'storygraph' ? fromStoryGraph(rows) : fromLibby(rows);
    preview({ source, fileName: file.name, records });
  };

  const preview = async (p: Pending) => {
    setBusy(true);
    setPending(p);
    setPlan(await planImport(p.records!));
    setBusy(false);
  };

  const commit = async () => {
    if (!plan || !pending) return;
    setBusy(true);
    const s = summarize(plan);
    await commitImport(plan, { preferImported, label: `${SOURCE_NAME[pending.source]} · ${pending.fileName}` });
    setBusy(false);
    setPlan(null);
    setPending(null);
    setDone(`Imported: ${s.created} new, ${s.updated} updated, ${s.same} already up to date.`);
  };

  const backup = async () => {
    const data = await exportBackup();
    await shareOrDownload(`01-book-app-backup-${todayISO()}.json`, JSON.stringify(data), 'application/json');
    await setSetting('lastBackupAt', new Date().toISOString());
  };
  const exportCsv = async (kind: 'goodreads' | 'storygraph') => {
    const { csv, skipped } = kind === 'goodreads' ? await toGoodreadsCSV() : await toStoryGraphCSV();
    await shareOrDownload(`01-book-app-${kind}-${todayISO()}.csv`, csv, 'text/csv');
    if (skipped) setDone(`${skipped} unshelved book${skipped === 1 ? ' was' : 's were'} left out (give them a shelf to include them).`);
  };
  const exportEvents = async () => {
    const [events, authors] = await Promise.all([db.events.toArray(), db.authors.toArray()]);
    const names = new Map(authors.map((a) => [a.id, a.name]));
    await shareOrDownload('book-events.ics', eventsToICS(events, (id) => names.get(id) ?? ''), 'text/calendar');
  };

  const s = plan ? summarize(plan) : null;

  return (
    <div>
      <PageHeader back title="Import & export" />
      <div className="space-y-4 px-4">
        {done && <div className="flex items-center gap-2 rounded-xl bg-sage/15 p-3 text-sm"><CheckCircle2 size={18} className="text-sage" /> {done}</div>}

        <section className="card p-4">
          <h2 className="section-title mb-1">Import</h2>
          <p className="mb-3 text-sm text-muted">Goodreads, StoryGraph, Libby, 01-book-app backups, or any CSV. Nothing you already have is overwritten unless you choose to.</p>
          <label className="btn-primary w-full cursor-pointer">
            {busy ? <Loader2 size={16} className="animate-spin" /> : <FileUp size={16} />} Choose a file
            <input type="file" accept=".csv,.json,text/csv,application/json" className="hidden" onChange={(e) => { onFile(e.target.files?.[0]); e.target.value = ''; }} />
          </label>
          <button className="mt-3 flex w-full items-center justify-between text-sm font-semibold text-accent" onClick={() => setShowGuides(!showGuides)}>
            How do I export from my other apps? <ChevronDown size={16} className={showGuides ? 'rotate-180' : ''} />
          </button>
          {showGuides && (
            <div className="mt-2 space-y-2">
              {GUIDES.map((g) => (
                <div key={g.name} className="rounded-xl bg-sunk p-3 text-sm">
                  <div className="font-semibold">{g.name}</div>
                  <div className="text-muted">{g.how}</div>
                </div>
              ))}
            </div>
          )}
          {undo && (
            <button className="btn-ghost mt-3 w-full" onClick={async () => { if (window.confirm(`Undo "${undo.label}"? Books it added are removed and changed books are put back.`)) { await undoImport(undo); setDone('Last import undone.'); } }}>
              <RotateCcw size={16} /> Undo last import
            </button>
          )}
        </section>

        <section className="card p-4">
          <h2 className="section-title mb-1">Back up</h2>
          <p className="mb-3 text-sm text-muted">
            Your library lives on this phone. Save a backup to Files or iCloud Drive now and then. {lastBackup ? `Last backup: ${prettyDate(lastBackup.slice(0, 10))}.` : 'No backup yet.'}
          </p>
          <button className="btn-primary w-full" onClick={backup}><Database size={16} /> Save full backup</button>
        </section>

        <section className="card p-4">
          <h2 className="section-title mb-1">Export to other apps</h2>
          <p className="mb-3 text-sm text-muted">The Goodreads-format CSV is what StoryGraph, Hardcover, Fable and most others import.</p>
          <div className="grid gap-2">
            <button className="btn-ghost" onClick={() => exportCsv('goodreads')}><Download size={16} /> Goodreads-format CSV</button>
            <button className="btn-ghost" onClick={() => exportCsv('storygraph')}><Download size={16} /> StoryGraph-format CSV</button>
            <button className="btn-ghost" onClick={exportEvents}><Upload size={16} /> Events to calendar (.ics)</button>
          </div>
        </section>
      </div>

      {pending?.source === 'generic' && !plan && (
        <Sheet
          open
          onClose={() => setPending(null)}
          title="Match the columns"
          footer={
            <button className="btn-primary w-full" disabled={!pending.mapping?.title} onClick={() => preview({ ...pending, records: fromGeneric(pending.rows!, pending.mapping!) })}>
              Preview {pending.rows!.length} rows
            </button>
          }
        >
          <p className="mb-3 text-sm text-muted">Tell 01-book-app which column holds what. We guessed where we could.</p>
          {TARGET_FIELDS.map((f) => (
            <div key={f.id} className="mb-2 flex items-center gap-2">
              <span className="w-32 shrink-0 text-sm font-semibold">{f.label}{f.id === 'title' ? ' *' : ''}</span>
              <select
                className="input py-2 text-sm"
                value={pending.mapping?.[f.id] ?? ''}
                onChange={(e) => setPending({ ...pending, mapping: { ...pending.mapping, [f.id]: e.target.value || undefined } })}
              >
                <option value="">Skip</option>
                {pending.headers!.map((h) => <option key={h} value={h}>{h}{pending.rows![0]?.[h] ? ` (e.g. ${pending.rows![0][h].slice(0, 24)})` : ''}</option>)}
              </select>
            </div>
          ))}
        </Sheet>
      )}

      {plan && pending && s && (
        <Sheet
          open
          onClose={() => { setPlan(null); setPending(null); }}
          title={`Import from ${SOURCE_NAME[pending.source]}`}
          footer={<button className="btn-primary w-full" disabled={busy || s.created + s.updated === 0} onClick={commit}>{busy ? 'Importing…' : `Import ${s.created + s.updated} books`}</button>}
        >
          <div className="mb-3 grid grid-cols-3 gap-2 text-center">
            <Stat n={s.created} label="new" />
            <Stat n={s.updated} label="updated" />
            <Stat n={s.same} label="already here" />
          </div>
          {s.conflicts > 0 && (
            <>
              <p className="mb-2 text-sm"><b>{s.conflicts}</b> book{s.conflicts === 1 ? ' differs' : 's differ'} from your data (shelf or rating). By default yours are kept.</p>
              <Toggle label="Use the file's values instead" checked={preferImported} onChange={setPreferImported} />
            </>
          )}
          <div className="mt-2 divide-y divide-line">
            {plan.filter((p) => p.action !== 'same').slice(0, 200).map((p, i) => (
              <div key={i} className="py-2 text-sm">
                <div className="flex justify-between gap-2">
                  <span className="truncate font-semibold">{p.record.title}</span>
                  <span className={p.action === 'new' ? 'text-sage' : 'text-sky'}>{p.action}</span>
                </div>
                <div className="truncate text-xs text-muted">
                  {p.record.authors.join(', ')}{p.changes.length ? ` · + ${p.changes.join(', ')}` : ''}{p.conflicts.length ? ` · ${p.conflicts.join('; ')}` : ''}
                </div>
              </div>
            ))}
          </div>
        </Sheet>
      )}
    </div>
  );
}

function Stat({ n, label }: { n: number; label: string }) {
  return (
    <div className="rounded-xl bg-sunk p-2">
      <div className="font-serif text-2xl font-semibold">{n}</div>
      <div className="text-xs text-muted">{label}</div>
    </div>
  );
}
