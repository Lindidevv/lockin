import { z } from 'zod';
import { interleave } from './graph';

/** About ten minutes of answering. */
export const SESSION_SIZE = 8;
const NEW_PER_DAY = 3;
const DAY_MS = 86_400_000;
/** Answered this recently, asking again would only test short-term memory. */
const REST_MS = 8 * 3_600_000;
/** Below this it is worth catching early, even when the schedule would still wait. */
const SLIPPING = 80;

/** Something that can be asked from memory: a card, or a learned note nobody has been tested on. */
export interface Recallable {
  id: string;
  folderId: string;
  folderName: string;
  frontMd: string;
  backMd: string;
  dueAt: number;
  reps: number;
  retrievability: number;
  lastReviewAt: number | null;
  /** Days until it is about 90% held. Missing on what was never tested. */
  stability?: number;
  /** Set on a learned note that has no card yet. */
  learnedAt?: number;
}
export type Picked<T extends Recallable = Recallable> = T & { reason: string };

const days = (ms: number) => {
  const n = Math.max(1, Math.floor(ms / DAY_MS));
  return `${n} day${n === 1 ? '' : 's'}`;
};

function reasonFor(card: Recallable, now: number): string {
  if (card.learnedAt) return `Learned ${days(now - card.learnedAt)} ago, never tested`;
  if (!card.lastReviewAt) return 'New, never tested';
  const away = now - card.lastReviewAt;
  return `${away < DAY_MS ? 'Seen earlier today' : `Not seen for ${days(away)}`}, about ${Math.round(card.retrievability)}% held`;
}

export const isRested = (card: Pick<Recallable, 'lastReviewAt'>, now: number) => !card.lastReviewAt || now - card.lastReviewAt >= REST_MS;

/** Exams still to come. Days are counted from 1970 in the student's own time. */
export interface Exams {
  /** The day of the exam, by topic. */
  days: ReadonlyMap<string, number>;
  today: number;
  midnight: number;
}
/** Exams may make a day longer, but not endless. */
const EXAM_EXTRA = 20;
const EXAM_READY = 0.9;

/** How much of a card would be left on the day of the exam if nothing brought it back before. */
function heldBy(card: Recallable, day: number, today: number, now: number): number {
  if (card.reps === 0 || !card.lastReviewAt || !card.stability) return 0;
  const away = (now - card.lastReviewAt) / DAY_MS + (day - today);
  return Math.pow(1 + ((19 / 81) * away) / card.stability, -0.5);
}

/** Today's share of what would not hold until the exam, so none of it is left for the night before. */
function forExams<T extends Recallable>(all: T[], taken: ReadonlySet<string>, now: number, { days, today, midnight }: Exams): Picked<T>[] {
  const extra: Picked<T>[] = [];
  for (const [folderId, day] of [...days].sort((a, b) => a[1] - b[1])) {
    if (day < today) continue;
    const topic = all.filter((c) => c.folderId === folderId);
    const doneToday = topic.filter((c) => c.lastReviewAt !== null && c.lastReviewAt >= midnight).length;
    const weak = topic
      .filter((c) => (c.lastReviewAt ?? 0) < midnight)
      .map((c) => ({ c, held: heldBy(c, day, today, now) }))
      .filter(({ held }) => held < EXAM_READY)
      .sort((a, b) => a.held - b.held);
    const share = Math.ceil((weak.length + doneToday) / Math.max(1, day - today));
    const already = doneToday + weak.filter(({ c }) => taken.has(c.id)).length;
    const left = day - today;
    const reason = left === 0 ? 'Exam today' : `Exam in ${left} day${left === 1 ? '' : 's'}`;
    const room = Math.min(share - already, EXAM_EXTRA - doneToday, EXAM_EXTRA - extra.length);
    extra.push(...weak.filter(({ c }) => !taken.has(c.id) && isRested(c, now)).slice(0, Math.max(0, room)).map(({ c }) => ({ ...c, reason })));
  }
  return extra;
}

/** Today's session: what is closest to being forgotten, a few new things, and a change of topic each time. */
export function pickToday<T extends Recallable>(all: T[], now: number, size = SESSION_SIZE, newCap = Infinity, exams?: Exams): Picked<T>[] {
  size = Math.max(0, size);
  const open = all
    .filter((c) => isRested(c, now))
    .filter((c) => c.dueAt <= now || c.retrievability <= SLIPPING)
    .sort((a, b) => a.retrievability - b.retrievability);
  const seen = open.filter((c) => c.reps > 0);
  const fresh = interleave(open.filter((c) => c.reps === 0)).slice(0, newCap);
  const seenCount = Math.min(seen.length, size - Math.min(fresh.length, NEW_PER_DAY, Math.floor(size / 2)));
  const chosen = [...seen.slice(0, seenCount), ...fresh.slice(0, size - seenCount)];
  const usual = chosen.map((c) => ({ ...c, reason: reasonFor(c, now) }));
  return interleave(exams ? [...usual, ...forExams(all, new Set(chosen.map((c) => c.id)), now, exams)] : usual);
}

const text = z.string().trim().min(1).max(600);
const distinct = (list: string[]) => new Set(list.map((s) => s.toLowerCase())).size === list.length;

const BY_POSITION = /\b(?:first|second|third|fourth|last) (?:option|answer|choice)\b|\b(?:option|answer|choice) (?:[A-D]|[1-4])\b/i;
/** Options are shuffled on screen, so a sentence that points at "the first option" would mislead. */
const withoutPositions = (why: string) => why.split(/(?<=[.!?])\s+/).filter((s) => !BY_POSITION.test(s)).join(' ');

const Choice = z
  .object({ question: text, options: z.array(text).min(3).max(4).refine(distinct), answer: z.number().int().min(0), why: z.string().max(600).default('').transform(withoutPositions) })
  // In range, and not given away by being much longer than the rest.
  .refine((c) => c.answer < c.options.length && c.options[c.answer].length <= 25 + 1.6 * Math.max(...c.options.filter((_, i) => i !== c.answer).map((o) => o.length)));
const Order = z.object({ question: text, items: z.array(text).min(3).max(6).refine(distinct) });
const Mistake = z
  .object({ sentences: z.array(text).min(3).max(5).refine(distinct), wrong: z.number().int().min(0), fix: text })
  .refine((m) => m.wrong < m.sentences.length);
const Picture = z.object({ videoId: z.string().regex(/^[\w-]{11}$/), second: z.number().int().min(0), shows: z.string().max(800).default('') });

const VariantsSchema = z.object({
  choice: Choice.optional().catch(undefined),
  order: Order.optional().catch(undefined),
  mistake: Mistake.optional().catch(undefined),
  picture: Picture.optional().catch(undefined),
});
/** Other ways to ask one card. Each is left out when it cannot be asked fairly. */
export type Variants = z.infer<typeof VariantsSchema>;
export const toVariants = (raw: unknown): Variants => {
  const read = VariantsSchema.safeParse(raw);
  return read.success ? (JSON.parse(JSON.stringify(read.data)) as Variants) : {};
};
export function readVariants(json: string): Variants {
  try {
    return toVariants(JSON.parse(json));
  } catch {
    return {};
  }
}

export const FORMATS = ['teach', 'choice', 'order', 'mistake', 'picture'] as const;
export type Format = (typeof FORMATS)[number];
/** The answer is on the screen and only has to be recognised. */
export const isRecognised = (format?: Format) => format === 'choice' || format === 'order' || format === 'mistake';
export interface TodayItem extends Variants {
  id: string;
  folderId: string;
  folderName: string;
  format: Format;
  front: string;
  back: string;
  reason: string;
}

const seedOf = (s: string) => [...s].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) >>> 0, 7);
/** The same order every time for the same seed, so a reload does not move the answers. */
export function shuffled<T>(list: T[], seed: string): T[] {
  const out = [...list];
  let s = seedOf(seed);
  for (let i = out.length - 1; i > 0; i--) {
    s = (Math.imul(s, 1103515245) + 12345) >>> 0;
    const j = (s >>> 8) % (i + 1);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** Wrong answers borrowed from the same topic, for a card nobody has written a choice for. */
function borrowedChoice(card: Recallable, all: Recallable[]): Variants['choice'] {
  const short = (c: Recallable) => c.backMd.length <= 220;
  if (!short(card) || card.learnedAt) return undefined;
  const others = [...new Set(all.filter((c) => c.folderId === card.folderId && short(c) && !c.learnedAt && c.backMd !== card.backMd).map((c) => c.backMd))];
  if (others.length < 2) return undefined;
  return { question: card.frontMd, options: [card.backMd, ...shuffled(others, card.id).slice(0, 2)], answer: 0, why: '' };
}

/** Which kinds of question count as used up slower, because saying it yourself teaches most. */
const SHARE: Record<Format, number> = { picture: 1, choice: 1, teach: 2, order: 1, mistake: 1 };

/** Turns the picked cards into questions, changing the kind of question every time. */
export function toItems(cards: (Picked & { variants?: Variants })[], frames: ReadonlySet<string>): TodayItem[] {
  const used: Record<Format, number> = { picture: 0, choice: 0, teach: 0, order: 0, mistake: 0 };
  let last: Format | null = null;
  return cards.map((card) => {
    const v = card.variants ?? {};
    const picture = v.picture && frames.has(`${v.picture.videoId}:${v.picture.second}`) ? v.picture : undefined;
    const choice = v.choice ?? borrowedChoice(card, cards);
    const can = (Object.keys(SHARE) as Format[]).filter((f) => f === 'teach' || { picture, choice, order: v.order, mistake: v.mistake }[f]);
    const fresh = can.filter((f) => f !== last);
    const format = (fresh.length > 0 ? fresh : can).reduce((best, f) => (used[f] / SHARE[f] < used[best] / SHARE[best] ? f : best));
    used[format]++;
    last = format;
    const mixed = choice && shuffled(choice.options, card.id);
    return {
      id: card.id,
      folderId: card.folderId,
      folderName: card.folderName,
      format,
      front: card.frontMd,
      back: card.backMd,
      reason: card.reason,
      ...(format === 'choice' && choice && mixed ? { choice: { ...choice, options: mixed, answer: mixed.indexOf(choice.options[choice.answer]) } } : {}),
      ...(format === 'order' ? { order: v.order } : {}),
      ...(format === 'mistake' ? { mistake: v.mistake } : {}),
      ...(format === 'picture' ? { picture } : {}),
    };
  });
}

/** Swaps in newly written questions for the ones still to come. What is on screen, or coming back, stays as it was. */
export function withBetter<T extends TodayItem & { again?: boolean }>(queue: T[], at: number, better: TodayItem[]): (T | TodayItem)[] {
  const byId = new Map(better.map((b) => [b.id, b]));
  return queue.map((item, i) => (i > at && !item.again ? (byId.get(item.id) ?? item) : item));
}

/** What the home page shows before the session starts. */
export interface TodayPlan {
  items: { id: string; title: string; folderName: string; reason: string }[];
  /** How many were answered since midnight. */
  answered: number;
  done: boolean;
  /** Today is done, but something else is due or slipping. */
  more: boolean;
  /** True when some of these have no other way of being asked yet. */
  unprepared: boolean;
}
