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
  /** Where the meters begin. Three when it is not said. */
  start: z.number().int().min(2).max(4).optional(),
  /** What the player should walk away knowing. */
  idea: z.string().max(400).optional(),
  /** The same causes in a place the game never showed, to find out whether the idea travels. */
  transfer: z
    .object({
      question: z.string().min(10).max(400),
      options: z.array(z.string().min(1).max(200)).min(2).max(4),
      answer: z.number().int().min(0).max(3),
      why: z.string().min(5).max(400),
    })
    .refine((t) => t.answer < t.options.length, 'The answer must be one of the options.')
    .optional()
    .catch(undefined),
});

export type GameSpec = z.infer<typeof GameSpecSchema>;
export type Direction = 1 | -1;

export const METER_MAX = 5;
export const startOf = (spec: GameSpec) => spec.start ?? 3;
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
  const meters = Object.fromEntries(vitalsOf(spec).map((v) => [v, startOf(spec)]));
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

/**
 * Why pushing one node up moves a vital the way it does. When routes disagree, this is the shortest one
 * that agrees with the net effect, and when they cancel out it is one of each.
 */
export function reasons(spec: GameSpec, from: string, vital: string): string[] {
  const net = Math.sign(push(spec, from, 1).vitals[vital] ?? 0);
  const found = new Map<number, string[]>();
  let frontier: { at: string; sign: number; chain: string[] }[] = [{ at: from, sign: 1, chain: [] }];
  while (frontier.length > 0) {
    const next: typeof frontier = [];
    for (const f of frontier) {
      for (const e of spec.edges.filter((x) => x.from === f.at)) {
        const step = { at: e.to, sign: f.sign * e.sign, chain: [...f.chain, e.why] };
        if (e.to !== vital) next.push(step);
        else if (!found.has(step.sign)) found.set(step.sign, step.chain);
      }
    }
    if (net !== 0 && found.has(net)) return found.get(net)!;
    frontier = next;
  }
  return [...new Set([...found.values()].flat())];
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
  const vitals = vitalsOf(spec);
  const levers = leversOf(spec);
  const row = (node: string, dir: Direction) => {
    const change = push(spec, node, dir).vitals;
    return vitals.map((v) => change[v]);
  };
  // Worked out once, so searching thousands of lines of play stays cheap enough for a small server.
  const pulls = levers.map((l) => ({ up: row(l, 1), down: row(l, -1) }));
  const hits = spec.shocks.map((s) => row(s.node, s.delta));
  const move = (meters: number[], by: number[]) => meters.map((m, i) => clamp(m + by[i], 0, METER_MAX));
  const dead = new Set<string>();
  let budget = 6000;

  const survive = (round: number, meters: number[], levels: number[], resting: number): boolean => {
    if (round >= hits.length) return true;
    const key = `${round}|${meters}|${levels}|${resting}`;
    if (dead.has(key) || budget-- <= 0) return false;
    const struck = move(meters, hits[round]);
    const next = pulls
      .flatMap((p, l) => ([1, -1] as const).map((dir) => ({ l, dir, after: move(struck, dir > 0 ? p.up : p.down) })))
      .filter((m) => m.l !== resting && Math.abs(levels[m.l] + m.dir) <= LEVER_REACH && Math.min(...m.after) > 0)
      .sort((a, b) => Math.min(...b.after) - Math.min(...a.after));
    for (const m of next) {
      if (survive(round + 1, m.after, levels.map((v, i) => (i === m.l ? v + m.dir : v)), m.l)) return true;
    }
    dead.add(key);
    return false;
  };
  return survive(0, vitals.map(() => startOf(spec)), levers.map(() => 0), -1);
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

  let idle = Object.fromEntries(vitals.map((v) => [v, startOf(spec)]));
  let survives = true;
  spec.shocks.forEach((_, i) => {
    idle = hit(spec, idle, i);
    if (Object.values(idle).some((v) => v <= 0)) survives = false;
  });
  if (survives) problems.push('The system survives with nobody playing. The events must hit the same vital at least three times.');
  else if (!winnable(spec)) problems.push('No line of play saves the system. Add levers that help the vitals the events hurt.');
  return problems;
}

/**
 * Repairs what can be repaired without changing what the system says: broken links, loops, parts
 * that do nothing, events that threaten nobody. Then finds a start and an order of events that make
 * a fair game. A system that is already fair comes back untouched.
 */
export function mendGame(spec: GameSpec): GameSpec {
  if (checkGame(spec).length === 0) return spec;
  let nodes = spec.nodes.filter((n, i, all) => all.findIndex((x) => x.id === n.id) === i);
  const role = new Map(nodes.map((n) => [n.id, n.role]));
  let edges: GameSpec['edges'] = [];
  for (const e of spec.edges) {
    const real = role.has(e.from) && role.has(e.to) && role.get(e.to) !== 'lever' && role.get(e.from) !== 'vital';
    const again = edges.some((x) => x.from === e.from && x.to === e.to);
    if (real && !again && e.from !== e.to && depths({ ...spec, nodes, edges: [...edges, e] })) edges.push(e);
  }
  for (let size = -1; size !== nodes.length; ) {
    size = nodes.length;
    nodes = nodes.filter((n) => (n.role === 'vital' ? edges.some((e) => e.to === n.id) : edges.some((e) => e.from === n.id)));
    edges = edges.filter((e) => nodes.some((n) => n.id === e.from) && nodes.some((n) => n.id === e.to));
  }
  const base = { ...spec, nodes, edges };
  const idle = new Set(leversOf(base).filter((l) => Object.values(push(base, l, 1).vitals).every((v) => v === 0)));
  base.nodes = nodes.filter((n) => !idle.has(n.id));
  base.edges = edges.filter((e) => !idle.has(e.from));
  const known = new Set(base.nodes.map((n) => n.id));
  const shocks = spec.shocks.filter((s) => known.has(s.node) && Object.values(push(base, s.node, s.delta).vitals).some((v) => v < 0));
  if (shocks.length < 3) return { ...base, shocks };

  for (let count = shocks.length; count >= Math.min(4, shocks.length); count--) {
    // The order the events were written in is kept if any start makes it fair.
    for (let turn = 0; turn < shocks.length; turn++) {
      for (const start of [4, 3, 2]) {
        const order = [...shocks.slice(turn), ...shocks.slice(0, turn)].slice(0, count);
        const candidate = { ...base, shocks: order, start };
        if (checkGame(candidate).length === 0) return candidate;
      }
    }
  }
  return { ...base, shocks };
}

export type Outcome = 'up' | 'down' | 'same';
const ANSWERS: Outcome[] = ['down', 'up', 'same'];

/**
 * What to ask the player before a lever moves. The kind of answer changes from turn to turn, so no
 * single answer pays off. Null once they have shown they know everything this lever does.
 */
export function predict(spec: GameSpec, lever: string, dir: Direction, known: Set<string>, turn: number): { vital: string; answer: Outcome } | null {
  const moved = push(spec, lever, dir).vitals;
  const open = spec.nodes
    .filter((n) => n.role === 'vital' && !known.has(`${lever}>${n.id}`))
    .map((n): { vital: string; answer: Outcome } => {
      const v = moved[n.id] ?? 0;
      return { vital: n.id, answer: v > 0 ? 'up' : v < 0 ? 'down' : 'same' };
    });
  if (open.every((q) => q.answer === 'same')) return null;
  const from = (turn + spec.nodes.findIndex((n) => n.id === lever)) % ANSWERS.length;
  for (let i = 0; i < ANSWERS.length; i++) {
    const wanted = open.filter((q) => q.answer === ANSWERS[(from + i) % ANSWERS.length]);
    if (wanted.length > 0) return wanted[turn % wanted.length];
  }
  return null;
}

/** Models put the right answer first. Move it to a place that varies from game to game but stays put within one. */
export function mixOptions(spec: GameSpec): GameSpec {
  if (!spec.transfer) return spec;
  const { options, answer } = spec.transfer;
  let hash = 0;
  for (const c of spec.title + spec.transfer.question) hash = (Math.imul(hash, 31) + c.charCodeAt(0)) >>> 0;
  const by = hash % options.length;
  return {
    ...spec,
    transfer: { ...spec.transfer, options: options.map((_, i) => options[(i + by) % options.length]), answer: (answer - by + options.length) % options.length },
  };
}
