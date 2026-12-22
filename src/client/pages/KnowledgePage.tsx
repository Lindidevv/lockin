import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Minus, Plus, Search } from 'lucide-react';
import { DOMAINS } from '../../shared/brand';
import type { GraphNode, KnowledgeGraph } from '../../shared/graph';
import type { NoteDTO } from '../../shared/types';
import { AskBox } from '../components/AskBox';
import { MarkdownView } from '../components/MarkdownView';
import { REGION_COLOR } from '../cortex/palette';
import { useCortex } from '../cortex/stage';
import { api } from '../lib/api';

const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString('en')} ${n === 1 ? one : many}`;

export function KnowledgePage() {
  const cortex = useCortex();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const noteId = params.get('note');
  const [graph, setGraph] = useState<KnowledgeGraph | null>(null);
  const [failed, setFailed] = useState(false);
  const [note, setNote] = useState<NoteDTO | null>(null);
  const [noteError, setNoteError] = useState(false);
  const [query, setQuery] = useState('');
  const [folder, setFolder] = useState<string | null>(null);
  const [learnedOnly, setLearnedOnly] = useState(false);
  const [hover, setHover] = useState<string | null>(null);
  const [shown, setShown] = useState(40);
  const search = useDeferredValue(query.trim().toLowerCase());
  const stageRef = useRef<HTMLDivElement | null>(null);
  const labels = useRef(new Map<string, HTMLElement>());
  const drag = useRef<{ x: number; y: number; far: number } | null>(null);
  const panelRef = useRef<HTMLElement | null>(null);

  function load() {
    setFailed(false);
    api
      .graph()
      .then((g) => {
        setGraph(g);
        cortex.setGraph(g);
      })
      .catch(() => setFailed(true));
  }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(load, [cortex]);

  const byId = useMemo(() => new Map((graph?.nodes ?? []).map((n) => [n.id, n])), [graph]);
  const joined = useMemo(() => {
    const m = new Map<string, GraphNode[]>();
    for (const [a, b] of graph?.edges ?? []) {
      const x = byId.get(a);
      const y = byId.get(b);
      if (!x || !y) continue;
      m.set(a, [...(m.get(a) ?? []), y]);
      m.set(b, [...(m.get(b) ?? []), x]);
    }
    for (const list of m.values()) list.sort((a, b) => b.degree - a.degree);
    return m;
  }, [graph, byId]);
  const folders = useMemo(() => {
    const m = new Map<string, { id: string; name: string; domain: GraphNode['domain']; count: number }>();
    for (const n of graph?.nodes ?? []) {
      const f = m.get(n.folderId) ?? { id: n.folderId, name: n.folderName, domain: n.domain, count: 0 };
      f.count++;
      m.set(n.folderId, f);
    }
    return [...m.values()].sort((a, b) => b.count - a.count);
  }, [graph]);
  const list = useMemo(() => {
    const from = (graph?.nodes ?? []).filter(
      (n) => (!learnedOnly || n.learned) && (!folder || n.folderId === folder) && (!search || n.title.toLowerCase().includes(search)),
    );
    return from.sort((a, b) => b.degree - a.degree || a.title.localeCompare(b.title));
  }, [graph, folder, search, learnedOnly]);
  const learned = useMemo(() => (graph?.nodes ?? []).filter((n) => n.learned).length, [graph]);
  useEffect(() => setShown(40), [folder, search, learnedOnly]);

  const open = noteId && byId.has(noteId) ? byId.get(noteId)! : null;
  const near = open ? (joined.get(open.id) ?? []) : [];

  useEffect(() => {
    cortex.selectNote(graph ? noteId : null);
    cortex.hoverNote(null);
    setHover(null);
  }, [cortex, graph, noteId]);
  // The brain shows what the filters leave, so a group can be seen on its own.
  useEffect(() => {
    const kept = (graph?.nodes ?? []).filter((n) => (!learnedOnly || n.learned) && (!folder || n.folderId === folder));
    cortex.showOnly(graph && (learnedOnly || folder) ? new Set(kept.map((n) => n.id)) : null);
  }, [cortex, graph, folder, learnedOnly]);
  useEffect(() => () => {
    cortex.showOnly(null);
    cortex.selectNote(null);
    cortex.hoverNote(null);
  }, [cortex]);

  useEffect(() => {
    setNote(null);
    setNoteError(false);
    if (!noteId) return;
    let stale = false;
    api
      .getNote(noteId)
      .then((r) => !stale && setNote(r.note))
      .catch(() => !stale && setNoteError(true));
    panelRef.current?.scrollTo(0, 0);
    return () => {
      stale = true;
    };
  }, [noteId]);

  useEffect(() => {
    cortex.track((marks) => {
      const stage = stageRef.current;
      if (!stage) return;
      const box = stage.getBoundingClientRect();
      const seen = new Set<string>();
      const taken: { x: number; y: number; w: number }[] = [];
      for (const m of marks) {
        const el = labels.current.get(m.id);
        if (!el) continue;
        seen.add(m.id);
        const w = el.offsetWidth;
        const x = m.x - box.left + 14;
        const y = m.y - box.top - 13;
        const clash = taken.some((t) => Math.abs(t.y - y) < 26 && x < t.x + t.w + 6 && t.x < x + w + 6);
        const out = x < 0 || y < 0 || x + w > box.width || y > box.height - 30;
        el.style.transform = `translate(${x}px, ${y}px)`;
        el.style.opacity = clash || out ? '0' : m.back ? '0.7' : '1';
        if (!clash && !out) taken.push({ x, y, w });
      }
      for (const [id, el] of labels.current) if (!seen.has(id)) el.style.opacity = '0';
    });
    return () => cortex.track(null);
  }, [cortex]);

  // Wheel must be a real listener: React's is passive and could not stop the page scrolling too.
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage || !graph) return;
    const onWheel = (e: WheelEvent) => {
      if (window.innerWidth < 1024) return;
      e.preventDefault();
      cortex.zoom(Math.exp(e.deltaY * 0.0011));
    };
    stage.addEventListener('wheel', onWheel, { passive: false });
    return () => stage.removeEventListener('wheel', onWheel);
  }, [cortex, graph]);

  const choose = (id: string | null) => {
    if (id) setParams({ note: id });
    else setParams({});
  };

  if (!graph) {
    return (
      <div className="mind-loading" role="status">
        <p>{failed ? 'Your notes could not be loaded.' : 'Lighting up your notes…'}</p>
        {failed && (
          <button type="button" className="btn-ghost" onClick={load}>
            Try again
          </button>
        )}
      </div>
    );
  }

  const tags: { id: string; text: string; domain: GraphNode['domain'] }[] = open || hover
    ? [...(open ? [open, ...near.slice(0, 7)] : []), ...(hover && byId.has(hover) ? [byId.get(hover)!] : [])]
        .filter((n, i, all) => all.findIndex((x) => x.id === n.id) === i)
        .map((n) => ({ id: n.id, text: n.title, domain: n.domain }))
    : folders.filter((f) => (!folder || f.id === folder) && (!learnedOnly || graph.nodes.some((n) => n.learned && n.folderId === f.id))).map((f) => ({ id: `folder:${f.id}`, text: f.name, domain: f.domain }));

  return (
    <div className="know">
      <div
        ref={stageRef}
        className="know-stage"
        data-hover={hover !== null}
        onPointerDown={(e) => {
          if ((e.target as HTMLElement).closest('button')) return;
          drag.current = { x: e.clientX, y: e.clientY, far: 0 };
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (d) {
            const dx = e.clientX - d.x;
            const dy = e.clientY - d.y;
            d.x = e.clientX;
            d.y = e.clientY;
            d.far += Math.abs(dx) + Math.abs(dy);
            cortex.orbit(dx * 0.006, dy * 0.004);
          } else if (e.pointerType === 'mouse') {
            const id = cortex.pick(e.clientX, e.clientY);
            if (id !== hover) {
              setHover(id);
              cortex.hoverNote(id);
            }
          }
        }}
        onPointerUp={(e) => {
          const moved = (drag.current?.far ?? 99) > 6;
          drag.current = null;
          if (moved) return;
          const id = cortex.pick(e.clientX, e.clientY);
          if (id) choose(id);
          else if (open) choose(null);
        }}
        onPointerCancel={() => {
          drag.current = null;
        }}
        onPointerLeave={() => {
          if (drag.current) return;
          setHover(null);
          cortex.hoverNote(null);
        }}
      >
        <div aria-hidden="true">
          {tags.map((t) => (
            <span
              key={t.id}
              className="know-label"
              data-main={t.id === open?.id || t.id === hover}
              ref={(el) => {
                if (el) labels.current.set(t.id, el);
                else labels.current.delete(t.id);
              }}
            >
              <i style={{ background: REGION_COLOR[t.domain] }} />
              {t.text}
            </span>
          ))}
        </div>
        <div className="know-zoom">
          <button type="button" aria-label="Move closer" onClick={() => cortex.zoom(0.8)}>
            <Plus size={18} />
          </button>
          <button type="button" aria-label="Move back" onClick={() => cortex.zoom(1.25)}>
            <Minus size={18} />
          </button>
        </div>
      </div>

      <section className="know-panel" ref={panelRef} aria-live="off">
        {open || noteId ? (
          <article>
            <button type="button" className="know-back" onClick={() => choose(null)}>
              <ArrowLeft size={16} /> All notes
            </button>
            <h1>{open?.title ?? note?.title ?? 'Note'}</h1>
            {noteError && <p className="mind-empty">This note is no longer here.</p>}
            {open && (
              <p className="know-where">
                <i style={{ background: REGION_COLOR[open.domain] }} />
                <Link to={`/app/folders/${open.folderId}`} className="text-link">
                  {open.folderName}
                </Link>
                <span>{plural(near.length, 'connection')}</span>
              </p>
            )}
            {open && (
              <button
                type="button"
                className="btn-lime"
                onClick={() => navigate(`/app/learn?q=${encodeURIComponent(open.title)}&note=${encodeURIComponent(open.id)}`)}
              >
                Learn this
              </button>
            )}
            {near.length > 0 && (
              <details className="know-near" open={near.length < 9}>
                <summary>Connected to</summary>
                <ul className="know-list">
                  {near.slice(0, 40).map((n) => (
                    <NoteRow key={n.id} n={n} onPick={choose} onHover={cortex.hoverNote} />
                  ))}
                </ul>
              </details>
            )}
            {note ? <MarkdownView content={note.contentMd} /> : !noteError && <p className="mind-empty">Opening…</p>}
          </article>
        ) : (
          <>
            <h1>Everything you know</h1>
            <p className="know-count">
              {plural(graph.nodes.length, 'note')}, {plural(graph.edges.length, 'connection')}
            </p>
            {graph.nodes.length === 0 ? (
              <p className="mind-empty">
                Nothing yet. Write or paste a note in any topic, or bring in your whole Obsidian vault from{' '}
                <Link to="/app/settings" className="text-link">
                  Settings
                </Link>
                .
              </p>
            ) : (
              <>
                <AskBox compact />
                <div className="know-search">
                  <Search size={17} aria-hidden="true" />
                  <input
                    type="search"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    aria-label="Find a note"
                    placeholder="Find a note"
                  />
                </div>
                <label className="know-filter">
                  <span>Topic</span>
                  <select value={folder ?? ''} onChange={(e) => setFolder(e.target.value || null)}>
                    <option value="">All topics</option>
                    {folders.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.name} ({f.count})
                      </option>
                    ))}
                  </select>
                </label>
                {learned > 0 && (
                  <label className="know-learned">
                    <input type="checkbox" checked={learnedOnly} onChange={(e) => setLearnedOnly(e.target.checked)} />
                    Only what I learned here ({learned})
                  </label>
                )}
                <h2>{search ? plural(list.length, 'match', 'matches') : 'Most connected'}</h2>
                <ul className="know-list">
                  {list.slice(0, shown).map((n) => (
                    <NoteRow key={n.id} n={n} onPick={choose} onHover={cortex.hoverNote} />
                  ))}
                </ul>
                {list.length > shown && (
                  <button type="button" className="btn-ghost" onClick={() => setShown((s) => s + 80)}>
                    Show more
                  </button>
                )}
              </>
            )}
          </>
        )}
      </section>
    </div>
  );
}

function NoteRow({ n, onPick, onHover }: { n: GraphNode; onPick: (id: string) => void; onHover: (id: string | null) => void }) {
  return (
    <li>
      <button
        type="button"
        onClick={() => onPick(n.id)}
        onPointerEnter={(e) => e.pointerType === 'mouse' && onHover(n.id)}
        onPointerLeave={() => onHover(null)}
        onFocus={() => onHover(n.id)}
        onBlur={() => onHover(null)}
      >
        <i style={{ background: REGION_COLOR[n.domain] }} />
        <span className="know-name">{n.title}</span>
        <span className="sr-only">, {DOMAINS.find((d) => d.id === n.domain)?.label},</span>
        <span className="know-degree">
          {n.degree}
          <span className="sr-only"> connections</span>
        </span>
      </button>
    </li>
  );
}
