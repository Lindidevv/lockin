import { describe, expect, it } from 'vitest';
import { mixOptions } from '../src/shared/game';
import { SAMPLE_GAME } from '../src/shared/sample-game';

describe('the last question of a game', () => {
  const t = SAMPLE_GAME.transfer!;
  const mixed = Array.from({ length: 60 }, (_, i) => mixOptions({ ...SAMPLE_GAME, title: `Topic ${i}` }).transfer!);

  it('keeps the same options and still points at the right one', () => {
    for (const m of mixed) {
      expect([...m.options].sort()).toEqual([...t.options].sort());
      expect(m.options[m.answer]).toBe(t.options[t.answer]);
    }
  });

  it('puts the right answer in every place, not always first', () => {
    for (const place of [0, 1, 2]) expect(mixed.filter((m) => m.answer === place).length).toBeGreaterThan(8);
  });

  it('leaves a game without a last question alone', () => {
    const plain = { ...SAMPLE_GAME, transfer: undefined };
    expect(mixOptions(plain)).toEqual(plain);
  });
});
