/** What each kind of work usually took, in milliseconds, before this device has seen any itself. */
export const USUAL = {
  advise: 6_000,
  bring: 25_000,
  lesson: 11_000,
  anatomy: 9_000,
  game: 9_000,
  videos: 5_000,
  watch: 24_000,
  recall: 14_000,
  grade: 4_000,
  speech: 4_000,
  quiz: 15_000,
  verify: 15_000,
  reexplain: 6_000,
  upload: 40_000,
  ask: 5_000,
  tidy: 7_000,
} as const;
export type Work = keyof typeof USUAL;

export const isTime = (ms: unknown): ms is number => typeof ms === 'number' && Number.isFinite(ms) && ms > 0;

/** The middle of the last few, so that one stuck request does not spoil the next estimate. */
export function typical(work: Work, past: unknown): number {
  const times = (Array.isArray(past) ? past : []).filter(isTime).sort((a, b) => a - b);
  return times.length > 0 ? times[Math.floor((times.length - 1) / 2)] : USUAL[work];
}

/** An estimate: 90% when it has taken as long as usual, then slower and slower. Only being done is 100%. */
export function percentAt(elapsed: number, expected: number): number {
  const t = Math.max(0, elapsed) / Math.max(1, expected);
  return Math.floor(t <= 1 ? t * 90 : 99 - 9 * Math.exp(1 - t) + 1e-9);
}

export function leftWords(ms: number): string {
  if (ms <= 0) return 'taking longer than usual';
  if (ms < 7_500) return 'a few seconds left';
  if (ms < 57_500) return `about ${Math.max(10, Math.round(ms / 10_000) * 10)} seconds left`;
  const minutes = Math.max(1, Math.round(ms / 60_000));
  return `about ${minutes} ${minutes === 1 ? 'minute' : 'minutes'} left`;
}

export interface Part {
  expected: number;
  state: 'waiting' | 'making' | 'ready' | 'failed';
  startedAt?: number;
}

/** Several parts as one number. Parts being made run side by side, and those still waiting come after them. */
export function together(parts: Part[], now: number): { percent: number; left: number } {
  const all = parts.reduce((sum, p) => sum + p.expected, 0) || 1;
  let done = 0;
  let side = 0;
  let after = 0;
  for (const p of parts) {
    const spent = p.state === 'making' ? now - (p.startedAt ?? now) : 0;
    if (p.state === 'ready' || p.state === 'failed') done += p.expected * 100;
    else if (p.state === 'making') {
      done += p.expected * percentAt(spent, p.expected);
      side = Math.max(side, p.expected - spent);
    } else after = Math.max(after, p.expected);
  }
  return { percent: Math.floor(done / all), left: side + after };
}
