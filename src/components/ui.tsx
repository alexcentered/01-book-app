import cover9780062941282 from '../assets/covers/9780062941282.jpg';
import cover9780062872845 from '../assets/covers/9780062872845.jpg';
import cover9780062872869 from '../assets/covers/9780062872869.jpg';
import cover9781538715680 from '../assets/covers/9781538715680.jpg';
import { cloneElement, isValidElement, useEffect, useId, useMemo, useRef, useState, type ReactElement, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { ChevronLeft, Flame, Star, X, Plus } from 'lucide-react';
import type { Book, Mode } from '../lib/types';
import { findMissingCover } from '../lib/autoCover';
import { MODE_COLOR } from '../lib/labels';

export function PageHeader({ title, back, right, sub }: { title: ReactNode; back?: boolean; right?: ReactNode; sub?: ReactNode }) {
  const nav = useNavigate();
  return (
    <header className="pt-safe sticky top-0 z-20 bg-paper/90 px-4 pb-2 backdrop-blur-md">
      <div className="flex min-h-[44px] items-center gap-2">
        {back && (
          <button aria-label="Back" onClick={() => (history.length > 1 ? nav(-1) : nav('/'))} className="-ml-2 rounded-full p-1.5 text-ink active:bg-sunk">
            <ChevronLeft size={26} />
          </button>
        )}
        <h1 className="min-w-0 flex-1 truncate font-serif text-[26px] font-semibold leading-tight">{title}</h1>
        {right}
      </div>
      {sub && <div className="mt-0.5 text-sm text-muted">{sub}</div>}
    </header>
  );
}

export function useObjectUrl(blob?: Blob): string | undefined {
  const url = useMemo(() => (blob ? URL.createObjectURL(blob) : undefined), [blob]);
  useEffect(() => () => void (url && URL.revokeObjectURL(url)), [url]);
  return url;
}

const SPINES = ['#7C4A33', '#3F5E5A', '#8A6A2E', '#5B4B3A', '#2F4858', '#6B3E2E', '#4E6B45', '#8C5A3C'];
function hash(s: string) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return Math.abs(h);
}

// Edition jackets for ISBN URLs that Open Library returns as missing.
const localCovers: Record<string, string> = {
  'https://covers.openlibrary.org/b/isbn/9780062941282-L.jpg?default=false': cover9780062941282,
  'https://covers.openlibrary.org/b/isbn/9780062872845-L.jpg?default=false': cover9780062872845,
  'https://covers.openlibrary.org/b/isbn/9780062872869-L.jpg?default=false': cover9780062872869,
  'https://covers.openlibrary.org/b/isbn/9781538715680-L.jpg?default=false': cover9781538715680,
};

const SIZES = { xs: 'w-10', sm: 'w-14', md: 'w-24', lg: 'w-36', xl: 'w-44' } as const;

export function Cover({ book, size = 'md', className = '' }: { book: Pick<Book, 'title' | 'coverUrl' | 'customCover'> & { author?: string; id?: string }; size?: keyof typeof SIZES; className?: string }) {
  const host = useRef<HTMLDivElement>(null);
  const blobUrl = useObjectUrl(book.customCover);
  const [failed, setFailed] = useState(false);
  const coverUrl = book.coverUrl && (localCovers[book.coverUrl] ?? book.coverUrl);
  const src = blobUrl ?? (failed ? undefined : coverUrl);
  useEffect(() => setFailed(false), [book.coverUrl]);
  useEffect(() => {
    const id = book.id;
    if (!host.current || !id || book.customCover || (coverUrl && !failed)) return;
    const element = host.current;
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) findMissingCover(id);
    });
    const retry = () => { observer.unobserve(element); observer.observe(element); };
    observer.observe(element);
    window.addEventListener('online',retry);
    return () => { observer.disconnect(); window.removeEventListener('online',retry); };
  }, [book.id, book.customCover, coverUrl, failed]);
  return (
    <div ref={host} className={`${SIZES[size]} relative aspect-[2/3] shrink-0 overflow-hidden rounded-md shadow-book ${className}`}>
      {src ? (
        <img src={src} alt={book.title} loading="lazy" onError={() => setFailed(true)} className="h-full w-full object-cover" />
      ) : (
        <div aria-hidden="true" className="flex h-full w-full flex-col justify-between p-2 text-[#F7F1E7]" style={{ background: SPINES[hash(book.title) % SPINES.length] }}>
          <span className={`font-serif font-semibold leading-tight ${size === 'xs' || size === 'sm' ? 'text-[8px]' : 'text-[13px]'} line-clamp-4`}>{book.title}</span>
          {book.author && size !== 'xs' && size !== 'sm' && <span className="text-[10px] opacity-80">{book.author}</span>}
        </div>
      )}
    </div>
  );
}

/** Star rating with quarter-star precision (StoryGraph style). */
export function Stars({ value, onChange, size = 22 }: { value?: number; onChange?: (v: number | undefined) => void; size?: number }) {
  const v = value ?? 0;
  return (
    <div className="flex items-center gap-2">
      <div className="flex">
        {[1, 2, 3, 4, 5].map((i) => {
          const fill = Math.max(0, Math.min(1, v - (i - 1)));
          return (
            <button
              key={i}
              type="button"
              disabled={!onChange}
              aria-label={`${i} stars`}
              onClick={() => onChange?.(v === i ? undefined : i)}
              className="relative p-0.5 disabled:cursor-default"
            >
              <Star size={size} className="text-line" fill="currentColor" strokeWidth={0} />
              <span className="absolute inset-0 overflow-hidden p-0.5" style={{ width: `${fill * 100}%` }}>
                <Star size={size} className="text-gold" fill="currentColor" strokeWidth={0} />
              </span>
            </button>
          );
        })}
      </div>
      {onChange && (
        <div className="flex items-center gap-1 text-xs">
          <button type="button" className="chip" onClick={() => onChange(Math.max(0.25, v - 0.25))}>−¼</button>
          <span className="w-9 text-center font-bold tabular-nums">{value != null ? v.toFixed(2).replace(/0$/, '') : '—'}</span>
          <button type="button" className="chip" onClick={() => onChange(Math.min(5, v + 0.25))}>+¼</button>
        </div>
      )}
    </div>
  );
}

export function Spice({ value, onChange, size = 20 }: { value?: number; onChange?: (v: number | undefined) => void; size?: number }) {
  const v = value ?? 0;
  return (
    <div className="flex" role={onChange ? 'group' : 'img'} aria-label={onChange ? 'Spice level' : `Spice ${v} of 5`}>
      {[1, 2, 3, 4, 5].map((i) =>
        onChange ? (
          <button key={i} type="button" aria-label={`Spice ${i} of 5`} aria-pressed={i <= v} onClick={() => onChange(v === i ? undefined : i)} className="p-0.5">
            <Flame size={size} className={i <= v ? 'text-ember' : 'text-line'} fill={i <= v ? 'currentColor' : 'none'} />
          </button>
        ) : (
          <span key={i} className="p-0.5" aria-hidden="true">
            <Flame size={size} className={i <= v ? 'text-ember' : 'text-line'} fill={i <= v ? 'currentColor' : 'none'} />
          </span>
        ),
      )}
    </div>
  );
}

export function Sheet({ open, onClose, title, children, footer }: { open: boolean; onClose: () => void; title: string; children: ReactNode; footer?: ReactNode }) {
  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => void (document.body.style.overflow = prev);
  }, [open]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center" role="dialog" aria-modal="true" aria-label={title}>
      <div className="absolute inset-0 bg-black/40" onClick={onClose} />
      <div className="relative flex max-h-[92vh] w-full max-w-lg flex-col rounded-t-3xl bg-paper shadow-2xl">
        <div className="flex items-center gap-2 border-b border-line px-5 pb-3 pt-4">
          <h2 className="flex-1 font-serif text-xl font-semibold">{title}</h2>
          <button aria-label="Close" onClick={onClose} className="rounded-full bg-sunk p-1.5">
            <X size={18} />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto px-5 py-4">{children}</div>
        {footer && <div className="pb-safe border-t border-line px-5 py-3">{footer}</div>}
      </div>
    </div>
  );
}

/**
 * A single input/select/textarea child gets a real <label for>. Anything else (button groups,
 * tag inputs, rows of controls) becomes a labelled group, so buttons keep their own names.
 */
export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  const id = useId();
  const single = isValidElement(children) && typeof children.type === 'string' && ['input', 'select', 'textarea'].includes(children.type);
  if (single) {
    return (
      <div className="mb-3">
        <label htmlFor={id} className="label">{label}</label>
        {cloneElement(children as ReactElement<{ id?: string }>, { id })}
        {hint && <span className="mt-1 block text-xs text-muted">{hint}</span>}
      </div>
    );
  }
  return (
    <div className="mb-3" role="group" aria-labelledby={id}>
      <span id={id} className="label">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-muted">{hint}</span>}
    </div>
  );
}

export function Toggle({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <button type="button" onClick={() => onChange(!checked)} className="mb-2 flex w-full items-center justify-between rounded-xl bg-card px-3 py-2.5 text-left text-sm">
      <span>{label}</span>
      <span className={`relative h-6 w-10 rounded-full transition ${checked ? 'bg-accent' : 'bg-line'}`}>
        <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition ${checked ? 'left-[18px]' : 'left-0.5'}`} />
      </span>
    </button>
  );
}

export function Segmented<T extends string>({ options, value, onChange }: { options: { id: T; label: string }[]; value: T; onChange: (v: T) => void }) {
  return (
    <div className="no-scrollbar flex gap-1.5 overflow-x-auto pb-1">
      {options.map((o) => (
        <button key={o.id} type="button" onClick={() => onChange(o.id)} className={value === o.id ? 'chip-on' : 'chip'}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** Free-text tag input with suggestions (tropes, moods, genres, tags). */
export function TagInput({ value, onChange, suggestions = [], placeholder }: { value: string[]; onChange: (v: string[]) => void; suggestions?: string[]; placeholder?: string }) {
  const [text, setText] = useState('');
  const add = (t: string) => {
    const s = t.trim().toLowerCase();
    if (s && !value.includes(s)) onChange([...value, s]);
    setText('');
  };
  const sugg = suggestions.filter((s) => !value.includes(s) && (!text || s.includes(text.toLowerCase()))).slice(0, 12);
  return (
    <div>
      <div className="mb-2 flex flex-wrap gap-1.5">
        {value.map((t) => (
          <button key={t} type="button" className="chip-on" onClick={() => onChange(value.filter((x) => x !== t))}>
            {t} <X size={12} />
          </button>
        ))}
      </div>
      <div className="flex gap-2">
        <input
          className="input"
          value={text}
          placeholder={placeholder ?? 'Add…'}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ',') {
              e.preventDefault();
              add(text);
            }
          }}
        />
        <button type="button" className="btn-ghost px-3" onClick={() => add(text)} aria-label="Add tag">
          <Plus size={18} />
        </button>
      </div>
      {sugg.length > 0 && (
        <div className="no-scrollbar mt-2 flex gap-1.5 overflow-x-auto">
          {sugg.map((s) => (
            <button key={s} type="button" className="chip text-muted" onClick={() => add(s)}>
              + {s}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** Stacked bar showing how far she got in each mode. */
export function ModeBars({ byMode, compact }: { byMode: Record<Mode, { percent: number; minutes: number; sessions: number }>; compact?: boolean }) {
  const modes = (Object.keys(byMode) as Mode[]).filter((m) => byMode[m].sessions > 0);
  if (!modes.length) return null;
  return (
    <div className="space-y-1.5">
      {modes.map((m) => (
        <div key={m} className="flex items-center gap-2 text-xs">
          {!compact && (
            <span className="flex w-24 items-center gap-1.5 font-semibold text-ink">
              <span className={`h-2.5 w-2.5 rounded-sm ${MODE_COLOR[m].bg}`} />
              {m[0].toUpperCase() + m.slice(1)}
            </span>
          )}
          <div className="h-2 flex-1 overflow-hidden rounded-full bg-sunk">
            <div className={`h-full rounded-full ${MODE_COLOR[m].bg}`} style={{ width: `${byMode[m].percent}%` }} />
          </div>
          <span className="w-9 text-right tabular-nums text-muted">{Math.round(byMode[m].percent)}%</span>
        </div>
      ))}
    </div>
  );
}

export function ProgressBar({ value }: { value: number }) {
  return (
    <div className="h-1.5 w-full overflow-hidden rounded-full bg-sunk">
      <div className="h-full rounded-full bg-accent" style={{ width: `${Math.max(0, Math.min(100, value))}%` }} />
    </div>
  );
}

export function Empty({ icon, title, children }: { icon?: ReactNode; title: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-center px-6 py-10 text-center">
      {icon && <div className="mb-3 text-muted">{icon}</div>}
      <p className="font-serif text-lg font-semibold">{title}</p>
      {children && <div className="mt-1 text-sm text-muted">{children}</div>}
    </div>
  );
}

export function Section({ title, action, children, className = '' }: { title: string; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`mb-6 ${className}`}>
      <div className="mb-2 flex items-center justify-between px-4">
        <h2 className="section-title">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

export function confirmDelete(what: string) {
  return window.confirm(`Delete ${what}? This can't be undone.`);
}
