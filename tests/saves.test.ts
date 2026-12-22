import { describe, expect, it } from 'vitest';
import { backgroundSaves } from '../src/client/lib/saves';

describe('saving answers in the background', () => {
  it('does not finish before every answer is saved', async () => {
    const saves = backgroundSaves();
    const done: string[] = [];
    let release = () => {};
    saves.add(() => new Promise<void>((ok) => (release = () => ok())).then(() => void done.push('slow')));
    saves.add(async () => void done.push('quick'));
    const all = saves.settle();
    await Promise.resolve();
    release();
    expect(await all).toBe(0);
    expect(done).toEqual(['quick', 'slow']);
  });

  it('counts what failed and saves only that again', async () => {
    const saves = backgroundSaves();
    const tries = { good: 0, bad: 0 };
    saves.add(async () => void tries.good++);
    saves.add(async () => {
      if (++tries.bad === 1) throw new Error('offline');
    });
    expect(await saves.settle()).toBe(1);
    saves.retry();
    expect(await saves.settle()).toBe(0);
    expect(tries).toEqual({ good: 1, bad: 2 });
  });

  it('saves at once, without the check, when the page is going away', async () => {
    const saves = backgroundSaves();
    let saved: string | null = 'not yet';
    saves.add(async () => {
      saved = await saves.inTime(new Promise<string>(() => {}), 60_000);
    });
    await Promise.resolve();
    await Promise.resolve();
    saves.hurry();
    expect(await saves.settle()).toBe(0);
    expect(saved).toBeNull();
  });

  it('uses a check that comes in time and goes on without one that fails', async () => {
    const saves = backgroundSaves();
    expect(await saves.inTime(Promise.resolve('good'), 1000)).toBe('good');
    expect(await saves.inTime(Promise.reject(new Error('busy')), 1000)).toBeNull();
    expect(await saves.inTime(undefined, 1000)).toBeNull();
  });

  it('says at once that something was not saved', async () => {
    const seen: number[] = [];
    const saves = backgroundSaves((n) => seen.push(n));
    saves.add(async () => {
      throw new Error('offline');
    });
    await saves.settle();
    expect(seen).toEqual([1]);
  });
});
