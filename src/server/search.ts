import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import { folders, notes } from '../db/schema';
import { repo } from '../db/repo';
import { withoutFrontmatter, type LessonSource } from '../shared/learn';
import type { AppDatabase } from './types';

export interface Passage extends LessonSource {
  text: string;
}

const COMMON = new Set(
  ('the and for with that this from into what when where which who whom how why does did are was were been being have has had ' +
    'can could should would will about between than then them they their there these those your you our its it is in on of to a an ' +
    'explain teach tell learn understand work works working mean means like use used using make makes really just also more most ' +
    'dhe per nga qe eshte jane si cka pse kur ku nje me te ne se').split(' '),
);
const PASSAGE = 1500;
/** The note the lesson is about is read almost whole. */
const MAIN_PASSAGE = 6000;

/** Letters without their marks, so "për" and "per" count as the same common word. */
const plain = (word: string) => word.normalize('NFD').replace(/\p{M}/gu, '');

/** The database only lowers A to Z. For other letters, these are the other ways a word may be written. */
function spellings(term: string): string[] {
  const loud = term.replace(/[^\x00-\x7f]/g, (ch) => ch.toUpperCase());
  const [first, ...rest] = term;
  return [...new Set([term, loud, (first > '\x7f' ? first.toUpperCase() : first) + rest.join('')])];
}

export function searchTerms(question: string): string[] {
  const words = question.toLowerCase().match(/[\p{L}\p{N}+#]{2,30}/gu) ?? [];
  return [...new Set(words.filter((w) => !COMMON.has(plain(w))))].slice(0, 8);
}

/** The stretch of a note where the most different search words appear close together. */
export function bestPassage(text: string, terms: string[], size = PASSAGE): string {
  if (text.length <= size) return text;
  const low = text.toLowerCase();
  let best = 0;
  let bestScore = -1;
  for (let at = 0; at < text.length; at += size / 3) {
    const slice = low.slice(at, at + size);
    const score = terms.filter((t) => slice.includes(t)).length;
    if (score > bestScore) {
      bestScore = score;
      best = at;
    }
  }
  return text.slice(best, best + size);
}

/**
 * Finds the notes a question is about: by the words they contain, then by following the links the
 * person made between their notes. The database does the matching, so a large vault stays cheap.
 */
export async function findPassages(
  db: AppDatabase,
  userId: string,
  question: string,
  /** `noteId` is the note the person was reading when they asked. It always comes first. */
  opts: { noteId?: string; limit?: number } = {},
): Promise<Passage[]> {
  const limit = opts.limit ?? 8;
  const terms = searchTerms(question);
  const mine = eq(notes.userId, userId);

  let picked: { id: string; score: number }[] = [];
  if (terms.length > 0) {
    const has = (column: typeof notes.title | typeof notes.contentMd) => (term: string) =>
      sql`(${sql.join(spellings(term).map((s) => sql`instr(lower(${column}), ${s}) > 0`), sql` or `)})`;
    const inTitle = terms.map(has(notes.title));
    const inText = terms.map(has(notes.contentMd));
    const score = sql<number>`${sql.join([...inTitle.map((x) => sql`${x} * 4`), ...inText], sql` + `)}`;
    const found = await db.select({ id: notes.id, score }).from(notes).where(mine).orderBy(desc(score), desc(notes.updatedAt)).limit(limit);
    const top = found[0]?.score ?? 0;
    // Half as good as the best match is still on topic. One stray word is not.
    picked = found.filter((n) => n.score > 0 && n.score >= top / 2);
  }
  if (opts.noteId) {
    const { noteId } = opts;
    picked = [{ id: noteId, score: 0 }, ...picked.filter((n) => n.id !== noteId)];
  }
  if (picked.length === 0) return [];

  const ids = picked.slice(0, limit - 2).map((n) => n.id);
  if (ids.length < limit) {
    const { edges, nodes } = await repo.getGraph(db, userId);
    const degree = new Map(nodes.map((n) => [n.id, n.degree]));
    const linked = new Set<string>();
    for (const id of ids.slice(0, 3)) {
      for (const [a, b] of edges) {
        const other = a === id ? b : b === id ? a : null;
        if (other && !ids.includes(other)) linked.add(other);
      }
    }
    // A page that links to everything says little about this question, so quieter pages go first.
    ids.push(...[...linked].sort((a, b) => (degree.get(a) ?? 0) - (degree.get(b) ?? 0)).slice(0, limit - ids.length));
  }

  const rows = await db
    .select({ id: notes.id, title: notes.title, folderId: notes.folderId, folderName: folders.name, contentMd: notes.contentMd })
    .from(notes)
    .innerJoin(folders, eq(folders.id, notes.folderId))
    .where(and(eq(notes.userId, userId), inArray(notes.id, ids)));
  return rows
    .sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id))
    .map(({ contentMd, ...r }) => ({ ...r, text: bestPassage(withoutFrontmatter(contentMd), terms, r.id === opts.noteId ? MAIN_PASSAGE : PASSAGE) }));
}
