import { and, asc, desc, eq, gte, inArray, lte, notInArray } from 'drizzle-orm';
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
import { CATCH_ALL, categoryOf, nameKey } from '../shared/naming';
import { buildGraph, extractLinks, mentions, type KnowledgeGraph } from '../shared/graph';
import { NOTE_ORIGINS } from '../shared/types';
import type {
  CardDTO,
  FolderWithHealth,
  FormulaOrCode,
  KeyMoment,
  NoteAuthor,
  NoteDTO,
  NoteOrigin,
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

function toNote(n: typeof notes.$inferSelect): NoteDTO {
  return {
    id: n.id,
    folderId: n.folderId,
    authorType: n.authorType === 'ai_verified' || n.authorType === 'ai_summary' ? n.authorType : 'user',
    origin: NOTE_ORIGINS.find((o) => o === n.origin) ?? '',
    title: n.title,
    contentMd: n.contentMd,
    sourceIds: safeJsonParse<string[]>(n.sourceIdsJson, []),
    updatedAt: n.updatedAt,
  };
}

function safeJsonParse<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

const WATCH_LIMIT_MS = 10 * 60_000;

/** A video whose work was cut off would say "watching" for ever, so after a while it counts as failed. */
function watchState(s: typeof sources.$inferSelect): Pick<SourceDTO, 'status' | 'errorMessage'> {
  const stuck = (s.status === 'watching' || s.status === 'queued') && Date.now() - s.updatedAt > WATCH_LIMIT_MS;
  return stuck
    ? { status: 'failed', errorMessage: 'This stopped before it finished. Add the video again.' }
    : { status: s.status as SourceDTO['status'], errorMessage: s.errorMessage };
}

/** A category in the spelling already in use. */
function spelled(mine: (typeof folders.$inferSelect)[], category = ''): string {
  return mine.map(categoryOf).find((c) => nameKey(category) && nameKey(c) === nameKey(category)) ?? category.trim();
}

/** Notes you typed, pasted or took from a video join by themselves to notes they name. Others already know their links. */
const joinsByName = (origin: string) => !['', 'vault', 'lesson'].includes(origin);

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
        category: categoryOf(f),
        description: f.description,
        examAt: f.examAt,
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
    input: { name: string; domain: DomainId; category?: string; description?: string; parentId?: string | null },
    nowMs = Date.now(),
  ) {
    const id = randomId('fld');
    const row = {
      id,
      userId,
      parentId: input.parentId ?? null,
      name: input.name.trim(),
      domain: input.domain,
      category: (input.category ?? '').trim(),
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

  /** The topic something belongs in. Reuses one that means the same, and never renames or regroups it. */
  async topicFor(db: AppDatabase, userId: string, place: { topic: string; category?: string; domain: DomainId }) {
    const mine = await db.select().from(folders).where(eq(folders.userId, userId)).orderBy(asc(folders.createdAt));
    const name = place.topic.trim() || CATCH_ALL;
    const same = mine.find((f) => f.name.toLowerCase() === name.toLowerCase()) ?? mine.find((f) => nameKey(name) && nameKey(f.name) === nameKey(name));
    return same ?? this.createFolder(db, userId, { name, domain: place.domain, category: place.topic.trim() ? spelled(mine, place.category) : '' });
  },

  async setCategory(db: AppDatabase, userId: string, folderId: string, category: string): Promise<string | null> {
    const others = (await db.select().from(folders).where(eq(folders.userId, userId)).orderBy(asc(folders.createdAt))).filter((f) => f.id !== folderId);
    const as = spelled(others, category);
    const changed = await db.update(folders).set({ category: as }).where(and(eq(folders.userId, userId), eq(folders.id, folderId))).returning({ id: folders.id });
    return changed.length > 0 ? as : null;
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
    return rows.map(toNote);
  },

  async getNote(db: AppDatabase, userId: string, noteId: string): Promise<NoteDTO | null> {
    const rows = await db
      .select()
      .from(notes)
      .where(and(eq(notes.userId, userId), eq(notes.id, noteId)))
      .limit(1);
    return rows[0] ? toNote(rows[0]) : null;
  },

  async getGraph(db: AppDatabase, userId: string): Promise<KnowledgeGraph> {
    const [userFolders, rows] = await Promise.all([
      db.select().from(folders).where(eq(folders.userId, userId)),
      db
        .select({ id: notes.id, title: notes.title, folderId: notes.folderId, linksJson: notes.linksJson, origin: notes.origin })
        .from(notes)
        .where(eq(notes.userId, userId))
        .orderBy(asc(notes.createdAt), asc(notes.id)),
    ]);
    const byId = new Map(userFolders.map((f) => [f.id, f]));
    return buildGraph(
      rows.map((n) => ({
        id: n.id,
        title: n.title,
        folderId: n.folderId,
        folderName: byId.get(n.folderId)?.name ?? '',
        domain: (byId.get(n.folderId)?.domain ?? 'other') as DomainId,
        links: safeJsonParse<string[]>(n.linksJson, []),
        learned: n.origin === 'lesson',
      })),
    );
  },

  /**
   * Everything written or learned here, newest change first. Imported pages stay out: they came from the vault.
   * An empty origin is a starter note or one from before origins were kept, which may be an import too.
   */
  async listMadeHere(db: AppDatabase, userId: string, limit: number, offset: number) {
    const rows = await db
      .select({ note: notes, topic: folders.name, domain: folders.domain })
      .from(notes)
      .innerJoin(folders, eq(folders.id, notes.folderId))
      .where(and(eq(notes.userId, userId), notInArray(notes.origin, ['vault', ''])))
      .orderBy(desc(notes.updatedAt), asc(notes.id))
      .limit(limit)
      .offset(offset);
    return rows.map(({ note, topic, domain }) => ({ ...note, topic, domain, links: safeJsonParse<string[]>(note.linksJson, []) }));
  },

  async noteTitles(db: AppDatabase, userId: string): Promise<string[]> {
    return (await db.select({ title: notes.title }).from(notes).where(eq(notes.userId, userId))).map((n) => n.title);
  },

  /** Moves notes with the cards made from them. */
  async moveNotes(db: AppDatabase, userId: string, noteIds: string[], folderId: string): Promise<void> {
    await db
      .update(notes)
      .set({ folderId, updatedAt: Date.now() })
      .where(and(eq(notes.userId, userId), inArray(notes.id, noteIds)));
    await db.update(cards).set({ folderId }).where(and(eq(cards.userId, userId), inArray(cards.noteId, noteIds)));
  },

  async upsertNote(
    db: AppDatabase,
    userId: string,
    input: {
      id?: string;
      folderId: string;
      /** Only used for a new note; an edit never changes who wrote it or where it came from. */
      authorType: NoteAuthor;
      origin?: NoteOrigin;
      title: string;
      contentMd: string;
      sourceIds?: string[];
      contentHash?: string;
      /** Page names this note links to, on top of any [[links]] in its text. */
      links?: string[];
    },
    nowMs = Date.now(),
  ): Promise<NoteDTO | null> {
    const folder = await this.getFolder(db, userId, input.folderId);
    if (!folder) return null;

    const hash = input.contentHash ?? (await sha256Hex(`${input.title}\n${input.contentMd}`));
    const touchFolder = () =>
      db
        .update(folders)
        .set({ updatedAt: nowMs })
        .where(and(eq(folders.userId, userId), eq(folders.id, input.folderId)));

    if (input.id) {
      const [existing] = await db
        .select()
        .from(notes)
        .where(and(eq(notes.userId, userId), eq(notes.id, input.id)))
        .limit(1);
      if (!existing) return null;
      const named = joinsByName(existing.origin) ? mentions(input.contentMd, await this.noteTitles(db, userId), input.title) : [];
      // Links that came with an import are not in the text, so an edit adds to them.
      const kept = safeJsonParse<string[]>(existing.linksJson, []);
      const typed = new Set(extractLinks(existing.contentMd));
      const change = {
        title: input.title.trim(),
        contentMd: input.contentMd,
        sourceIdsJson: input.sourceIds ? JSON.stringify(input.sourceIds) : existing.sourceIdsJson,
        // An edit keeps the mark of the import it came from, so the same page is not imported again.
        contentHash: input.contentHash ?? existing.contentHash,
        linksJson: JSON.stringify([
          ...new Set([...kept.filter((l) => !typed.has(l)), ...(input.links ?? []), ...named, ...extractLinks(input.contentMd)]),
        ]),
        // A fresh import starts over as untouched. See findUntouchedVaultNote.
        createdAt: input.contentHash ? nowMs : existing.createdAt,
        updatedAt: nowMs,
      };
      await db.update(notes).set(change).where(and(eq(notes.userId, userId), eq(notes.id, input.id)));
      await touchFolder();
      return toNote({ ...existing, ...change });
    }

    // Importing the same page twice keeps the first copy.
    if (input.contentHash) {
      const dup = await this.findNoteByHash(db, userId, input.folderId, input.contentHash);
      if (dup) return dup;
    }

    const named = joinsByName(input.origin ?? '') ? mentions(input.contentMd, await this.noteTitles(db, userId), input.title) : [];
    const linksJson = JSON.stringify([...new Set([...(input.links ?? []), ...named, ...extractLinks(input.contentMd)])]);
    const row = {
      id: randomId('nte'),
      userId,
      folderId: input.folderId,
      authorType: input.authorType,
      origin: input.origin ?? '',
      title: input.title.trim(),
      contentMd: input.contentMd,
      sourceIdsJson: JSON.stringify(input.sourceIds ?? []),
      contentHash: hash,
      linksJson,
      createdAt: nowMs,
      updatedAt: nowMs,
    };
    await db.insert(notes).values(row);
    await touchFolder();
    return toNote(row);
  },

  async findNoteByHash(db: AppDatabase, userId: string, folderId: string, hash: string): Promise<NoteDTO | null> {
    const rows = await db
      .select()
      .from(notes)
      .where(and(eq(notes.userId, userId), eq(notes.folderId, folderId), eq(notes.contentHash, hash)))
      .limit(1);
    return rows[0] ? toNote(rows[0]) : null;
  },

  /** The imported copy of a page, if nobody has edited it here since. */
  async findUntouchedVaultNote(db: AppDatabase, userId: string, folderId: string, title: string): Promise<string | null> {
    const rows = await db
      .select({ id: notes.id })
      .from(notes)
      .where(
        and(
          eq(notes.userId, userId),
          eq(notes.folderId, folderId),
          eq(notes.origin, 'vault'),
          eq(notes.title, title.trim()),
          eq(notes.createdAt, notes.updatedAt),
        ),
      )
      .limit(1);
    return rows[0]?.id ?? null;
  },

  async setNoteLinks(db: AppDatabase, userId: string, noteId: string, links: string[]): Promise<void> {
    await db
      .update(notes)
      .set({ linksJson: JSON.stringify([...new Set(links)]) })
      .where(and(eq(notes.userId, userId), eq(notes.id, noteId)));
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
      ...watchState(s),
      summaryMd: s.summaryMd,
      keyMoments: safeJsonParse<KeyMoment[]>(s.keyMomentsJson, []),
      formulasOrCode: safeJsonParse<FormulaOrCode[]>(s.formulasOrCodeJson, []),
      transcriptExcerpt: s.transcriptExcerpt,
      createdAt: s.createdAt,
    }));
  },

  async listCards(
    db: AppDatabase,
    userId: string,
    opts?: { folderId?: string; folderIds?: string[]; noteId?: string; status?: CardDTO['status'][]; dueOnly?: boolean; limit?: number },
    nowMs = Date.now(),
  ): Promise<CardDTO[]> {
    const conditions = [eq(cards.userId, userId)];
    if (opts?.folderId) conditions.push(eq(cards.folderId, opts.folderId));
    if (opts?.folderIds) conditions.push(inArray(cards.folderId, opts.folderIds));
    if (opts?.noteId) conditions.push(eq(cards.noteId, opts.noteId));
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
        variantsJson: c.variantsJson,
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
      ...watchState(s),
      summaryMd: s.summaryMd,
      keyMoments: safeJsonParse<KeyMoment[]>(s.keyMomentsJson, []),
      formulasOrCode: safeJsonParse<FormulaOrCode[]>(s.formulasOrCodeJson, []),
      transcriptExcerpt: s.transcriptExcerpt,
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
      /** The learned note this tests, and other ways to ask it. */
      noteId?: string;
      variantsJson?: string;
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
      noteId: input.noteId ?? null,
      variantsJson: input.variantsJson ?? '',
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
        // Written from the old wording, so they are written again.
        variantsJson: '',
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
      missed?: string[];
      submission?: string;
      durationMs?: number;
      /** The answer was picked from options, not said. */
      recognised?: boolean;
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

    if (input.submission) {
      const [saved] = await db.select({ id: reviewLogs.id }).from(reviewLogs).where(and(eq(reviewLogs.userId, userId), eq(reviewLogs.submission, input.submission))).limit(1);
      if (saved)
        return { cardId: card.id, nextDueAt: card.dueAt, scheduledDays: card.scheduledDays, stability: card.stability, isLeech: card.status === 'leech', retrievabilityAfter: computeRetrievabilityPct(card, nowMs) };
    }

    const next = scheduleCardReview(card, input.rating, nowMs, input.recognised);
    const nextStatus = next.isLeech ? 'leech' : 'active';

    // All or nothing, so an answer that has to be sent again is never half saved.
    const setCard = db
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

    const setFolder = db
      .update(folders)
      .set({ lastReviewedAt: nowMs, updatedAt: nowMs })
      .where(and(eq(folders.userId, userId), eq(folders.id, card.folderId)));

    const addLog = db.insert(reviewLogs).values({
      id: randomId('rev'),
      userId,
      cardId: card.id,
      folderId: card.folderId,
      rating: input.rating,
      userAnswerText: input.userAnswerText ?? null,
      aiScore: input.aiScore ?? null,
      aiFeedback: input.aiFeedback ?? null,
      durationMs: input.durationMs ?? 0,
      missedJson: input.missed?.length ? JSON.stringify(input.missed) : '',
      submission: input.submission ?? null,
      reviewedAt: nowMs,
    });
    await db.batch([addLog, setCard, setFolder]);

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
