import { BufferAttribute, BufferGeometry, Color, Vector3 } from 'three';

export function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface Strand {
  points: Vector3[];
  from: number;
  to: number;
  /** Distance travelled from the cell body at the first and last point, so pulses run outward through branches. */
  start: number;
  end: number;
}

interface GrowOptions {
  length: number;
  radius: number;
  depth: number;
  wander: number;
  start?: number;
}

/** Grows one dendrite: a wandering strand that thins and splits until it runs out of depth. */
export function grow(rand: () => number, origin: Vector3, heading: Vector3, o: GrowOptions, out: Strand[] = []): Strand[] {
  const steps = 9;
  const p = origin.clone();
  const d = heading.clone().normalize();
  const start = o.start ?? 0;
  const points = [p.clone()];
  for (let i = 0; i < steps; i++) {
    d.x += (rand() - 0.5) * o.wander;
    d.y += (rand() - 0.5) * o.wander;
    d.z += (rand() - 0.5) * o.wander;
    d.normalize();
    p.addScaledVector(d, o.length / steps);
    points.push(p.clone());
  }
  const tip = o.radius * (o.depth > 0 ? 0.6 : 0.12);
  const end = start + o.length;
  out.push({ points, from: o.radius, to: tip, start, end });
  if (o.depth > 0) {
    const forks = rand() > 0.72 ? 3 : 2;
    for (let i = 0; i < forks; i++) {
      const next = d.clone();
      next.x += (rand() - 0.5) * 1.5;
      next.y += (rand() - 0.5) * 1.5;
      next.z += (rand() - 0.5) * 1.5;
      grow(
        rand,
        p,
        next,
        { ...o, length: o.length * (0.6 + rand() * 0.3), radius: tip, depth: o.depth - 1, start: end },
        out,
      );
    }
  }
  return out;
}

/** Collects strands from many cells into one camera-facing ribbon geometry (one draw call). */
export class FibreBuilder {
  private pos: number[] = [];
  private tan: number[] = [];
  private shape: number[] = [];
  private cell: number[] = [];
  private col: number[] = [];
  private idx: number[] = [];

  add(strands: Strand[], color: Color, glow: number, cellId: number, phase: number) {
    for (const s of strands) {
      const n = s.points.length;
      const base = this.pos.length / 3;
      for (let i = 0; i < n; i++) {
        const p = s.points[i];
        const a = s.points[Math.max(0, i - 1)];
        const b = s.points[Math.min(n - 1, i + 1)];
        const k = i / (n - 1);
        const r = s.from + (s.to - s.from) * k;
        const u = s.start + (s.end - s.start) * k;
        for (const side of [-1, 1]) {
          this.pos.push(p.x, p.y, p.z);
          this.tan.push(b.x - a.x, b.y - a.y, b.z - a.z);
          this.shape.push(side, r, u);
          this.cell.push(cellId, glow, phase);
          this.col.push(color.r, color.g, color.b);
        }
        if (i < n - 1) {
          const q = base + i * 2;
          this.idx.push(q, q + 1, q + 2, q + 1, q + 3, q + 2);
        }
      }
    }
  }

  build(): BufferGeometry {
    const g = new BufferGeometry();
    const attr = (a: number[], n: number) => new BufferAttribute(new Float32Array(a), n);
    g.setAttribute('position', attr(this.pos, 3));
    g.setAttribute('aTangent', attr(this.tan, 3));
    g.setAttribute('aShape', attr(this.shape, 3));
    g.setAttribute('aCell', attr(this.cell, 3));
    g.setAttribute('aColor', attr(this.col, 3));
    g.setIndex(this.idx);
    return g;
  }
}
