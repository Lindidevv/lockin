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

/** The day something happened, in the student's own time. The year is left out while it is still this one. */
export function onDay(at: number, now = Date.now()): string {
  const day = new Date(at);
  if (day.toDateString() === new Date(now).toDateString()) return 'today';
  return day.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', ...(day.getFullYear() !== new Date(now).getFullYear() && { year: 'numeric' }) });
}
