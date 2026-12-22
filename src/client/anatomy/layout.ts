import type { AnatomySpec } from '../../shared/anatomy';
import type { Plan, Point3 } from './iso-kit';
import { PAD, PAD_HEIGHT, screenAt } from './machines';

/** Centre to centre between two pads that sit side by side. */
const PITCH = 104;
/** How tall the tallest machine stands. */
const TALL = 78;

export interface Placed {
  /** Where the pad's centre stands, by piece id. */
  at: Map<string, Point3>;
  /** Where each name is pinned, on screen: the front corner, or a side one when a machine stands in front. */
  tag: Map<string, [number, number]>;
  plate: Plan;
  round: boolean;
  view: { x: number; y: number; w: number; h: number };
}

function spots(spec: AnatomySpec): Point3[] {
  const n = spec.pieces.length;
  if (spec.layout === 'loop' || spec.layout === 'hub') {
    const around = spec.layout === 'hub' ? n - 1 : n;
    const radius = Math.max(spec.layout === 'hub' ? PITCH * 1.12 : 0, PITCH / (2 * Math.sin(Math.PI / Math.max(3, around))));
    // Starts at the back and goes clockwise as seen on screen.
    const circle = Array.from({ length: around }, (_, i): Point3 => {
      const a = -Math.PI * 0.75 + (i / around) * Math.PI * 2;
      return [radius * Math.cos(a), radius * Math.sin(a), 0];
    });
    return spec.layout === 'hub' ? [[0, 0, 0], ...circle] : circle;
  }
  const columns = n <= 4 ? Math.ceil(n / 2) + (n === 3 ? 1 : 0) : Math.ceil(n / 2);
  return Array.from({ length: n }, (_, i): Point3 => {
    const row = Math.floor(i / columns);
    const step = i % columns;
    // Each row turns back on the one before, so neighbours in the order stay neighbours on the plate.
    const column = row % 2 ? columns - 1 - step : step;
    if (spec.layout === 'levels') return [-column * PITCH, -row * PITCH, i * 15];
    return [column * PITCH, row * PITCH, 0];
  });
}

export function place(spec: AnatomySpec): Placed {
  const raw = spots(spec);
  const mid = (k: 0 | 1) => (Math.min(...raw.map((p) => p[k])) + Math.max(...raw.map((p) => p[k]))) / 2;
  const round = spec.layout === 'loop' || spec.layout === 'hub';
  const [mx, my] = round ? [0, 0] : [mid(0), mid(1)];
  const list = raw.map(([x, y, z]): Point3 => [x - mx, y - my, z]);
  const reach = (k: 0 | 1) => Math.max(...list.map((p) => Math.abs(p[k]))) - PAD.x + 20;
  const [rx, ry] = [reach(0), reach(1)];
  const far = Math.max(...list.map((p) => Math.hypot(p[0], p[1]))) + PAD.w * 0.71;
  const plate = round ? { x: -far, y: -far, w: far * 2, d: far * 2, r: far } : { x: -rx, y: -ry, w: rx * 2, d: ry * 2 + 8, r: 16 };
  const edge: [number, number][] = round
    ? Array.from({ length: 24 }, (_, i) => [far * Math.cos((i / 12) * Math.PI), far * Math.sin((i / 12) * Math.PI)])
    : [plate.x, plate.x + plate.w].flatMap((x) => [plate.y, plate.y + plate.d].map((y): [number, number] => [x, y]));

  const ends = PAD.w - 4;
  const flat = list.map((p) => screenAt([p[0], p[1], 0]));
  const tags = list.map(([px, py, pz], i): [number, number] => {
    const hidden = round && flat.some(([ox, oy], j) => j !== i && Math.abs(ox - flat[i][0]) < 60 && oy > flat[i][1] && oy - flat[i][1] < 110);
    const right = flat[i][0] > 0;
    const corner: [number, number] = hidden ? (right ? [ends, 0] : [0, ends]) : [ends, ends];
    return screenAt([px + PAD.x + corner[0], py + PAD.y + corner[1], pz - PAD_HEIGHT]);
  });

  const points = [
    ...edge.flatMap(([x, y]) => [screenAt([x, y, -PAD_HEIGHT]), screenAt([x, y, -PAD_HEIGHT - 24])]),
    ...list.map(([x, y, z]) => screenAt([x, y, z + TALL + 14])),
  ];
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  const x = Math.min(...xs) - 6;
  const y = Math.min(...ys) - 6;
  return {
    at: new Map(spec.pieces.map((p, i) => [p.id, list[i]])),
    tag: new Map(spec.pieces.map((p, i) => [p.id, tags[i]])),
    plate,
    round,
    view: { x, y, w: Math.max(...xs) + 6 - x, h: Math.max(...ys) + 6 - y },
  };
}
