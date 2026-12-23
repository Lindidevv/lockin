import { and, desc, eq, exists, gte, inArray, isNotNull, lt, notExists, sql } from 'drizzle-orm';
import { z } from 'zod';
import { repo } from '../db/repo';
import { cards, folders, lessons, notes, reviewLogs, users } from '../db/schema';
import { withoutFrontmatter } from '../shared/learn';
import { FORMATS, isRecognised, isRested, pickToday, readVariants, SESSION_SIZE, toItems, type Picked, type Recallable, type TodayPlan, type Variants } from '../shared/today';
import type { CardDTO, SafeUser } from '../shared/types';
import { weakSpots, type WeakCard } from '../shared/weak';
import { extractYouTubeVideoId, type gradeRecallAnswer } from './gemini';
import type { Ctx, LearnApp } from './learn-routes';
import { readyFrames, wantFrames, type PathDeps } from './path-routes';
import { writeVariants } from './tutor';
import type { AppDatabase } from './types';

interface Deps extends Pick<PathDeps, 'requireUser' | 'withAi'> {
  check: (c: Ctx, params: Omit<Parameters<typeof gradeRecallAnswer>[0], 'apiKey'>) => ReturnType<typeof gradeRecallAnswer>;
}
type Ready = Recallable & { variants: Variants; written: boolean };

const DAY_MS = 86_400_000;
const readMissed = (json: string): string[] => {
  try {
    return MissedPoints.parse(JSON.parse(json)) ?? [];
  } catch {
    return [];
  }
};
const NOTE = 'note:';
/** A chosen session may be a little longer than the daily one. */
const REVISE_SIZE = 12;
const Ids = z.array(z.string().min(1).max(100));
const Revise = z.object({ noteIds: Ids.max(60).default([]), cardIds: Ids.max(2000).default([]) }).refine((r) => r.noteIds.length + r.cardIds.length > 0);
/** What an answer left out, as the AI listed it. */
export const MissedPoints = z.array(z.string().transform((s) => s.trim().slice(0, 200))).transform((l) => l.filter(Boolean).slice(0, 6)).optional();
const Grade = z.object({ id: z.string().min(1).max(100), format: z.enum(['teach', 'picture']), answer: z.string().trim().min(1).max(8000) });
const Review = z.object({
  id: z.string().min(1).max(100),
  rating: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]),
  userAnswerText: z.string().max(8000).transform((s) => s.slice(0, 4000)).optional(),
  aiScore: z.number().int().min(0).max(100).optional(),
  aiFeedback: z.string().max(4000).transform((s) => s.slice(0, 1000)).optional(),
  missed: MissedPoints,
  format: z.enum(FORMATS).optional(),
  submission: z.string().max(64).optional(),
  durationMs: z.number().int().min(0).transform((ms) => Math.min(ms, 600_000)).optional(),
});

/** Pictures come from what was written for the card, or from the moment of the video it was made from. */
function variantsOf(card: CardDTO): Variants {
  const v = readVariants(card.variantsJson ?? '');
  const videoId = card.sourceUrl ? extractYouTubeVideoId(card.sourceUrl) : null;
  return v.picture || !videoId || card.sourceTimestampSec === null ? v : { ...v, picture: { videoId, second: Math.max(0, Math.round(card.sourceTimestampSec)), shows: '' } };
}

const asReady = (card: CardDTO): Ready => ({ ...card, folderName: card.folderName ?? '', variants: variantsOf(card), written: Boolean(card.variantsJson) });

const teachFront = (title: string) => `Explain "${title}" as if you were teaching it to a friend.`;
const teachBack = (md: string) => withoutFrontmatter(md).split('\n\n## In my own words')[0].slice(0, 2400);

/** A note as a question: teach it back. */
const asLearned = (note: typeof notes.$inferSelect, folderName: string): Ready => ({
  id: `${NOTE}${note.id}`,
  folderId: note.folderId,
  folderName,
  frontMd: teachFront(note.title),
  backMd: teachBack(note.contentMd),
  dueAt: note.createdAt,
  reps: 0,
  // Nothing brought it back since it was learned, so it goes ahead of cards that are merely new.
  retrievability: 50,
  lastReviewAt: null,
  learnedAt: note.createdAt,
  variants: {},
  written: true,
});

/** Notes learned here a day or more ago that no card has ever tested, and that are not part of a path with its own questions. */
async function untested(db: AppDatabase, userId: string, now: number): Promise<Ready[]> {
  const rows = await db
    .select({ note: notes, folderName: folders.name })
    .from(notes)
    .innerJoin(folders, eq(folders.id, notes.folderId))
    .where(
      and(
        eq(notes.userId, userId),
        eq(notes.origin, 'lesson'),
        lt(notes.createdAt, now - DAY_MS),
        sql`${notes.contentHash} not like 'pth%'`,
        notExists(db.select({ x: sql`1` }).from(cards).where(and(eq(cards.userId, userId), eq(cards.noteId, notes.id)))),
        notExists(
          db
            .select({ x: sql`1` })
            .from(lessons)
            .where(and(eq(lessons.userId, userId), eq(lessons.kind, 'path'), sql`json_extract(${lessons.bodyJson}, '$.made.recall') is not null`, sql`instr(${lessons.bodyJson}, '"' || ${notes.contentHash} || '"') > 0`)),
        ),
      ),
    )
    .orderBy(notes.createdAt)
    .limit(20);
  return rows.map(({ note, folderName }) => asLearned(note, folderName));
}

/** How many cards are looked through for one day. */
const MOST = 400;

export function registerTodayRoutes(app: LearnApp, { requireUser, withAi, check }: Deps) {
  /** What is left of today's session, or a whole new one when they asked to keep going. */
  const roomLeft = async (c: Ctx, userId: string, now: number) => (c.req.query('more') ? SESSION_SIZE : SESSION_SIZE - (await answeredToday(c.get('db'), userId, now, aheadOf(c))));

  async function pick(db: AppDatabase, { id: userId, dailyNewCardCap }: Pick<SafeUser, 'id' | 'dailyNewCardCap'>, now: number, size: number, ahead: number): Promise<Picked<Ready>[]> {
    const today = Math.floor((now + ahead) / DAY_MS);
    const [list, learned, exams] = await Promise.all([
      repo.listCards(db, userId, { status: ['active', 'leech'], limit: MOST }, now),
      untested(db, userId, now),
      db.select({ id: folders.id, at: folders.examAt }).from(folders).where(and(eq(folders.userId, userId), isNotNull(folders.examAt))),
    ]);
    const days = new Map(exams.map((e) => [e.id, Math.floor((e.at ?? 0) / DAY_MS)]));
    // What is due latest is missing from a long list, and before an exam that counts too.
    const soon = [...days].filter(([, day]) => day >= today).map(([id]) => id).slice(0, 50);
    const forExam = list.length === MOST && soon.length > 0 ? await repo.listCards(db, userId, { status: ['active', 'leech'], folderIds: soon, limit: 500 }, now) : [];
    const every = [...new Map([...list, ...forExam].map((card) => [card.id, card])).values()];
    return pickToday([...learned, ...every.map(asReady)], now, size, dailyNewCardCap ?? undefined, { days, today, midnight: today * DAY_MS - ahead });
  }

  /** How far ahead of UTC the student is, in milliseconds. */
  const aheadOf = (c: Ctx) => Math.max(-840, Math.min(840, Number(c.req.query('tz')) || 0)) * 60_000;

  /** Things brought back since the student's own midnight. What was first learned today does not count. */
  async function answeredToday(db: AppDatabase, userId: string, now: number, ahead: number): Promise<number> {
    const midnight = Math.floor((now + ahead) / DAY_MS) * DAY_MS - ahead;
    const [row] = await db
      .select({ n: sql<number>`count(distinct ${reviewLogs.cardId})` })
      .from(reviewLogs)
      .where(
        and(
          eq(reviewLogs.userId, userId),
          gte(reviewLogs.reviewedAt, midnight),
          exists(db.select({ x: sql`1` }).from(cards).where(and(eq(cards.id, reviewLogs.cardId), lt(cards.createdAt, midnight)))),
        ),
      );
    return row?.n ?? 0;
  }

  app.get('/api/today', async (c) => {
    const auth = requireUser(c);
    if (!auth) return c.json({ error: 'Unauthorized' }, 401);
    const now = Date.now();
    const answered = await answeredToday(c.get('db'), auth.user.id, now, aheadOf(c));
    const picked = await pick(c.get('db'), auth.user, now, SESSION_SIZE - answered, aheadOf(c));
    const done = answered > 0 && picked.length === 0;
    const plan: TodayPlan = {
      items: picked.map((p) => ({ id: p.id, title: p.frontMd, folderName: p.folderName, reason: p.reason })),
      answered,
      done,
      more: done && (await pick(c.get('db'), auth.user, now, 1, aheadOf(c))).length > 0,
      unprepared: picked.some((p) => !p.written),
    };
    return c.json(plan);
  });

  /** Runs in the background from the home page or the session, which never waits for it. */
  app.post('/api/today/prepare', async (c) => {
    const auth = requireUser(c);
    if (!auth) return c.json({ error: 'Unauthorized' }, 401);
    const now = Date.now();
    const db = c.get('db');
    const picked = await pick(db, auth.user, now, await roomLeft(c, auth.user.id, now), aheadOf(c));
    await wantFrames(db, auth.user.id, picked.flatMap((p) => p.variants.picture ?? []).map(({ videoId, second }) => ({ videoId, second })));
    // Each one is saved on its own, and one request may only ask the database so much.
    const plain = picked.filter((p) => !p.written).slice(0, 12);
    if (plain.length === 0) return c.json({ written: 0 });
    return withAi(c, 'note_verify', async (apiKey) => {
      const written = await writeVariants(apiKey, plain.map((p) => ({ front: p.frontMd, back: p.backMd })));
      for (const [i, card] of plain.entries()) {
        // Saved even when nothing fitted, so the same card is not sent again tomorrow.
        await db
          .update(cards)
          .set({ variantsJson: JSON.stringify(written.get(i) ?? {}) })
          .where(and(eq(cards.userId, auth.user.id), eq(cards.id, card.id)));
      }
      return { written: written.size };
    });
  });

  app.get('/api/today/items', async (c) => {
    const auth = requireUser(c);
    if (!auth) return c.json({ error: 'Unauthorized' }, 401);
    const now = Date.now();
    const db = c.get('db');
    const picked = await pick(db, auth.user, now, await roomLeft(c, auth.user.id, now), aheadOf(c));
    const frames = await readyFrames(db, auth.user.id, picked.flatMap((p) => p.variants.picture?.videoId ?? []));
    return c.json({ items: toItems(picked, frames) });
  });

  /** What keeps going wrong, and a short session on it. */
  app.get('/api/weak', async (c) => {
    const auth = requireUser(c);
    if (!auth) return c.json({ error: 'Unauthorized' }, 401);
    const now = Date.now();
    const db = c.get('db');
    const [logs, list] = await Promise.all([
      db
        .select({ cardId: reviewLogs.cardId, rating: reviewLogs.rating, reviewedAt: reviewLogs.reviewedAt, missed: reviewLogs.missedJson })
        .from(reviewLogs)
        .where(eq(reviewLogs.userId, auth.user.id))
        .orderBy(desc(reviewLogs.reviewedAt))
        .limit(1500),
      repo.listCards(db, auth.user.id, { status: ['active', 'leech'], limit: 1000 }, now),
    ]);
    const byId = new Map(list.map((card) => [card.id, card]));
    const spots = weakSpots(logs.map((l) => ({ ...l, missed: readMissed(l.missed) })))
      .filter((s) => byId.has(s.cardId))
      .slice(0, 30)
      .map((s): WeakCard => ({ ...s, title: byId.get(s.cardId)!.frontMd, folderName: byId.get(s.cardId)!.folderName ?? '' }));
    const picked = spots
      .map((s) => ({ ...asReady(byId.get(s.cardId)!), reason: `Missed ${s.misses} of the last ${s.of} times` }))
      .filter((card) => isRested(card, now))
      .slice(0, SESSION_SIZE);
    const frames = await readyFrames(db, auth.user.id, picked.flatMap((p) => p.variants.picture?.videoId ?? []));
    return c.json({ spots, items: toItems(picked, frames) });
  });

  /** A session on exactly what the student chose. It is their call, so even something seen a minute ago is asked. */
  app.post('/api/revise', async (c) => {
    const auth = requireUser(c);
    if (!auth) return c.json({ error: 'Unauthorized' }, 401);
    const given = Revise.safeParse(await c.req.json().catch(() => null));
    if (!given.success) return c.json({ error: 'Choose what to revise first.' }, 400);
    const db = c.get('db');
    const wanted = new Set(given.data.cardIds);
    const [list, fresh] = await Promise.all([
      wanted.size > 0 ? repo.listCards(db, auth.user.id, { status: ['active', 'leech'], limit: 5000 }) : [],
      given.data.noteIds.length > 0
        ? db.select({ note: notes, folderName: folders.name }).from(notes).innerJoin(folders, eq(folders.id, notes.folderId)).where(and(eq(notes.userId, auth.user.id), inArray(notes.id, given.data.noteIds)))
        : [],
    ]);
    const picked = [...fresh.filter(({ note }) => teachBack(note.contentMd).trim()).map((r) => asLearned(r.note, r.folderName)), ...list.filter((card) => wanted.has(card.id)).map(asReady)]
      .sort((a, b) => (a.reps > 0 ? a.retrievability : -1) - (b.reps > 0 ? b.retrievability : -1))
      .slice(0, REVISE_SIZE)
      .map((card) => ({ ...card, reason: 'You chose this' }));
    const frames = await readyFrames(db, auth.user.id, picked.flatMap((p) => p.variants.picture?.videoId ?? []));
    return c.json({ items: toItems(picked, frames) });
  });

  app.post('/api/today/grade', async (c) => {
    const auth = requireUser(c);
    if (!auth) return c.json({ error: 'Unauthorized' }, 401);
    const given = Grade.safeParse(await c.req.json().catch(() => null));
    if (!given.success) return c.json({ error: 'Write your answer first, in under 8,000 characters.' }, 400);
    const { id, format, answer } = given.data;
    const db = c.get('db');
    if (id.startsWith(NOTE)) {
      const note = await repo.getNote(db, auth.user.id, id.slice(NOTE.length));
      if (!note) return c.json({ error: 'This note is gone' }, 404);
      return c.json({ grade: await check(c, { prompt: teachFront(note.title), modelAnswer: teachBack(note.contentMd), expectedKeyPoints: [], userAnswer: answer }) });
    }
    const card = await repo.getCard(db, auth.user.id, id);
    if (!card) return c.json({ error: 'Card not found' }, 404);
    const [stored] = await db.select({ v: cards.variantsJson }).from(cards).where(and(eq(cards.userId, auth.user.id), eq(cards.id, id))).limit(1);
    const shows = format === 'picture' ? (readVariants(stored?.v ?? '').picture?.shows ?? '') : '';
    const grade = await check(c, {
      prompt: format === 'picture' ? `The student sees a still from a video, without its caption, and describes what it shows and what it explains. The idea behind it: ${card.frontMd}` : card.frontMd,
      modelAnswer: [shows, card.backMd].filter(Boolean).join('\n'),
      expectedKeyPoints: format === 'picture' ? [] : card.rubric,
      userAnswer: answer,
    });
    return c.json({ grade });
  });

  app.post('/api/today/review', async (c) => {
    const auth = requireUser(c);
    if (!auth) return c.json({ error: 'Unauthorized' }, 401);
    const given = Review.safeParse(await c.req.json().catch(() => null));
    if (!given.success) return c.json({ error: 'Invalid review' }, 400);
    const { id, format, ...answer } = given.data;
    const db = c.get('db');
    let cardId: string | undefined = id;
    if (id.startsWith(NOTE)) {
      // The first time a learned note is tested it becomes a card, so it comes back like everything else.
      const note = await repo.getNote(db, auth.user.id, id.slice(NOTE.length));
      if (!note) return c.json({ error: 'This note is gone' }, 404);
      const [{ learned }] = await db.select({ learned: notes.createdAt }).from(notes).where(and(eq(notes.userId, auth.user.id), eq(notes.id, note.id))).limit(1);
      const [had] = await db.select({ id: cards.id }).from(cards).where(and(eq(cards.userId, auth.user.id), eq(cards.noteId, note.id))).limit(1);
      cardId =
        had?.id ??
        (await repo.createCard(db, auth.user.id, { folderId: note.folderId, noteId: note.id, frontMd: teachFront(note.title), backMd: teachBack(note.contentMd), status: 'active', variantsJson: '{}' }, learned))?.id;
    }
    const review = cardId ? await repo.recordReview(db, auth.user.id, { ...answer, cardId, recognised: isRecognised(format) }) : null;
    return review ? c.json({ review }) : c.json({ error: 'Card not found' }, 404);
  });

  return {
    /** How many things are left of today's session. */
    async waiting(db: AppDatabase, userId: string, now: number, ahead: number): Promise<number> {
      const [user] = await db.select({ id: users.id, dailyNewCardCap: users.dailyNewCardCap }).from(users).where(eq(users.id, userId)).limit(1);
      if (!user) return 0;
      return (await pick(db, user, now, SESSION_SIZE - (await answeredToday(db, userId, now, ahead)), ahead)).length;
    },
  };
}
