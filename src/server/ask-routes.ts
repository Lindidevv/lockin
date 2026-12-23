import { and, asc, desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { repo } from '../db/repo';
import { asks } from '../db/schema';
import type { AskDTO } from '../shared/learn';
import { randomId } from './crypto';
import { asNote, readBody, savedIn, type LearnApp } from './learn-routes';
import type { PathDeps } from './path-routes';
import { answerAsk } from './tutor';
import type { AppDatabase } from './types';

const Question = z.object({ question: z.string().trim().min(2).max(1000) });
const toDTO = (a: typeof asks.$inferSelect): AskDTO => ({
  id: a.id,
  question: a.question,
  answer: a.answer,
  card: a.cardFront && a.cardBack ? { front: a.cardFront, back: a.cardBack } : undefined,
  kept: a.kept,
  createdAt: a.createdAt,
});

/** Questions the student asks while learning something, answered with the lesson and the talk so far in hand. */
export function registerAskRoutes(app: LearnApp, { requireUser, withAi, load }: Pick<PathDeps, 'requireUser' | 'withAi' | 'load'>) {
  const talk = (db: AppDatabase, userId: string, lessonId: string) => and(eq(asks.userId, userId), eq(asks.lessonId, lessonId));

  app.get('/api/lessons/:id/asks', async (c) => {
    const row = await load(c);
    if (!row) return c.json({ error: 'Lesson not found' }, 404);
    const db = c.get('db');
    const all = await db.select().from(asks).where(talk(db, row.userId, row.id)).orderBy(asc(asks.createdAt), asc(asks.id)).limit(200);
    return c.json({ asks: all.map(toDTO) });
  });

  app.post('/api/lessons/:id/ask', async (c) => {
    const row = await load(c);
    if (!row) return c.json({ error: 'Lesson not found' }, 404);
    const given = Question.safeParse(await c.req.json().catch(() => null));
    if (!given.success) return c.json({ error: 'Write a question of up to 1,000 characters.' }, 400);
    const stored = readBody(row);
    if (!stored) return c.json({ error: 'This lesson cannot be read any more.' }, 410);
    return withAi(c, 'note_verify', async (apiKey, db, userId) => {
      const before = (await db.select().from(asks).where(talk(db, userId, row.id)).orderBy(desc(asks.createdAt), desc(asks.id)).limit(8)).reverse();
      const said = await answerAsk(apiKey, { title: row.title, taught: asNote(stored), before, question: given.data.question });
      const ask = { id: randomId('ask'), userId, lessonId: row.id, question: given.data.question, answer: said.answer, cardFront: said.front, cardBack: said.back, kept: false, createdAt: Date.now() };
      await db.insert(asks).values(ask);
      return { ask: toDTO(ask) };
    });
  });

  app.post('/api/asks/:id/keep', async (c) => {
    const auth = requireUser(c);
    if (!auth) return c.json({ error: 'Unauthorized' }, 401);
    const db = c.get('db');
    const mine = and(eq(asks.userId, auth.user.id), eq(asks.id, c.req.param('id')));
    const [ask] = await db.select().from(asks).where(mine).limit(1);
    if (!ask?.cardFront) return c.json({ error: 'There is no card to keep here' }, 404);
    if (ask.kept) return c.json({ ok: true });
    const noteId = await savedIn(db, auth.user.id, ask.lessonId);
    const note = noteId ? await repo.getNote(db, auth.user.id, noteId) : null;
    if (!note) return c.json({ error: 'This lesson has no topic to keep a card in.' }, 409);
    // Claimed first, so two quick taps make one card.
    const claimed = await db.update(asks).set({ kept: true }).where(and(mine, eq(asks.kept, false))).returning({ id: asks.id });
    if (claimed.length > 0) await repo.createCard(db, auth.user.id, { folderId: note.folderId, noteId: note.id, cardType: 'recall', frontMd: ask.cardFront, backMd: ask.cardBack, status: 'active' });
    return c.json({ ok: true }, 201);
  });
}
