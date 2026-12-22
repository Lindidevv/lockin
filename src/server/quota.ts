import { and, eq, gte, inArray } from 'drizzle-orm';
import { quotaLedger } from '../db/schema';
import { PLAN_LIMITS, type PlanTier } from '../shared/brand';
import { randomId } from './crypto';
import type { AppDatabase } from './types';

export type QuotaAction = 'video_watch' | 'quiz_gen' | 'note_verify' | 'speech';

const WHAT: Record<QuotaAction, string> = { video_watch: 'videos', quiz_gen: 'AI lessons, games and quizzes', note_verify: 'AI checks', speech: 'recordings' };

const DAY_MS = 86_400_000;
const STALE_LOCK_MS = 10 * 60_000; // 10 min safety expiry for crashed jobs

export function getActionDailyLimit(plan: PlanTier, action: QuotaAction): number {
  const limits = PLAN_LIMITS[plan] ?? PLAN_LIMITS.free;
  if (action === 'video_watch') return limits.videoWatchesPerDay;
  if (action === 'quiz_gen') return limits.quizGensPerDay;
  if (action === 'speech') return limits.recordingsPerDay;
  return limits.noteVerifyPerDay;
}

export async function getDailyQuotaUsage(
  db: AppDatabase,
  userId: string,
  nowMs = Date.now(),
): Promise<{ videoWatchesUsed: number; quizGensUsed: number; noteVerifyUsed: number }> {
  const since = nowMs - DAY_MS;
  const rows = await db
    .select()
    .from(quotaLedger)
    .where(
      and(
        eq(quotaLedger.userId, userId),
        gte(quotaLedger.createdAt, since),
        inArray(quotaLedger.status, ['reserved', 'committed']),
      ),
    );

  let videoWatchesUsed = 0;
  let quizGensUsed = 0;
  let noteVerifyUsed = 0;
  for (const r of rows) {
    if (r.action === 'video_watch') videoWatchesUsed += r.costUnits;
    else if (r.action === 'quiz_gen') quizGensUsed += r.costUnits;
    else if (r.action === 'note_verify') noteVerifyUsed += r.costUnits;
  }
  return { videoWatchesUsed, quizGensUsed, noteVerifyUsed };
}

export interface ReserveQuotaResult {
  allowed: boolean;
  ledgerId?: string;
  reason?: string;
  used: number;
  limit: number;
}

/**
 * Reserves quota BEFORE running any Gemini call.
 * Enforces 1 concurrent video job per user even for BYOK/admin to prevent double-submit storms.
 */
export async function reserveQuota(
  db: AppDatabase,
  params: {
    userId: string;
    plan: PlanTier;
    action: QuotaAction;
    jobId: string;
    usingByok: boolean;
    costUnits?: number;
    nowMs?: number;
  },
): Promise<ReserveQuotaResult> {
  const nowMs = params.nowMs ?? Date.now();
  const costUnits = params.costUnits ?? 1;
  const limit = getActionDailyLimit(params.plan, params.action);
  const since = nowMs - DAY_MS;

  const recent = await db
    .select()
    .from(quotaLedger)
    .where(
      and(
        eq(quotaLedger.userId, params.userId),
        eq(quotaLedger.action, params.action),
        gte(quotaLedger.createdAt, since),
        inArray(quotaLedger.status, ['reserved', 'committed']),
      ),
    );

  // 1 concurrent active job lock for video_watch
  if (params.action === 'video_watch') {
    const activeLock = recent.find(
      (r) => r.status === 'reserved' && nowMs - r.createdAt < STALE_LOCK_MS,
    );
    if (activeLock) {
      return {
        allowed: false,
        reason: 'Another video is currently being analyzed. Wait for it to finish before starting a new one.',
        used: recent.reduce((acc, r) => acc + r.costUnits, 0),
        limit,
      };
    }
  }

  const used = recent.reduce((acc, r) => acc + r.costUnits, 0);

  if (!params.usingByok && used + costUnits > limit) {
    return {
      allowed: false,
      reason: `Daily limit reached: all ${limit} of your ${WHAT[params.action]} are used. More free up within 24 hours, or add your own Gemini key in Settings.`,
      used,
      limit,
    };
  }

  const ledgerId = randomId('ql');
  await db.insert(quotaLedger).values({
    id: ledgerId,
    userId: params.userId,
    action: params.action,
    costUnits: params.usingByok ? 0 : costUnits,
    status: 'reserved',
    jobId: params.jobId,
    createdAt: nowMs,
  });

  return {
    allowed: true,
    ledgerId,
    used: params.usingByok ? used : used + costUnits,
    limit,
  };
}

export async function commitQuota(
  db: AppDatabase,
  userId: string,
  jobId: string,
): Promise<void> {
  await db
    .update(quotaLedger)
    .set({ status: 'committed' })
    .where(and(eq(quotaLedger.userId, userId), eq(quotaLedger.jobId, jobId)));
}

export async function refundQuota(
  db: AppDatabase,
  userId: string,
  jobId: string,
): Promise<void> {
  await db
    .update(quotaLedger)
    .set({ status: 'refunded' })
    .where(and(eq(quotaLedger.userId, userId), eq(quotaLedger.jobId, jobId)));
}
