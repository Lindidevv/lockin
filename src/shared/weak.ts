/** One time a card was answered. */
export interface Answered {
  cardId: string;
  rating: number;
  reviewedAt: number;
  missed: string[];
}
export interface WeakSpot {
  cardId: string;
  /** How many of the last few answers slipped. */
  misses: number;
  of: number;
  /** What the answers left out, most often first. */
  missed: string[];
}

const LOOK_BACK = 5;
const slipped = (a: Answered) => a.rating <= 2;

/** Cards that keep going wrong. Two good answers in a row and a card is no longer one of them. */
export function weakSpots(answers: Answered[]): WeakSpot[] {
  const byCard = new Map<string, Answered[]>();
  for (const a of [...answers].sort((x, y) => y.reviewedAt - x.reviewedAt)) byCard.set(a.cardId, [...(byCard.get(a.cardId) ?? []), a]);
  const spots: WeakSpot[] = [];
  for (const [cardId, all] of byCard) {
    const recent = all.slice(0, LOOK_BACK);
    const misses = recent.filter(slipped).length;
    if (misses < 2 || !recent.slice(0, 2).some(slipped)) continue;
    const times = new Map<string, number>();
    for (const point of recent.flatMap((a) => a.missed)) times.set(point, (times.get(point) ?? 0) + 1);
    spots.push({ cardId, misses, of: recent.length, missed: [...times].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([p]) => p) });
  }
  return spots.sort((a, b) => b.misses / b.of - a.misses / a.of || b.misses - a.misses);
}

/** One weak card as the page shows it. */
export interface WeakCard extends WeakSpot {
  title: string;
  folderName: string;
}
