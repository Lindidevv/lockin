import { describe, expect, it } from 'vitest';
import {
  computeFolderDecayStats,
  computeRetrievabilityPct,
  initialFsrsState,
  LEECH_LAPSES_THRESHOLD,
  mapQuizScoreToRating,
  scheduleCardReview,
} from '../src/server/fsrs';

const DAY_MS = 86_400_000;

describe('an answer that was only recognised', () => {
  const now = Date.UTC(2026, 0, 10);
  const held = { ...initialFsrsState(now - 10 * 86_400_000), stability: 10, difficulty: 5, reps: 3, fsrsState: 2, scheduledDays: 10, dueAt: now, lastReviewAt: now - 10 * 86_400_000 };

  it('comes back sooner than one said in your own words, but later than before', () => {
    const said = scheduleCardReview(held, 3, now);
    const picked = scheduleCardReview(held, 3, now, true);
    expect(picked.stability).toBeLessThan(said.stability);
    expect(picked.stability).toBeGreaterThan(held.stability);
    expect(picked.dueAt - now).toBeLessThan((said.dueAt - now) * 0.7);
    expect(picked.dueAt - now).toBeGreaterThanOrEqual(86_400_000);
    expect(picked.lapses).toBe(held.lapses);
  });

  it('changes nothing about one that was missed', () => {
    expect(scheduleCardReview(held, 1, now, true).stability).toBe(scheduleCardReview(held, 1, now).stability);
  });

  it('still lets a new card through its first short steps', () => {
    const fresh = initialFsrsState(now);
    expect(scheduleCardReview(fresh, 3, now, true).dueAt).toBe(scheduleCardReview(fresh, 3, now).dueAt);
  });
});

describe('FSRS-5 forgetting curve & decay radar', () => {
  it('progresses intervals cleanly on Good reviews and decays over elapsed days', () => {
    const t0 = Date.UTC(2026, 5, 1);
    const blank = initialFsrsState(t0);
    const r1 = scheduleCardReview(blank, 3, t0);
    expect(r1.reps).toBe(1);
    expect(r1.stability).toBeGreaterThan(0);

    const immediatelyAfter = computeRetrievabilityPct(r1, t0);
    const twoWeeksLater = computeRetrievabilityPct(r1, t0 + 14 * DAY_MS);
    expect(immediatelyAfter).toBe(100);
    expect(twoWeeksLater).toBeLessThan(immediatelyAfter);
  });

  it('flags auto-decay alert when folder mean retrievability falls below threshold', () => {
    const t0 = Date.UTC(2026, 5, 1);
    const reviewed = scheduleCardReview(initialFsrsState(t0), 3, t0);
    const later = t0 + 30 * DAY_MS;

    const stats = computeFolderDecayStats([reviewed], t0, 0.75, later);
    expect(stats.meanRetrievability).toBeLessThan(75);
    expect(stats.decayAlert).toBe(true);
    expect(stats.dueCards).toBe(1);
    expect(stats.daysSinceReview).toBe(30);
  });

  it('marks a card as a leech after hitting the lapse threshold', () => {
    let now = Date.UTC(2026, 5, 1);
    // Graduate card into Review state (FSRS-5 increments lapses when a Review card is forgotten)
    let card = scheduleCardReview(initialFsrsState(now), 4, now);
    let isLeech = false;

    for (let i = 0; i < LEECH_LAPSES_THRESHOLD; i++) {
      now += 2 * DAY_MS;
      const lapsed = scheduleCardReview(card, 1, now); // Forget Review card -> lapse++
      isLeech = lapsed.isLeech;
      now += DAY_MS;
      card = scheduleCardReview(lapsed, 4, now); // Re-graduate to Review
    }
    expect(card.lapses).toBeGreaterThanOrEqual(LEECH_LAPSES_THRESHOLD);
    expect(isLeech).toBe(true);
  });

  it('maps quiz accuracy scores to FSRS ratings cleanly', () => {
    expect(mapQuizScoreToRating(30)).toBe(1);
    expect(mapQuizScoreToRating(68)).toBe(2);
    expect(mapQuizScoreToRating(85)).toBe(3);
    expect(mapQuizScoreToRating(96)).toBe(4);
  });
});

describe('learning steps', () => {
  const review = (ratings: (1 | 2 | 3 | 4)[]) => {
    let now = Date.UTC(2026, 5, 1);
    let card = initialFsrsState(now);
    return ratings.map((r) => {
      card = scheduleCardReview(card, r, now);
      const days = (card.dueAt - now) / 86_400_000;
      now = card.dueAt;
      return days;
    });
  };

  it('lets a card rated Good leave the ten minute step and wait longer each time', () => {
    const gaps = review([3, 3, 3, 3]);
    expect(gaps[0]).toBeLessThan(0.02);
    expect(gaps[1]).toBeGreaterThanOrEqual(1);
    expect(gaps[2]).toBeGreaterThan(gaps[1]);
    expect(gaps[3]).toBeGreaterThan(gaps[2]);
  });

  it('starts the steps again after Again', () => {
    const gaps = review([3, 1, 3, 3]);
    expect(gaps[1]).toBeLessThan(0.002);
    expect(gaps[2]).toBeLessThan(0.02);
    expect(gaps[3]).toBeGreaterThanOrEqual(1);
  });
});
