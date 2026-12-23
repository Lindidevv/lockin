import { and, desc, eq, inArray, notExists, notInArray, sql, type AnyColumn } from 'drizzle-orm';
import type { Context, Hono } from 'hono';
import { z } from 'zod';
import { repo } from '../db/repo';
import { cards, folders, lessons, notes, videoFrames } from '../db/schema';
import { anatomyAsNote, AnatomySchema } from '../shared/anatomy';
import { GameSpecSchema, type GameSpec } from '../shared/game';
import {
  LessonSchema,
  SavedSchema,
  withoutFrontmatter,
  type LearnedExport,
  type LearnKind,
  type PieceKind,
  type LessonBody,
  type LessonSource,
  type Place,
  type Saved,
} from '../shared/learn';
import { pathAsNote, PathSchema, type Method } from '../shared/path';
import type { SafeUser } from '../shared/types';
import { randomId } from './crypto';
import { gradeRecallAnswer, sanitizeMarkdown } from './gemini';
import { CATCH_ALL, categoryOf, distinctNames, nameKey } from '../shared/naming';
import { CheckedSchema, ProofedSchema } from '../shared/second-look';
import { commitQuota, refundQuota, reserveQuota, type QuotaAction } from './quota';
import { registerAskRoutes } from './ask-routes';
import { registerLibraryRoutes } from './library-routes';
import { fits, proof } from './fact-check';
import { registerPathRoutes } from './path-routes';
import { findPassages } from './search';
import { registerBringRoutes } from './bring-routes';
import { registerOrganiseRoutes } from './organise-routes';
import { registerReminderRoutes } from './reminder-routes';
import { registerSecondLookRoutes } from './second-look-routes';
import { registerTodayRoutes } from './today-routes';
import { writeAnatomy, writeCards, writeGame, writeLesson, type Known } from './tutor';
import type { AppDatabase, AppVariables, Env } from './types';

type App = Hono<{ Bindings: Env; Variables: AppVariables }>;
export type LearnApp = App;
export type Ctx = Context<{ Bindings: Env; Variables: AppVariables }>;

interface Deps {
  /** The owner of an import token, for the sync tool that runs without a browser. */
  tokenOwner: (c: Ctx) => Promise<{ id: string } | null>;
  requireUser: (c: Ctx) => { user: SafeUser; rawUser: NonNullable<AppVariables['rawUser']> } | null;
  resolveGeminiKey: (
    env: Env,
    rawUser: NonNullable<AppVariables['rawUser']>,
  ) => Promise<{ apiKey: string | undefined; usingByok: boolean; byokError?: string }>;
}

const Ask = z.object({ question: z.string().trim().min(3).max(500), noteId: z.string().max(100).optional(), fromId: z.string().max(100).optional() });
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
const saved = SavedSchema.optional().catch(undefined);
/** The explanation that scored highest so far, as it was put in the note. */
const Best = z.object({ score: z.number(), words: z.string() });
const checked = CheckedSchema.optional().catch(undefined);
const proofed = ProofedSchema.optional().catch(undefined);
/** The note it was asked from, which its own note is not. */
const aboutNoteId = z.string().optional().catch(undefined);
const StoredLesson = LessonSchema.extend({ sources: Sources, saved, aboutNoteId, checked, proofed, best: Best.optional().catch(undefined) });
const StoredGame = z.object({ spec: GameSpecSchema, sources: Sources, saved, aboutNoteId, checked, proofed });
const StoredAnatomy = z.object({ spec: AnatomySchema, sources: Sources, saved, aboutNoteId, checked, proofed });
const StoredPath = PathSchema.extend({ sources: Sources, saved, checked, proofed });

/** Reads back something saved. Null when the saved data is damaged or from an older shape. */
export function readBody(row: { kind: string; bodyJson: string }) {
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
  if (row.kind === 'anatomy') {
    const anatomy = StoredAnatomy.safeParse(raw);
    return anatomy.success ? { anatomy: anatomy.data } : null;
  }
  if (row.kind === 'path') {
    const path = StoredPath.safeParse(raw);
    return path.success ? { path: path.data } : null;
  }
  const lesson = StoredLesson.safeParse(raw);
  return lesson.success ? { lesson: lesson.data } : null;
}
type Stored = NonNullable<ReturnType<typeof readBody>>;
const inside = (b: Stored) => (b.game ?? b.anatomy ?? b.path ?? b.lesson)!;
export const asNote = (b: Stored) =>
  b.game ? gameAsNote(b.game.spec) : b.anatomy ? anatomyAsNote(b.anatomy.spec) : b.path ? pathAsNote(b.path) : lessonAsNote(b.lesson!);
/** The note a lesson was filed as. */
export async function savedIn(db: AppDatabase, userId: string, lessonId: string): Promise<string | undefined> {
  const [row] = await db.select().from(lessons).where(and(eq(lessons.userId, userId), eq(lessons.id, lessonId))).limit(1);
  const body = row && readBody(row);
  return body ? inside(body).saved?.noteId : undefined;
}
/** Which way of learning each piece of a path is. */
const WAY: Record<PieceKind, Method> = { lesson: 'text', anatomy: 'pieces', game: 'game' };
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
  return `${spec.premise}\n\n## What causes what\n\n${links.join('\n')}${spec.idea ? `\n\n## The one idea\n\n${spec.idea}` : ''}`;
}

const OWN_WORDS = '\n\n## In my own words\n\n';
/** Puts an explanation in the note, in place of the one before it. Null when the student has rewritten that part by hand. */
function withOwnWords(note: string, words: string, before?: string): string | null {
  if (!note.includes(OWN_WORDS)) return `${note}${OWN_WORDS}${words}`;
  const old = `${OWN_WORDS}${before}`;
  return before && note.includes(old) ? note.replace(old, () => `${OWN_WORDS}${words}`) : null;
}

const KIND_WORD: Record<LearnKind, string> = { lesson: 'lesson', game: 'game', anatomy: 'breakdown', path: 'guided lesson' };
/** Ids say what they are, so a note still knows after the lesson behind it is deleted. */
const ID_PREFIX: Record<LearnKind, string> = { lesson: 'lsn', game: 'gam', anatomy: 'ana', path: 'pth' };
const kindOfId = (id: string) => (Object.keys(ID_PREFIX) as LearnKind[]).find((k) => id.startsWith(`${ID_PREFIX[k]}_`));

/** Notes are joined by title, so two of them must not share one. */
function freeTitle(title: string, kind: LearnKind, taken: string[]): string {
  const used = new Set(taken.map((t) => t.toLowerCase()));
  let free = title;
  for (let n = 1; used.has(free.toLowerCase()); n++) free = `${title} (${KIND_WORD[kind]}${n > 1 ? ` ${n}` : ''})`;
  return free;
}

export function registerLearnRoutes(app: App, { requireUser, resolveGeminiKey, tokenOwner }: Deps) {
  /** Runs one piece of AI work against the daily allowance, and gives the allowance back if it fails. */
  async function withAi<T>(c: Ctx, action: QuotaAction, work: (apiKey: string, db: AppDatabase, userId: string) => Promise<T>) {
    const auth = requireUser(c);
    if (!auth) return c.json({ error: 'Unauthorized' }, 401);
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
      if (known) console.warn('AI call failed:', err.message.slice(0, 300));
      else console.warn('AI answer was unusable:', err instanceof z.ZodError ? err.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ').slice(0, 400) : String(err).slice(0, 200));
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
    return { ...grade, feedback: "Today's AI checks are used up, so only the words were compared. Compare it with the answer yourself." };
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

  /** The topics, and what was learned or written here before, that something new can be filed under and joined to. */
  async function known(db: AppDatabase, userId: string): Promise<Known> {
    const [topics, earlier] = await Promise.all([
      db.select().from(folders).where(eq(folders.userId, userId)).orderBy(desc(folders.updatedAt)).limit(40),
      db.select({ title: notes.title }).from(notes).where(and(eq(notes.userId, userId), notInArray(notes.origin, ['vault', '']))).orderBy(desc(notes.createdAt), desc(notes.id)).limit(60),
    ]);
    const named = topics.filter((t) => nameKey(t.name) !== nameKey(CATCH_ALL));
    return { topics: named.map((t) => t.name), categories: distinctNames(named.filter((t) => t.category || t.domain !== 'other').map(categoryOf)), learned: [...new Set(earlier.map((l) => l.title))] };
  }

  /** The notes a piece is built from. Inside a guided lesson: what the student brought, and what its video said. */
  async function aboutNotes(db: AppDatabase, userId: string, noteId?: string, fromId?: string): Promise<string[]> {
    const parent = fromId ? (await db.select().from(lessons).where(and(eq(lessons.userId, userId), eq(lessons.id, fromId))).limit(1))[0] : undefined;
    const path = parent && readBody(parent)?.path;
    return [...new Set([path?.noteId, noteId, path?.watched && path.saved?.noteId].filter((id): id is string => Boolean(id)))];
  }

  /** Saves something new and files it straight away as a note, in a group, joined to its neighbours. */
  async function save(
    db: AppDatabase,
    userId: string,
    made: { kind: LearnKind; title: string; question: string; body: object; sources: LessonSource[]; place: Place; learned: string[]; fromId?: string; aboutNoteId?: string },
  ) {
    const { kind, question, body, sources, place } = made;
    const id = randomId(ID_PREFIX[kind]);
    const title = freeTitle(made.title, kind, await repo.noteTitles(db, userId));
    const parent = made.fromId
      ? (await db.select().from(lessons).where(and(eq(lessons.userId, userId), eq(lessons.id, made.fromId))).limit(1))[0]
      : undefined;
    const related = [...new Set([...(parent ? [parent.title] : []), ...place.related.map((n) => made.learned[n - 1])])].filter((t) => t && t !== title);

    const home = parent?.kind === 'path' ? readBody(parent)?.path?.saved?.folderId : undefined;
    const mine = await db.select().from(folders).where(eq(folders.userId, userId));
    const folder =
      mine.find((f) => f.id === home) ??
      (!place.topic ? mine.find((f) => f.id === sources[0]?.folderId) : undefined) ??
      (await repo.topicFor(db, userId, place));
    const note = await repo.upsertNote(db, userId, {
      folderId: folder.id,
      authorType: 'ai_summary',
      origin: 'lesson',
      title,
      contentMd: asNote(readBody({ kind, bodyJson: JSON.stringify(body) })!),
      contentHash: id,
      links: [...sources.map((s) => s.title), ...related],
    });
    const filed: Saved | undefined = note ? { noteId: note.id, folderId: folder.id, folderName: folder.name, related } : undefined;
    const row = { id, userId, kind, title, question, bodyJson: JSON.stringify({ ...body, saved: filed, aboutNoteId: made.fromId ? undefined : made.aboutNoteId }), createdAt: Date.now() };
    await db.insert(lessons).values(row);
    if (parent?.kind === 'path' && kind !== 'path') {
      // Written in place, because two pieces of one path can be finished at the same moment.
      await db
        .update(lessons)
        .set({ bodyJson: sql`json_set(${lessons.bodyJson}, ${`$.made.${WAY[kind]}`}, ${id})` })
        .where(and(eq(lessons.userId, userId), eq(lessons.id, parent.id)));
    }
    return { id, question, createdAt: row.createdAt, saved: filed };
  }

  const paths = registerPathRoutes(app, { requireUser, withAi, load, known, save, tokenOwner });
  registerSecondLookRoutes(app, { tokenOwner });
  const { waiting } = registerTodayRoutes(app, { requireUser, withAi, check });
  registerAskRoutes(app, { requireUser, withAi, load });
  registerLibraryRoutes(app, { requireUser });
  registerOrganiseRoutes(app, { requireUser, withAi });
  registerReminderRoutes(app, { requireUser, waiting });
  registerBringRoutes(app, { requireUser, withAi, load, known, save, tokenOwner });

  app.post('/api/lessons', async (c) => {
    if (!requireUser(c)) return c.json({ error: 'Unauthorized' }, 401);
    const ask = Ask.safeParse(await c.req.json().catch(() => null));
    if (!ask.success) return c.json({ error: 'Ask a question of 3 to 500 characters.' }, 400);
    const { question, noteId, fromId } = ask.data;
    return withAi(c, 'quiz_gen', async (apiKey, db, userId) => {
      const [passages, k] = await Promise.all([aboutNotes(db, userId, noteId, fromId).then((about) => findPassages(db, userId, question, { about })), known(db, userId)]);
      const { body: written, place } = await writeLesson(apiKey, question, passages, k);
      const { body: lesson, proofed } = await proof(apiKey, question, LessonSchema.parse(written), fits.lesson);
      const body = { ...lesson, sources: written.sources, proofed };
      const about = await save(db, userId, { kind: 'lesson', title: body.title, question, body, sources: body.sources, place, learned: k.learned, fromId, aboutNoteId: noteId });
      return { lesson: { ...body, ...about } };
    });
  });

  /** Games and breakdowns differ only in who writes them. */
  for (const [path, kind, write] of [
    [
      '/api/games',
      'game',
      async (...a: Parameters<typeof writeGame>) => {
        const { spec, place } = await writeGame(...a);
        return { ...(await proof(a[0], a[1], spec, fits.game)), place };
      },
    ],
    [
      '/api/anatomies',
      'anatomy',
      async (...a: Parameters<typeof writeAnatomy>) => {
        const { spec, place } = await writeAnatomy(...a);
        return { ...(await proof(a[0], a[1], spec, fits.anatomy)), place };
      },
    ],
  ] as const) {
    app.post(path, async (c) => {
      if (!requireUser(c)) return c.json({ error: 'Unauthorized' }, 401);
      const ask = Ask.safeParse(await c.req.json().catch(() => null));
      if (!ask.success) return c.json({ error: 'Name a topic of 3 to 500 characters.' }, 400);
      const { question, noteId, fromId } = ask.data;
      return withAi(c, 'quiz_gen', async (apiKey, db, userId) => {
        const [passages, k] = await Promise.all([aboutNotes(db, userId, noteId, fromId).then((about) => findPassages(db, userId, question, { about, limit: 6 })), known(db, userId)]);
        const { body: spec, proofed, place } = await write(apiKey, question, passages, k);
        const sources: LessonSource[] = passages.filter((_, i) => place.used?.includes(i + 1) ?? true).map(({ text: _text, ...s }) => s);
        const about = await save(db, userId, { kind, title: spec.title, question, body: { spec, sources, proofed }, sources, place, learned: k.learned, fromId, aboutNoteId: noteId });
        return { [kind]: { spec, sources, proofed, ...about } };
      });
    });
  }

  /** Everything made here, for the tool that copies it into the vault. */
  app.get('/api/export/learned', async (c) => {
    const owner = (await tokenOwner(c)) ?? requireUser(c)?.user;
    if (!owner) return c.json({ error: 'Unauthorized' }, 401);
    const PAGE = 90; // D1 takes at most 100 values in one query.
    const offset = Math.max(0, Number(c.req.query('offset')) || 0);
    const db = c.get('db');
    const rows = await repo.listMadeHere(db, owner.id, PAGE, offset);
    const ids = rows.filter((n) => n.origin === 'lesson').map((n) => n.contentHash ?? '');
    const kinds = new Map(
      ids.length > 0
        ? (await db.select({ id: lessons.id, kind: lessons.kind }).from(lessons).where(and(eq(lessons.userId, owner.id), inArray(lessons.id, ids)))).map((l) => [l.id, l.kind])
        : [],
    );
    const items: LearnedExport[] = rows.map((n) => ({
      id: n.id,
      kind: (kinds.get(n.contentHash ?? '') as LearnKind | undefined) ?? kindOfId(n.contentHash ?? '') ?? (n.origin === 'lesson' ? 'lesson' : 'note'),
      title: n.title,
      topic: n.topic,
      domain: n.domain,
      contentMd: n.contentMd,
      links: n.links,
      createdAt: n.createdAt,
      updatedAt: n.updatedAt,
    }));
    return c.json({ items, next: rows.length === PAGE ? offset + PAGE : null });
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
    const made = await c
      .get('db')
      .select({ made: sql<string | null>`json_extract(${lessons.bodyJson}, '$.made')` })
      .from(lessons)
      .where(and(eq(lessons.userId, auth.user.id), eq(lessons.kind, 'path')));
    // Pieces of a path are opened from the path. They stand alone again if it is deleted.
    const pieces = made.map((m) => m.made ?? '').join();
    return c.json({ lessons: rows.filter((l) => l.kind === 'path' || !pieces.includes(`"${l.id}"`)) });
  });

  app.get('/api/lessons/:id', async (c) => {
    const row = await load(c);
    if (!row) return c.json({ error: 'Lesson not found' }, 404);
    const about = { id: row.id, question: row.question, createdAt: row.createdAt };
    const body = readBody(row);
    if (!body) return c.json({ error: DAMAGED }, 410);
    if (body.game) return c.json({ game: { ...body.game, ...about } });
    if (body.anatomy) return c.json({ anatomy: { ...body.anatomy, ...about } });
    if (body.path) return c.json({ path: await paths.toDTO(c.get('db'), row.userId, { ...body.path, ...about }) });
    return c.json({ lesson: { ...body.lesson, ...about } });
  });

  app.delete('/api/lessons/:id', async (c) => {
    const row = await load(c);
    if (!row) return c.json({ error: 'Lesson not found' }, 404);
    const db = c.get('db');
    const videoId = readBody(row)?.path?.watched?.videoId;
    await db.delete(lessons).where(and(eq(lessons.userId, row.userId), eq(lessons.id, row.id)));
    if (videoId) {
      // Its pictures go too, unless another lesson or a question still shows them.
      const uses = (column: AnyColumn) => sql`instr(${column}, ${videoId}) > 0`;
      await db
        .delete(videoFrames)
        .where(
          and(
            eq(videoFrames.userId, row.userId),
            eq(videoFrames.videoId, videoId),
            notExists(db.select({ x: sql`1` }).from(lessons).where(and(eq(lessons.userId, row.userId), uses(lessons.bodyJson)))),
            notExists(db.select({ x: sql`1` }).from(cards).where(and(eq(cards.userId, row.userId), uses(cards.variantsJson)))),
          ),
        );
    }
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
    const { sources, saved: filed } = inside(body);
    const folder = await repo.getFolder(db, row.userId, keep.data.folderId);
    if (!folder) return c.json({ error: 'Topic not found' }, 404);
    let note = filed ? await repo.getNote(db, row.userId, filed.noteId) : null;
    if (note && note.folderId !== folder.id) {
      await repo.moveNotes(db, row.userId, [note.id], folder.id);
      note = { ...note, folderId: folder.id };
    }
    // Made before notes were saved by themselves, or the note was deleted since.
    note ??= await repo.upsertNote(db, row.userId, {
      folderId: folder.id,
      authorType: 'ai_summary',
      origin: 'lesson',
      title: row.title,
      contentMd: asNote(body),
      contentHash: filed ? row.id : `${row.id}-${folder.id}`,
      links: [...sources.map((s) => s.title), ...(filed?.related ?? [])],
    });
    if (note && (filed?.noteId !== note.id || filed.folderId !== folder.id)) {
      const moved: Saved = { noteId: note.id, folderId: folder.id, folderName: folder.name, related: filed?.related ?? [] };
      await db
        .update(lessons)
        .set({ bodyJson: JSON.stringify({ ...inside(body), saved: moved }) })
        .where(and(eq(lessons.userId, row.userId), eq(lessons.id, row.id)));
    }
    const fronts = new Set(
      (await repo.listCards(db, row.userId, { folderId: keep.data.folderId, limit: 1000 })).map((card) => card.frontMd),
    );
    const fresh = keep.data.cards.filter((card) => !fronts.has(sanitizeMarkdown(card.frontMd)));
    for (const card of fresh) {
      await repo.createCard(db, row.userId, {
        folderId: keep.data.folderId,
        noteId: note?.id,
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
    const db = c.get('db');
    const better = !grade.unchecked && grade.score >= 60 && grade.score >= (body.best?.score ?? 0);
    const note = body.saved && better ? await repo.getNote(db, row.userId, body.saved.noteId) : null;
    const words = sanitizeMarkdown(given.data.answer);
    const contentMd = note && withOwnWords(note.contentMd, words, body.best?.words);
    if (note && contentMd) {
      await db
        .update(lessons)
        .set({ bodyJson: sql`json_set(${lessons.bodyJson}, '$.best', json(${JSON.stringify({ score: grade.score, words })}))` })
        .where(and(eq(lessons.userId, row.userId), eq(lessons.id, row.id)));
      await repo.upsertNote(db, row.userId, { id: note.id, folderId: note.folderId, authorType: note.authorType, title: note.title, contentMd });
    }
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
