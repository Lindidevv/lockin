import type { DomainId } from '../../shared/brand';
import type { KnowledgeGraph } from '../../shared/graph';
import { seeded } from './fibres';

/** Half-sizes of the space inside the folded shell, in scene units: front to back, height, side to side. */
const ROOM = [1.42, 0.78, 0.98] as const;
const CENTRE = [-0.02, 0.14, 0] as const;

/** The deep end of each subject's region, matching where its topics sit on the surface. */
const HOME: Record<DomainId, [number, number, number]> = {
  ai: [-0.98, 0.02, 0.42],
  cs: [-0.45, 0.5, 0.46],
  tech: [0.55, 0.52, 0.46],
  trading: [0.12, -0.36, 0.7],
  economy: [1.05, 0.0, 0.36],
  other: [-0.1, 0.1, 0.62],
};

export const hash = (s: string) => [...s].reduce((h, c) => Math.imul(h, 31) + c.charCodeAt(0), 7);

const reach = (x: number, y: number, z: number) =>
  Math.hypot((x - CENTRE[0]) / ROOM[0], (y - CENTRE[1]) / ROOM[1], (z - CENTRE[2]) / ROOM[2]);

export const insideCortex = (x: number, y: number, z: number) => reach(x, y, z) <= 1.001;

/**
 * Notes gather by topic inside their subject's region, then linked notes pull together while
 * crowded ones push apart. Seeded by id, so a mind looks the same on every visit.
 * Pauses after each step, so the caller can give the page a turn.
 */
export function* placingNotes(graph: KnowledgeGraph): Generator<void, Float32Array<ArrayBuffer>> {
  const n = graph.nodes.length;
  const pos = new Float32Array(n * 3);
  const home = new Float32Array(n * 3);
  const sizes = new Map<string, number>();
  for (const node of graph.nodes) sizes.set(node.folderId, (sizes.get(node.folderId) ?? 0) + 1);

  const contain = (i: number) => {
    const o = i * 3;
    const r = reach(pos[o], pos[o + 1], pos[o + 2]);
    if (r > 1) for (let c = 0; c < 3; c++) pos[o + c] = CENTRE[c] + (pos[o + c] - CENTRE[c]) / r;
  };

  graph.nodes.forEach((node, i) => {
    const f = seeded(hash(node.folderId));
    const side = f() > 0.5 ? 1 : -1;
    const base = HOME[node.domain] ?? HOME.other;
    const r = seeded(hash(node.id));
    const size = sizes.get(node.folderId)!;
    const spread = 0.18 + 0.95 * Math.min(1, Math.cbrt(size / 300));
    const u = r() * 2 - 1;
    const a = r() * Math.PI * 2;
    const d = Math.cbrt(r()) * spread;
    const ring = Math.sqrt(1 - u * u);
    // Big topics fill both hemispheres; small ones stay together on one side.
    const hemi = size > 60 && r() > 0.5 ? -side : side;
    const at = [
      base[0] + (f() - 0.5) * 0.34 + ring * Math.cos(a) * d * 1.25,
      base[1] + (f() - 0.5) * 0.3 + u * d * 0.9,
      base[2] * hemi + (f() - 0.5) * 0.2 + ring * Math.sin(a) * d,
    ];
    for (let c = 0; c < 3; c++) pos[i * 3 + c] = home[i * 3 + c] = at[c];
    contain(i);
  });

  const at = new Map(graph.nodes.map((node, i) => [node.id, i]));
  const edges = graph.edges
    .map(([a, b]) => [at.get(a) ?? -1, at.get(b) ?? -1])
    .filter(([a, b]) => a >= 0 && b >= 0);
  const degree = new Float32Array(n);
  for (const [a, b] of edges) {
    degree[a]++;
    degree[b]++;
  }

  // Fewer notes stand further apart, so a small mind and a large one both fill the room.
  const APART = Math.min(0.2, Math.max(0.09, 0.95 * Math.cbrt(2.3 / Math.max(1, n))));
  const CELL = APART * 1.1;
  for (let step = 0; step < 36; step++) {
    for (const [a, b] of edges) {
      const pull = 0.15 / Math.max(1, Math.min(degree[a], degree[b]));
      for (let c = 0; c < 3; c++) {
        const d = (pos[b * 3 + c] - pos[a * 3 + c]) * pull * 0.5;
        pos[a * 3 + c] += d / Math.max(1, degree[a] * 0.15);
        pos[b * 3 + c] -= d / Math.max(1, degree[b] * 0.15);
      }
    }
    // Only near neighbours push, found through a grid, so thousands of notes stay quick.
    const grid = new Map<number, number[]>();
    const cell = (i: number, dx = 0, dy = 0, dz = 0) =>
      (Math.floor(pos[i * 3] / CELL) + 64 + dx) * 16384 +
      (Math.floor(pos[i * 3 + 1] / CELL) + 64 + dy) * 128 +
      (Math.floor(pos[i * 3 + 2] / CELL) + 64 + dz);
    for (let i = 0; i < n; i++) {
      const k = cell(i);
      const g = grid.get(k);
      if (g) g.push(i);
      else grid.set(k, [i]);
    }
    for (let i = 0; i < n; i++) {
      for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) {
        for (const j of grid.get(cell(i, dx, dy, dz)) ?? []) {
          if (j <= i) continue;
          const x = pos[j * 3] - pos[i * 3];
          const y = pos[j * 3 + 1] - pos[i * 3 + 1];
          const z = pos[j * 3 + 2] - pos[i * 3 + 2];
          const d = Math.hypot(x, y, z) || 0.001;
          if (d > APART) continue;
          const f = ((APART - d) / d) * 0.22;
          pos[i * 3] -= x * f;
          pos[i * 3 + 1] -= y * f;
          pos[i * 3 + 2] -= z * f;
          pos[j * 3] += x * f;
          pos[j * 3 + 1] += y * f;
          pos[j * 3 + 2] += z * f;
        }
      }
    }
    for (let i = 0; i < n; i++) {
      for (let c = 0; c < 3; c++) pos[i * 3 + c] += (home[i * 3 + c] - pos[i * 3 + c]) * 0.03;
      contain(i);
    }
    yield;
  }
  return pos;
}

/** The same, all at once. */
export function placeNotes(graph: KnowledgeGraph) {
  const placing = placingNotes(graph);
  for (;;) {
    const step = placing.next();
    if (step.done) return step.value;
  }
}
