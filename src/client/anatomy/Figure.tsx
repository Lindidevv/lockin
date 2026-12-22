import { memo, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import type { AnatomySpec, Machine } from '../../shared/anatomy';
import { depthOf, segment, type Point3 } from './iso-kit';
import { place } from './layout';
import { machineSvg, P, PAD_HEIGHT, padSvg, plateSvg, screenAt, standSvg } from './machines';

export interface FigureProps {
  spec: AnatomySpec;
  /** Lifted and lit. */
  picked?: string | null;
  /** Lifted right out of the system. */
  removed?: string | null;
  /** Standing still because nothing reaches them. */
  dead?: string[];
  /** The step being shown, as a position in the list. */
  step?: number | null;
  /** Pieces whose names may be read. All of them when left out. */
  named?: Set<string>;
  /** What to call a piece whose name is hidden, for screen readers. */
  hiddenName?: (id: string) => string;
  still: boolean;
  onPick: (id: string) => void;
}

/** One machine on its pad. The markup is our own geometry, never text from anywhere else. */
const Machinery = memo(function Machinery({ machine, height }: { machine: Machine; height: number }) {
  const html = useMemo(() => standSvg(height) + padSvg() + machineSvg(machine), [machine, height]);
  return <g dangerouslySetInnerHTML={{ __html: html }} />;
});

export function Figure({ spec, picked, removed, dead = [], step = null, named, hiddenName, still, onPick }: FigureProps) {
  const { at, tag, plate, round, view } = useMemo(() => place(spec), [spec]);
  const ground = useMemo(() => plateSvg(plate, round), [plate, round]);
  const ref = useRef<HTMLDivElement | null>(null);
  const [near, setNear] = useState(false);

  // Nothing moves while the figure is off screen.
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const seen = new IntersectionObserver(([e]) => setNear(e.isIntersecting));
    seen.observe(el);
    return () => seen.disconnect();
  }, []);

  const order = useMemo(
    () => [...spec.pieces].sort((a, b) => depthOf([at.get(a.id)![0], at.get(a.id)![1], 0], P) - depthOf([at.get(b.id)![0], at.get(b.id)![1], 0], P)),
    [spec, at],
  );
  const wires = useMemo(
    () =>
      spec.steps.map((s) => {
        const on = (id: string): Point3 => [at.get(id)![0], at.get(id)![1], -PAD_HEIGHT];
        const [a, b] = [on(s.from), on(s.to)];
        // Pads hide most of a wire, so the part between them is what has to be seen.
        return at.has(s.from) && at.has(s.to) ? segment(a, b, P) : '';
      }),
    [spec, at],
  );
  const now = step === null ? null : spec.steps[step];
  const gone = (id: string) => id === removed || dead.includes(id);

  return (
    <div className="anat-figure" ref={ref} data-still={still} data-away={!near}>
      <svg className="iso iso-svg" viewBox={`${view.x} ${view.y} ${view.w} ${view.h}`} aria-hidden="true">
        <g dangerouslySetInnerHTML={{ __html: ground }} />
        {spec.steps.map((s, i) => (
          <path key={i} d={wires[i]} className="anat-wire" data-on={i === step} data-off={gone(s.from) || gone(s.to)} />
        ))}
        {now && <path key={`now-${step}`} d={wires[step!]} pathLength={1} className="anat-impulse" />}
        {order.map((p) => {
          const spot = at.get(p.id)!;
          const [x, y] = screenAt(spot);
          return (
            <g key={p.id} transform={`translate(${x} ${y})`}>
              <g
                className="anat-piece"
                data-lit={p.id === picked || now?.to === p.id || now?.from === p.id}
                data-up={p.id === picked && p.id !== removed}
                data-out={p.id === removed}
                data-dead={dead.includes(p.id)}
                data-run={p.id === picked || now?.to === p.id}
                style={{ '--i': spec.pieces.indexOf(p) } as CSSProperties}
                onClick={() => onPick(p.id)}
              >
                <Machinery machine={p.machine} height={spot[2]} />
              </g>
            </g>
          );
        })}
      </svg>
      {spec.pieces.map((p, i) => {
        const [x, y] = tag.get(p.id)!;
        const beside = x - screenAt(at.get(p.id)!)[0];
        const shown = !named || named.has(p.id);
        return (
          <button
            key={p.id}
            type="button"
            className="anat-tag"
            data-side={beside > 20 ? 'right' : beside < -20 ? 'left' : undefined}
            data-on={p.id === picked}
            data-dead={gone(p.id)}
            aria-pressed={p.id === picked}
            style={{ left: `${((x - view.x) / view.w) * 100}%`, top: `${((y - view.y) / view.h) * 100}%` }}
            onClick={() => onPick(p.id)}
          >
            <i aria-hidden="true">{i + 1}</i>
            <span>{shown ? p.name : <span className="sr-only">{hiddenName?.(p.id) ?? `Piece ${i + 1}`}</span>}</span>
          </button>
        );
      })}
    </div>
  );
}
