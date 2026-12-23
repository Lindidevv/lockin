/** Where things without a place could go, for the student to accept or not. */
export interface TidyPlan {
  topics: { folderId: string; name: string; now: string; category: string }[];
  notes: { noteId: string; title: string; topic: string; category: string }[];
}

/** What the student accepted. */
export interface TidyChoice {
  topics: { folderId: string; category: string }[];
  notes: { noteId: string; topic: string; category: string }[];
}

/** The free database plan stops a request after 50 queries. A topic takes 2 and a note up to 9. */
export const TIDY_TOPICS = 20;
export const TIDY_NOTES = 4;

/** A tidy-up in pieces small enough for one request each. */
export function inGroups({ topics, notes }: TidyChoice): TidyChoice[] {
  const groups: TidyChoice[] = [];
  for (let i = 0; i < topics.length; i += TIDY_TOPICS) groups.push({ topics: topics.slice(i, i + TIDY_TOPICS), notes: [] });
  for (let i = 0; i < notes.length; i += TIDY_NOTES) groups.push({ topics: [], notes: notes.slice(i, i + TIDY_NOTES) });
  return groups;
}

export type LibraryKind = 'path' | 'lesson' | 'game' | 'anatomy' | 'note' | 'card';

/** One thing that can be found again: a lesson, a note, or a question that belongs to neither. */
export interface LibraryItem {
  id: string;
  title: string;
  kind: LibraryKind;
  noteId?: string;
  lessonId?: string;
  folderId: string;
  topic: string;
  category: string;
  learnedAt: number;
  /** It came in from elsewhere, so the date says when it was added and not when it was learned. */
  added: boolean;
  cardIds: string[];
  /** How much is held, in percent. Null when nothing about it was ever tested. */
  held: number | null;
  lastAt: number | null;
  dueAt: number | null;
}
export interface Waited {
  of: number;
  held: number;
}
export interface Library {
  items: LibraryItem[];
  week: Waited;
  month: Waited;
}

export interface Chosen {
  category?: string;
  topic?: string;
  /** The first and last moment it may have been learned. */
  from?: number;
  to?: number;
}
export const matches = (item: LibraryItem, { category, topic, from, to }: Chosen) =>
  (!category || item.category === category) && (!topic || item.folderId === topic) && (from === undefined || item.learnedAt >= from) && (to === undefined || item.learnedAt <= to);

export type Sort = 'newest' | 'oldest' | 'weakest';
export function inOrder(items: LibraryItem[], sort: Sort): LibraryItem[] {
  const newest = (a: LibraryItem, b: LibraryItem) => b.learnedAt - a.learnedAt;
  if (sort === 'newest') return [...items].sort(newest);
  if (sort === 'oldest') return [...items].sort((a, b) => newest(b, a));
  return [...items].sort((a, b) => (a.held ?? -1) - (b.held ?? -1) || newest(a, b));
}

const DAY_MS = 86_400_000;
/** Answers that came at least this many days after the card was last seen, and how many of those were right. */
export function stillThere(logs: { cardId: string; reviewedAt: number; rating: number }[], born: ReadonlyMap<string, number>, days: number): Waited {
  const seen = new Map(born);
  const result = { of: 0, held: 0 };
  for (const { cardId, reviewedAt, rating } of [...logs].sort((a, b) => a.reviewedAt - b.reviewedAt)) {
    const before = seen.get(cardId);
    seen.set(cardId, reviewedAt);
    if (before === undefined || reviewedAt - before < days * DAY_MS) continue;
    result.of++;
    if (rating >= 3) result.held++;
  }
  return result;
}
