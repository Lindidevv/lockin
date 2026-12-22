import { isTime, typical, type Work } from '../../shared/progress';

const KEY = 'lockin-times';
const KEEP = 8;
/** Faster than any AI answers, so it was already made and says nothing about the next one. */
const INSTANT_MS = 700;
const running = new Map<Work, number[]>();

function read(): Partial<Record<Work, unknown>> {
  try {
    const all: unknown = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    return all && typeof all === 'object' ? all : {};
  } catch {
    return {};
  }
}

export const expected = (work: Work) => typical(work, read()[work]);
/** When the one being made now was started, even if the page asking was opened later. */
export const startedAt = (work: Work) => running.get(work)?.[0];

/** Remembers how long this took, so the next one can say how long is left. */
export function timed<T>(work: Work, doing: Promise<T>): Promise<T> {
  const start = Date.now();
  running.set(work, [...(running.get(work) ?? []), start]);
  const over = () => {
    const left = [...(running.get(work) ?? [])];
    left.splice(left.indexOf(start), 1);
    running.set(work, left);
  };
  return doing.then(
    (made) => {
      over();
      const took = Date.now() - start;
      if (took >= INSTANT_MS) {
        const all = read();
        const past = Array.isArray(all[work]) ? all[work].filter(isTime) : [];
        try {
          localStorage.setItem(KEY, JSON.stringify({ ...all, [work]: [...past, took].slice(-KEEP) }));
        } catch {
          // Storage is full or switched off. The usual times are used instead.
        }
      }
      return made;
    },
    (err) => {
      over();
      throw err;
    },
  );
}
