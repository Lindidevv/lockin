import { and, desc, eq, gte, inArray, lt, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import { repo } from '../db/repo';
import { cards, lessons } from '../db/schema';
import { AnatomySchema, checkAnatomy } from '../shared/anatomy';
import { checkGame, GameSpecSchema } from '../shared/game';
import { LessonSchema } from '../shared/learn';
import { applyWhatFits, FixSchema, type Checked } from '../shared/second-look';
import { readVariants, toVariants } from '../shared/today';
import { sha256Hex } from './crypto';
import { sanitizeMarkdown } from './gemini';
import { asNote, readBody, type LearnApp } from './learn-routes';
import type { PathDeps } from './path-routes';
import type { AppDatabase } from './types';

/** Older ones have been learned from already. */
const FRESH_MS = 7 * 86_400_000;
/** Long enough for everything about it to be saved. */
const SETTLE_MS = 60_000;
const Given = z.object({ fixes: z.array(z.unknown()).max(30), version: z.string().max(64).optional() });

const AskedSchema = z.object({ front: z.string().trim().min(1), back: z.string().trim().min(1), points: z.array(z.string()) });

/** The questions a guided lesson left behind, by the letters and digits of their ids. Their order changes with every answer. */
async function askedBy(db: AppDatabase, userId: string, noteId?: string) {
  const list = noteId ? await repo.listCards(db, userId, { noteId, limit: 20 }) : [];
  return list
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((card) => {
      const { picture, ...variants } = readVariants(card.variantsJson ?? '');
      return { key: card.id.replace(/[^A-Za-z0-9]/g, ''), id: card.id, picture, was: { front: card.frontMd, back: card.backMd, points: card.rubric, variants } };
    });
}
type Asked = Awaited<ReturnType<typeof askedBy>>;
const asked = (list: Asked) => ({ cards: Object.fromEntries(list.map(({ key, was }) => [key, was])) });
/** A way of asking that no longer holds together would quietly disappear, so losing one counts as breaking it. */
const askable = (next: ReturnType<typeof asked>) =>
  Object.values(next.cards).every((card) => AskedSchema.safeParse(card).success && JSON.stringify(toVariants(card.variants)) === JSON.stringify(card.variants)) ? next : null;

/** Claude, on the student's own PC, reads what was made and corrects it. Signed in with an import token. */
export function registerSecondLookRoutes(app: LearnApp, { tokenOwner }: Pick<PathDeps, 'tokenOwner'>) {
  /** What is there to be checked, and a mark that shows whether it is still the same later. */
  async function reading(db: AppDatabase, row: typeof lessons.$inferSelect) {
    const stored = readBody(row);
    if (!stored) return null;
    const list = stored.path ? await askedBy(db, row.userId, stored.path.saved?.noteId) : [];
    if (stored.path && list.length === 0) return null;
    // Without the student's own words: they are not what is being checked.
    const content = stored.path ? { title: stored.path.title, ...asked(list) } : stored.lesson ? LessonSchema.parse(stored.lesson) : (stored.anatomy ?? stored.game)!.spec;
    return { stored, list, content, version: await sha256Hex(JSON.stringify(content)) };
  }

  app.get('/api/helper/second-look', async (c) => {
    const owner = await tokenOwner(c);
    if (!owner) return c.json({ error: 'Unauthorized' }, 401);
    const now = Date.now();
    const db = c.get('db');
    const rows = await db
      .select()
      .from(lessons)
      .where(
        and(
          eq(lessons.userId, owner.id),
          or(inArray(lessons.kind, ['lesson', 'anatomy', 'game']), and(eq(lessons.kind, 'path'), sql`json_extract(${lessons.bodyJson}, '$.made.recall') = 'done'`)),
          gte(lessons.createdAt, now - FRESH_MS),
          lt(lessons.createdAt, now - SETTLE_MS),
          sql`json_extract(${lessons.bodyJson}, '$.checked') IS NULL`,
        ),
      )
      .orderBy(desc(lessons.createdAt))
      .limit(3);
    const items = [];
    for (const row of rows) {
      const it = await reading(db, row);
      if (it) items.push({ id: row.id, kind: row.kind, question: row.question, content: it.content, version: it.version });
    }
    return c.json({ items });
  });

  app.put('/api/helper/second-look/:id', async (c) => {
    const owner = await tokenOwner(c);
    if (!owner) return c.json({ error: 'Unauthorized' }, 401);
    const given = Given.safeParse(await c.req.json().catch(() => null));
    if (!given.success) return c.json({ error: 'Invalid corrections' }, 400);
    const db = c.get('db');
    const [row] = await db.select().from(lessons).where(and(eq(lessons.userId, owner.id), eq(lessons.id, c.req.param('id')))).limit(1);
    const it = row && (await reading(db, row));
    if (!it) return c.json({ error: 'Lesson not found' }, 404);
    const changed = () => c.json({ error: 'It changed in the meantime.' }, 409);
    if (given.data.version && given.data.version !== it.version) return changed();
    const was = it.stored;

    const read = given.data.fixes.map((f) => FixSchema.safeParse(f));
    const fixes = read.flatMap((f) => (f.success ? [{ ...f.data, at: f.data.at.replace(/^spec\./, ''), to: typeof f.data.to === 'string' ? sanitizeMarkdown(f.data.to) : f.data.to }] : []));
    // One that cannot even be read is no reason to lose the others.
    const unread = given.data.fixes.flatMap((f, i) => (read[i].success ? [] : (z.object({ why: z.string().trim().min(3).max(400) }).safeParse(f).data?.why ?? [])));
    const checkedWith = (r: { changes: string[]; doubts: string[] }): Checked => ({ at: Date.now(), changes: r.changes, doubts: [...r.doubts, ...unread] });

    if (was.path) {
      const before = asked(it.list);
      const fixed = applyWhatFits(before, fixes, askable);
      for (const { key, id, picture } of it.list) {
        const now = fixed.body.cards[key];
        if (JSON.stringify(now) === JSON.stringify(before.cards[key])) continue;
        await db
          .update(cards)
          .set({ frontMd: now.front, backMd: now.back, rubricJson: JSON.stringify(now.points), variantsJson: JSON.stringify({ ...now.variants, picture }), updatedAt: Date.now() })
          .where(and(eq(cards.userId, owner.id), eq(cards.id, id)));
      }
      await db
        .update(lessons)
        .set({ bodyJson: sql`json_set(${lessons.bodyJson}, '$.checked', json(${JSON.stringify(checkedWith(fixed))}))` })
        .where(and(eq(lessons.userId, owner.id), eq(lessons.id, row.id)));
      return c.json({ ok: true, changed: fixed.changes.length });
    }

    let body: object;
    let count: number;
    if (was.lesson) {
      const fixed = applyWhatFits(LessonSchema.parse(was.lesson), fixes, (b) => LessonSchema.safeParse(b).data ?? null);
      body = { ...was.lesson, ...fixed.body, checked: checkedWith(fixed) };
      count = fixed.changes.length;
    } else if (was.anatomy) {
      const fixed = applyWhatFits(was.anatomy.spec, fixes, (b) => {
        const spec = AnatomySchema.safeParse(b);
        return spec.success && checkAnatomy(spec.data).length === 0 ? spec.data : null;
      });
      body = { ...was.anatomy, spec: fixed.body, checked: checkedWith(fixed) };
      count = fixed.changes.length;
    } else {
      const fixed = applyWhatFits(was.game!.spec, fixes, (b) => {
        const spec = GameSpecSchema.safeParse(b);
        return spec.success && checkGame(spec.data).length === 0 ? spec.data : null;
      });
      body = { ...was.game, spec: fixed.body, checked: checkedWith(fixed) };
      count = fixed.changes.length;
    }

    const bodyJson = JSON.stringify(body);
    // The student may have explained it back since it was read. Then this waits for the next run.
    const done = await db
      .update(lessons)
      .set({ bodyJson })
      .where(and(eq(lessons.id, row.id), eq(lessons.userId, owner.id), eq(lessons.bodyJson, row.bodyJson)))
      .returning({ id: lessons.id });
    if (done.length === 0) return changed();

    const saved = (was.lesson ?? was.anatomy ?? was.game)!.saved;
    const note = saved && count > 0 ? await repo.getNote(db, owner.id, saved.noteId) : null;
    // Only the part written here is replaced. A note the student rewrote is theirs.
    const before = asNote(was).trim();
    if (note && note.contentMd.includes(before)) {
      const after = asNote(readBody({ kind: row.kind, bodyJson })!).trim();
      await repo.upsertNote(db, owner.id, { id: note.id, folderId: note.folderId, authorType: note.authorType, title: note.title, contentMd: note.contentMd.replace(before, () => after) });
    }
    return c.json({ ok: true, changed: count });
  });
}
