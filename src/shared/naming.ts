import { DOMAINS } from './brand';

/** Short forms people and models use for the same subject. */
const SHORT: Record<string, string> = {
  cs: 'computer science',
  ai: 'artificial intelligence',
  ml: 'machine learning',
  maths: 'math',
  mathematics: 'math',
  econ: 'economics',
  bio: 'biology',
  os: 'operating system',
  db: 'database',
};
const FILLER = new Set(['and', 'the', 'of']);
const single = (w: string) => (w.length < 4 || /(ss|us|is)$/.test(w) ? w : w.endsWith('ies') ? `${w.slice(0, -3)}y` : w.replace(/s$/, ''));

/** Two names with the same key are the same topic or category, however they were written. */
export function nameKey(name: string): string {
  const words = name
    .toLowerCase()
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .split(/[^\p{L}\p{N}+#]+/u)
    .filter(Boolean)
    .flatMap((w) => (Object.hasOwn(SHORT, w) ? SHORT[w] : w).split(' '));
  const kept = words.filter((w) => !FILLER.has(w));
  return (kept.length > 0 ? kept : words).map(single).join(' ');
}

/** Where a lesson goes when nothing says what it is about. */
export const CATCH_ALL = 'Learned';

/** The category a topic is shown under. Topics from before categories fall back to their subject. */
export const categoryOf = (topic: { category?: string; domain: string }): string =>
  topic.category || (DOMAINS.find((d) => d.id === topic.domain)?.label ?? 'General');

/** The names already in use, each once, in the spelling that came first. */
export function distinctNames(names: string[]): string[] {
  const seen = new Map<string, string>();
  for (const name of names) if (name && !seen.has(nameKey(name))) seen.set(nameKey(name), name);
  return [...seen.values()];
}
