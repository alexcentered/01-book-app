import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Link2, Monitor, Moon, Share, SquarePlus, Sun, Trash2 } from 'lucide-react';
import { parseSetupLink } from './Activate';
import { db, TABLES } from '../db/db';
import { useSetting, useTheme, type ThemePref } from '../lib/hooks';
import { Field, PageHeader, Segmented } from '../components/ui';

export default function Settings() {
  const [theme, setTheme] = useTheme();
  const [name, setName] = useSetting('readerName', '');
  const [draft, setDraft] = useState<string | null>(null);
  const [persisted, setPersisted] = useState<boolean | null>(null);
  const navigate = useNavigate();
  const [setupText, setSetupText] = useState('');
  const setup = parseSetupLink(setupText);
  const standalone = typeof window !== 'undefined' && (matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone);

  return (
    <div>
      <PageHeader back title="Settings" />
      <div className="space-y-4 px-4">
        <section className="card p-4">
          <Field label="Your name (for the greeting)">
            <input className="input" value={draft ?? name} onChange={(e) => setDraft(e.target.value)} onBlur={() => { if (draft != null) setName(draft.trim()); setDraft(null); }} />
          </Field>
          <p className="label">Appearance</p>
          <Segmented<ThemePref>
            options={[
              { id: 'system', label: 'Auto' },
              { id: 'light', label: 'Light' },
              { id: 'dark', label: 'Dark' },
            ]}
            value={theme}
            onChange={setTheme}
          />
          <p className="mt-2 flex items-center gap-3 text-xs text-muted">
            <Monitor size={14} /> Auto follows your iPhone's light/dark setting <Sun size={14} /> <Moon size={14} />
          </p>
        </section>

        <section className="card p-4">
          <h2 className="section-title mb-1">Library setup link</h2>
          <p className="mb-2 text-xs text-muted">Paste the link from your message to bring your books and covers into this app. It's safe to use again: nothing is duplicated.</p>
          <div className="flex gap-2">
            <input className="input flex-1" value={setupText} onChange={(e) => setSetupText(e.target.value)} placeholder="Paste the link here" aria-label="Library setup link" autoComplete="off" />
            <button className="btn-primary shrink-0 px-3" disabled={!setup} onClick={() => setup && navigate(`/activate/${setup.invite}/${setup.key}`)}>
              <Link2 size={16} /> Open
            </button>
          </div>
          {setupText && !setup && <p role="alert" className="mt-2 text-xs text-ember">That isn't the whole link. Copy all of it from the message.</p>}
        </section>

        {!standalone && (
          <section className="card p-4">
            <h2 className="section-title mb-2">Put 01-book-app on your home screen</h2>
            <ol className="space-y-2 text-sm">
              <li className="flex items-center gap-2"><span className="chip">1</span> Open this page in <b>Safari</b></li>
              <li className="flex items-center gap-2"><span className="chip">2</span> Tap <Share size={16} className="text-accent" /> <b>Share</b></li>
              <li className="flex items-center gap-2"><span className="chip">3</span> Tap <SquarePlus size={16} className="text-accent" /> <b>Add to Home Screen</b></li>
            </ol>
            <p className="mt-2 text-xs text-muted">It opens full-screen, works offline, and the phone keeps your library safe from automatic cleanup.</p>
          </section>
        )}

        <section className="card p-4">
          <h2 className="section-title mb-1">Storage</h2>
          <p className="mb-3 text-sm text-muted">Everything is stored privately on this device. No account, no tracking.</p>
          <button className="btn-ghost w-full" onClick={async () => setPersisted((await navigator.storage?.persist?.()) ?? false)}>
            Check storage protection
          </button>
          {persisted != null && <p className="mt-2 text-sm">{persisted ? 'Protected: the browser will not clear your library.' : 'Not guaranteed yet. Add 01-book-app to your home screen, and back up regularly.'}</p>}
        </section>

        <section className="card p-4">
          <h2 className="section-title mb-1">Start over</h2>
          <p className="mb-3 text-sm text-muted">Erase every book, session and event on this device. Make a backup first.</p>
          <button
            className="btn-danger w-full"
            onClick={async () => {
              if (window.prompt('Type ERASE to delete everything') !== 'ERASE') return;
              await db.transaction('rw', TABLES.map((t) => db.table(t)), async () => {
                for (const t of TABLES) await db.table(t).clear();
                await db.settings.put({ key: 'seeded', value: true });
              });
              location.reload();
            }}
          >
            <Trash2 size={16} /> Erase all data
          </button>
        </section>
        <p className="pb-4 text-center text-xs text-muted">01-book-app · book data from Google Books and Open Library</p>
      </div>
    </div>
  );
}
