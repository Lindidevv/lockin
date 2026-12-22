import { z } from 'zod';

/**
 * A topic taken to pieces. Every piece is drawn as one of twelve small machines, chosen by the job
 * it does, so the shape itself says what the piece is for in any subject.
 */
export const MACHINES = ['store', 'filter', 'control', 'make', 'carry', 'guard', 'sense', 'power', 'record', 'signal', 'join', 'wall'] as const;
export type Machine = (typeof MACHINES)[number];
export const LAYOUTS = ['line', 'loop', 'hub', 'levels'] as const;
export type Layout = (typeof LAYOUTS)[number];

/** What each machine means, for the key under the figure and for the model that chooses them. */
export const MACHINE_MEANS: Record<Machine, string> = {
  store: 'keeps something',
  filter: 'lets only some through',
  control: 'decides or regulates',
  make: 'changes one thing into another',
  carry: 'moves things along',
  guard: 'opens and closes the way',
  sense: 'notices or measures',
  power: 'drives the rest',
  record: 'holds instructions or a history',
  signal: 'sends a message',
  join: 'brings parts together',
  wall: 'separates inside from outside',
};

/** What each machine looks like, so a picture and its job are learned together. */
export const MACHINE_LOOKS: Record<Machine, string> = {
  store: 'a chest of drawers',
  filter: 'a sieve',
  control: 'a control desk',
  make: 'a press',
  carry: 'a conveyor belt',
  guard: 'a gate',
  sense: 'a gauge',
  power: 'an engine',
  record: 'a card file',
  signal: 'a radio mast',
  join: 'a vise',
  wall: 'a castle wall',
};

const text = (max: number) => z.string().trim().min(2).max(max);
export const AnatomySchema = z.object({
  title: text(90),
  what: text(300),
  layout: z.enum(LAYOUTS).catch('line'),
  pieces: z
    .array(
      z.object({
        id: z.string().min(1).max(40),
        name: text(32),
        machine: z.enum(MACHINES).catch('make'),
        job: text(260),
        without: text(260),
        hook: z.string().max(260).default(''),
      }),
    )
    .min(3)
    .max(8),
  steps: z.array(z.object({ from: z.string(), to: z.string(), text: text(260) })).min(2).max(12),
  idea: z.string().max(400).default(''),
});
export type AnatomySpec = z.infer<typeof AnatomySchema>;
export type Piece = AnatomySpec['pieces'][number];

/** Everything wrong with a breakdown, in words that can be sent back to whoever wrote it. */
export function checkAnatomy(spec: AnatomySpec): string[] {
  const problems: string[] = [];
  const ids = new Set(spec.pieces.map((p) => p.id));
  if (ids.size !== spec.pieces.length) problems.push('Two pieces share the same id.');
  if (new Set(spec.pieces.map((p) => p.name.toLowerCase())).size !== spec.pieces.length) problems.push('Two pieces share the same name.');
  for (const s of spec.steps) {
    for (const id of [s.from, s.to]) if (!ids.has(id)) problems.push(`A step uses "${id}", which is not a piece.`);
    if (s.from === s.to) problems.push(`A step goes from "${s.from}" to itself.`);
  }
  for (const p of spec.pieces) {
    if (!spec.steps.some((s) => s.from === p.id || s.to === p.id)) problems.push(`No step uses "${p.name}". Every piece must take part.`);
  }
  return problems;
}

/** The pieces nothing reaches any more once one is taken out, following the steps from where they start. */
export function cutOff(spec: AnatomySpec, id: string): string[] {
  const reached = (without?: string) => {
    const seen = new Set<string>();
    // Pieces no step leads into are starting points too, not only the first step.
    const roots = spec.pieces.map((p) => p.id).filter((p) => !spec.steps.some((s) => s.to === p));
    const queue = [spec.steps[0]?.from, ...roots];
    while (queue.length > 0) {
      const at = queue.shift();
      if (!at || at === without || seen.has(at)) continue;
      seen.add(at);
      for (const s of spec.steps) if (s.from === at) queue.push(s.to);
    }
    return seen;
  };
  const all = reached();
  const left = reached(id);
  return spec.pieces.map((p) => p.id).filter((p) => p !== id && all.has(p) && !left.has(p));
}

/** A piece's job with its own name taken out, so it can be asked about. */
export function clue(piece: Piece): string {
  const name = piece.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const hidden = piece.job.replace(new RegExp(`(?<![\\p{L}\\p{N}])(?:(?:the|a|an)\\s+)?${name}(?![\\p{L}\\p{N}])`, 'giu'), 'this piece');
  return hidden.charAt(0).toUpperCase() + hidden.slice(1);
}

const plain = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .replace(/^(the|a|an) /, '');

/** How many letters have to change to turn one name into the other. */
function slips(typed: string, name: string): number {
  const a = plain(typed);
  const b = plain(name);
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length];
}

/** Is this the same name, allowing for a typing slip in a word long enough to have one? */
export function sameName(typed: string, name: string): boolean {
  if (!plain(typed)) return false;
  const long = plain(name).length;
  return slips(typed, name) <= (long >= 9 ? 2 : long >= 5 ? 1 : 0);
}

/** The same, but never when the typing is just as close to the name of another piece. */
function namesPiece(spec: AnatomySpec, typed: string, piece: Piece): boolean {
  const off = slips(typed, piece.name);
  return sameName(typed, piece.name) && (off === 0 || spec.pieces.every((p) => p.id === piece.id || slips(typed, p.name) > off));
}

/** Cards about the pieces that were missed, then about the rest. */
export function cardsFor(spec: AnatomySpec, missed: string[]) {
  const order = [...spec.pieces].sort((a, b) => Number(missed.includes(b.id)) - Number(missed.includes(a.id)));
  return order.slice(0, 8).map((p) => ({
    frontMd: `${spec.title}: what does the ${p.name} do, and what goes wrong without it?`,
    backMd: `${p.job} ${p.without}${p.hook ? ` Picture it: ${p.hook}` : ''}`,
  }));
}

export function anatomyAsNote(spec: AnatomySpec): string {
  const name = (id: string) => spec.pieces.find((p) => p.id === id)?.name ?? id;
  return [
    spec.what,
    `## The pieces\n\n${spec.pieces.map((p) => `- **${p.name}.** ${p.job} Without it: ${p.without}`).join('\n')}`,
    `## How it runs\n\n${spec.steps.map((s, i) => `${i + 1}. **${name(s.from)}** to **${name(s.to)}**. ${s.text}`).join('\n')}`,
    spec.pieces.some((p) => p.hook) && `## Pictures to remember it by\n\n${spec.pieces.filter((p) => p.hook).map((p) => `- **${p.name}:** ${p.hook}`).join('\n')}`,
    spec.idea && `## The one idea\n\n${spec.idea}`,
  ]
    .filter(Boolean)
    .join('\n\n');
}

/** Building it back from memory: first which piece does which job, then what each one is called. */
export interface Rebuild {
  phase: 'place' | 'name' | 'done';
  order: string[];
  /** The piece being asked for comes first. */
  queue: string[];
  missed: string[];
}

export const startRebuild = (order: string[]): Rebuild => ({ phase: 'place', order, queue: order, missed: [] });

/** Takes a piece that was pointed at, or a name that was typed. A miss comes back before the round ends. */
export function answerRebuild(spec: AnatomySpec, state: Rebuild, reply: string): { right: boolean; next: Rebuild } {
  const [asked, ...rest] = state.queue;
  const piece = spec.pieces.find((p) => p.id === asked);
  if (!piece || state.phase === 'done') return { right: false, next: state };
  const right = state.phase === 'place' ? reply === asked : namesPiece(spec, reply, piece);
  const missed = right || state.missed.includes(asked) ? state.missed : [...state.missed, asked];
  const queue = right ? rest : [...rest, asked];
  if (queue.length > 0) return { right, next: { ...state, queue, missed } };
  return { right, next: state.phase === 'place' ? { ...state, phase: 'name', queue: state.order, missed } : { ...state, phase: 'done', queue, missed } };
}
