/** Saves that nobody has to wait for. What fails is kept, so it can be saved again and is never lost quietly. */
export function backgroundSaves(onFailed: (count: number) => void = () => {}) {
  const going = new Set<Promise<void>>();
  const waiting = new Set<() => void>();
  let failed: (() => Promise<void>)[] = [];
  function add(work: () => Promise<void>) {
    const run: Promise<void> = Promise.resolve()
      .then(work)
      .catch(() => {
        failed.push(work);
        onFailed(failed.length);
      })
      .finally(() => going.delete(run));
    going.add(run);
  }
  return {
    add,
    /** What the AI says, if it says it in time. An answer is saved without it rather than not at all. */
    inTime<T>(check: Promise<T | null> | undefined, ms: number): Promise<T | null> {
      if (!check) return Promise.resolve(null);
      return new Promise((ok) => {
        const give = (value: T | null) => {
          clearTimeout(timer);
          waiting.delete(stop);
          ok(value);
        };
        const stop = () => give(null);
        const timer = setTimeout(stop, ms);
        waiting.add(stop);
        check.then(give, stop);
      });
    },
    /** The page is going away: save now, with whatever is there. */
    hurry() {
      [...waiting].forEach((stop) => stop());
    },
    /** Waits for everything under way, and says how many could not be saved. */
    async settle(): Promise<number> {
      while (going.size > 0) await Promise.all(going);
      return failed.length;
    },
    retry() {
      const again = failed;
      failed = [];
      if (again.length > 0) onFailed(0);
      again.forEach(add);
    },
  };
}
