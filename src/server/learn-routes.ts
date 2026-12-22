import { and, desc, eq } from 'drizzle-orm';
import type { Context, Hono } from 'hono';
import { z } from 'zod';
import { repo } from '../db/repo';
import { lessons } from '../db/schema';
import { GameSpecSchema, type GameSpec } from '../shared/game';
import { LessonSchema, withoutFrontmatter, type LessonBody, type LessonSource } from '../shared/learn';
import type { SafeUser } from '../shared/types';
import { randomId } from './crypto';
import { gradeRecallAnswer, sanitizeMarkdown } from './gemini';
import { commitQuota, refundQuota, reserveQuota, type QuotaAction } from './quota';
import { findPassages } from './search';
import { writeCards, writeGame, writeLesson } from './tutor';
import type { AppDatabase, AppVariables, Env } from './types';

type App = Hono<{ Bindings: Env; Variables: AppVariables }>;
type Ctx = Context<{ Bindings: Env; Variables: AppVariables }>;

interface Deps {
  requireUser: (c: Ctx) => { user: SafeUser; rawUser: NonNullable<AppVariables['rawUser']> } | null;
  resolveGeminiKey: (
    env: Env,
    rawUser: NonNullable<AppVariables['rawUser']>,
  ) => Promise<{ apiKey: string | undefined; usingByok: boolean; byokError?: string }>;
}

const Ask = z.object({ question: z.string().trim().min(3).max(500), noteId: z.string().max(100).optional() });
const Answer = z.object({ answer: z.string().trim().min(1).max(8000) });
const tooLong = (e: z.ZodError) => e.issues.some((i) => i.code === 'too_big');
const TOO_LONG = 'Keep your explanation under 8,000 characters.';
const Keep = z.object({
  folderId: z.string().min(1),
  cards: z.array(z.object({ frontMd: z.string().min(3).max(2000), backMd: z.string().min(3).max(4000) })).max(12).default([]),
});

const Sources = z
  .array(z.object({ id: z.string(), title: z.string(), folderId: z.string(), folderName: z.string() }))
  .default([]);
const StoredLesson = LessonSchema.extend({ sources: Sources });
const StoredGame = z.object({ spec: GameSpecSchema, sources: Sources });

/** Reads back a saved lesson or game. Null when the saved data is damaged or from an older shape. */
function readBody(row: { kind: string; bodyJson: string }) {
  let raw: unknown;
  try {
    raw = JSON.parse(row.bodyJson);
  } catch {
    return null;
  }
  if (row.kind === 'game') {
    const game = StoredGame.safeParse(raw);
    return game.success ? { game: game.data } : null;
  }
  const lesson = StoredLesson.safeParse(raw);
  return lesson.success ? { lesson: lesson.data } : null;
}
const DAMAGED = 'This one cannot be opened any more. Delete it and make a new one.';

function lessonAsNote(body: LessonBody): string {
  return [
    ...body.parts.map((p) => `## ${p.heading}\n\n${p.body}`),
    body.analogy && `## Think of it as\n\n${body.analogy}`,
    `## A full explanation contains\n\n${body.keyPoints.map((k) => `- ${k}`).join('\n')}`,
  ]
    .filter(Boolean)
    .join('\n\n');
}

function gameAsNote(spec: GameSpec): string {
  const label = (id: string) => spec.nodes.find((n) => n.id === id)?.label ?? id;
  const links = spec.edges.map((e) => `- **${label(e.from)}** ${e.sign > 0 ? 'raises' : 'lowers'} **${label(e.to)}**. ${e.why}`);
  return `${spec.premise}\n\n## What causes what\n\n${links.join('\n')}`;
}

export function registerLearnRoutes(app: App, { requireUser, resolveGeminiKey }: Deps) {
  /** Runs one piece of AI work against the daily allowance, and gives the allowance back if it fails. */
  async function withAi<T>(c: Ctx, action: QuotaAction, work: (apiKey: string, db: AppDatabase, userId: string) => Promise<T>) {
    const auth = requireUser(c)!;
    const db = c.get('db');
    const { apiKey, usingByok, byokError } = await resolveGeminiKey(c.env, auth.rawUser);
    if (!apiKey) return c.json({ error: byokError ?? 'This needs a Gemini key. Add yours in Settings.' }, 400);
    const jobId = randomId('ai');
    const quota = await reserveQuota(db, { userId: auth.user.id, plan: auth.user.plan, action, jobId, usingByok });
    if (!quota.allowed) return c.json({ error: quota.reason }, 429);
    try {
      const result = await work(apiKey, db, auth.user.id);
      await commitQuota(db, auth.user.id, jobId);
      return c.json(result as object, 201);
    } catch (err) {
      await refundQuota(db, auth.user.id, jobId);
      const known = err instanceof Error && !(err instanceof z.ZodError) && !(err instanceof SyntaxError);
      return c.json({ error: known ? err.message : 'The AI sent back something unusable. Try again.' }, 502);
    }
  }

  /** Checks an explanation with AI while today's allowance lasts, and without AI after that. */
  async function check(c: Ctx, params: Omit<Parameters<typeof gradeRecallAnswer>[0], 'apiKey'>) {
    const { user, rawUser } = requireUser(c)!;
    const db = c.get('db');
    const { apiKey, usingByok } = await resolveGeminiKey(c.env, rawUser);
    if (!apiKey) return gradeRecallAnswer({ ...params, apiKey: undefined });
    const jobId = randomId('ai');
    const quota = await reserveQuota(db, { userId: user.id, plan: user.plan, action: 'note_verify', jobId, usingByok });
    const grade = await gradeRecallAnswer({ ...params, apiKey: quota.allowed ? apiKey : undefined });
    if (quota.allowed) {
      await commitQuota(db, user.id, jobId);
      return grade;
    }
    return { ...grade, feedback: `${grade.feedback} Today's AI checks are used up, so this only compared words.` };
  }

  async function load(c: Ctx) {
    const auth = requireUser(c);
    if (!auth) return null;
    const rows = await c
      .get('db')
      .select()
      .from(lessons)
      .where(and(eq(lessons.userId, auth.user.id), eq(lessons.id, c.req.param('id') ?? '')))
      .limit(1);
    return rows[0] ?? null;
  }

  async function save(db: AppDatabase, userId: string, kind: 'lesson' | 'game', title: string, question: string, body: object) {
    const row = { id: randomId('lsn'), userId, kind, title, question, bodyJson: JSON.stringify(body), createdAt: Date.now() };
    await db.insert(lessons).values(row);
    return { id: row.id, question, createdAt: row.createdAt };
  }

  app.post('/api/lessons', async (c) => {
    if (!requireUser(c)) return c.json({ error: 'Unauthorized' }, 401);
    const ask = Ask.safeParse(await c.req.json().catch(() => null));
    if (!ask.success) return c.json({ error: 'Ask a question of 3 to 500 characters.' }, 400);
    const { question, noteId } = ask.data;
    return withAi(c, 'quiz_gen', async (apiKey, db, userId) => {
      const body = await writeLesson(apiKey, question, await findPassages(db, userId, question, { noteId }));
      return { lesson: { ...body, ...(await save(db, userId, 'lesson', body.title, question, body)) } };
    });
  });

  app.post('/api/games', async (c) => {
    if (!requireUser(c)) return c.json({ error: 'Unauthorized' }, 401);
    const ask = Ask.safeParse(await c.req.json().catch(() => null));
    if (!ask.success) return c.json({ error: 'Name a topic of 3 to 500 characters.' }, 400);
    const { question, noteId } = ask.data;
    return withAi(c, 'quiz_gen', async (apiKey, db, userId) => {
      const passages = await findPassages(db, userId, question, { noteId, limit: 6 });
      const spec = await writeGame(apiKey, question, passages);
      const sources: LessonSource[] = passages.map(({ text: _text, ...s }) => s);
      return { game: { spec, sources, ...(await save(db, userId, 'game', spec.title, question, { spec, sources })) } };
    });
  });

  app.get('/api/lessons', async (c) => {
    const auth = requireUser(c);
    if (!auth) return c.json({ error: 'Unauthorized' }, 401);
    const rows = await c
      .get('db')
      .select({ id: lessons.id, kind: lessons.kind, title: lessons.title, createdAt: lessons.createdAt })
      .from(lessons)
      .where(eq(lessons.userId, auth.user.id))
      .orderBy(desc(lessons.createdAt))
      .limit(200);
    return c.json({ lessons: rows });
  });

  app.get('/api/lessons/:id', async (c) => {
    const row = await load(c);
    if (!row) return c.json({ error: 'Lesson not found' }, 404);
    const about = { id: row.id, question: row.question, createdAt: row.createdAt };
    const body = readBody(row);
    if (!body) return c.json({ error: DAMAGED }, 410);
    return c.json(body.game ? { game: { ...body.game, ...about } } : { lesson: { ...body.lesson, ...about } });
  });

  app.delete('/api/lessons/:id', async (c) => {
    const row = await load(c);
    if (!row) return c.json({ error: 'Lesson not found' }, 404);
    await c.get('db').delete(lessons).where(and(eq(lessons.userId, row.userId), eq(lessons.id, row.id)));
    return c.json({ ok: true });
  });

  app.post('/api/lessons/:id/keep', async (c) => {
    const row = await load(c);
    if (!row) return c.json({ error: 'Lesson not found' }, 404);
    const keep = Keep.safeParse(await c.req.json().catch(() => null));
    if (!keep.success) return c.json({ error: 'Choose a topic to keep this in.' }, 400);
    const db = c.get('db');
    const body = readBody(row);
    if (!body) return c.json({ error: DAMAGED }, 410);
    const note = await repo.upsertNote(db, row.userId, {
      folderId: keep.data.folderId,
      authorType: 'ai_summary',
      origin: 'lesson',
      title: row.title,
      contentMd: body.game ? gameAsNote(body.game.spec) : lessonAsNote(body.lesson),
      contentHash: `${row.id}-${keep.data.folderId}`,
      links: (body.game ?? body.lesson).sources.map((s) => s.title),
    });
    if (!note) return c.json({ error: 'Topic not found' }, 404);
    const fronts = new Set(
      (await repo.listCards(db, row.userId, { folderId: keep.data.folderId, limit: 1000 })).map((card) => card.frontMd),
    );
    const fresh = keep.data.cards.filter((card) => !fronts.has(sanitizeMarkdown(card.frontMd)));
    for (const card of fresh) {
      await repo.createCard(db, row.userId, {
        folderId: keep.data.folderId,
        cardType: 'recall',
        frontMd: sanitizeMarkdown(card.frontMd),
        backMd: sanitizeMarkdown(card.backMd),
        status: 'active',
      });
    }
    return c.json({ note, cards: fresh.length }, 201);
  });

  app.post('/api/lessons/:id/explain', async (c) => {
    const row = await load(c);
    if (!row) return c.json({ error: 'Lesson not found' }, 404);
    const given = Answer.safeParse(await c.req.json().catch(() => null));
    if (!given.success) return c.json({ error: tooLong(given.error) ? TOO_LONG : 'Write your explanation first.' }, 400);
    const stored = readBody(row);
    if (!stored) return c.json({ error: DAMAGED }, 410);
    if (!stored.lesson) return c.json({ error: 'Only lessons can be explained back.' }, 400);
    const body = stored.lesson;
    const grade = await check(c, {
      prompt: body.explainPrompt,
      modelAnswer: body.parts.map((p) => p.body).join('\n\n').slice(0, 6000),
      expectedKeyPoints: body.keyPoints,
      userAnswer: given.data.answer,
    });
    return c.json({ grade });
  });

  app.post('/api/folders/:id/explain', async (c) => {
    const auth = requireUser(c);
    if (!auth) return c.json({ error: 'Unauthorized' }, 401);
    const given = Answer.safeParse(await c.req.json().catch(() => null));
    if (!given.success) return c.json({ error: tooLong(given.error) ? TOO_LONG : 'Write your explanation first.' }, 400);
    const db = c.get('db');
    const folder = await repo.getFolder(db, auth.user.id, c.req.param('id'));
    if (!folder) return c.json({ error: 'Topic not found' }, 404);
    const all = await repo.listCards(db, auth.user.id, { folderId: folder.id, status: ['active', 'leech'], limit: 200 });
    if (all.length === 0) return c.json({ error: 'This topic has no cards to check your explanation against. Add some first.' }, 400);
    // The weakest memories are the ones worth finding out about.
    const cards = all.sort((a, b) => a.retrievability - b.retrievability).slice(0, 10);
    const points = cards.map((card) => card.backMd.replace(/\s+/g, ' ').slice(0, 240));
    const grade = await check(c, {
      prompt: `Explain "${folder.name}" from memory, in plain words. In missedPoints, copy the expected key points that are missing or wrong, word for word.`,
      modelAnswer: points.join('\n'),
      expectedKeyPoints: points,
      userAnswer: given.data.answer,
    });
    const missed = cards
      .filter((_, i) => grade.missedPoints.some((m) => m.slice(0, 60) === points[i].slice(0, 60)))
      .map(({ id, frontMd, backMd }) => ({ id, frontMd, backMd }));
    return c.json({ grade, missed, checked: cards.length });
  });

  app.post('/api/notes/:id/cards', async (c) => {
    const auth = requireUser(c);
    if (!auth) return c.json({ error: 'Unauthorized' }, 401);
    const note = await repo.getNote(c.get('db'), auth.user.id, c.req.param('id'));
    if (!note) return c.json({ error: 'Note not found' }, 404);
    return withAi(c, 'note_verify', async (apiKey, db, userId) => {
      const cards = await writeCards(apiKey, note.title, withoutFrontmatter(note.contentMd));
      for (const card of cards) {
        await repo.createCard(db, userId, { ...card, folderId: note.folderId, cardType: 'recall', status: 'pending_approval' });
      }
      return { proposed: cards.length };
    });
  });
}
