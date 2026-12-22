import { z } from 'zod';

/**
 * A topic as a living system. Levers push on links, links push on vitals. Events knock the system
 * about and the player answers each one with a single lever. The only way to choose well is to
 * understand what causes what.
 */
export const GameSpecSchema = z.object({
  title: z.string().min(3).max(80),
  premise: z.string().min(10).max(320),
  nodes: z
    .array(
      z.object({
        id: z.string().regex(/^[a-z][a-z0-9_-]{0,30}$/i),
        label: z.string().min(2).max(28),
        role: z.enum(['lever', 'link', 'vital']),
        what: z.string().min(3).max(160),
      }),
    )
    .min(5)
    .max(13),
  edges: z
    .array(
      z.object({
        from: z.string(),
        to: z.string(),
        sign: z.union([z.literal(1), z.literal(-1)]),
        why: z.string().min(5).max(220),
      }),
    )
    .min(4)
    .max(24),
  shocks: z
    .array(
      z.object({
        title: z.string().min(2).max(50),
        text: z.string().min(5).max(220),
        node: z.string(),
        delta: z.union([z.literal(1), z.literal(-1)]),
      }),
    )
    .min(3)
    .max(8),
});

export type GameSpec = z.infer<typeof GameSpecSchema>;
export type Direction = 1 | -1;

export const METER_MAX = 5;
const METER_START = 3;
const LEVER_REACH = 2;

export interface Step {
  from: string;
  to: string;
  sign: Direction;
  why: string;
  /** What arrives at the far end. */
  amount: number;
  /** 0 for the first link out, 1 for the next, so an impulse can be drawn in order. */
  depth: number;
}

export interface Mistake {
  lever: string;
  dir: Direction;
  vital: string;
  shock: string;
  chain: string[];
}

export interface GameState {
  round: number;
  meters: Record<string, number>;
  levels: Record<string, number>;
  resting: string | null;
  status: 'playing' | 'won' | 'lost';
  /** The vital that ran out, when the game is lost. */
  fell: string | null;
  mistakes: Mistake[];
}

const vitalsOf = (spec: GameSpec) => spec.nodes.filter((n) => n.role === 'vital').map((n) => n.id);
const leversOf = (spec: GameSpec) => spec.nodes.filter((n) => n.role === 'lever').map((n) => n.id);
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/** Longest distance from any starting node, or null when the links form a loop. */
export function depths(spec: GameSpec): Map<string, number> | null {
  const depth = new Map(spec.nodes.map((n) => [n.id, 0]));
  for (let pass = 0; pass <= spec.nodes.length; pass++) {
    let moved = false;
    for (const e of spec.edges) {
      const next = (depth.get(e.from) ?? 0) + 1;
      if (next > (depth.get(e.to) ?? 0)) {
        depth.set(e.to, next);
        moved = true;
      }
    }
    if (!moved) return depth;
  }
  return null;
}

/** Follows one push through every link it reaches. */
export function push(spec: GameSpec, node: string, dir: Direction): { vitals: Record<string, number>; steps: Step[] } {
  const order = depths(spec);
  if (!order) throw new Error('The system contains a loop');
  const amount = new Map<string, number>([[node, dir]]);
  const hops = new Map<string, number>([[node, 0]]);
  const steps: Step[] = [];
  const sorted = [...spec.nodes].sort((a, b) => order.get(a.id)! - order.get(b.id)!);
  for (const n of sorted) {
    const value = amount.get(n.id) ?? 0;
    if (value === 0) continue;
    const hop = hops.get(n.id) ?? 0;
    for (const e of spec.edges.filter((x) => x.from === n.id)) {
      const arrives = value * e.sign;
      amount.set(e.to, (amount.get(e.to) ?? 0) + arrives);
      hops.set(e.to, Math.max(hops.get(e.to) ?? 0, hop + 1));
      steps.push({ ...e, amount: arrives, depth: hop });
    }
  }
  const vitals = Object.fromEntries(vitalsOf(spec).map((v) => [v, clamp(amount.get(v) ?? 0, -2, 2)]));
  return { vitals, steps: steps.sort((a, b) => a.depth - b.depth) };
}

function applied(meters: Record<string, number>, change: Record<string, number>): Record<string, number> {
  return Object.fromEntries(Object.entries(meters).map(([id, v]) => [id, Math.max(0, Math.min(METER_MAX, v + (change[id] ?? 0)))]));
}

function hit(spec: GameSpec, meters: Record<string, number>, round: number) {
  const shock = spec.shocks[round];
  return shock ? applied(meters, push(spec, shock.node, shock.delta).vitals) : meters;
}

export function startGame(spec: GameSpec): GameState {
  const meters = Object.fromEntries(vitalsOf(spec).map((v) => [v, METER_START]));
  return {
    round: 0,
    meters: hit(spec, meters, 0),
    levels: Object.fromEntries(leversOf(spec).map((l) => [l, 0])),
    resting: null,
    status: 'playing',
    fell: null,
    mistakes: [],
  };
}

export function moves(spec: GameSpec, state: GameState): { lever: string; dir: Direction }[] {
  if (state.status !== 'playing') return [];
  return leversOf(spec)
    .filter((l) => l !== state.resting)
    .flatMap((lever) => ([1, -1] as const).map((dir) => ({ lever, dir })))
    .filter((m) => Math.abs(state.levels[m.lever] + m.dir) <= LEVER_REACH);
}

/** The reasons along the way from a node to one vital, shortest route first. */
export function reasons(spec: GameSpec, from: string, vital: string): string[] {
  let frontier: { at: string; chain: string[] }[] = [{ at: from, chain: [] }];
  while (frontier.length > 0) {
    const next: typeof frontier = [];
    for (const f of frontier) {
      for (const e of spec.edges.filter((x) => x.from === f.at)) {
        const chain = [...f.chain, e.why];
        if (e.to === vital) return chain;
        next.push({ at: e.to, chain });
      }
    }
    frontier = next;
  }
  return [];
}

export function play(spec: GameSpec, state: GameState, lever: string, dir: Direction): GameState {
  if (!moves(spec, state).some((m) => m.lever === lever && m.dir === dir)) {
    throw new Error('That lever cannot move that way now');
  }
  const change = push(spec, lever, dir).vitals;
  const meters = applied(state.meters, change);
  const shock = spec.shocks[state.round];
  const hurt = Object.entries(push(spec, shock.node, shock.delta).vitals).filter(([, v]) => v < 0);
  const worse = hurt.find(([id]) => change[id] < 0);
  const mistakes = worse
    ? [...state.mistakes, { lever, dir, vital: worse[0], shock: shock.title, chain: reasons(spec, lever, worse[0]) }]
    : state.mistakes;
  const base = { ...state, levels: { ...state.levels, [lever]: state.levels[lever] + dir }, resting: lever, mistakes };

  // An event may push a vital to zero; it only falls if the answer leaves it there.
  const fell = Object.keys(meters).find((id) => meters[id] <= 0);
  if (fell) return { ...base, meters, status: 'lost', fell };
  const round = state.round + 1;
  if (round >= spec.shocks.length) return { ...base, meters, round, status: 'won' };
  return { ...base, meters: hit(spec, meters, round), round };
}

/** Is there any line of play that keeps every vital alive to the end? */
export function winnable(spec: GameSpec): boolean {
  let states = [startGame(spec)];
  while (states.length > 0) {
    const next = new Map<string, GameState>();
    for (const s of states) {
      for (const m of moves(spec, s)) {
        const after = play(spec, s, m.lever, m.dir);
        if (after.status === 'won') return true;
        if (after.status === 'playing') {
          next.set(JSON.stringify([after.meters, after.levels, after.resting]), after);
        }
      }
    }
    // Enough to settle any system this size without a runaway search.
    states = [...next.values()].slice(0, 2500);
  }
  return false;
}

/** Everything wrong with a system, in words that can be sent back to whoever wrote it. */
export function checkGame(spec: GameSpec): string[] {
  const problems: string[] = [];
  const byId = new Map(spec.nodes.map((n) => [n.id, n]));
  if (byId.size !== spec.nodes.length) problems.push('Two nodes share an id.');
  for (const e of spec.edges) {
    for (const id of [e.from, e.to]) if (!byId.has(id)) problems.push(`A link uses "${id}", which is not a node.`);
  }
  for (const s of spec.shocks) if (!byId.has(s.node)) problems.push(`An event hits "${s.node}", which is not a node.`);
  const vitals = vitalsOf(spec);
  if (leversOf(spec).length < 2) problems.push('There must be at least two levers.');
  if (vitals.length < 1 || vitals.length > 3) problems.push('There must be one to three vitals.');
  if (problems.length > 0) return problems;
  if (!depths(spec)) return ['The links form a loop. Every link must lead towards a vital.'];

  for (const n of spec.nodes) {
    if (n.role === 'vital') {
      if (spec.edges.some((e) => e.from === n.id)) problems.push(`"${n.label}" is a vital, so nothing may lead out of it.`);
      if (!spec.edges.some((e) => e.to === n.id)) problems.push(`Nothing leads to "${n.label}".`);
    } else if (n.role === 'lever') {
      if (spec.edges.some((e) => e.to === n.id)) problems.push(`"${n.label}" is a lever, so nothing may lead into it.`);
      if (Object.values(push(spec, n.id, 1).vitals).every((v) => v === 0)) problems.push(`"${n.label}" never changes a vital.`);
    }
  }
  for (const s of spec.shocks) {
    if (!Object.values(push(spec, s.node, s.delta).vitals).some((v) => v < 0)) {
      problems.push(`The event "${s.title}" does not harm any vital.`);
    }
  }
  if (problems.length > 0) return problems;

  let idle = Object.fromEntries(vitals.map((v) => [v, METER_START]));
  let survives = true;
  spec.shocks.forEach((_, i) => {
    idle = hit(spec, idle, i);
    if (Object.values(idle).some((v) => v <= 0)) survives = false;
  });
  if (survives) problems.push('The system survives with nobody playing. The events must hit the same vital at least three times.');
  else if (!winnable(spec)) problems.push('No line of play saves the system. Add levers that help the vitals the events hurt.');
  return problems;
}
