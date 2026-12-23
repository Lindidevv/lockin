import {
  createEmptyCard,
  fsrs,
  generatorParameters,
  Rating,
  State,
  type Card as FsrsCard,
  type Grade,
} from 'ts-fsrs';

const scheduler = fsrs(
  generatorParameters({
    enable_fuzz: true,
    enable_short_term: true,
    maximum_interval: 365,
  }),
);

export const LEECH_LAPSES_THRESHOLD = 6;
const DAY_MS = 86_400_000;
const SECOND_STEP_MS = 9.5 * 60_000;

export interface StoredCardFsrs {
  dueAt: number;
  stability: number;
  difficulty: number;
  elapsedDays: number;
  scheduledDays: number;
  reps: number;
  lapses: number;
  fsrsState: number;
  lastReviewAt: number | null;
}

export function initialFsrsState(nowMs = Date.now()): StoredCardFsrs {
  const blank = createEmptyCard(new Date(nowMs));
  return {
    dueAt: blank.due.getTime(),
    stability: blank.stability,
    difficulty: blank.difficulty,
    elapsedDays: blank.elapsed_days,
    scheduledDays: blank.scheduled_days,
    reps: blank.reps,
    lapses: blank.lapses,
    fsrsState: blank.state,
    lastReviewAt: null,
  };
}

/**
 * How far a card is through its learning steps. New cards wait one minute, then ten, then leave for
 * days. The step is not stored, so it is read back from how long the card was told to wait.
 */
function learningStep(stored: StoredCardFsrs): number {
  if (stored.fsrsState !== State.Learning || !stored.lastReviewAt) return 0;
  return stored.dueAt - stored.lastReviewAt >= SECOND_STEP_MS ? 1 : 0;
}

function toFsrsCard(stored: StoredCardFsrs): FsrsCard {
  return {
    due: new Date(stored.dueAt),
    stability: stored.stability,
    difficulty: stored.difficulty,
    elapsed_days: stored.elapsedDays,
    scheduled_days: stored.scheduledDays,
    learning_steps: learningStep(stored),
    reps: stored.reps,
    lapses: stored.lapses,
    state: stored.fsrsState as State,
    last_review: stored.lastReviewAt ? new Date(stored.lastReviewAt) : undefined,
  };
}

export function toGrade(rating: number): Grade {
  if (rating <= 1) return Rating.Again;
  if (rating === 2) return Rating.Hard;
  if (rating === 3) return Rating.Good;
  return Rating.Easy;
}

/**
 * Computes exact FSRS-5 forgetting-curve retrievability (0..100).
 * Brand-new unreviewed cards return 100 when not overdue, or 80 if waiting > 3 days.
 */
export function computeRetrievabilityPct(
  card: StoredCardFsrs,
  nowMs = Date.now(),
): number {
  if (card.reps === 0 || card.stability <= 0 || !card.lastReviewAt) {
    const overdueDays = Math.max(0, (nowMs - card.dueAt) / DAY_MS);
    return Math.round(Math.max(55, 92 - overdueDays * 5));
  }
  const elapsedDays = Math.max(0, (nowMs - card.lastReviewAt) / DAY_MS);
  // FSRS-5 power-law forgetting curve: R(t, S) = (1 + (19/81) * t / S) ^ (-0.5)
  const factor = 19 / 81;
  const r = Math.pow(1 + (factor * elapsedDays) / Math.max(0.05, card.stability), -0.5);
  return Math.round(Math.max(0, Math.min(100, r * 100)));
}

export interface ScheduledResult extends StoredCardFsrs {
  isLeech: boolean;
  retrievabilityAfter: number;
}

export function scheduleCardReview(
  stored: StoredCardFsrs,
  rating: 1 | 2 | 3 | 4,
  nowMs = Date.now(),
  /** Picked from what was on screen. That shows less than saying it, so it earns half the extra time. */
  recognised = false,
): ScheduledResult {
  const current = toFsrsCard(stored);
  const grade = toGrade(rating);
  const outcome = scheduler.next(current, new Date(nowMs), grade);
  const nextCard = outcome.card;

  const updated: StoredCardFsrs = {
    dueAt: nextCard.due.getTime(),
    stability: Number(nextCard.stability.toFixed(4)),
    difficulty: Number(nextCard.difficulty.toFixed(4)),
    elapsedDays: Math.max(0, Math.round(nextCard.elapsed_days)),
    scheduledDays: Math.max(0, Math.round(nextCard.scheduled_days)),
    reps: nextCard.reps,
    lapses: nextCard.lapses,
    fsrsState: nextCard.state,
    lastReviewAt: nowMs,
  };

  const wait = updated.dueAt - nowMs;
  if (recognised && rating >= 3 && wait >= DAY_MS) {
    updated.stability = Number(((Math.min(stored.stability, updated.stability) + updated.stability) / 2).toFixed(4));
    updated.dueAt = nowMs + Math.max(DAY_MS, Math.round(wait / 2));
    updated.scheduledDays = Math.max(1, Math.round(updated.scheduledDays / 2));
  }

  return {
    ...updated,
    isLeech: updated.lapses >= LEECH_LAPSES_THRESHOLD,
    retrievabilityAfter: computeRetrievabilityPct(updated, nowMs),
  };
}

/**
 * Credits a weekly or decay quiz answer back into FSRS intervals
 * so quizzes reduce daily review backlog instead of duplicating it.
 */
export function mapQuizScoreToRating(scorePct: number): 1 | 2 | 3 | 4 {
  if (scorePct < 55) return 1;
  if (scorePct < 75) return 2;
  if (scorePct < 92) return 3;
  return 4;
}

export function computeFolderDecayStats(
  activeCards: StoredCardFsrs[],
  lastReviewedAt: number | null,
  decayThreshold: number,
  nowMs = Date.now(),
): {
  meanRetrievability: number;
  dueCards: number;
  daysSinceReview: number | null;
  decayAlert: boolean;
} {
  if (activeCards.length === 0) {
    return {
      meanRetrievability: 100,
      dueCards: 0,
      daysSinceReview: lastReviewedAt
        ? Math.floor((nowMs - lastReviewedAt) / DAY_MS)
        : null,
      decayAlert: false,
    };
  }

  let sumR = 0;
  let dueCards = 0;
  let latestReview = lastReviewedAt ?? 0;

  for (const c of activeCards) {
    sumR += computeRetrievabilityPct(c, nowMs);
    if (c.dueAt <= nowMs) dueCards++;
    if (c.lastReviewAt && c.lastReviewAt > latestReview) {
      latestReview = c.lastReviewAt;
    }
  }

  const meanRetrievability = Math.round(sumR / activeCards.length);
  const daysSinceReview =
    latestReview > 0 ? Math.floor((nowMs - latestReview) / DAY_MS) : null;
  const thresholdPct = Math.round(decayThreshold * 100);
  const decayAlert =
    meanRetrievability < thresholdPct ||
    (daysSinceReview !== null && daysSinceReview >= 7 && dueCards > 0);

  return { meanRetrievability, dueCards, daysSinceReview, decayAlert };
}
