import { useEffect, useMemo, useRef, useState } from 'react';
import { useReducedMotion } from 'motion/react';
import { ChevronDown, ChevronUp, Minus } from 'lucide-react';
import { depths, METER_MAX, moves, play, predict, push, reasons, startGame, startOf, type Direction, type GameSpec, type GameState, type Outcome, type Step } from '../../shared/game';
import { useAuth } from '../lib/auth-context';

const HOP_MS = 520;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const linkId = (e: { from: string; to: string }) => `${e.from}>${e.to}`;

interface Place {
  /** Along the flow and across it, 0..1. The stylesheet turns this into left-to-right or top-to-bottom. */
  along: number;
  across: number;
  /** On a phone, every second box of a crowded row steps down so none of them overlap. */
  step: number;
}

function layout(spec: GameSpec): Map<string, Place> {
  const depth = depths(spec)!;
  const last = Math.max(2, ...depth.values());
  const column = (id: string) => {
    const role = spec.nodes.find((n) => n.id === id)?.role;
    return role === 'lever' ? 0 : role === 'vital' ? last : Math.max(1, Math.min(last - 1, depth.get(id) ?? 1));
  };
  const columns = Array.from({ length: last + 1 }, (_, c) => spec.nodes.filter((n) => column(n.id) === c).map((n) => n.id));
  const across = new Map<string, number>();
  const spreadOut = (ids: string[]) => ids.forEach((id, i) => across.set(id, (i + 0.5) / ids.length));
  columns.forEach(spreadOut);
  // Pull each node towards what it is wired to, so fewer links cross.
  for (let pass = 0; pass < 6; pass++) {
    for (const ids of pass % 2 ? [...columns].reverse() : columns) {
      const pull = (id: string) => {
        const near = spec.edges.flatMap((e) => (e.from === id ? [across.get(e.to)!] : e.to === id ? [across.get(e.from)!] : []));
        return near.length ? near.reduce((a, b) => a + b, 0) / near.length : across.get(id)!;
      };
      const want = new Map(ids.map((id) => [id, pull(id)]));
      ids.sort((a, b) => want.get(a)! - want.get(b)!);
      spreadOut(ids);
    }
  }
  return new Map(
    spec.nodes.map((n) => {
      const row = columns[column(n.id)];
      const step = row.length > 3 && row.indexOf(n.id) % 2 ? 13 : 0;
      return [n.id, { along: column(n.id) / last, across: across.get(n.id)!, step }];
    }),
  );
}

function route(a: Place, b: Place, tall: boolean) {
  const p = (q: Place) => (tall ? [q.across * 100, 7 + q.along * 86 + q.step] : [9 + q.along * 82, q.across * 100]);
  const [x1, y1] = p(a);
  const [x2, y2] = p(b);
  return tall
    ? `M${x1} ${y1} C${x1} ${(y1 + y2) / 2} ${x2} ${(y1 + y2) / 2} ${x2} ${y2}`
    : `M${x1} ${y1} C${(x1 + x2) / 2} ${y1} ${(x1 + x2) / 2} ${y2} ${x2} ${y2}`;
}

const start = (spec: GameSpec): Record<string, number> =>
  Object.fromEntries(spec.nodes.filter((n) => n.role === 'vital').map((n) => [n.id, startOf(spec)]));

export interface Prediction {
  lever: string;
  dir: Direction;
  vital: string;
  right: boolean;
}
type Asking = { lever: string; dir: Direction; vital: string; answer: Outcome };

/**
 * Predict, watch, explain. Before a lever moves you say what it will do, because a guess that can be
 * wrong is what makes the answer stick.
 */
export function GameBoard({ spec, onEnd }: { spec: GameSpec; onEnd?: (state: GameState | null, predictions: Prediction[]) => void }) {
  const reduce = useReducedMotion();
  const { user } = useAuth();
  const still = Boolean(reduce) || user?.theme === 'studio';
  const places = useMemo(() => layout(spec), [spec]);
  const [state, setState] = useState<GameState | null>(null);
  const [meters, setMeters] = useState(() => start(spec));
  const [seen, setSeen] = useState<Set<string>>(new Set());
  const [firing, setFiring] = useState<{ steps: Step[]; hop: number } | null>(null);
  const [told, setTold] = useState<{ title: string; steps: Step[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const [about, setAbout] = useState<string | null>(null);
  const [tall, setTall] = useState(false);
  const [asking, setAsking] = useState<Asking | null>(null);
  const [verdict, setVerdict] = useState<{ right: boolean; text: string } | null>(null);
  const predictions = useRef<Prediction[]>([]);
  const run = useRef(0);
  const askRef = useRef<HTMLButtonElement | null>(null);
  const eventRef = useRef<HTMLDivElement | null>(null);
  const leverRef = useRef<HTMLButtonElement | null>(null);

  const label = (id: string) => spec.nodes.find((n) => n.id === id)?.label ?? id;
  const shock = state && state.status === 'playing' ? spec.shocks[state.round] : null;
  const legal = state && !busy && !asking ? moves(spec, state) : [];

  useEffect(() => {
    const query = window.matchMedia('(max-width: 760px)');
    const set = () => setTall(query.matches);
    set();
    query.addEventListener('change', set);
    return () => {
      query.removeEventListener('change', set);
      run.current = -1;
    };
  }, []);

  useEffect(() => {
    if (asking) askRef.current?.focus();
  }, [asking]);

  /** Sends an impulse down the links one hop at a time, then lets the meters move. */
  async function travel(node: string, dir: Direction, turn: number) {
    const { steps, vitals } = push(spec, node, dir);
    const last = Math.max(0, ...steps.map((s) => s.depth));
    if (!still) {
      for (let hop = 0; hop <= last; hop++) {
        if (run.current !== turn) return null;
        setFiring({ steps, hop });
        await wait(HOP_MS);
      }
    }
    if (run.current !== turn) return null;
    setSeen((prev) => new Set([...prev, ...steps.map(linkId)]));
    setFiring(null);
    setMeters((prev) =>
      Object.fromEntries(Object.entries(prev).map(([id, v]) => [id, Math.max(0, Math.min(METER_MAX, v + (vitals[id] ?? 0)))])),
    );
    return steps;
  }

  async function begin() {
    const turn = ++run.current;
    predictions.current = [];
    onEnd?.(null, []);
    setAsking(null);
    setVerdict(null);
    setSeen(new Set());
    setTold(null);
    setMeters(start(spec));
    const first = startGame(spec);
    setState(first);
    setBusy(true);
    await travel(spec.shocks[0].node, spec.shocks[0].delta, turn);
    if (run.current !== turn) return;
    setMeters(first.meters);
    setBusy(false);
  }

  /** Asks for a prediction first, unless this lever's effect has already been shown to be known. */
  function choose(lever: string, dir: Direction, button: HTMLButtonElement) {
    if (!state || busy) return;
    leverRef.current = button;
    const known = new Set(predictions.current.filter((p) => p.right).map((p) => `${p.lever}>${p.vital}`));
    const question = predict(spec, lever, dir, known, predictions.current.length);
    setVerdict(null);
    if (question) setAsking({ lever, dir, ...question });
    else void pull(lever, dir);
  }

  function guess(answer: Outcome) {
    if (!asking) return;
    const { lever, dir, vital } = asking;
    const right = answer === asking.answer;
    predictions.current = [...predictions.current, { lever, dir, vital, right }];
    const why = `${dir < 0 && asking.answer !== 'same' ? 'Read it in reverse. ' : ''}${reasons(spec, lever, vital).join(' ')}`;
    const truth =
      asking.answer !== 'same'
        ? `${label(vital)} goes ${asking.answer}. ${why}`
        : why
          ? `${label(vital)} stays the same, because two effects cancel out. ${why}`
          : `${label(vital)} stays the same. Nothing leads there from ${label(lever)}.`;
    setVerdict({ right, text: `${right ? 'You called it' : 'Not quite'}. ${truth}` });
    setAsking(null);
    void pull(lever, dir);
  }

  async function pull(lever: string, dir: Direction) {
    if (!state || busy) return;
    const turn = ++run.current;
    const next = play(spec, state, lever, dir);
    setBusy(true);
    // The button that was pressed goes away or rests, so the keyboard carries on from the event.
    eventRef.current?.focus({ preventScroll: true });
    const steps = await travel(lever, dir, turn);
    if (!steps) return;
    setTold({ title: `${label(lever)} ${dir > 0 ? 'up' : 'down'}`, steps });
    if (next.status === 'playing') {
      if (!still) await wait(500);
      if (run.current !== turn) return;
      setState(next);
      const event = spec.shocks[next.round];
      if (!(await travel(event.node, event.delta, turn))) return;
    } else {
      setState(next);
    }
    if (run.current !== turn) return;
    setMeters(Object.fromEntries(Object.entries(next.meters).map(([id, v]) => [id, Math.max(0, v)])));
    setBusy(false);
    if (next.status !== 'playing') onEnd?.(next, predictions.current);
  }

  const over = state !== null && state.status !== 'playing';
  const lit = (id: string) => over || seen.has(id);
  const info = about ? spec.nodes.find((n) => n.id === about) : null;

  return (
    <div className="game" data-tall={tall}>
      <div className="game-event" aria-live="polite" ref={eventRef} tabIndex={-1}>
        {!state ? (
          <>
            <h2>{spec.title}</h2>
            <p>{spec.premise}</p>
            <button type="button" className="btn-lime" onClick={() => void begin()}>
              Start
            </button>
          </>
        ) : over ? (
          <>
            <h2>{state.status === 'won' ? 'It held.' : `${label(state.fell ?? '')} ran out.`}</h2>
            <p>
              {state.status === 'won'
                ? 'Every link you used is lit below. Say out loud why each one works before you leave.'
                : 'The whole map is lit now. Trace the way to what failed, then try again.'}
            </p>
            <button type="button" className="btn-lime" onClick={() => void begin()}>
              Play again
            </button>
          </>
        ) : (
          <>
            <h2>{shock?.title}</h2>
            <p className="game-round">
              Event {state.round + 1} of {spec.shocks.length}
            </p>
            <p>
              {shock?.text} <b>{label(shock?.node ?? '')}</b> goes {shock && shock.delta > 0 ? 'up' : 'down'}. Move one lever to
              answer it.
            </p>
          </>
        )}
      </div>

      <div className="game-map">
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          {spec.edges.map((e) => {
            const d = route(places.get(e.from)!, places.get(e.to)!, tall);
            const step = firing?.steps.find((s) => s.from === e.from && s.to === e.to);
            const now = step && firing && step.depth === firing.hop;
            const been = step && firing && step.depth < firing.hop;
            return (
              <g key={linkId(e)}>
                <path d={d} className="game-link" data-lit={lit(linkId(e)) || Boolean(been)} data-sign={e.sign} />
                {now && <path key={firing.hop} d={d} pathLength={1} className="game-pulse" data-up={step.amount > 0} />}
              </g>
            );
          })}
        </svg>
        {spec.nodes.map((n) => {
          const at = places.get(n.id)!;
          const hit = firing?.steps.filter((s) => s.to === n.id && s.depth < firing.hop) ?? [];
          const change = hit.reduce((sum, s) => sum + s.amount, 0);
          const level = state?.levels[n.id] ?? 0;
          const resting = state?.status === 'playing' && state.resting === n.id;
          const struck = shock?.node === n.id;
          return (
            <div
              key={n.id}
              className="game-node"
              data-role={n.role}
              data-hit={hit.length > 0}
              data-struck={struck}
              data-asked={asking?.vital === n.id || asking?.lever === n.id}
              style={tall ? { left: `${at.across * 100}%`, top: `${7 + at.along * 86 + at.step}%` } : { left: `${9 + at.along * 82}%`, top: `${at.across * 100}%` }}
              onPointerEnter={() => setAbout(n.id)}
              onPointerLeave={() => setAbout(null)}
              onFocus={() => setAbout(n.id)}
              onBlur={() => setAbout(null)}
            >
              <span className="game-name">
                {n.label}
                {change !== 0 && <em>{change > 0 ? ' up' : ' down'}</em>}
              </span>
              {n.role === 'lever' && (
                <span className="game-pull">
                  <button
                    type="button"
                    aria-label={`${n.label} down`}
                    disabled={!legal.some((m) => m.lever === n.id && m.dir === -1)}
                    onClick={(e) => choose(n.id, -1, e.currentTarget)}
                  >
                    <ChevronDown size={18} />
                  </button>
                  <span className="game-level">{resting ? 'Rests' : level > 0 ? `+${level}` : level}</span>
                  <button
                    type="button"
                    aria-label={`${n.label} up`}
                    disabled={!legal.some((m) => m.lever === n.id && m.dir === 1)}
                    onClick={(e) => choose(n.id, 1, e.currentTarget)}
                  >
                    <ChevronUp size={18} />
                  </button>
                </span>
              )}
              {n.role === 'vital' && (
                <span className="game-meter" role="meter" aria-label={n.label} aria-valuemin={0} aria-valuemax={METER_MAX} aria-valuenow={meters[n.id]}>
                  {Array.from({ length: METER_MAX }, (_, i) => (
                    <i key={i} data-on={i < meters[n.id]} data-low={meters[n.id] <= 1} />
                  ))}
                </span>
              )}
            </div>
          );
        })}
      </div>

      {asking && (
        <div className="game-ask" role="group" aria-labelledby="game-ask-title">
          <p id="game-ask-title">
            <b>
              {label(asking.lever)} goes {asking.dir > 0 ? 'up' : 'down'}.
            </b>{' '}
            What happens to {label(asking.vital)}?
          </p>
          <div className="ask-actions">
            <button ref={askRef} type="button" className="btn-lime" onClick={() => guess('up')}>
              <ChevronUp size={16} /> It goes up
            </button>
            <button type="button" className="btn-lime" onClick={() => guess('down')}>
              <ChevronDown size={16} /> It goes down
            </button>
            <button type="button" className="btn-lime" onClick={() => guess('same')}>
              <Minus size={16} /> It stays the same
            </button>
            <button type="button" className="btn-ghost" onClick={() => {
                setAsking(null);
                window.setTimeout(() => leverRef.current?.focus());
              }}
            >
              Choose another lever
            </button>
          </div>
        </div>
      )}

      <div className="game-foot">
        {verdict && (
          <p className="anat-said" data-right={verdict.right} role="status">
            {verdict.text}
          </p>
        )}
        <p className="game-key">
          <span data-sign="1">Raises</span>
          <span data-sign="-1">Lowers</span>
        </p>
        {info ? (
          <p>
            <b>{info.label}.</b> {info.what}.
          </p>
        ) : told ? (
          <div aria-live="polite">
            <p>
              <b>{told.title}.</b>
            </p>
            <ul>
              {told.steps.map((s) => (
                <li key={linkId(s)}>
                  {label(s.to)} {s.amount > 0 ? 'up' : s.amount < 0 ? 'down' : 'unchanged'}. {s.amount * s.sign < 0 && 'In reverse: '}{s.why}
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <p>Links light up once an impulse has travelled them. A lever you have just moved rests for one turn.</p>
        )}
      </div>
    </div>
  );
}
