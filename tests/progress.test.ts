import { describe, expect, it } from 'vitest';
import { leftWords, percentAt, together, typical } from '../src/shared/progress';

describe('progress of something the AI is making', () => {
  it('moves steadily, and never says it is finished before it is', () => {
    expect(percentAt(0, 10_000)).toBe(0);
    expect(percentAt(5_000, 10_000)).toBe(45);
    expect(percentAt(10_000, 10_000)).toBe(90);
    expect(percentAt(15_000, 10_000)).toBeGreaterThan(90);
    expect(percentAt(10_000_000, 10_000)).toBe(99);
  });

  it('expects what the last ones took, ignoring one odd wait', () => {
    expect(typical('lesson', [8_000, 9_000, 600_000])).toBe(9_000);
    expect(typical('lesson', [])).toBeGreaterThan(1_000);
    expect(typical('lesson', ['x', null, -4] as never)).toBe(typical('lesson', []));
  });

  it('says how long is left in plain words', () => {
    expect(leftWords(42_000)).toBe('about 40 seconds left');
    expect(leftWords(3_000)).toBe('a few seconds left');
    expect(leftWords(100_000)).toBe('about 2 minutes left');
    expect(leftWords(-1)).toBe('taking longer than usual');
  });

  it('adds up parts that are made at the same time, then the one made last', () => {
    const now = 100_000;
    const parts = [
      { expected: 10_000, state: 'ready' as const },
      { expected: 20_000, state: 'making' as const, startedAt: now - 10_000 },
      { expected: 10_000, state: 'waiting' as const },
    ];
    expect(together(parts, now)).toEqual({ percent: 47, left: 20_000 });
    expect(together([{ expected: 5, state: 'ready' as const }], now)).toEqual({ percent: 100, left: 0 });
  });
});
