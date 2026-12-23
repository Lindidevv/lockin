import { and, desc, eq, gt, inArray, sql } from 'drizzle-orm';
import { z } from 'zod';
import { repo } from '../db/repo';
import { lessons, videoFrames } from '../db/schema';
import type { LearnKind, LessonSource, PathDTO, Place, Saved } from '../shared/learn';
import { BRING_LINKS } from '../shared/bring';
import { AdviceSchema, guessAdvice, inOrder, METHODS, pathAsNote, PathVideoSchema, type Advice, type PathBody } from '../shared/path';
import { isRested, readVariants, toItems, type Picked } from '../shared/today';
import type { SafeUser } from '../shared/types';
import { extractYouTubeVideoId } from './gemini';
import { asNote, readBody, type Ctx, type LearnApp } from './learn-routes';
import type { QuotaAction } from './quota';
import { findPassages } from './search';
import { adviseMethods, chooseVideos, writeRecall, type Known } from './tutor';
import { fits, proof } from './fact-check';
import type { AppDatabase, AppVariables } from './types';
import { asMoments, cachedVideo, searchYouTube, sensible, videoTitle, watchAndRemember } from './videos';

export interface PathDeps {
  requireUser: (c: Ctx) => { user: SafeUser; rawUser: NonNullable<AppVariables['rawUser']> } | null;
  tokenOwner: (c: Ctx) => Promise<{ id: string } | null>;
  withAi: <T>(c: Ctx, action: QuotaAction, work: (apiKey: string, db: AppDatabase, userId: string) => Promise<T>) => Promise<Response>;
  load: (c: Ctx) => Promise<typeof lessons.$inferSelect | null>;
  known: (db: AppDatabase, userId: string) => Promise<Known>;
  save: (
    db: AppDatabase,
    userId: string,
    made: { kind: LearnKind; title: string; question: string; body: object; sources: LessonSource[]; place: Place; learned: string[]; fromId?: string },
  ) => Promise<{ id: string; question: string; createdAt: number; saved?: Saved }>;
}

const VideoId = z.string().regex(/^[\w-]{11}$/);
const Ask = z.object({ question: z.string().trim().min(3).max(500), noteId: z.string().max(100).optional() });
const NewPath = Ask.extend({
  methods: z.array(z.enum(METHODS)).min(1).max(METHODS.length),
  advice: AdviceSchema,
  /** Other videos the student brought. */
  more: z.array(VideoId).max(BRING_LINKS).default([]),
  unread: z.array(z.string().max(500)).max(30).default([]),
});
const Frame = z.union([
  // A JPEG always starts with these bytes. 400 KB of them is far more than one frame needs.
  z.object({ jpeg: z.string().min(100).max(540_000).regex(/^\/9j\/[A-Za-z0-9+/]+=*$/) }),
  z.object({ failed: z.literal(true) }),
]);
/** A moment nobody could photograph for this long is left as a playable moment. */
const GIVE_UP_MS = 30 * 86_400_000;
/** The AI answered, but not with something that can be read. */
const isGarbled = (err: unknown) => err instanceof z.ZodError || err instanceof SyntaxError || (err instanceof Error && /empty response/.test(err.message));
const LINK = /https?:\/\/\S+/;

/** Which moments of these videos have a picture ready, as "videoId:second". */
export async function readyFrames(db: AppDatabase, userId: string, videoIds: string[]): Promise<Set<string>> {
  const ids = [...new Set(videoIds)].slice(0, 90);
  if (ids.length === 0) return new Set();
  const rows = await db
    .select({ videoId: videoFrames.videoId, second: videoFrames.second })
    .from(videoFrames)
    .where(and(eq(videoFrames.userId, userId), eq(videoFrames.status, 'ready'), inArray(videoFrames.videoId, ids)));
  return new Set(rows.map((f) => `${f.videoId}:${f.second}`));
}

/** Asks the PC helper for pictures of these moments. */
export async function wantFrames(db: AppDatabase, userId: string, moments: { videoId: string; second: number }[]): Promise<void> {
  if (moments.length === 0) return;
  const createdAt = Date.now();
  await db.insert(videoFrames).values(moments.slice(0, 12).map((m) => ({ ...m, userId, createdAt }))).onConflictDoNothing();
}

export function registerPathRoutes(app: LearnApp, { requireUser, tokenOwner, withAi, load, known, save }: PathDeps) {
  async function toDTO(db: AppDatabase, userId: string, path: Omit<PathDTO, 'frames'>): Promise<PathDTO> {
    const ready = path.watched ? await readyFrames(db, userId, [path.watched.videoId]) : new Set<string>();
    return { ...path, frames: path.watched?.moments.map((m) => m.second).filter((s) => ready.has(`${path.watched!.videoId}:${s}`)) ?? [] };
  }

  async function open(c: Ctx) {
    const row = await load(c);
    const path = row?.kind === 'path' ? readBody(row)?.path : undefined;
    return row && path ? { row, path } : null;
  }

  const rowOf = async (db: AppDatabase, userId: string, id: string) =>
    (await db.select().from(lessons).where(and(eq(lessons.userId, userId), eq(lessons.id, id))).limit(1)).at(0);

  async function pathOf(db: AppDatabase, userId: string, id: string) {
    const row = await rowOf(db, userId, id);
    return row && readBody(row)?.path;
  }

  /** Changes only the named fields, so a piece finishing at the same moment is not lost. Its note follows. */
  async function change(db: AppDatabase, userId: string, id: string, fields: Partial<Omit<PathBody, 'made'>>) {
    const was = await pathOf(db, userId, id);
    const sets = Object.entries(fields).map(([k, v]) => sql`, ${`$.${k}`}, json(${JSON.stringify(v)})`);
    await db
      .update(lessons)
      .set({ bodyJson: sql`json_set(${lessons.bodyJson}${sql.join(sets, sql``)})` })
      .where(and(eq(lessons.userId, userId), eq(lessons.id, id)));
    const row = await rowOf(db, userId, id);
    const path = row && readBody(row)?.path;
    if (!row || !path) throw new Error('This lesson was deleted.');
    const note = path.saved ? await repo.getNote(db, userId, path.saved.noteId) : null;
    // Only the part written here is replaced. A note the student rewrote is theirs.
    const written = was && pathAsNote(was).trim();
    if (note && written && note.contentMd.includes(written))
      await repo.upsertNote(db, userId, { id: note.id, folderId: note.folderId, authorType: note.authorType, title: note.title, contentMd: note.contentMd.replace(written, () => pathAsNote(path)) });
    return toDTO(db, userId, { ...path, id: row.id, question: row.question, createdAt: row.createdAt });
  }

  app.post('/api/learn/advise', async (c) => {
    if (!requireUser(c)) return c.json({ error: 'Unauthorized' }, 401);
    const ask = Ask.safeParse(await c.req.json().catch(() => null));
    if (!ask.success) return c.json({ error: 'Name something to learn, in 3 to 500 characters.' }, 400);
    const link = ask.data.question.match(LINK)?.[0];
    const videoId = (link && extractYouTubeVideoId(link)) || undefined;
    const own = videoId ? await videoTitle(videoId) : null;
    const question = [link && videoId ? ask.data.question.replace(link, '').trim() : ask.data.question, own?.title].filter(Boolean).join(': ') || 'This video';
    const mine = (advice: Advice): Advice =>
      videoId ? { ...advice, videoId, title: advice.by === 'rules' ? question.slice(0, 140) : advice.title, best: [...new Set<Advice['best'][number]>(['video', ...advice.best])] } : advice;
    const res = await withAi(c, 'note_verify', async (apiKey, db, userId) => {
      const [passages, k] = await Promise.all([findPassages(db, userId, question, { about: ask.data.noteId ? [ask.data.noteId] : [], limit: 6 }), known(db, userId)]);
      return { advice: mine(await adviseMethods(apiKey, question, passages, k)) };
    });
    // Choosing how to learn must never stop someone from learning.
    return res.ok ? res : c.json({ advice: mine(guessAdvice(question)) });
  });

  app.post('/api/paths', async (c) => {
    const auth = requireUser(c);
    if (!auth) return c.json({ error: 'Unauthorized' }, 401);
    const given = NewPath.safeParse(await c.req.json().catch(() => null));
    if (!given.success) return c.json({ error: 'Pick at least one way to learn it.' }, 400);
    const { advice, methods, noteId, more, unread } = given.data;
    const db = c.get('db');
    const { videoId } = advice;
    const typed = videoId ? given.data.question.replace(LINK, '').trim() : given.data.question;
    const question = typed.length >= 3 ? typed : advice.title;
    const brought = [...new Set([...(videoId ? [videoId] : []), ...more])];
    const titles = await Promise.all(brought.map(videoTitle));
    const chosen = inOrder(methods, advice.order, Boolean(videoId));
    const body: PathBody & { sources: LessonSource[] } = {
      title: advice.title,
      why: advice.methods.find((m) => m.method === chosen[0])?.why ?? '',
      methods: chosen,
      videoQuery: advice.videoQuery,
      noteId,
      videoId,
      searchBlocked: false,
      videos: brought.map((id, i) => ({ videoId: id, title: titles[i]?.title ?? (id === videoId ? advice.title : 'A video'), channel: titles[i]?.channel ?? '', length: '', why: brought.length > 1 ? 'You brought this one.' : 'The one you brought.' })),
      unread,
      made: {},
      sources: [],
    };
    const place: Place = { topic: advice.topic, category: advice.category, domain: advice.domain, related: advice.related.map((_, i) => i + 1) };
    const about = await save(db, auth.user.id, { kind: 'path', title: advice.title, question, body, sources: [], place, learned: advice.related });
    return c.json({ path: { ...body, ...about, frames: [] } satisfies PathDTO }, 201);
  });

  app.post('/api/paths/:id/videos', async (c) => {
    const found = await open(c);
    if (!found) return c.json({ error: 'Lesson not found' }, 404);
    const { row, path } = found;
    const db = c.get('db');
    // A video the student brought stays first, and still gets others beside it.
    const brought = path.videos.length === 1 && path.videos[0].videoId === path.videoId ? path.videos : [];
    const asItIs = async () => c.json({ path: await toDTO(db, row.userId, { ...path, id: row.id, question: row.question, createdAt: row.createdAt }) });
    if (path.videos.length > brought.length) return asItIs();
    const results = (await searchYouTube(path.videoQuery || path.title))?.filter((r) => r.videoId !== path.videoId);
    if (brought.length > 0 && !results?.length) return asItIs();
    if (!results) return c.json({ path: await change(db, row.userId, row.id, { searchBlocked: true }) });
    let videos = sensible(results);
    await withAi(c, 'note_verify', async (apiKey) => {
      const picked = await chooseVideos(apiKey, path.title, results);
      if (picked.length > 0) videos = picked;
      return {};
    });
    return c.json({ path: await change(db, row.userId, row.id, { videos: [...brought, ...videos], searchBlocked: false }) });
  });

  app.post('/api/paths/:id/watch', async (c) => {
    const found = await open(c);
    if (!found) return c.json({ error: 'Lesson not found' }, 404);
    const { row, path } = found;
    const given = z.object({ videoId: VideoId, title: z.string().max(200).optional() }).safeParse(await c.req.json().catch(() => null));
    if (!given.success) return c.json({ error: 'Paste a link to a public YouTube video.' }, 400);
    const { videoId } = given.data;

    const keep = async (db: AppDatabase, summary: string, raw: unknown, title: string) => {
      // Watching takes a while, and recommendations may have arrived in the meantime.
      const known = (await pathOf(db, row.userId, row.id))?.videos ?? path.videos;
      const moments = asMoments(raw, known.find((v) => v.videoId === videoId)?.length);
      const videos = known.some((v) => v.videoId === videoId)
        ? known
        : [{ videoId, title: (title || 'Your video').slice(0, 200), channel: '', length: '', why: 'The one you brought.' }, ...known];
      await wantFrames(db, row.userId, moments.map((m) => ({ videoId, second: m.second })));
      return { path: await change(db, row.userId, row.id, { videos, searchBlocked: false, videoProblem: '', watched: { videoId, summary, moments } }) };
    };
    const hit = await cachedVideo(c.get('db'), videoId);
    if (hit) {
      let moments: unknown = [];
      try {
        moments = JSON.parse(hit.keyMomentsJson);
      } catch {
        // A damaged cache row still has its summary.
      }
      return c.json(await keep(c.get('db'), hit.summaryMd, moments, hit.title), 201);
    }
    return withAi(c, 'video_watch', async (apiKey, db) => {
      const watch = () => watchAndRemember(db, apiKey, videoId, { name: path.title, domain: 'other' });
      const seen = await watch()
        // One garbled answer says nothing about the video, so it is asked for once more.
        .catch((err) => (isGarbled(err) ? watch() : Promise.reject(err)))
        .catch(async (err) => {
          await change(db, row.userId, row.id, { videoProblem: isGarbled(err) ? 'The AI sent back something unusable.' : String((err as Error).message).slice(0, 300) });
          throw err;
        });
      return keep(db, seen.summaryMd, seen.keyMoments, seen.title);
    });
  });

  /** The questions at the end of a path, in different forms. Null when none were written yet, empty when all were answered a moment ago. */
  async function questions(db: AppDatabase, userId: string, noteId: string) {
    const written = (await repo.listCards(db, userId, { noteId, status: ['active', 'leech'], limit: 20 })).map((card): Picked & { variants: ReturnType<typeof readVariants> } => ({
      ...card,
      folderName: card.folderName ?? '',
      reason: '',
      variants: readVariants(card.variantsJson ?? ''),
    }));
    if (written.length === 0) return null;
    const cards = written.filter((card) => isRested(card, Date.now()));
    return toItems(cards, await readyFrames(db, userId, cards.flatMap((x) => x.variants.picture?.videoId ?? [])));
  }

  app.post('/api/paths/:id/recall', async (c) => {
    const found = await open(c);
    if (!found) return c.json({ error: 'Lesson not found' }, 404);
    const { row, path } = found;
    const filed = path.saved;
    if (!filed) return c.json({ error: 'This lesson has no topic to keep questions in.' }, 409);
    const have = await questions(c.get('db'), row.userId, filed.noteId);
    if (have) return c.json({ items: have });
    return withAi(c, 'quiz_gen', async (apiKey, db, userId) => {
      const ids = Object.values(path.made).filter((id) => id !== 'done');
      const pieces = ids.length > 0 ? await db.select().from(lessons).where(and(eq(lessons.userId, userId), inArray(lessons.id, ids))) : [];
      const brought = path.noteId ? await repo.getNote(db, userId, path.noteId) : null;
      const taught = [
        ...(brought ? [brought.contentMd.slice(0, 14_000)] : []),
        ...pieces.map((p) => readBody(p)).filter((b) => b !== null).map(asNote),
        ...(path.watched ? [`${path.watched.summary}\n${path.watched.moments.map((m) => `- ${m.label}: ${m.concept}`).join('\n')}`] : []),
      ].join('\n\n');
      const written = await writeRecall(apiKey, path.title, taught, path.watched?.moments ?? []);
      const { body: read, proofed } = await proof(
        apiKey,
        row.question,
        { cards: Object.fromEntries(written.map(({ front, back, points, variants }, i) => [`c${i}`, { front, back, points, variants }])) },
        fits.cards,
      );
      const cards = written.map((card, i) => ({ ...card, ...read.cards[`c${i}`] }));
      // Another tab may have written them in the meantime.
      const since = await questions(db, userId, filed.noteId);
      if (since) return { items: since };
      const note = await repo.getNote(db, userId, filed.noteId);
      const folderId = note?.folderId ?? filed.folderId;
      for (const card of cards) {
        const picture = card.moment && path.watched ? { videoId: path.watched.videoId, second: card.moment.second, shows: `${card.moment.visual} ${card.moment.concept}`.trim().slice(0, 800) } : undefined;
        await repo.createCard(db, userId, {
          folderId,
          noteId: filed.noteId,
          frontMd: card.front,
          backMd: card.back,
          rubric: card.points,
          status: 'active',
          variantsJson: JSON.stringify({ ...card.variants, picture }),
        });
      }
      await db
        .update(lessons)
        .set({ bodyJson: sql`json_set(${lessons.bodyJson}, '$.made.recall', 'done', '$.proofed', json(${JSON.stringify(proofed)}))` })
        .where(and(eq(lessons.userId, userId), eq(lessons.id, row.id)));
      const items = await questions(db, userId, filed.noteId);
      if (!items) throw new Error('Its topic was deleted, so there is nowhere to keep the questions.');
      return { items, proofed };
    });
  });
  app.get('/api/frames/:videoId/:second', async (c) => {
    const auth = requireUser(c);
    if (!auth) return c.json({ error: 'Unauthorized' }, 401);
    const [frame] = await c
      .get('db')
      .select()
      .from(videoFrames)
      .where(and(eq(videoFrames.userId, auth.user.id), eq(videoFrames.videoId, c.req.param('videoId')), eq(videoFrames.second, Number(c.req.param('second')) || 0), eq(videoFrames.status, 'ready')))
      .limit(1);
    if (!frame) return c.json({ error: 'No picture of this moment yet' }, 404);
    const bytes = Uint8Array.from(atob(frame.jpegBase64), (ch) => ch.charCodeAt(0));
    return new Response(bytes, { headers: { 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, max-age=604800', 'X-Content-Type-Options': 'nosniff' } });
  });

  // ---- The helper that runs on the student's own PC, signed in with an import token ----
  app.get('/api/helper/work', async (c) => {
    const owner = await tokenOwner(c);
    if (!owner) return c.json({ error: 'Unauthorized' }, 401);
    const db = c.get('db');
    const [blocked, frames] = await Promise.all([
      db
        .select({ pathId: lessons.id, query: sql<string>`json_extract(${lessons.bodyJson}, '$.videoQuery')` })
        .from(lessons)
        .where(and(eq(lessons.userId, owner.id), eq(lessons.kind, 'path'), sql`json_extract(${lessons.bodyJson}, '$.searchBlocked') = 1`))
        .orderBy(desc(lessons.createdAt))
        .limit(5),
      db
        .select({ videoId: videoFrames.videoId, second: videoFrames.second })
        .from(videoFrames)
        .where(and(eq(videoFrames.userId, owner.id), eq(videoFrames.status, 'wanted'), gt(videoFrames.createdAt, Date.now() - GIVE_UP_MS)))
        .orderBy(desc(videoFrames.createdAt), videoFrames.second)
        .limit(60),
    ]);
    return c.json({ searches: blocked, frames });
  });

  app.post('/api/helper/videos/:id', async (c) => {
    const owner = await tokenOwner(c);
    if (!owner) return c.json({ error: 'Unauthorized' }, 401);
    const given = z.object({ videos: z.array(PathVideoSchema).max(12) }).safeParse(await c.req.json().catch(() => null));
    if (!given.success) return c.json({ error: 'Invalid videos' }, 400);
    const db = c.get('db');
    const [row] = await db.select().from(lessons).where(and(eq(lessons.userId, owner.id), eq(lessons.id, c.req.param('id')), eq(lessons.kind, 'path'))).limit(1);
    const path = row && readBody(row)?.path;
    if (!path) return c.json({ error: 'Lesson not found' }, 404);
    // The student may have pasted a video of their own while the helper was searching.
    await change(db, owner.id, row.id, { searchBlocked: false, ...(path.videos.length === 0 ? { videos: sensible(given.data.videos) } : {}) });
    return c.json({ ok: true });
  });

  app.put('/api/helper/frames/:videoId/:second', async (c) => {
    const owner = await tokenOwner(c);
    if (!owner) return c.json({ error: 'Unauthorized' }, 401);
    const given = Frame.safeParse(await c.req.json().catch(() => null));
    if (!given.success) return c.json({ error: 'Send one JPEG under 400 KB.' }, 400);
    const changed = await c
      .get('db')
      .update(videoFrames)
      .set('jpeg' in given.data ? { status: 'ready', jpegBase64: given.data.jpeg } : { status: 'failed' })
      .where(and(eq(videoFrames.userId, owner.id), eq(videoFrames.videoId, c.req.param('videoId')), eq(videoFrames.second, Number(c.req.param('second')) || 0)))
      .returning({ second: videoFrames.second });
    return changed.length > 0 ? c.json({ ok: true }) : c.json({ error: 'Nobody asked for this picture' }, 404);
  });

  return { toDTO };
}
