import { and, asc, desc, eq, gte, inArray, lte } from 'drizzle-orm';
import {
  cards,
  folders,
  importTokens,
  notes,
  quizSessions,
  reviewLogs,
  sources,
  users,
} from '../db/schema';
import type { DomainId } from '../shared/brand';
import type {
  CardDTO,
  FolderWithHealth,
  FormulaOrCode,
  KeyMoment,
  NoteDTO,
  QuizAnswer,
  QuizQuestion,
  QuizSessionDTO,
  RetentionHistoryPoint,
  SourceDTO,
} from '../shared/types';
import { randomId, sha256Hex } from '../server/crypto';
import {
  computeFolderDecayStats,
  computeRetrievabilityPct,
  initialFsrsState,
  scheduleCardReview,
} from '../server/fsrs';
import type { AppDatabase } from '../server/types';

function safeJsonParse<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

/**
 * Every function in this repository requires `userId` and filters strictly by `userId`.
 * D1 has no Postgres RLS, so tenant isolation is enforced here by construction.
 */
export const repo = {
  async listFoldersWithHealth(
    db: AppDatabase,
    userId: string,
    decayThreshold: number,
    nowMs = Date.now(),
  ): Promise<FolderWithHealth[]> {
    const [userFolders, userNotes, userSources, userCards] = await Promise.all([
      db
        .select()
        .from(folders)
        .where(eq(folders.userId, userId))
        .orderBy(desc(folders.updatedAt)),
      db.select({ id: notes.id, folderId: notes.folderId }).from(notes).where(eq(notes.userId, userId)),
      db
        .select({ id: sources.id, folderId: sources.folderId })
        .from(sources)
        .where(eq(sources.userId, userId)),
      db.select().from(cards).where(eq(cards.userId, userId)),
    ]);

    return userFolders.map((f) => {
      const fCards = userCards.filter((c) => c.folderId === f.id);
      const activeCards = fCards.filter((c) => c.status === 'active' || c.status === 'leech');
      const pendingCards = fCards.filter((c) => c.status === 'pending_approval').length;
      const stats = computeFolderDecayStats(activeCards, f.lastReviewedAt, decayThreshold, nowMs);

      return {
        id: f.id,
        parentId: f.parentId,
        name: f.name,
        domain: (f.domain as DomainId) || 'other',
        description: f.description,
        lastReviewedAt: f.lastReviewedAt,
        createdAt: f.createdAt,
        updatedAt: f.updatedAt,
        noteCount: userNotes.filter((n) => n.folderId === f.id).length,
        sourceCount: userSources.filter((s) => s.folderId === f.id).length,
        totalCards: activeCards.length,
        dueCards: stats.dueCards,
        pendingCards,
        meanRetrievability: stats.meanRetrievability,
        decayAlert: stats.decayAlert,
        daysSinceReview: stats.daysSinceReview,
      };
    });
  },

  async getFolder(db: AppDatabase, userId: string, folderId: string) {
    const rows = await db
      .select()
      .from(folders)
      .where(and(eq(folders.userId, userId), eq(folders.id, folderId)))
      .limit(1);
    return rows[0] ?? null;
  },

  async createFolder(
    db: AppDatabase,
    userId: string,
    input: { name: string; domain: DomainId; description?: string; parentId?: string | null },
    nowMs = Date.now(),
  ) {
    const id = randomId('fld');
    const row = {
      id,
      userId,
      parentId: input.parentId ?? null,
      name: input.name.trim(),
      domain: input.domain,
      description: (input.description ?? '').trim(),
      lastReviewedAt: null,
      createdAt: nowMs,
      updatedAt: nowMs,
    };
    await db.insert(folders).values(row);
    return row;
  },

  async findOrCreateFolderByName(
    db: AppDatabase,
    userId: string,
    name: string,
    domain: DomainId,
    description = '',
    nowMs = Date.now(),
  ) {
    const existing = await db
      .select()
      .from(folders)
      .where(and(eq(folders.userId, userId), eq(folders.name, name.trim())))
      .limit(1);
    if (existing[0]) return existing[0];
    return this.createFolder(db, userId, { name, domain, description }, nowMs);
  },

  async deleteFolder(db: AppDatabase, userId: string, folderId: string): Promise<boolean> {
    const existing = await this.getFolder(db, userId, folderId);
    if (!existing) return false;
    await db.delete(folders).where(and(eq(folders.userId, userId), eq(folders.id, folderId)));
    return true;
  },

  async listNotes(db: AppDatabase, userId: string, folderId: string): Promise<NoteDTO[]> {
    const rows = await db
      .select()
      .from(notes)
      .where(and(eq(notes.userId, userId), eq(notes.folderId, folderId)))
      .orderBy(desc(notes.updatedAt));
    return rows.map((n) => ({
      id: n.id,
      folderId: n.folderId,
      authorType: n.authorType === 'ai_verified' ? 'ai_verified' : 'user',
      title: n.title,
      contentMd: n.contentMd,
      sourceIds: safeJsonParse<string[]>(n.sourceIdsJson, []),
      updatedAt: n.updatedAt,
    }));
  },

  async upsertNote(
    db: AppDatabase,
    userId: string,
    input: {
      id?: string;
      folderId: string;
      authorType: 'user' | 'ai_verified';
      title: string;
      contentMd: string;
      sourceIds?: string[];
      contentHash?: string;
    },
    nowMs = Date.now(),
  ): Promise<NoteDTO | null> {
    const folder = await this.getFolder(db, userId, input.folderId);
    if (!folder) return null;

    const hash = input.contentHash ?? (await sha256Hex(`${input.title}\n${input.contentMd}`));

    if (input.id) {
      const existing = await db
        .select()
        .from(notes)
        .where(and(eq(notes.userId, userId), eq(notes.id, input.id)))
        .limit(1);
      if (!existing[0]) return null;
      await db
        .update(notes)
        .set({
          title: input.title.trim(),
          contentMd: input.contentMd,
          sourceIdsJson: JSON.stringify(input.sourceIds ?? []),
          contentHash: hash,
          updatedAt: nowMs,
        })
        .where(and(eq(notes.userId, userId), eq(notes.id, input.id)));
      await db
        .update(folders)
        .set({ updatedAt: nowMs })
        .where(and(eq(folders.userId, userId), eq(folders.id, input.folderId)));
      return {
        id: input.id,
        folderId: input.folderId,
        authorType: existing[0].authorType === 'ai_verified' ? 'ai_verified' : 'user',
        title: input.title.trim(),
        contentMd: input.contentMd,
        sourceIds: input.sourceIds ?? [],
        updatedAt: nowMs,
      };
    }

    // Idempotent check by contentHash for imports
    if (input.contentHash) {
      const dup = await db
        .select()
        .from(notes)
        .where(
          and(
            eq(notes.userId, userId),
            eq(notes.folderId, input.folderId),
            eq(notes.contentHash, input.contentHash),
          ),
        )
        .limit(1);
      if (dup[0]) {
        return {
          id: dup[0].id,
          folderId: dup[0].folderId,
          authorType: dup[0].authorType === 'ai_verified' ? 'ai_verified' : 'user',
          title: dup[0].title,
          contentMd: dup[0].contentMd,
          sourceIds: safeJsonParse<string[]>(dup[0].sourceIdsJson, []),
          updatedAt: dup[0].updatedAt,
        };
      }
    }

    const id = randomId('nte');
    await db.insert(notes).values({
      id,
      userId,
      folderId: input.folderId,
      authorType: input.authorType,
      title: input.title.trim(),
      contentMd: input.contentMd,
      sourceIdsJson: JSON.stringify(input.sourceIds ?? []),
      contentHash: hash,
      createdAt: nowMs,
      updatedAt: nowMs,
    });
    await db
      .update(folders)
      .set({ updatedAt: nowMs })
      .where(and(eq(folders.userId, userId), eq(folders.id, input.folderId)));

    return {
      id,
      folderId: input.folderId,
      authorType: input.authorType,
      title: input.title.trim(),
      contentMd: input.contentMd,
      sourceIds: input.sourceIds ?? [],
      updatedAt: nowMs,
    };
  },

  async deleteNote(db: AppDatabase, userId: string, noteId: string): Promise<boolean> {
    const existing = await db
      .select({ id: notes.id })
      .from(notes)
      .where(and(eq(notes.userId, userId), eq(notes.id, noteId)))
      .limit(1);
    if (!existing[0]) return false;
    await db.delete(notes).where(and(eq(notes.userId, userId), eq(notes.id, noteId)));
    return true;
  },

  async listSources(db: AppDatabase, userId: string, folderId: string): Promise<SourceDTO[]> {
    const rows = await db
      .select()
      .from(sources)
      .where(and(eq(sources.userId, userId), eq(sources.folderId, folderId)))
      .orderBy(desc(sources.createdAt));

    return rows.map((s) => ({
      id: s.id,
      folderId: s.folderId,
      kind: s.kind as SourceDTO['kind'],
      title: s.title,
      url: s.url,
      videoId: s.videoId,
      channelName: s.channelName,
      durationSec: s.durationSec,
      status: s.status as SourceDTO['status'],
      summaryMd: s.summaryMd,
      keyMoments: safeJsonParse<KeyMoment[]>(s.keyMomentsJson, []),
      formulasOrCode: safeJsonParse<FormulaOrCode[]>(s.formulasOrCodeJson, []),
      transcriptExcerpt: s.transcriptExcerpt,
      errorMessage: s.errorMessage,
      createdAt: s.createdAt,
    }));
  },

  async listCards(
    db: AppDatabase,
    userId: string,
    opts?: { folderId?: string; status?: CardDTO['status'][]; dueOnly?: boolean; limit?: number },
    nowMs = Date.now(),
  ): Promise<CardDTO[]> {
    const conditions = [eq(cards.userId, userId)];
    if (opts?.folderId) conditions.push(eq(cards.folderId, opts.folderId));
    if (opts?.status && opts.status.length > 0) conditions.push(inArray(cards.status, opts.status));
    if (opts?.dueOnly) conditions.push(lte(cards.dueAt, nowMs));

    const [rows, userFolders, userSources] = await Promise.all([
      db
        .select()
        .from(cards)
        .where(and(...conditions))
        .orderBy(asc(cards.dueAt))
        .limit(opts?.limit ?? 100),
      db.select().from(folders).where(eq(folders.userId, userId)),
      db.select().from(sources).where(eq(sources.userId, userId)),
    ]);

    const folderMap = new Map(userFolders.map((f) => [f.id, f]));
    const sourceMap = new Map(userSources.map((s) => [s.id, s]));

    return rows.map((c) => {
      const f = folderMap.get(c.folderId);
      const s = c.sourceId ? sourceMap.get(c.sourceId) : undefined;
      return {
        id: c.id,
        folderId: c.folderId,
        folderName: f?.name,
        folderDomain: (f?.domain as DomainId) || 'other',
        sourceId: c.sourceId,
        sourceUrl: s?.url ?? null,
        sourceTitle: s?.title ?? null,
        sourceTimestampSec: c.sourceTimestampSec,
        cardType: c.cardType as CardDTO['cardType'],
        frontMd: c.frontMd,
        backMd: c.backMd,
        rubric: safeJsonParse<string[]>(c.rubricJson, []),
        status: c.status as CardDTO['status'],
        dueAt: c.dueAt,
        stability: c.stability,
        difficulty: c.difficulty,
        reps: c.reps,
        lapses: c.lapses,
        fsrsState: c.fsrsState,
        retrievability: computeRetrievabilityPct(c, nowMs),
        lastReviewAt: c.lastReviewAt,
      };
    });
  },

  async getCard(db: AppDatabase, userId: string, cardId: string, nowMs = Date.now()): Promise<CardDTO | null> {
    const rows = await db
      .select()
      .from(cards)
      .where(and(eq(cards.userId, userId), eq(cards.id, cardId)))
      .limit(1);
    const c = rows[0];
    if (!c) return null;
    const f = await this.getFolder(db, userId, c.folderId);
    return {
      id: c.id,
      folderId: c.folderId,
      folderName: f?.name,
      folderDomain: (f?.domain as DomainId) || 'other',
      sourceId: c.sourceId,
      sourceTimestampSec: c.sourceTimestampSec,
      cardType: c.cardType as CardDTO['cardType'],
      frontMd: c.frontMd,
      backMd: c.backMd,
      rubric: safeJsonParse<string[]>(c.rubricJson, []),
      status: c.status as CardDTO['status'],
      dueAt: c.dueAt,
      stability: c.stability,
      difficulty: c.difficulty,
      reps: c.reps,
      lapses: c.lapses,
      fsrsState: c.fsrsState,
      retrievability: computeRetrievabilityPct(c, nowMs),
      lastReviewAt: c.lastReviewAt,
    };
  },

  async getSource(db: AppDatabase, userId: string, sourceId: string): Promise<SourceDTO | null> {
    const rows = await db
      .select()
      .from(sources)
      .where(and(eq(sources.userId, userId), eq(sources.id, sourceId)))
      .limit(1);
    const s = rows[0];
    if (!s) return null;
    return {
      id: s.id,
      folderId: s.folderId,
      kind: s.kind as SourceDTO['kind'],
      title: s.title,
      url: s.url,
      videoId: s.videoId,
      channelName: s.channelName,
      durationSec: s.durationSec,
      status: s.status as SourceDTO['status'],
      summaryMd: s.summaryMd,
      keyMoments: safeJsonParse<KeyMoment[]>(s.keyMomentsJson, []),
      formulasOrCode: safeJsonParse<FormulaOrCode[]>(s.formulasOrCodeJson, []),
      transcriptExcerpt: s.transcriptExcerpt,
      errorMessage: s.errorMessage,
      createdAt: s.createdAt,
    };
  },

  async createCard(
    db: AppDatabase,
    userId: string,
    input: {
      folderId: string;
      sourceId?: string | null;
      sourceTimestampSec?: number | null;
      cardType?: 'recall' | 'interview' | 'scenario';
      frontMd: string;
      backMd: string;
      rubric?: string[];
      status?: 'pending_approval' | 'active';
    },
    nowMs = Date.now(),
  ): Promise<CardDTO | null> {
    const folder = await this.getFolder(db, userId, input.folderId);
    if (!folder) return null;

    const fsrsInit = initialFsrsState(nowMs);
    const id = randomId('crd');
    await db.insert(cards).values({
      id,
      userId,
      folderId: input.folderId,
      sourceId: input.sourceId ?? null,
      sourceTimestampSec: input.sourceTimestampSec ?? null,
      cardType: input.cardType ?? 'recall',
      frontMd: input.frontMd.trim(),
      backMd: input.backMd.trim(),
      rubricJson: JSON.stringify(input.rubric ?? []),
      status: input.status ?? 'active',
      ...fsrsInit,
      createdAt: nowMs,
      updatedAt: nowMs,
    });

    return {
      id,
      folderId: input.folderId,
      folderName: folder.name,
      folderDomain: folder.domain as DomainId,
      sourceId: input.sourceId ?? null,
      sourceTimestampSec: input.sourceTimestampSec ?? null,
      cardType: input.cardType ?? 'recall',
      frontMd: input.frontMd.trim(),
      backMd: input.backMd.trim(),
      rubric: input.rubric ?? [],
      status: input.status ?? 'active',
      ...fsrsInit,
      retrievability: computeRetrievabilityPct(fsrsInit, nowMs),
    };
  },

  async approveCards(
    db: AppDatabase,
    userId: string,
    cardIds: string[],
    nowMs = Date.now(),
  ): Promise<number> {
    if (cardIds.length === 0) return 0;
    const owned = await db
      .select({ id: cards.id })
      .from(cards)
      .where(and(eq(cards.userId, userId), inArray(cards.id, cardIds)));
    if (owned.length === 0) return 0;

    await db
      .update(cards)
      .set({ status: 'active', dueAt: nowMs, updatedAt: nowMs })
      .where(
        and(
          eq(cards.userId, userId),
          inArray(
            cards.id,
            owned.map((c) => c.id),
          ),
        ),
      );
    return owned.length;
  },

  async deleteCard(db: AppDatabase, userId: string, cardId: string): Promise<boolean> {
    const existing = await db
      .select({ id: cards.id })
      .from(cards)
      .where(and(eq(cards.userId, userId), eq(cards.id, cardId)))
      .limit(1);
    if (!existing[0]) return false;
    await db.delete(cards).where(and(eq(cards.userId, userId), eq(cards.id, cardId)));
    return true;
  },

  async updateCardContent(
    db: AppDatabase,
    userId: string,
    cardId: string,
    patch: { frontMd: string; backMd: string; rubric: string[]; resetLeech?: boolean },
    nowMs = Date.now(),
  ): Promise<CardDTO | null> {
    const existing = await db
      .select()
      .from(cards)
      .where(and(eq(cards.userId, userId), eq(cards.id, cardId)))
      .limit(1);
    const current = existing[0];
    if (!current) return null;

    const nextStatus = patch.resetLeech && current.status === 'leech' ? 'active' : current.status;
    await db
      .update(cards)
      .set({
        frontMd: patch.frontMd.trim(),
        backMd: patch.backMd.trim(),
        rubricJson: JSON.stringify(patch.rubric),
        status: nextStatus,
        dueAt: patch.resetLeech ? nowMs : current.dueAt,
        updatedAt: nowMs,
      })
      .where(and(eq(cards.userId, userId), eq(cards.id, cardId)));

    return this.getCard(db, userId, cardId, nowMs);
  },

  async getFolderRetentionHistory(
    db: AppDatabase,
    userId: string,
    folderId: string,
    days = 14,
    nowMs = Date.now(),
  ): Promise<RetentionHistoryPoint[]> {
    const cutoff = nowMs - days * 86_400_000;
    const [logs, folderCards] = await Promise.all([
      db
        .select({
          rating: reviewLogs.rating,
          aiScore: reviewLogs.aiScore,
          reviewedAt: reviewLogs.reviewedAt,
        })
        .from(reviewLogs)
        .where(
          and(
            eq(reviewLogs.userId, userId),
            eq(reviewLogs.folderId, folderId),
            gte(reviewLogs.reviewedAt, cutoff),
          ),
        ),
      db
        .select()
        .from(cards)
        .where(and(eq(cards.userId, userId), eq(cards.folderId, folderId))),
    ]);

    const byDay = new Map<string, { sum: number; count: number }>();
    const ratingToPct = (r: number) => (r === 1 ? 28 : r === 2 ? 66 : r === 3 ? 88 : 99);

    for (const l of logs) {
      const key = new Date(l.reviewedAt).toISOString().slice(0, 10);
      const pct = typeof l.aiScore === 'number' ? l.aiScore : ratingToPct(l.rating);
      const prev = byDay.get(key) ?? { sum: 0, count: 0 };
      prev.sum += pct;
      prev.count += 1;
      byDay.set(key, prev);
    }

    const active = folderCards.filter((c) => c.status === 'active' || c.status === 'leech');
    const liveMean =
      active.length > 0
        ? Math.round(
            active.reduce((acc, c) => acc + computeRetrievabilityPct(c, nowMs), 0) / active.length,
          )
        : 100;

    const todayKey = new Date(nowMs).toISOString().slice(0, 10);
    const points: RetentionHistoryPoint[] = [...byDay.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, agg]) => ({
        date,
        retentionPct: Math.round(agg.sum / Math.max(1, agg.count)),
        reviews: agg.count,
      }));

    // Ensure today's live FSRS retention snapshot is always plotted at the right edge
    const last = points[points.length - 1];
    if (!last || last.date !== todayKey) {
      points.push({ date: todayKey, retentionPct: liveMean, reviews: 0 });
    } else {
      last.retentionPct = liveMean;
    }

    // If a brand-new folder only has 1 point, include an initial baseline point for clean line rendering
    if (points.length === 1) {
      const yesterday = new Date(nowMs - 86_400_000).toISOString().slice(0, 10);
      points.unshift({ date: yesterday, retentionPct: Math.min(100, liveMean + 4), reviews: 0 });
    }

    return points;
  },

  async recordReview(
    db: AppDatabase,
    userId: string,
    input: {
      cardId: string;
      rating: 1 | 2 | 3 | 4;
      userAnswerText?: string;
      aiScore?: number;
      aiFeedback?: string;
      durationMs?: number;
    },
    nowMs = Date.now(),
  ) {
    const found = await db
      .select()
      .from(cards)
      .where(and(eq(cards.userId, userId), eq(cards.id, input.cardId)))
      .limit(1);
    const card = found[0];
    if (!card) return null;

    const next = scheduleCardReview(card, input.rating, nowMs);
    const nextStatus = next.isLeech ? 'leech' : 'active';

    await db
      .update(cards)
      .set({
        status: nextStatus,
        dueAt: next.dueAt,
        stability: next.stability,
        difficulty: next.difficulty,
        elapsedDays: next.elapsedDays,
        scheduledDays: next.scheduledDays,
        reps: next.reps,
        lapses: next.lapses,
        fsrsState: next.fsrsState,
        lastReviewAt: next.lastReviewAt,
        updatedAt: nowMs,
      })
      .where(and(eq(cards.userId, userId), eq(cards.id, card.id)));

    await db
      .update(folders)
      .set({ lastReviewedAt: nowMs, updatedAt: nowMs })
      .where(and(eq(folders.userId, userId), eq(folders.id, card.folderId)));

    await db.insert(reviewLogs).values({
      id: randomId('rev'),
      userId,
      cardId: card.id,
      folderId: card.folderId,
      rating: input.rating,
      userAnswerText: input.userAnswerText ?? null,
      aiScore: input.aiScore ?? null,
      aiFeedback: input.aiFeedback ?? null,
      durationMs: input.durationMs ?? 0,
      reviewedAt: nowMs,
    });

    return {
      cardId: card.id,
      nextDueAt: next.dueAt,
      scheduledDays: next.scheduledDays,
      stability: next.stability,
      isLeech: next.isLeech,
      retrievabilityAfter: next.retrievabilityAfter,
    };
  },

  async getReviewActivityStats(db: AppDatabase, userId: string, nowMs = Date.now()) {
    const startOfToday = new Date(nowMs);
    startOfToday.setUTCHours(0, 0, 0, 0);
    const thirtyDaysAgo = nowMs - 30 * 86_400_000;

    const logs = await db
      .select({ reviewedAt: reviewLogs.reviewedAt })
      .from(reviewLogs)
      .where(and(eq(reviewLogs.userId, userId), gte(reviewLogs.reviewedAt, thirtyDaysAgo)));

    const reviewedToday = logs.filter((l) => l.reviewedAt >= startOfToday.getTime()).length;
    const dayKeys = new Set(
      logs.map((l) => new Date(l.reviewedAt).toISOString().slice(0, 10)),
    );

    let streakDays = 0;
    const cursor = new Date(nowMs);
    for (let i = 0; i < 31; i++) {
      const key = cursor.toISOString().slice(0, 10);
      if (dayKeys.has(key)) {
        streakDays++;
        cursor.setUTCDate(cursor.getUTCDate() - 1);
      } else if (i === 0) {
        // Still allow yesterday's active streak before today's first review
        cursor.setUTCDate(cursor.getUTCDate() - 1);
      } else {
        break;
      }
    }

    return { reviewedToday, streakDays };
  },

  async listQuizSessions(db: AppDatabase, userId: string, folderId?: string): Promise<QuizSessionDTO[]> {
    const conds = [eq(quizSessions.userId, userId)];
    if (folderId) conds.push(eq(quizSessions.folderId, folderId));
    const [rows, userFolders] = await Promise.all([
      db
        .select()
        .from(quizSessions)
        .where(and(...conds))
        .orderBy(desc(quizSessions.createdAt))
        .limit(30),
      db.select().from(folders).where(eq(folders.userId, userId)),
    ]);
    const fMap = new Map(userFolders.map((f) => [f.id, f.name]));
    return rows.map((q) => ({
      id: q.id,
      folderId: q.folderId,
      folderName: q.folderId ? fMap.get(q.folderId) : 'All Folders',
      triggerType: q.triggerType as QuizSessionDTO['triggerType'],
      mode: q.mode as QuizSessionDTO['mode'],
      title: q.title,
      questions: safeJsonParse<QuizQuestion[]>(q.questionsJson, []),
      answers: safeJsonParse<QuizAnswer[]>(q.answersJson, []),
      scorePct: q.scorePct,
      completedAt: q.completedAt,
      createdAt: q.createdAt,
    }));
  },

  async getQuizSession(db: AppDatabase, userId: string, quizId: string): Promise<QuizSessionDTO | null> {
    const rows = await db
      .select()
      .from(quizSessions)
      .where(and(eq(quizSessions.userId, userId), eq(quizSessions.id, quizId)))
      .limit(1);
    const q = rows[0];
    if (!q) return null;
    const f = q.folderId ? await this.getFolder(db, userId, q.folderId) : null;
    return {
      id: q.id,
      folderId: q.folderId,
      folderName: f?.name ?? 'All Folders',
      triggerType: q.triggerType as QuizSessionDTO['triggerType'],
      mode: q.mode as QuizSessionDTO['mode'],
      title: q.title,
      questions: safeJsonParse<QuizQuestion[]>(q.questionsJson, []),
      answers: safeJsonParse<QuizAnswer[]>(q.answersJson, []),
      scorePct: q.scorePct,
      completedAt: q.completedAt,
      createdAt: q.createdAt,
    };
  },

  async listImportTokens(db: AppDatabase, userId: string) {
    return db
      .select({
        id: importTokens.id,
        label: importTokens.label,
        prefix: importTokens.prefix,
        lastUsedAt: importTokens.lastUsedAt,
        createdAt: importTokens.createdAt,
      })
      .from(importTokens)
      .where(eq(importTokens.userId, userId))
      .orderBy(desc(importTokens.createdAt));
  },

  async deleteImportToken(db: AppDatabase, userId: string, tokenId: string): Promise<boolean> {
    const found = await db
      .select({ id: importTokens.id })
      .from(importTokens)
      .where(and(eq(importTokens.userId, userId), eq(importTokens.id, tokenId)))
      .limit(1);
    if (!found[0]) return false;
    await db
      .delete(importTokens)
      .where(and(eq(importTokens.userId, userId), eq(importTokens.id, tokenId)));
    return true;
  },

  async updateUserPreferences(
    db: AppDatabase,
    userId: string,
    patch: Partial<{
      name: string;
      dailyNewCardCap: number;
      decayThreshold: number;
      theme: 'paper' | 'studio';
      encryptedGeminiKey: string | null;
      geminiKeyLast4: string | null;
    }>,
    nowMs = Date.now(),
  ) {
    await db
      .update(users)
      .set({ ...patch, updatedAt: nowMs })
      .where(eq(users.id, userId));
    const rows = await db.select().from(users).where(eq(users.id, userId)).limit(1);
    return rows[0] ?? null;
  },
};
