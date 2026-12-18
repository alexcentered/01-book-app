import { useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { forceCollide, forceLink, forceManyBody, forceSimulation, forceX, forceY, type SimulationLinkDatum, type SimulationNodeDatum } from 'd3-force';
import { Minus, Plus, RotateCcw } from 'lucide-react';
import { db } from '../db/db';
import { Empty, PageHeader, Segmented } from '../components/ui';

type Kind = 'book' | 'author' | 'event';
interface Node extends SimulationNodeDatum {
  id: string;
  kind: Kind;
  label: string;
  href: string;
  weight: number;
}
type Edge = SimulationLinkDatum<Node> & { source: string | Node; target: string | Node };

// Validated categorical slots (blue / orange / aqua); shape is the secondary encoding.
const COLOR: Record<Kind, string> = { book: 'rgb(var(--m-digital))', author: 'rgb(var(--m-paper))', event: 'rgb(var(--m-audio))' };
type Scope = 'all' | 'reading' | 'events';

export default function RelationshipMap() {
  const books = useLiveQuery(() => db.books.toArray(), []);
  const authors = useLiveQuery(() => db.authors.toArray(), []);
  const events = useLiveQuery(() => db.events.toArray(), []);
  const preorders = useLiveQuery(() => db.preorders.toArray(), []);
  const [scope, setScope] = useState<Scope>('all');
  const [sel, setSel] = useState<string | null>(null);
  const [view, setView] = useState({ x: 0, y: 0, k: 1 });
  const drag = useRef<{ x: number; y: number; vx: number; vy: number } | null>(null);

  const graph = useMemo(() => {
    if (!books || !authors || !events || !preorders) return null;
    let bs = books;
    if (scope === 'reading') bs = books.filter((b) => ['reading', 'up-next', 'tbr', 'paused'].includes(b.shelf) || preorders.some((p) => p.bookId === b.id));
    let evs = events;
    const eventAuthorIds = new Set(events.flatMap((e) => e.authorIds));
    if (scope === 'events') {
      evs = events.filter((e) => e.authorIds.length || e.bookIds.length);
      bs = books.filter((b) => b.authorIds.some((a) => eventAuthorIds.has(a)) || events.some((e) => e.bookIds.includes(b.id)));
    }
    const bookIds = new Set(bs.map((b) => b.id));
    const usedAuthors = new Set([...bs.flatMap((b) => b.authorIds), ...evs.flatMap((e) => e.authorIds)]);
    const nodes: Node[] = [
      ...authors.filter((a) => usedAuthors.has(a.id)).map((a) => ({ id: a.id, kind: 'author' as const, label: a.name, href: `/author/${a.id}`, weight: 0 })),
      ...bs.map((b) => ({ id: b.id, kind: 'book' as const, label: b.title, href: `/book/${b.id}`, weight: 0 })),
      ...evs.map((e) => ({ id: e.id, kind: 'event' as const, label: e.name, href: `/event/${e.id}`, weight: 0 })),
    ];
    const ids = new Set(nodes.map((n) => n.id));
    const edges: Edge[] = [];
    for (const b of bs) for (const a of b.authorIds) if (ids.has(a)) edges.push({ source: b.id, target: a });
    for (const e of evs) {
      for (const a of e.authorIds) if (ids.has(a)) edges.push({ source: e.id, target: a });
      for (const b of e.bookIds) if (bookIds.has(b)) edges.push({ source: e.id, target: b });
    }
    for (const p of preorders) if (p.pickupEventId && ids.has(p.pickupEventId) && bookIds.has(p.bookId)) edges.push({ source: p.pickupEventId, target: p.bookId });
    const deg = new Map<string, number>();
    for (const e of edges) for (const k of [e.source, e.target] as string[]) deg.set(k, (deg.get(k) ?? 0) + 1);
    nodes.forEach((n) => (n.weight = deg.get(n.id) ?? 0));
    const sim = forceSimulation(nodes)
      .force('link', forceLink<Node, Edge>(edges).id((d) => d.id).distance(38).strength(0.7))
      .force('charge', forceManyBody().strength(-70))
      .force('x', forceX(0).strength(0.06))
      .force('y', forceY(0).strength(0.06))
      .force('collide', forceCollide<Node>().radius((d) => radius(d) + 3))
      .stop();
    for (let i = 0; i < 300; i++) sim.tick();
    return { nodes, edges, deg };
  }, [books, authors, events, preorders, scope]);

  if (!graph) return null;
  const neighbors = new Set<string>();
  if (sel)
    for (const e of graph.edges) {
      const s = (e.source as Node).id;
      const t = (e.target as Node).id;
      if (s === sel) neighbors.add(t);
      if (t === sel) neighbors.add(s);
    }
  const selected = graph.nodes.find((n) => n.id === sel);
  const W = 360;
  const H = 480;

  return (
    <div>
      <PageHeader back title="Connections" sub="Books, authors and events, and how they link" />
      <div className="px-4">
        <Segmented<Scope> options={[{ id: 'all', label: 'Everything' }, { id: 'reading', label: 'Reading & TBR' }, { id: 'events', label: 'Event links' }]} value={scope} onChange={(s) => { setScope(s); setSel(null); }} />
        <div className="mt-2 flex items-center gap-4 text-xs">
          <Legend kind="book" label="Book" />
          <Legend kind="author" label="Author" />
          <Legend kind="event" label="Event" />
          <span className="ml-auto text-muted">{graph.nodes.length} nodes</span>
        </div>
      </div>
      {graph.nodes.length === 0 ? (
        <Empty title="Nothing to connect yet">Add books, authors and event lineups to see the web.</Empty>
      ) : (
        <div className="card relative mx-4 mt-3 overflow-hidden" style={{ touchAction: 'none' }}>
          <svg
            viewBox={`${-W / 2} ${-H / 2} ${W} ${H}`}
            className="h-[60vh] w-full select-none"
            onPointerDown={(e) => (drag.current = { x: e.clientX, y: e.clientY, vx: view.x, vy: view.y })}
            onPointerMove={(e) => drag.current && setView({ ...view, x: drag.current.vx + (e.clientX - drag.current.x) / view.k, y: drag.current.vy + (e.clientY - drag.current.y) / view.k })}
            onPointerUp={() => (drag.current = null)}
            onPointerLeave={() => (drag.current = null)}
          >
            <g transform={`scale(${view.k}) translate(${view.x} ${view.y})`}>
              {graph.edges.map((e, i) => {
                const s = e.source as Node;
                const t = e.target as Node;
                const hot = sel && (s.id === sel || t.id === sel);
                return <line key={i} x1={s.x} y1={s.y} x2={t.x} y2={t.y} stroke="rgb(var(--muted))" strokeOpacity={sel ? (hot ? 0.9 : 0.08) : 0.3} strokeWidth={hot ? 1.5 : 1} />;
              })}
              {graph.nodes.map((n) => {
                const dim = sel && n.id !== sel && !neighbors.has(n.id);
                const r = radius(n);
                const showLabel = n.kind !== 'book' ? n.weight >= 2 || n.id === sel || neighbors.has(n.id) : n.id === sel || (sel && neighbors.has(n.id));
                return (
                  <g key={n.id} transform={`translate(${n.x} ${n.y})`} opacity={dim ? 0.15 : 1} onClick={(e) => { e.stopPropagation(); setSel(sel === n.id ? null : n.id); }} className="cursor-pointer">
                    <circle r={r + 8} fill="transparent" />
                    <Shape kind={n.kind} r={r} />
                    {showLabel && (
                      <text y={r + 10} textAnchor="middle" fontSize={8} fontWeight={600} fill="rgb(var(--ink))" stroke="rgb(var(--card))" strokeWidth={2.5} paintOrder="stroke">
                        {n.label.length > 22 ? n.label.slice(0, 21) + '…' : n.label}
                      </text>
                    )}
                  </g>
                );
              })}
            </g>
          </svg>
          <div className="absolute right-2 top-2 flex flex-col gap-1">
            <button className="rounded-full bg-card p-1.5 shadow" aria-label="Zoom in" onClick={() => setView({ ...view, k: Math.min(4, view.k * 1.4) })}><Plus size={16} /></button>
            <button className="rounded-full bg-card p-1.5 shadow" aria-label="Zoom out" onClick={() => setView({ ...view, k: Math.max(0.4, view.k / 1.4) })}><Minus size={16} /></button>
            <button className="rounded-full bg-card p-1.5 shadow" aria-label="Reset view" onClick={() => setView({ x: 0, y: 0, k: 1 })}><RotateCcw size={16} /></button>
          </div>
        </div>
      )}
      {selected && (
        <div className="card mx-4 mt-3 flex items-center gap-3 p-3">
          <svg width={22} height={22} viewBox="-11 -11 22 22"><Shape kind={selected.kind} r={8} /></svg>
          <div className="min-w-0 flex-1">
            <div className="truncate font-semibold">{selected.label}</div>
            <div className="text-xs text-muted">{neighbors.size} connection{neighbors.size === 1 ? '' : 's'}</div>
          </div>
          <Link to={selected.href} className="btn-primary py-2">Open</Link>
        </div>
      )}
      <p className="mt-3 px-4 text-center text-xs text-muted">Tap a node to highlight its links. Drag to pan.</p>
    </div>
  );
}

const radius = (n: Node) => (n.kind === 'book' ? 5 : 6 + Math.min(8, n.weight));

function Shape({ kind, r }: { kind: Kind; r: number }) {
  const ring = { stroke: 'rgb(var(--card))', strokeWidth: 2 };
  if (kind === 'author') return <circle r={r} fill={COLOR.author} {...ring} />;
  if (kind === 'event') return <rect x={-r} y={-r} width={r * 2} height={r * 2} transform="rotate(45)" rx={2} fill={COLOR.event} {...ring} />;
  return <rect x={-r * 0.75} y={-r} width={r * 1.5} height={r * 2} rx={1.5} fill={COLOR.book} {...ring} />;
}

function Legend({ kind, label }: { kind: Kind; label: string }) {
  return (
    <span className="flex items-center gap-1.5 font-semibold">
      <svg width={14} height={14} viewBox="-7 -7 14 14"><Shape kind={kind} r={5} /></svg>
      {label}
    </span>
  );
}
