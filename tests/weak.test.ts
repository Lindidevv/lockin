import { describe, expect, it } from 'vitest';
import { weakSpots } from '../src/shared/weak';

const run = (cardId: string, ratings: number[], missed: string[] = []) => ratings.map((rating, i) => ({ cardId, rating, reviewedAt: i, missed: rating <= 2 ? missed : [] }));

describe('weak spots', () => {
  it('names a card that keeps slipping, with what was left out', () => {
    expect(weakSpots(run('a', [3, 1, 2], ['the hash function']))).toEqual([{ cardId: 'a', misses: 2, of: 3, missed: ['the hash function'] }]);
  });
  it('does not call one slip a weak spot', () => {
    expect(weakSpots(run('a', [3, 3, 1]))).toEqual([]);
  });
  it('lets a card go after two good answers in a row', () => {
    expect(weakSpots(run('a', [1, 1, 3]))).toHaveLength(1);
    expect(weakSpots(run('a', [1, 1, 3, 3]))).toEqual([]);
  });
  it('only looks at the last few answers, worst first', () => {
    expect(weakSpots([...run('old', [1, 1, 3, 3, 3, 3, 2]), ...run('half', [3, 1, 3, 1]), ...run('bad', [1, 1])]).map((s) => s.cardId)).toEqual(['bad', 'half']);
  });
});
