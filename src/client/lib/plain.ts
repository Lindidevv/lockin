/** Card text for a one-line list, without the Markdown marks. */
export const plain = (md: string) =>
  md
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[*`#>]|(?<!\w)_|_(?!\w)/g, '')
    .replace(/\s+/g, ' ')
    .trim();

/** When something comes back, the way a person would say it. */
export function whenNext(dueAt: number, now = Date.now()): string {
  const midnight = (ms: number) => new Date(ms).setHours(0, 0, 0, 0);
  const days = Math.round((midnight(dueAt) - midnight(now)) / 86_400_000);
  if (days <= 0) return 'later today';
  if (days === 1) return 'tomorrow';
  if (days < 45) return `in ${days} days`;
  return `in ${Math.round(days / 30)} months`;
}
