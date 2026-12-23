import { and, eq, inArray, sql, type SQL } from 'drizzle-orm';
import type { SQLiteColumn } from 'drizzle-orm/sqlite-core';
import { cards, folders, lessons, notes, reviewLogs } from '../db/schema';
import { stillThere, type Library, type LibraryItem, type LibraryKind } from '../shared/library';
import { categoryOf } from '../shared/naming';
import { computeRetrievabilityPct } from './fsrs';
import type { LearnApp } from './learn-routes';
import type { PathDeps } from './path-routes';

const MOST_WORDS = 6;

/** Which of the words these columns contain, as bits, so words found in different places still add up to one match. */
function found(words: string[], ...columns: SQLiteColumn[]): SQL<number> {
  const bits = words.map((w, i) => sql`(${sql.join(columns.map((c) => sql`instr(lower(${c}), ${w}) > 0`), sql` or `)}) * ${sql.raw(String(1 << i))}`);
  return bits.length > 0 ? sql<number>`${sql.join(bits, sql` + `)}` : sql<number>`0`;
}

/** A field of a stored lesson, or nothing when that lesson cannot be read, so one bad row never hides the rest. */
const inBody = (path: string) => sql<string | null>`case when json_valid(${lessons.bodyJson}) then json_extract(${lessons.bodyJson}, ${path}) end`;

/** Everything the student has, by when it was learned, so any of it can be found and revised. */
export function registerLibraryRoutes(app: LearnApp, { requireUser }: Pick<PathDeps, 'requireUser'>) {
  app.get('/api/library', async (c) => {
    const auth = requireUser(c);
    if (!auth) return c.json({ error: 'Unauthorized' }, 401);
    const db = c.get('db');
    const userId = auth.user.id;
    const now = Date.now();
    const words = (c.req.query('q') ?? '').slice(0, 200).toLowerCase().split(/\s+/).filter(Boolean).slice(0, MOST_WORDS);
    const every = words.length > 0 || c.req.query('all') === '1';
    const [topics, allNotes, allCards, made, logs] = await Promise.all([
      db.select().from(folders).where(eq(folders.userId, userId)),
      db
        .select({ id: notes.id, title: notes.title, folderId: notes.folderId, origin: notes.origin, hash: notes.contentHash, createdAt: notes.createdAt, bits: found(words, notes.title, notes.contentMd) })
        .from(notes)
        .where(eq(notes.userId, userId)),
      db
        .select({
          id: cards.id,
          noteId: cards.noteId,
          folderId: cards.folderId,
          frontMd: cards.frontMd,
          createdAt: cards.createdAt,
          dueAt: cards.dueAt,
          lastReviewAt: cards.lastReviewAt,
          reps: cards.reps,
          stability: cards.stability,
          difficulty: cards.difficulty,
          elapsedDays: cards.elapsedDays,
          scheduledDays: cards.scheduledDays,
          lapses: cards.lapses,
          fsrsState: cards.fsrsState,
          bits: found(words, cards.frontMd, cards.backMd),
        })
        .from(cards)
        .where(and(eq(cards.userId, userId), inArray(cards.status, ['active', 'leech']))),
      db
        .select({ id: lessons.id, kind: lessons.kind, made: inBody('$.made'), brought: inBody('$.noteId') })
        .from(lessons)
        .where(eq(lessons.userId, userId)),
      db.select({ cardId: reviewLogs.cardId, rating: reviewLogs.rating, reviewedAt: reviewLogs.reviewedAt }).from(reviewLogs).where(eq(reviewLogs.userId, userId)),
    ]);

    const kinds = new Map(made.map((l) => [l.id, l.kind as LibraryKind]));
    const byHash = new Map(allNotes.flatMap((n) => (n.hash ? [[n.hash, n.id] as const] : [])));
    // A guided lesson is one thing, so its pieces and what the student brought for it are found through it.
    const home = new Map<string, string>();
    for (const l of made) {
      const whole = byHash.get(l.id);
      if (l.kind !== 'path' || !whole) continue;
      const pieces = Object.values((JSON.parse(l.made ?? 'null') as Record<string, string> | null) ?? {}).flatMap((id) => byHash.get(id) ?? []);
      const file = allNotes.find((n) => n.id === l.brought && n.origin === 'file');
      for (const id of [...pieces, ...(file ? [file.id] : [])]) if (id !== whole) home.set(id, whole);
    }

    const topicOf = new Map(topics.map((f) => [f.id, { name: f.name, category: categoryOf(f), text: `${f.name} ${categoryOf(f)}`.toLowerCase() }]));
    const items = new Map<string, LibraryItem & { bits: number; learned: boolean; sum: number; tested: number }>();
    const add = (id: string, folderId: string, rest: Pick<LibraryItem, 'title' | 'kind' | 'learnedAt' | 'added'> & Partial<LibraryItem> & { bits: number; learned: boolean }) => {
      const topic = topicOf.get(folderId);
      items.set(id, { id, folderId, topic: topic?.name ?? '', category: topic?.category ?? '', cardIds: [], held: null, lastAt: null, dueAt: null, sum: 0, tested: 0, ...rest });
    };
    for (const n of allNotes) {
      if (home.has(n.id)) continue;
      const kind = (n.hash && kinds.get(n.hash)) || 'note';
      add(n.id, n.folderId, { title: n.title, kind, noteId: n.id, lessonId: kind === 'note' ? undefined : n.hash!, learnedAt: n.createdAt, added: n.origin === 'vault', bits: n.bits, learned: n.origin !== '' && n.origin !== 'vault' });
    }
    for (const n of allNotes) {
      const whole = items.get(home.get(n.id) ?? '');
      if (whole) whole.bits |= n.bits;
    }
    for (const card of allCards) {
      const noteId = card.noteId && (home.get(card.noteId) ?? card.noteId);
      if (!noteId || !items.has(noteId)) add(card.id, card.folderId, { title: card.frontMd, kind: 'card', learnedAt: card.createdAt, added: false, bits: 0, learned: true });
      const item = items.get(noteId && items.has(noteId) ? noteId : card.id)!;
      item.cardIds.push(card.id);
      item.bits |= card.bits;
      // Something being revised is being learned, wherever it came from.
      item.learned = true;
      item.dueAt = Math.min(item.dueAt ?? Infinity, card.dueAt);
      if (card.lastReviewAt) {
        item.lastAt = Math.max(item.lastAt ?? 0, card.lastReviewAt);
        item.sum += computeRetrievabilityPct(card, now);
        item.tested++;
      }
    }

    const wanted = (1 << words.length) - 1;
    const list: LibraryItem[] = [];
    for (const { bits, learned, sum, tested, ...item } of items.values()) {
      if (!every && !learned) continue;
      const text = topicOf.get(item.folderId)?.text ?? '';
      const all = words.reduce((b, w, i) => (text.includes(w) ? b | (1 << i) : b), bits);
      if ((all & wanted) === wanted) list.push({ ...item, held: tested > 0 ? Math.round(sum / tested) : null });
    }
    const born = new Map(allCards.map((card) => [card.id, card.createdAt]));
    return c.json({ items: list, week: stillThere(logs, born, 7), month: stillThere(logs, born, 30) } satisfies Library);
  });
}
