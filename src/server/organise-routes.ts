import { and, eq, inArray, notInArray, sql } from 'drizzle-orm';
import { z } from 'zod';
import { repo } from '../db/repo';
import { folders, lessons, notes } from '../db/schema';
import { DOMAIN_IDS } from '../shared/brand';
import { TIDY_NOTES, TIDY_TOPICS, type TidyPlan } from '../shared/library';
import { CATCH_ALL, categoryOf, distinctNames, nameKey } from '../shared/naming';
import { readBody } from './learn-routes';
import type { PathDeps } from './path-routes';
import type { LearnApp } from './learn-routes';
import { suggestTidy } from './tutor';
import type { AppDatabase } from './types';

const Name = z.string().trim().min(1).max(60);
const Category = z.string().trim().max(40);
const Move = z.union([z.object({ folderId: z.string().min(1) }), z.object({ topic: Name, category: Category.default(''), domain: z.enum(DOMAIN_IDS).default('other') })]);
const Apply = z
  .object({
    topics: z.array(z.object({ folderId: z.string(), category: Category.min(1) })).max(TIDY_TOPICS),
    notes: z.array(z.object({ noteId: z.string(), topic: Name, category: Category })).max(TIDY_NOTES),
  })
  .refine((a) => a.topics.length / TIDY_TOPICS + a.notes.length / TIDY_NOTES <= 1);

export function registerOrganiseRoutes(app: LearnApp, { requireUser, withAi }: Pick<PathDeps, 'requireUser' | 'withAi'>) {
  /** Moves a note and what hangs from it: its cards, and for a guided lesson its pieces and what it was built from. */
  async function move(db: AppDatabase, userId: string, noteId: string, to: { id: string; name: string }) {
    const mine = and(eq(lessons.userId, userId), sql`json_extract(${lessons.bodyJson}, '$.saved.noteId') = ${noteId}`);
    const [row] = await db.select().from(lessons).where(mine).limit(1);
    const path = row && readBody(row)?.path;
    const pieceIds = Object.values(path?.made ?? {}).filter((id) => id !== 'done');
    const pieces = pieceIds.length > 0 ? await db.select().from(lessons).where(and(eq(lessons.userId, userId), inArray(lessons.id, pieceIds))) : [];
    const brought = path?.noteId ? await repo.getNote(db, userId, path.noteId) : null;
    const noteIds = [
      noteId,
      ...pieces.flatMap((p) => Object.values(readBody(p) ?? {})[0]?.saved?.noteId ?? []),
      ...(brought?.origin === 'file' ? [brought.id] : []),
    ];
    await repo.moveNotes(db, userId, noteIds, to.id);
    const lessonIds = [...(row ? [row.id] : []), ...pieces.map((p) => p.id)];
    if (lessonIds.length > 0)
      await db
        .update(lessons)
        .set({ bodyJson: sql`json_set(${lessons.bodyJson}, '$.saved.folderId', ${to.id}, '$.saved.folderName', ${to.name})` })
        .where(and(eq(lessons.userId, userId), inArray(lessons.id, lessonIds), sql`json_extract(${lessons.bodyJson}, '$.saved') IS NOT NULL`));
  }

  app.put('/api/notes/:id/move', async (c) => {
    const auth = requireUser(c);
    if (!auth) return c.json({ error: 'Unauthorized' }, 401);
    const to = Move.safeParse(await c.req.json().catch(() => null));
    if (!to.success) return c.json({ error: 'Choose a topic, or name a new one in up to 60 characters.' }, 400);
    const db = c.get('db');
    const note = await repo.getNote(db, auth.user.id, c.req.param('id'));
    if (!note) return c.json({ error: 'Note not found' }, 404);
    const folder = 'folderId' in to.data ? await repo.getFolder(db, auth.user.id, to.data.folderId) : await repo.topicFor(db, auth.user.id, to.data);
    if (!folder) return c.json({ error: 'Topic not found' }, 404);
    await move(db, auth.user.id, note.id, folder);
    return c.json({ saved: { noteId: note.id, folderId: folder.id, folderName: folder.name } });
  });

  app.put('/api/folders/:id/category', async (c) => {
    const auth = requireUser(c);
    if (!auth) return c.json({ error: 'Unauthorized' }, 401);
    const given = z.object({ category: Category.min(1) }).safeParse(await c.req.json().catch(() => null));
    if (!given.success) return c.json({ error: 'Name a category in up to 40 characters.' }, 400);
    const category = await repo.setCategory(c.get('db'), auth.user.id, c.req.param('id'), given.data.category);
    return category ? c.json({ category }) : c.json({ error: 'Topic not found' }, 404);
  });

  /** Says where things without a place could go. Nothing changes until the student accepts it. */
  app.post('/api/tidy', (c) =>
    withAi(c, 'note_verify', async (apiKey, db, userId) => {
      const all = await db.select().from(folders).where(eq(folders.userId, userId)).orderBy(folders.createdAt);
      const loose = all.filter((f) => nameKey(f.name) === nameKey(CATCH_ALL));
      const bare = all.filter((f) => !f.category && !loose.includes(f)).slice(0, 40);
      const [made, paths] = await Promise.all([
        loose.length > 0
          ? db.select({ id: notes.id, title: notes.title, hash: notes.contentHash }).from(notes).where(and(eq(notes.userId, userId), inArray(notes.folderId, loose.map((f) => f.id)), notInArray(notes.origin, ['vault', '']))).orderBy(notes.createdAt)
          : [],
        db.select().from(lessons).where(and(eq(lessons.userId, userId), eq(lessons.kind, 'path'))),
      ]);
      // Pieces of a guided lesson move with it, so only the lesson itself is asked about.
      const pieces = new Set<string>(paths.flatMap((p) => Object.values(readBody(p)?.path?.made ?? {})));
      const alone = made.filter((n) => !pieces.has(n.hash ?? '')).slice(0, 40);
      if (bare.length === 0 && alone.length === 0) return { topics: [], notes: [] } satisfies TidyPlan;
      const found = await suggestTidy(apiKey, {
        bare: bare.map((f) => f.name),
        loose: alone.map((n) => n.title),
        topics: all.filter((f) => !loose.includes(f)).map((f) => f.name),
        categories: distinctNames(all.map((f) => f.category)),
      });
      return {
        topics: found.topics.flatMap(({ n, category }) => (bare[n - 1] ? { folderId: bare[n - 1].id, name: bare[n - 1].name, now: categoryOf(bare[n - 1]), category } : [])),
        notes: found.notes.flatMap(({ n, topic, category }) => (alone[n - 1] ? { noteId: alone[n - 1].id, title: alone[n - 1].title, topic, category } : [])),
      } satisfies TidyPlan;
    }),
  );

  app.post('/api/tidy/apply', async (c) => {
    const auth = requireUser(c);
    if (!auth) return c.json({ error: 'Unauthorized' }, 401);
    const given = Apply.safeParse(await c.req.json().catch(() => null));
    if (!given.success) return c.json({ error: 'That list could not be read. Ask for a new one.' }, 400);
    const db = c.get('db');
    const done = { topics: 0, notes: 0 };
    for (const t of given.data.topics) if (await repo.setCategory(db, auth.user.id, t.folderId, t.category)) done.topics++;
    for (const n of given.data.notes) {
      if (!(await repo.getNote(db, auth.user.id, n.noteId))) continue;
      await move(db, auth.user.id, n.noteId, await repo.topicFor(db, auth.user.id, { ...n, domain: 'other' }));
      done.notes++;
    }
    return c.json(done);
  });
}
