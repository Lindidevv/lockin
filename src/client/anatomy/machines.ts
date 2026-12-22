import type { Machine } from '../../shared/anatomy';
import {
  corners,
  cylinder,
  depthOf,
  dotGrid,
  dotsSvg,
  haloOf,
  insetPlan,
  iso,
  knurl,
  lineOnTop,
  lineSvg,
  planOutline,
  pointsAt,
  radialTicks,
  ring,
  segment,
  sideArc,
  sideRing,
  sideSeam,
  slabOf,
  solidSvg,
  topTicks,
  type Plan,
  type Point3,
  type Projection,
  type SolidStyle,
  type Tone,
} from './iso-kit';

/** Every machine is drawn once around the origin of its own pad, then moved into place. */
export const P: Projection = { origin: [0, 0], scale: 1 };

type Style = SolidStyle & { bevel?: number };
const plan = (x: number, y: number, w: number, d: number, r = 1.2): Plan => ({ x, y, w, d, r });
const slab = (at: Plan, z: number, h: number, { bevel = 0.5, ...style }: Style = {}) => solidSvg(slabOf(at, z, h, P, 5, bevel), { tone: 'mid', ...style });
const drum = (x: number, y: number, r: number, z: number, h: number, { bevel = 0, ...style }: Style = {}) =>
  solidSvg(cylinder(x, y, r, z, h, P, r > 8 ? 48 : 28, bevel), { tone: 'mid', ...style });
const line = (d: string, tone: Tone | 'lit' = 'lo') => lineSvg(d, { tone });
const dots = (points: Point3[], size = 0.7, tone: Tone = 'mid') => dotsSvg(pointsAt(points, P), { size, tone });
const screws = (at: Plan, inset: number, z: number) => dots(corners(at, inset).map(([x, y]) => [x, y, z] as Point3), 0.6);
/** A part that moves while its machine is working. The stylesheet decides how far. */
const moving = (how: 'press' | 'lift' | 'slide' | 'pulse' | 'fall', body: string) => `<g class="mv" data-move="${how}">${body}</g>`;
/** Horizontal rules on a face that looks along +y, edge to edge. */
const rulesY = (x0: number, x1: number, y: number, heights: number[]) => heights.map((z) => segment([x0, y, z], [x1, y, z], P)).join('');

function bricks(axis: 'x' | 'y', from: number, to: number, face: number, z0: number, z1: number, row: number, length: number): string {
  const at = (along: number, z: number): Point3 => (axis === 'x' ? [along, face, z] : [face, along, z]);
  let d = '';
  for (let z = z0, i = 0; z < z1 - 0.01; z += row, i++) {
    if (i > 0) d += segment(at(from, z), at(to, z), P);
    for (let a = from + (i % 2 ? length / 2 : length); a < to - 1; a += length) d += segment(at(a, z), at(a, Math.min(z + row, z1)), P);
  }
  return d;
}

const DRAW: Record<Machine, () => string> = {
  // A chest of drawers with the middle one open.
  store() {
    const body = plan(-24, -20, 48, 30, 2);
    const front = (y: number, z: number, lit = false) =>
      slab(plan(-21, y, 42, 2, 0.6), z, 13, { tone: lit ? 'hi' : 'mid', lit, bevel: 0.3 }) +
      slab(plan(-6, y + 2, 12, 2, 0.8), z + 6, 2.2, { tone: 'hi', bevel: 0 });
    const open = plan(-20, 10, 40, 15, 0.6);
    return [
      ...corners(body, 4).map(([x, y]) => drum(x, y, 2.6, 0, 4, { tone: 'lo' })),
      slab(body, 4, 50, { tone: 'hi', bevel: 1.2, inner: line(sideSeam(body, 49, P, 5), 'faint') }),
      line(planOutline(insetPlan(body, 3), 54, P)),
      drum(-12, -8, 4.5, 54, 7, { crease: 'lo' }) + drum(-12, -8, 5.2, 61, 1.6) + slab(plan(2, -12, 14, 10, 1), 54, 3) + slab(plan(3.5, -11, 12, 9, 1), 57, 2.4),
      front(10, 6),
      moving(
        'slide',
        slab(open, 21, 11, { bevel: 0 }) +
          line(planOutline(insetPlan(open, 1.4), 32, P)) +
          [-14, -8, -2, 4, 10].map((x, i) => slab(plan(x, 12.5, 2, 10, 0.4), 31, i === 2 ? 5 : 2.4, { bevel: 0, lit: i === 2, tone: 'mid' })).join('') +
          front(25, 20.5, true),
      ),
      front(10, 38),
    ].join('');
  },

  // A sieve on legs. Big grains stay on the mesh, small ones fall into the pan.
  filter() {
    const tray = plan(-27, -27, 54, 54, 3);
    const mesh = insetPlan(tray, 5);
    const m0 = mesh.x;
    const m1 = mesh.x + mesh.w;
    let net = '';
    for (let a = m0 + 5.5; a < m1 - 1; a += 5.5) net += lineOnTop([a, m0], [a, m1], 41, P) + lineOnTop([m0, a], [m1, a], 41, P);
    const leg = (x: number, y: number) => drum(x, y, 2.4, 0, 32) + drum(x, y, 3.4, 0, 2, { tone: 'lo' });
    const pan = plan(-18, -18, 36, 36, 4);
    return [
      leg(-22, -22),
      leg(22, -22),
      leg(-22, 22),
      slab(pan, 0, 6, { tone: 'mid', bevel: 1 }),
      line(planOutline(insetPlan(pan, 2.4), 6, P)),
      dotsSvg(dotGrid(-9, -9, 5, 5, 4.5, 6, P), { size: 0.9, tone: 'hi' }),
      moving('fall', dots([[-6, 4, 28], [3, -3, 24], [8, 8, 27], [-2, 10, 18], [9, -4, 16]], 1.1, 'hi')),
      leg(22, 22),
      slab(tray, 32, 9, { tone: 'hi', lit: true, bevel: 1, inner: line(sideSeam(tray, 35, P, 5), 'faint') }),
      line(planOutline(mesh, 41, P, 5), 'mid'),
      line(net),
      drum(-9, -8, 5, 41, 5, { tone: 'hi', bevel: 1.4 }),
      drum(9, -6, 4, 41, 4, { bevel: 1.2 }),
      drum(-3, 9, 5.6, 41, 6, { tone: 'hi', bevel: 1.6 }),
    ].join('');
  },

  // A control desk: a dial, three buttons and one big lever.
  control() {
    const foot = plan(-19, -13, 38, 28, 2);
    const desk = plan(-28, -20, 56, 42, 3);
    const t = radialTicks(-13, 0, 10, 24, 6, 34, [1.6, 3], P);
    return [
      slab(plan(-23, -17, 46, 36, 2), 0, 4, { tone: 'lo' }),
      slab(foot, 4, 22, { bevel: 0.4, inner: line(rulesY(-19, 19, 15, [10, 14, 18]), 'faint') }),
      slab(desk, 26, 8, { tone: 'hi', bevel: 1.4 }),
      line(planOutline(insetPlan(desk, 3), 34, P)),
      drum(-13, 0, 11.5, 34, 1.6, { crease: 'lo' }),
      line(t.minor.replace(/^$/, ''), 'lo'),
      line(t.major, 'mid'),
      drum(-13, 0, 4.6, 35.6, 5, { tone: 'hi' }) + line(knurl(-13, 0, 4.6, 35.6, 40.6, 24, P)) + line(lineOnTop([-13, 0], [-9.2, 0], 40.6, P), 'lit'),
      slab(plan(5, -14, 17, 13, 2), 34, 2),
      moving('press', drum(13, -8, 1.7, 36, 20, { crease: 'none' }) + drum(13, -8, 4.6, 55, 7, { tone: 'hi', lit: true, bevel: 1.6 })),
      ...[4, 12, 20].map((x, i) => drum(x, 12, 3, 34, i === 1 ? 1.6 : 3, { tone: 'hi' })),
      screws(desk, 5.5, 34),
    ].join('');
  },

  // A press: the ram comes down and the block under it takes a new shape.
  make() {
    const bed = plan(-27, -18, 54, 36, 3);
    const post = (x: number) => drum(x, 0, 5, 12, 3, { tone: 'lo' }) + drum(x, 0, 3.2, 15, 38);
    const crown = plan(-28, -13, 56, 26, 3);
    return [
      slab(bed, 0, 12, { tone: 'hi', bevel: 1.4, inner: line(sideSeam(bed, 4, P, 5), 'faint') }),
      line(planOutline(insetPlan(bed, 3.4), 12, P)),
      post(-20),
      slab(plan(-10, -9, 20, 18, 1.4), 12, 3),
      slab(plan(-6.5, -6, 13, 12, 1), 15, 7, { tone: 'hi', lit: true, bevel: 1 }),
      moving('press', slab(plan(-13, -11, 26, 22, 2), 31, 8, { tone: 'hi', bevel: 1 }) + drum(0, 0, 4, 39, 16, { crease: 'none' }) + line(sideArc(0, 0, 4, 46, P), 'faint')),
      post(20),
      slab(crown, 53, 9, { tone: 'hi', bevel: 1.4 }),
      line(planOutline(insetPlan(crown, 3), 62, P)),
      drum(0, 0, 7, 62, 5, { bevel: 0.8 }) + line(knurl(0, 0, 7, 62, 67, 32, P)),
      screws(crown, 5.5, 62),
    ].join('');
  },

  // A belt with parcels riding along it.
  carry() {
    const frame = plan(-34, -13, 68, 26, 2);
    const belt = insetPlan(frame, 3);
    let ribs = '';
    for (let x = belt.x + 5; x < belt.x + belt.w - 1; x += 5) ribs += lineOnTop([x, belt.y], [x, belt.y + belt.d], 25, P);
    const parcel = (x: number, size: number, h: number, lit = false) => {
      const at = plan(x, -size / 2, size, size, 1);
      return slab(at, 25, h, { tone: 'hi', lit, bevel: 0.6 }) + line(lineOnTop([x + size / 2, -size / 2 + 0.6], [x + size / 2, size / 2 - 0.6], 25 + h, P), 'mid');
    };
    return [
      ...[-28, 24].flatMap((x) => [-9, 6].map((y) => slab(plan(x, y, 4, 4, 0.6), 0, 18, { tone: 'lo', bevel: 0 }))),
      slab(frame, 17, 8, { tone: 'hi', bevel: 0.6 }),
      dots([-28, -14, 0, 14, 28].map((x) => [x, 13, 21] as Point3), 1.1, 'hi'),
      line(planOutline(belt, 25, P), 'mid'),
      line(ribs, 'lo'),
      moving('slide', parcel(-24, 13, 11) + parcel(-4, 15, 15, true) + parcel(17, 10, 8)),
    ].join('');
  },

  // A gate between two pillars, with the bars half raised.
  guard() {
    const pillar = (x: number) =>
      slab(plan(x - 2, -10, 16, 20, 1.4), 0, 5, { tone: 'lo' }) +
      slab(plan(x, -8, 12, 16, 1), 5, 44, { tone: 'hi', bevel: 0.5, inner: line(bricks('x', x, x + 12, 8, 5, 49, 7.4, 8) + bricks('y', -8, 8, x + 12, 5, 49, 7.4, 8), 'faint') }) +
      slab(plan(x - 1.5, -9.5, 15, 19, 1.2), 49, 4, { tone: 'hi' });
    const bars = [-11, -5.5, 0, 5.5, 11].map((x) => drum(x, 0, 1.3, 14, 36, { tone: 'hi', crease: 'none' })).join('');
    const rail = (z: number) => slab(plan(-15, -1.6, 30, 3.2, 0.6), z, 2.6, { tone: 'hi', lit: true, bevel: 0 });
    return [pillar(-29), moving('lift', rail(18) + bars + rail(27) + rail(38)), slab(plan(-17, -5, 34, 10, 1), 47, 8, { tone: 'hi', bevel: 0.6 }), pillar(17)].join('');
  },

  // A gauge on a stand, its needle on a reading.
  sense() {
    const foot = plan(-18, -18, 36, 36, 6);
    const t = radialTicks(0, 0, 21, 50, 5, 45, [2, 4], P);
    return [
      slab(foot, 0, 5, { bevel: 1 }),
      line(planOutline(insetPlan(foot, 3), 5, P)),
      screws(foot, 6, 5),
      drum(0, 0, 8, 5, 3),
      drum(0, 0, 4.4, 8, 26, { crease: 'none' }) + line(sideArc(0, 0, 4.4, 16, P) + sideArc(0, 0, 4.4, 19, P), 'faint'),
      drum(0, 0, 24.5, 34, 11, { tone: 'hi', lit: true, bevel: 1.2 }) + line(knurl(0, 0, 24.5, 36, 41, 72, P)),
      line(ring(0, 0, 21.8, 45, P, 60), 'mid'),
      line(t.minor, 'lo') + line(t.major, 'mid'),
      moving('pulse', line(segment([5, 5, 45.2], [-6, -15, 45.2], P), 'lit')),
      drum(0, 0, 2.4, 45, 2, { tone: 'hi' }),
    ].join('');
  },

  // An engine: finned cylinder on top, flywheel on the side.
  power() {
    const block = plan(-28, -17, 52, 34, 3);
    const fins = Array.from({ length: 6 }, (_, i) => drum(-7, 0, 10, 24 + i * 5, 2.4, { tone: 'lo', crease: 'none' }) + drum(-7, 0, 14, 26.4 + i * 5, 2.6, { tone: 'hi', crease: 'none' })).join('');
    const spokes = [0, 1, 2, 3, 4, 5].map((i) => {
      const a = (i / 6) * Math.PI * 2 + 0.2;
      return segment([29, 3.4 * Math.cos(a), 17 + 3.4 * Math.sin(a)], [29, 10 * Math.cos(a), 17 + 10 * Math.sin(a)], P);
    });
    return [
      slab(plan(-31, -20, 60, 40, 3), 0, 4, { tone: 'lo' }),
      slab(block, 4, 20, { tone: 'hi', bevel: 1.2, inner: line(sideSeam(block, 10, P, 5), 'faint') }),
      line(planOutline(insetPlan(block, 3), 24, P)),
      fins,
      moving('press', drum(-7, 0, 9, 56, 5, { tone: 'hi', lit: true, bevel: 1 }) + drum(-7, 0, 2, 61, 8, { crease: 'none' }) + drum(-7, 0, 3, 67, 3, { tone: 'hi' })),
      drum(15, -4, 5, 24, 9, { bevel: 0.6 }) + line(sideArc(15, -4, 5, 28, P), 'faint'),
      slab(plan(24, -13, 5, 26, 1), 5, 25, { tone: 'mid', bevel: 0 }),
      line(sideRing([29, 0, 17], 11.4, 'x', P, 40), 'hi') + line(sideRing([29, 0, 17], 10, 'x', P, 40), 'mid') + line(spokes.join(''), 'mid') + line(sideRing([29, 0, 17], 3.4, 'x', P, 20), 'hi'),
    ].join('');
  },

  // A rack of cards with one pulled up to be read.
  record() {
    const tray = plan(-28, -21, 56, 42, 3);
    const card = (y: number, lift: number, lit = false) => {
      const top = 36 + lift;
      return (
        slab(plan(-21, y, 42, 2.4, 0.6), 7 + lift, 29, { tone: lit ? 'hi' : 'mid', lit, bevel: 0 }) +
        line(rulesY(-21, 21, y + 2.4, [top - 7]), lit ? 'mid' : 'faint') +
        slab(plan(-18 + ((y + 20) % 24), y, 10, 2.4, 0.4), top, 3, { tone: lit ? 'hi' : 'mid', lit, bevel: 0 })
      );
    };
    return [
      slab(tray, 0, 7, { tone: 'hi', bevel: 1.2, inner: line(sideSeam(tray, 3, P, 5), 'faint') }),
      slab(plan(-27, -19, 4, 36, 0.8), 7, 14, { bevel: 0.3 }),
      card(-15, 0),
      card(-9, 0),
      moving('lift', card(-3, 13, true)),
      card(3, 0),
      card(9, 0),
      slab(plan(23, -19, 4, 36, 0.8), 7, 14, { bevel: 0.3 }),
      slab(plan(-27, 15, 54, 3, 0.8), 7, 9, { tone: 'hi', bevel: 0.3 }),
      slab(plan(-9, 18, 18, 1, 0.4), 9, 5, { tone: 'mid', bevel: 0 }),
    ].join('');
  },

  // A radio mast, sending.
  signal() {
    const box = plan(-17, -17, 34, 34, 3);
    return [
      slab(plan(-22, -22, 44, 44, 4), 0, 4, { tone: 'lo' }),
      slab(box, 4, 17, { tone: 'hi', bevel: 1.2, inner: line(rulesY(-17, 17, 17, [9, 12, 15]), 'faint') }),
      line(planOutline(insetPlan(box, 3), 21, P)),
      screws(box, 5.5, 21),
      line(segment([-11, -11, 21], [0, 0, 47], P) + segment([11, -11, 21], [0, 0, 47], P), 'mid'),
      drum(0, 0, 4.4, 21, 3),
      drum(0, 0, 1.9, 24, 42, { tone: 'hi', crease: 'none' }),
      line(segment([-11, 11, 21], [0, 0, 47], P) + segment([11, 11, 21], [0, 0, 47], P), 'mid'),
      drum(0, 0, 3, 46, 2.4, { tone: 'hi' }),
      drum(0, 0, 4.4, 66, 6, { tone: 'hi', lit: true, bevel: 1.6 }),
      moving('pulse', line(ring(0, 0, 11, 69, P, 40), 'lit') + line(ring(0, 0, 18, 69, P, 48), 'hi') + line(ring(0, 0, 25, 69, P, 56), 'mid')),
    ].join('');
  },

  // A vise closing two different blocks into one.
  join() {
    const bed = plan(-32, -11, 62, 22, 2);
    const jaw = (x: number) => slab(plan(x, -15, 7, 30, 1), 10, 24, { tone: 'hi', bevel: 0.8 });
    return [
      ...[-26, 20].map((x) => slab(plan(x, -16, 8, 32, 1.4), 0, 5, { tone: 'lo' })),
      slab(bed, 4, 7, { tone: 'hi', bevel: 0.8 }),
      jaw(-30),
      slab(plan(-23, -10, 17, 20, 1), 11, 17, { tone: 'mid', bevel: 0.6 }) + dotsSvg(dotGrid(-19, -6, 4, 4, 4, 28, P), { size: 0.7, tone: 'mid' }),
      slab(plan(-6, -10, 17, 20, 1), 11, 17, { tone: 'hi', lit: true, bevel: 0.6 }) + line([-2, 2.5, 7].map((x) => lineOnTop([x, -9.4], [x, 9.4], 28, P)).join(''), 'mid'),
      moving('slide', jaw(11) + slab(plan(18, -2.4, 15, 4.8, 2), 19, 5, { bevel: 0, crease: 'none' }) + slab(plan(32, -12, 3, 24, 1.2), 20, 3, { tone: 'hi', bevel: 0 })),
    ].join('');
  },

  // Two sides of a wall with something kept safe inside.
  wall() {
    const a = plan(-30, -30, 60, 10, 0.8);
    const b = plan(-30, -20, 10, 50, 0.8);
    const teeth = (list: Plan[]) => list.map((at) => slab(at, 36, 7, { tone: 'hi', bevel: 0.4 })).join('');
    return [
      slab(a, 0, 36, { tone: 'hi', bevel: 0, inner: line(bricks('x', -20, 30, -20, 0, 36, 7.2, 12) + bricks('y', -30, -20, 30, 0, 36, 7.2, 12), 'lo') }),
      teeth([-30, -12, 6, 22].map((x) => plan(x, -30, x === 22 ? 8 : 11, 10, 0.8))),
      slab(b, 0, 36, { tone: 'hi', bevel: 0, inner: line(bricks('y', -20, 30, -20, 0, 36, 7.2, 12) + bricks('x', -30, -20, 30, 0, 36, 7.2, 12), 'lo') }),
      teeth([-10, 6, 21].map((y) => plan(-30, y, 10, y === 21 ? 9 : 10, 0.8))),
      drum(6, 6, 13, 0, 3, { tone: 'lo' }),
      moving('pulse', drum(6, 6, 9, 3, 15, { tone: 'hi', lit: true, bevel: 3 })),
    ].join('');
  },
};

export const PAD = plan(-39, -39, 78, 78, 9);
const PAD_HEIGHT = 7;
const cache = new Map<Machine, string>();
/** The machine on its own, standing at height zero. */
export function machineSvg(kind: Machine): string {
  let svg = cache.get(kind);
  if (!svg) cache.set(kind, (svg = DRAW[kind]()));
  return svg;
}

let pad = '';
/** The pad a machine stands on. Its top is at height zero. */
export function padSvg(): string {
  pad ||=
    `<path class="iso-halo" d="${haloOf(PAD, -PAD_HEIGHT, 4, P)}"/>` +
    slab(PAD, -PAD_HEIGHT, PAD_HEIGHT, { tone: 'mid', bevel: 1.2, className: 'pad', inner: line(sideSeam(PAD, -4, P, 5), 'faint') }) +
    line(planOutline(insetPlan(PAD, 4), 0, P, 5), 'faint') +
    screws(PAD, 8, 0);
  return pad;
}

/** What holds up a pad that stands above the plate. Its top is at the pad's underside. */
export function standSvg(height: number): string {
  if (height <= 0) return '';
  const at = insetPlan(PAD, 7);
  return slab(at, -PAD_HEIGHT - height, height, { tone: 'lo', bevel: 0, className: 'pad', inner: line(sideSeam(at, -PAD_HEIGHT - 3, P, 5), 'faint') });
}

/** The big plate everything stands on, with feet, screws and a ruler along the front edge. */
export function plateSvg(plate: Plan, round = false): string {
  const z = -PAD_HEIGHT;
  if (round) {
    const r = plate.w / 2;
    const t = radialTicks(0, 0, r - 5, 120, 10, z, [3, 6], P);
    const at = [0.25, 0.75, 1.25, 1.75].map((q): [number, number] => [(r - 20) * Math.cos(q * Math.PI), (r - 20) * Math.sin(q * Math.PI)]);
    return (
      `<path class="iso-halo" d="${ring(0, 0, r, z - 20, P, 64)}"/>` +
      at.sort((a, b) => depthOf([...a, 0], P) - depthOf([...b, 0], P)).map(([x, y]) => drum(x, y, 9, z - 22, 2.4, { tone: 'lo' }) + drum(x, y, 7, z - 19.6, 6)).join('') +
      solidSvg(cylinder(0, 0, r, z - 14, 14, P, 96, 2), { tone: 'mid', className: 'plate' }) +
      line(sideArc(0, 0, r, z - 7, P), 'faint') +
      line(ring(0, 0, r - 5, z, P, 96)) +
      line(t.minor, 'lo') +
      line(t.major, 'mid')
    );
  }
  const strip = plan(plate.x + 24, plate.y + plate.d - 13, plate.w - 48, 6, 1);
  const ticks = topTicks(strip.x + 4, strip.x + strip.w - 4, 5, 5, strip.y + 0.6, z + 0.6, [2, 3.8], P);
  const feet = corners(plate, 26).sort((a, b) => depthOf([...a, 0], P) - depthOf([...b, 0], P));
  return (
    `<path class="iso-halo" d="${haloOf(plate, z - 22, 12, P)}"/>` +
    feet.map(([x, y]) => drum(x, y, 9, z - 22, 2.4, { tone: 'lo' }) + drum(x, y, 7, z - 19.6, 6)).join('') +
    slab(plate, z - 14, 14, { tone: 'mid', bevel: 2, className: 'plate', inner: line(sideSeam(plate, z - 6, P, 5), 'faint') }) +
    line(planOutline(insetPlan(plate, 7), z, P)) +
    corners(plate, 15).map(([x, y]) => line(ring(x, y, 3, z, P, 18), 'mid')).join('') +
    screws(plate, 15, z) +
    slab(strip, z, 0.6, { tone: 'lo', crease: 'none', bevel: 0 }) +
    line(ticks.minor, 'lo') +
    line(ticks.major, 'mid')
  );
}

export const screenAt = (at: Point3) => iso(at, P);
export { PAD_HEIGHT };
