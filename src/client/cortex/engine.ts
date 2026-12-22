import {
  BufferAttribute, BufferGeometry, Color, Group, InstancedBufferAttribute, InstancedBufferGeometry,
  LineSegments, Mesh, NoBlending, NormalBlending, PerspectiveCamera, PlaneGeometry, Scene, ShaderMaterial, Vector2, Vector3, WebGLRenderer,
} from 'three';
import type { DomainId } from '../../shared/brand';
import type { KnowledgeGraph } from '../../shared/graph';
import type { FolderWithHealth } from '../../shared/types';
import { FibreBuilder, grow, type Strand } from './fibres';
import { hash, placingNotes } from './knowledge';
import { glowOf, placeTopics, regionOf, type CortexView, type Vec3 } from './model';
import { REGION_COLOR } from './palette';
import { seeded } from './seeded';
import {
  cortexFrag, cortexVert, fibreFrag, fibreVert, fieldFrag, fieldVert, linkFrag, linkVert, noteFrag, noteVert,
  somaFrag, somaVert,
} from './shaders';

const REGIONS: DomainId[] = ['ai', 'cs', 'tech', 'trading', 'economy', 'other'];
/** Region centres on the cortex in scanner millimetres: |lateral|, anterior, superior. */
const SEEDS: Record<DomainId, Vec3> = {
  ai: [30, 52, 8],
  cs: [38, 16, 44],
  tech: [38, -46, 48],
  trading: [58, -18, -14],
  economy: [26, -86, 8],
  other: [54, -4, 18],
};
const SCALE = 1 / 50;
/** Scenery cells stay well under any real topic. */
const SCENERY_GLOW = 0.3;
const toScene = (x: number, y: number, z: number) =>
  new Vector3(-(y + 18) * SCALE, (z - 14) * SCALE, -x * SCALE);

/** The cell you sit with while recalling lives below the cortex, out of sight until you dive. */
const INNER = new Vector3(0, -12, 0);

export interface ScreenTopic {
  id: string;
  x: number;
  y: number;
  /** On the far side of the brain. */
  back?: boolean;
}

/** How far a page has pushed the scene by scrolling. All zero (and zoom 1) is the resting view. */
export interface Drive {
  turn: number;
  tilt: number;
  glass: number;
  zoom: number;
  x: number;
  y: number;
}
const AT_REST: Drive = { turn: 0, tilt: 0, glass: 0, zoom: 1, x: 0, y: 0 };

interface Pose {
  pos: Vector3;
  look: Vector3;
  shift: Vector2;
  far: number;
}

interface Cell {
  id: string;
  soma: Vector3;
  normal: Vector3;
}

const smooth = (k: number) => (k < 0.5 ? 4 * k * k * k : 1 - (-2 * k + 2) ** 3 / 2);

export class CortexEngine {
  private renderer: WebGLRenderer;
  private scene = new Scene();
  private camera = new PerspectiveCamera(35, 1, 0.05, 60);
  private brain = new Group();
  private uniforms = {
    uTime: { value: 0 },
    uRes: { value: new Vector2(1, 1) },
    uCentre: { value: new Vector2(0.5, 0.5) },
    uFog: { value: new Vector2(8, 16) },
    uFocus: { value: new Vector3(99, 99, 99) },
    uFocusAmt: { value: 0 },
    uFocusCell: { value: -99 },
    uFire: { value: 0 },
    uFireAmt: { value: 0 },
    uSway: { value: 0.012 },
    uNear: { value: 0.8 },
    uGlass: { value: 0 },
  };
  private cortex: Mesh<BufferGeometry, ShaderMaterial> | null = null;
  private fibreMat = this.material(fibreVert, fibreFrag, true);
  private somaMat = this.material(somaVert, somaFrag, true);
  private topicMeshes: Mesh[] = [];
  private sites: Record<DomainId, Vec3[]> | null = null;
  private vertRegion: Uint8Array | null = null;
  private topics: FolderWithHealth[] = [];
  private cells: Cell[] = [];

  private graph: KnowledgeGraph = { nodes: [], edges: [] };
  private noteAt: Float32Array<ArrayBuffer> = new Float32Array(0);
  private graphTurn = 0;
  private cold = false;
  private noteIndex = new Map<string, number>();
  private neighbours = new Map<string, string[]>();
  private noteMat = this.material(noteVert, noteFrag, true);
  private linkMat = this.material(linkVert, linkFrag, true);
  private notes: Mesh | null = null;
  private links: LineSegments | null = null;
  private chosenLinks: Mesh | null = null;
  private folderMarks: { id: string; at: Vector3 }[] = [];
  private noteId: string | null = null;
  private hoverId: string | null = null;
  private orbitAt = new Vector2();
  private zoomTo = 1;
  private driveTo: Drive = { ...AT_REST };
  private driveNow: Drive = { ...AT_REST };

  private view: CortexView = 'threshold';
  private topicId: string | null = null;
  private from: Pose;
  private to: Pose;
  private now: Pose;
  private moveStart = -1;
  private moveFor = 1;
  private pointer = new Vector2();
  private pointerSmooth = new Vector2();
  private focusId: string | null = null;
  private fireStart = -1;

  private raf = 0;
  private last = 0;
  private time = 20;
  private awakeUntil = 0;
  private still: boolean;
  private disposed = false;
  private quality = 1;
  private slowFor = 0;
  private pace = 1 / 60;
  private paceAtFull = 0;
  private settled = false;
  onFrame: ((topics: ScreenTopic[]) => void) | null = null;

  constructor(private canvas: HTMLCanvasElement, still: boolean) {
    this.still = still;
    this.renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.autoClear = true;
    for (const m of [this.somaMat, this.noteMat, this.linkMat]) m.depthWrite = false;
    const back = new Mesh(new PlaneGeometry(2, 2), this.material(fieldVert, fieldFrag, false));
    (back.material as ShaderMaterial).depthTest = false;
    back.frustumCulled = false;
    back.renderOrder = -10;
    this.scene.add(back, this.brain);
    this.addSurroundings();
    this.now = this.pose();
    this.from = this.now;
    this.to = this.now;
    this.resize();
  }

  private material(vertexShader: string, fragmentShader: string, transparent: boolean) {
    return new ShaderMaterial({ vertexShader, fragmentShader, uniforms: this.uniforms, transparent, side: 2 });
  }

  async load(url: string) {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`Cortex surface failed to load (${res.status})`);
    const buf = await res.arrayBuffer();
    if (this.disposed) return;
    const [verts, indexCount] = new Uint32Array(buf, 0, 2);
    const total = verts * 2;
    const raw = new Int16Array(buf, 8, total * 3);
    const depth = new Uint8Array(buf, 8 + total * 6, total);
    const left = new Uint16Array(buf, 8 + total * 7, indexCount);

    const pos = new Float32Array(total * 3);
    const region = new Uint8Array(total);
    const colors = new Float32Array(total * 3);
    const sites = Object.fromEntries(REGIONS.map((r) => [r, [] as Vec3[]])) as Record<DomainId, Vec3[]>;
    const palette = REGIONS.map((r) => new Color(REGION_COLOR[r]));

    for (let i = 0; i < total; i++) {
      const x = raw[i * 3] / 100;
      const y = raw[i * 3 + 1] / 100;
      const z = raw[i * 3 + 2] / 100;
      toScene(x, y, z).toArray(pos, i * 3);
      let best = 0;
      let bestD = Infinity;
      const w = REGIONS.map((r, k) => {
        const s = SEEDS[r];
        const d = Math.hypot(Math.abs(x) - s[0], y - s[1], z - s[2]) + Math.sin(y * 0.21 + z * 0.17) * 3;
        if (d < bestD) {
          bestD = d;
          best = k;
        }
        return d;
      });
      region[i] = best;
      let sum = 0;
      for (let k = 0; k < w.length; k++) {
        const f = Math.exp(-(w[k] - bestD) / 5);
        sum += f;
        colors[i * 3] += palette[k].r * f;
        colors[i * 3 + 1] += palette[k].g * f;
        colors[i * 3 + 2] += palette[k].b * f;
      }
      for (let c = 0; c < 3; c++) colors[i * 3 + c] /= sum;
      // Memories sit on the outer face of the near hemisphere, on ridges, so none is ever hidden behind the brain.
      if (i < verts && x < -22 && depth[i] < 105 && i % 3 === 0) sites[REGIONS[best]].push([x, y, z]);
    }
    for (const r of REGIONS) {
      const s = SEEDS[r];
      const d = (p: Vec3) => Math.hypot(-p[0] - s[0], p[1] - s[1], p[2] - s[2]);
      sites[r].sort((a, b) => d(a) - d(b));
      // Drop the outermost sites so neighbouring regions stay legible.
      sites[r].length = Math.max(1, Math.floor(sites[r].length * 0.8));
    }

    const index = new Uint32Array(indexCount * 2);
    for (let i = 0; i < indexCount; i += 3) {
      index.set([left[i], left[i + 1], left[i + 2]], i);
      index.set([left[i] + verts, left[i + 2] + verts, left[i + 1] + verts], indexCount + i);
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(pos, 3));
    g.setAttribute('aDepth', new BufferAttribute(Float32Array.from(depth, (v) => v / 255), 1));
    g.setAttribute('aColor', new BufferAttribute(colors, 3));
    g.setAttribute('aLit', new BufferAttribute(new Float32Array(total), 1));
    g.setIndex(new BufferAttribute(index, 1));
    g.computeVertexNormals();
    const mat = this.material(cortexVert, cortexFrag, true);
    mat.blending = NoBlending;
    this.cortex = new Mesh(g, mat);
    this.brain.add(this.cortex);
    this.sites = sites;
    this.vertRegion = region;
    this.rebuildTopics();
    this.warm();
    this.wake(200);
  }

  /** Draws the see-through state once, under the next real frame, so its shaders are not built mid-scroll. */
  private warm() {
    this.cold = true;
  }

  setTopics(topics: FolderWithHealth[]) {
    this.topics = topics;
    this.rebuildTopics();
    if (this.view === 'topic') this.travel(900);
    this.wake(200);
  }

  setScene(view: CortexView, topicId: string | null) {
    if (view === this.view && topicId === this.topicId) return;
    const entering = this.view === 'threshold' && view !== 'threshold';
    this.view = view;
    this.topicId = topicId;
    this.focus(null);
    this.driveTo = { ...AT_REST };
    this.zoomTo = 1;
    // Unwind whole turns, so leaving the knowledge view never spins the brain back round.
    const yaw = this.brain.rotation.y;
    this.brain.rotation.y = Math.atan2(Math.sin(yaw), Math.cos(yaw));
    this.orbitAt.set(0, 0);
    this.travel(entering ? 1900 : 1100);
  }

  setStill(still: boolean) {
    this.still = still;
    this.wake(200);
  }

  focus(id: string | null) {
    if (id === this.focusId) return;
    this.focusId = id;
    const i = this.cells.findIndex((c) => c.id === id);
    if (i >= 0) {
      this.uniforms.uFocusCell.value = i;
      this.uniforms.uFocus.value.copy(this.cells[i].soma).addScaledVector(this.cells[i].normal, -0.16);
    }
    this.wake(700);
  }

  point(x: number, y: number) {
    this.pointer.set(x, y);
  }

  /** Sends one impulse out through every branch. Strength 0..1 is how well it was recalled. */
  fire(strength: number) {
    if (this.still) return;
    this.uniforms.uFireAmt.value = 0.35 + strength * 0.9;
    this.fireStart = performance.now();
    this.wake(1500);
  }

  // ---- notes inside the cortex --------------------------------------------

  async setGraph(graph: KnowledgeGraph) {
    const turn = ++this.graphTurn;
    // Hundreds of notes take a while to settle, so the work is spread over frames.
    const placing = placingNotes(graph);
    let step = placing.next();
    while (!step.done) {
      const from = performance.now();
      while (!step.done && performance.now() - from < 5) step = placing.next();
      await new Promise((r) => setTimeout(r));
      if (this.disposed || turn !== this.graphTurn) return;
    }
    this.graph = graph;
    for (const m of [this.notes, this.links]) {
      if (!m) continue;
      this.brain.remove(m);
      m.geometry.dispose();
    }
    this.notes = this.links = null;
    this.noteAt = step.value;
    this.noteIndex = new Map(graph.nodes.map((n, i) => [n.id, i]));
    this.neighbours = new Map();
    for (const [a, b] of graph.edges) {
      this.neighbours.set(a, [...(this.neighbours.get(a) ?? []), b]);
      this.neighbours.set(b, [...(this.neighbours.get(b) ?? []), a]);
    }
    this.folderMarks = [];
    const n = graph.nodes.length;
    if (n > 0) {
      const colors = graph.nodes.map((node) => new Color(REGION_COLOR[regionOf(node.domain)]));
      const quad = new PlaneGeometry(2, 2);
      const g = new InstancedBufferGeometry();
      g.index = quad.index;
      g.setAttribute('position', quad.attributes.position);
      g.instanceCount = n;
      g.setAttribute('aCentre', new InstancedBufferAttribute(this.noteAt, 3));
      g.setAttribute('aInfo', new InstancedBufferAttribute(new Float32Array(graph.nodes.flatMap((node) => [
        0.0085 + 0.0042 * Math.min(6, Math.sqrt(node.degree)), seeded(hash(node.id))(), node.degree,
      ])), 3));
      g.setAttribute('aColor', new InstancedBufferAttribute(new Float32Array(colors.flatMap((c) => c.toArray())), 3));
      g.setAttribute('aState', new InstancedBufferAttribute(new Float32Array(n).fill(1), 1));
      this.notes = new Mesh(g, this.noteMat);
      this.notes.frustumCulled = false;
      this.notes.renderOrder = 5;

      const pos: number[] = [];
      const col: number[] = [];
      const along: number[] = [];
      graph.edges.forEach(([a, b], e) => {
        const i = this.noteIndex.get(a);
        const j = this.noteIndex.get(b);
        if (i === undefined || j === undefined) return;
        const phase = seeded(e + 11)();
        [i, j].forEach((k, end) => {
          pos.push(this.noteAt[k * 3], this.noteAt[k * 3 + 1], this.noteAt[k * 3 + 2]);
          col.push(...colors[k].toArray());
          along.push(end, phase, 1);
        });
      });
      const l = new BufferGeometry();
      l.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
      l.setAttribute('aColor', new BufferAttribute(new Float32Array(col), 3));
      l.setAttribute('aLink', new BufferAttribute(new Float32Array(along), 3));
      this.links = new LineSegments(l, this.linkMat);
      this.links.frustumCulled = false;
      this.links.renderOrder = 4;
      this.brain.add(this.links, this.notes);

      const folders = new Map<string, { sum: Vector3; n: number }>();
      graph.nodes.forEach((node, i) => {
        const f = folders.get(node.folderId) ?? { sum: new Vector3(), n: 0 };
        f.sum.add(this.placeOf(i));
        f.n++;
        folders.set(node.folderId, f);
      });
      this.folderMarks = [...folders].map(([id, f]) => ({ id: `folder:${id}`, at: f.sum.divideScalar(f.n) }));
    }
    // A note may have been opened while the others were still finding their places.
    const open = this.noteId;
    this.noteId = null;
    this.selectNote(open);
    this.lightNotes();
    this.warm();
    this.wake(300);
  }

  private placeOf(i: number) {
    return new Vector3().fromArray(this.noteAt, i * 3);
  }

  private only: Set<string> | null = null;

  /** Brings one note to the front and lights what it is connected to. */
  selectNote(id: string | null) {
    if (id === this.noteId) return;
    this.noteId = id;
    const i = id ? this.noteIndex.get(id) : undefined;
    if (i !== undefined) {
      const p = this.placeOf(i);
      const yaw = -Math.atan2(p.x, p.z);
      const from = this.orbitAt.x;
      this.orbitAt.set(
        from + Math.atan2(Math.sin(yaw - from), Math.cos(yaw - from)),
        Math.max(-0.75, Math.min(0.75, Math.atan2(p.y, Math.hypot(p.x, p.z)))),
      );
      this.zoomTo = 0.62;
    } else {
      this.zoomTo = 1;
    }
    this.lightNotes();
    this.wake(1600);
  }

  hoverNote(id: string | null) {
    if (id === this.hoverId) return;
    this.hoverId = id;
    this.lightNotes();
    this.wake(300);
  }

  /** Shows only these notes and what joins them. Null shows everything again. */
  showOnly(ids: Set<string> | null) {
    this.only = ids;
    this.lightNotes();
    this.wake(600);
  }

  private lightNotes() {
    if (this.chosenLinks) {
      this.brain.remove(this.chosenLinks);
      this.chosenLinks.geometry.dispose();
      this.chosenLinks = null;
    }
    if (!this.notes || !this.links) return;
    const id = this.hoverId && this.noteIndex.has(this.hoverId) ? this.hoverId : this.noteId;
    const on = id && this.noteIndex.has(id) ? new Set([id, ...(this.neighbours.get(id) ?? [])]) : null;
    const state = this.notes.geometry.getAttribute('aState') as InstancedBufferAttribute;
    this.graph.nodes.forEach((n, i) => state.setX(i, !on ? (!this.only || this.only.has(n.id) ? 1 : 0) : n.id === id ? 2 : on.has(n.id) ? 1.35 : 0));
    state.needsUpdate = true;
    const along = this.links.geometry.getAttribute('aLink') as BufferAttribute;
    // Two points for each link that could be drawn, in the order setGraph wrote them.
    const drawn = this.graph.edges.filter(([a, b]) => this.noteIndex.has(a) && this.noteIndex.has(b));
    for (let v = 0; v < along.count; v++) {
      const hidden = this.only && !drawn[v >> 1].every((n) => this.only!.has(n));
      along.setZ(v, hidden ? 0 : on ? 0.12 : 1);
    }
    along.needsUpdate = true;
    if (!on || !id) return;

    // The chosen note's links become real axons, arched a little so parallel ones stay apart.
    const i = this.noteIndex.get(id)!;
    const a = this.placeOf(i);
    const color = new Color(REGION_COLOR[regionOf(this.graph.nodes[i].domain)]);
    const fibres = new FibreBuilder();
    for (const other of (this.neighbours.get(id) ?? []).slice(0, 80)) {
      const j = this.noteIndex.get(other);
      if (j === undefined) continue;
      const b = this.placeOf(j);
      const rand = seeded(hash(other));
      const span = a.distanceTo(b);
      const bow = new Vector3(rand() - 0.5, rand() - 0.5, rand() - 0.5).multiplyScalar(span * 0.35);
      const points = Array.from({ length: 13 }, (_, k) => {
        const t = k / 12;
        return a.clone().lerp(b, t).addScaledVector(bow, 4 * t * (1 - t) * 0.5);
      });
      fibres.add([{ points, from: 0.0062, to: 0.0034, start: 0, end: Math.max(0.6, span * 2) }], color, 1, 900, rand());
    }
    this.chosenLinks = new Mesh(fibres.build(), this.fibreMat);
    this.chosenLinks.frustumCulled = false;
    this.chosenLinks.renderOrder = 4;
    this.brain.add(this.chosenLinks);
  }

  /** The note under a point on screen, nearest to the viewer when several are close. */
  pick(x: number, y: number): string | null {
    const w = this.canvas.clientWidth || 1;
    const h = this.canvas.clientHeight || 1;
    const p = new Vector3();
    let best: string | null = null;
    let score = 20;
    for (let i = 0; i < this.graph.nodes.length; i++) {
      if (this.only && !this.only.has(this.graph.nodes[i].id)) continue;
      p.fromArray(this.noteAt, i * 3).applyMatrix4(this.brain.matrixWorld);
      const depth = p.distanceTo(this.camera.position);
      p.project(this.camera);
      const d = Math.hypot((p.x * 0.5 + 0.5) * w - x, (-p.y * 0.5 + 0.5) * h - y);
      if (d > 18) continue;
      const s = d + Math.max(0, depth - this.now.far * this.driveNow.zoom) * 3;
      if (s < score) {
        score = s;
        best = this.graph.nodes[i].id;
      }
    }
    return best;
  }

  orbit(dx: number, dy: number) {
    this.orbitAt.x += dx;
    this.orbitAt.y = Math.max(-1.1, Math.min(1.1, this.orbitAt.y + dy));
    this.wake(600);
  }

  zoom(factor: number) {
    this.zoomTo = Math.max(0.36, Math.min(1.25, this.zoomTo * factor));
    this.wake(600);
  }

  /** Scroll position, as told by the page. Ignored when the cortex is held still. */
  drive(to: Partial<Drive>) {
    this.driveTo = { ...AT_REST, ...to };
    if (!this.still) this.wake(700);
  }

  /** Height of the phone's clock area, which pushes the page down when run from the home screen. */
  private notch = 0;

  resize() {
    this.notch = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--safe-t')) || 0;
    const w = this.canvas.clientWidth || window.innerWidth;
    const h = this.canvas.clientHeight || window.innerHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, w < 700 ? 1.5 : 1.6) * this.quality;
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(w, h, false);
    this.uniforms.uRes.value.set(w * dpr, h * dpr);
    this.camera.aspect = w / h;
    this.to = this.pose();
    if (this.moveStart < 0) this.now = this.to;
    this.wake(200);
  }

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    this.scene.traverse((o) => {
      if (o instanceof Mesh || o instanceof LineSegments) {
        o.geometry.dispose();
        (o.material as ShaderMaterial).dispose();
      }
    });
    this.renderer.dispose();
  }

  // ---- composition -------------------------------------------------------

  private pose(): Pose {
    const aspect = this.camera.aspect;
    const narrow = aspect < 0.85;
    const mid = !narrow && aspect < 1.35;
    const fit = (share: number) => 3.7 / (0.6306 * aspect * share);
    const v = (x: number, y: number, z: number) => new Vector3(x, y, z);
    if (this.view === 'cortex') {
      // Fit the space the page leaves free: under the bar and, beside the list, above the headline.
      const h = this.canvas.clientHeight || window.innerHeight;
      const w = this.canvas.clientWidth || window.innerWidth;
      const free = Math.max(240, h - 318);
      const d = narrow ? fit(0.94) : Math.max(2.2 / (0.6306 * (free / h)), fit(mid ? 0.66 : 0.52));
      const centre = narrow ? (w < 640 ? 116 : 84) + w * 0.31 : 56 + free / 2;
      return {
        pos: v(-d * 0.16, d * 0.14, d * 0.977),
        look: v(0, 0, 0),
        shift: new Vector2(narrow ? 0 : mid ? -0.12 : -0.1, 0.5 - centre / h),
        far: d,
      };
    }
    if (this.view === 'knowledge') {
      const h = this.canvas.clientHeight || window.innerHeight;
      const d = narrow ? fit(0.98) : Math.max(2.35 / 0.6306, fit(mid ? 0.7 : 0.62));
      return {
        pos: v(0, d * 0.1, d * 0.995),
        look: v(0, 0.04, 0),
        shift: narrow ? new Vector2(0, 0.5 - Math.min(330, h * 0.4) / h) : new Vector2(mid ? -0.14 : -0.13, -0.02),
        far: d,
      };
    }
    if (this.view === 'topic') {
      const cell = this.cells.find((c) => c.id === this.topicId);
      const at = cell?.soma ?? v(0, 0.4, 1);
      const n = cell?.normal ?? v(0, 0, 1);
      return {
        pos: at.clone().addScaledVector(n, 0.9).add(v(0, 0.25, narrow ? 3.4 : 2.6)),
        look: at.clone(),
        shift: narrow ? new Vector2(0.12, 0.3) : new Vector2(0.27, 0.22),
        far: 3.4,
      };
    }
    if (this.view === 'neuron') {
      return {
        pos: INNER.clone().add(v(0, 0, narrow ? 6.4 : 4.7)),
        look: INNER.clone(),
        shift: new Vector2(0, narrow ? 0.3 : 0.2),
        far: 5.2,
      };
    }
    if (this.view === 'rest') {
      const d = narrow ? 13 : 7.6;
      return { pos: v(d * 0.5, d * 0.62, d * 0.6), look: v(0, 0, 0), shift: new Vector2(narrow ? 0 : 0.26, 0.2), far: d };
    }
    const d = narrow ? 11.5 : 6.9;
    return {
      pos: v(-1.3, 0.75, d),
      look: v(0, 0, 0),
      shift: narrow ? new Vector2(0, 0.2) : new Vector2(0.2, 0.05),
      far: d,
    };
  }

  private travel(ms: number) {
    this.from = { ...this.now, pos: this.now.pos.clone(), look: this.now.look.clone(), shift: this.now.shift.clone() };
    this.to = this.pose();
    if (this.still) {
      this.now = this.to;
      this.moveStart = -1;
    } else {
      this.moveStart = performance.now();
      this.moveFor = ms;
    }
    this.wake(ms + 100);
  }

  // ---- anatomy -----------------------------------------------------------

  private addCells(list: { centre: Vector3; color: Color; glow: number; size: number; cellId: number }[]) {
    const g = new InstancedBufferGeometry();
    const quad = new PlaneGeometry(2, 2);
    g.index = quad.index;
    g.setAttribute('position', quad.attributes.position);
    g.instanceCount = list.length;
    g.setAttribute('aCentre', new InstancedBufferAttribute(new Float32Array(list.flatMap((c) => c.centre.toArray())), 3));
    g.setAttribute('aCell', new InstancedBufferAttribute(new Float32Array(list.flatMap((c) => [c.cellId, c.glow, c.size])), 3));
    g.setAttribute('aColor', new InstancedBufferAttribute(new Float32Array(list.flatMap((c) => c.color.toArray())), 3));
    const m = new Mesh(g, this.somaMat);
    m.frustumCulled = false;
    m.renderOrder = 2;
    return m;
  }

  /** Unlabelled cells around the cortex. They are scenery: dimmer, never interactive. */
  private addSurroundings() {
    const rand = seeded(83);
    const fibres = new FibreBuilder();
    const cells: Parameters<CortexEngine['addCells']>[0] = [];
    const palette = ['#ff6a55', '#ff7fa6', '#ff9a4e'].map((c) => new Color(c));
    const spots: [number, number, number, number][] = [
      [-3.9, 1.9, 2.6, 1], [3.7, -1.9, 3.1, 1.1], [-3.1, -2.3, 4.6, 0.9], [3.2, 2.2, 5.2, 0.9],
      [-1.9, 1.9, 7.2, 0.6], [2.3, -1.3, 7.6, 0.55], [-5.2, -0.4, -1.8, 1.3], [5.3, 0.8, -1.4, 1.3],
      [-2.4, 3.6, -3.4, 1.3], [2.6, -3.7, -2.8, 1.3], [0.4, 4.2, -1.2, 1], [-6.4, 3.4, -4.5, 1.5], [6.6, -3.2, -4.2, 1.5],
    ];
    spots.forEach(([x, y, z, k], i) => {
      const centre = new Vector3(x, y, z);
      const color = palette[i % palette.length].clone().multiplyScalar(0.5);
      const strands: Strand[] = [];
      for (let b = 0; b < 6; b++) {
        const dir = new Vector3(rand() - 0.5, rand() - 0.5, (rand() - 0.5) * 0.7).normalize();
        grow(rand, centre, dir, { length: 0.75 * k, radius: 0.034 * k, depth: 3, wander: 0.55 }, strands);
      }
      fibres.add(strands, color, SCENERY_GLOW, -10, rand());
      cells.push({ centre, color, glow: SCENERY_GLOW, size: 0.17 * k, cellId: -10 - i });
    });

    // The inner cell: large, central, dendrites reaching past the edges of the screen.
    // Each main branch carries one region's colour: every subject meets in the cell that recalls.
    for (let b = 0; b < 12; b++) {
      const strands: Strand[] = [];
      const a = (b / 12) * Math.PI * 2 + rand() * 0.3;
      const dir = new Vector3(Math.cos(a) * 1.35, Math.sin(a), (rand() - 0.5) * 0.5);
      grow(rand, INNER, dir, { length: 1.05, radius: 0.03, depth: 4, wander: 0.5 }, strands);
      fibres.add(strands, new Color(REGION_COLOR[REGIONS[b % REGIONS.length]]), 0.72, -5, rand());
    }
    cells.push({ centre: INNER.clone(), color: new Color('#ffb36b'), glow: 0.95, size: 0.42, cellId: -5 });

    const m = new Mesh(fibres.build(), this.fibreMat);
    m.frustumCulled = false;
    m.renderOrder = 1;
    this.scene.add(m, this.addCells(cells));
  }

  private rebuildTopics() {
    if (!this.cortex || !this.sites || !this.vertRegion) return;
    for (const m of this.topicMeshes) {
      this.brain.remove(m);
      m.geometry.dispose();
    }
    this.topicMeshes = [];

    const g = this.cortex.geometry;
    const pos = g.attributes.position as BufferAttribute;
    const nor = g.attributes.normal as BufferAttribute;
    const lit = g.attributes.aLit as BufferAttribute;
    const placed = placeTopics(this.topics, this.sites);
    const fibres = new FibreBuilder();
    const somas: Parameters<CortexEngine['addCells']>[0] = [];
    const lights: { at: Vector3; glow: number }[] = [];

    this.cells = this.topics.map((t, i) => {
      const site = placed.get(t.id)!;
      const at = toScene(...site);
      // Average the surface direction nearby; a single vertex normal inside a fold can point anywhere.
      const normal = new Vector3();
      for (let v = 0; v < pos.count / 2; v += 2) {
        const dx = pos.getX(v) - at.x;
        const dy = pos.getY(v) - at.y;
        const dz = pos.getZ(v) - at.z;
        if (dx * dx + dy * dy + dz * dz < 0.12) normal.add(new Vector3(nor.getX(v), nor.getY(v), nor.getZ(v)));
      }
      normal.normalize().add(new Vector3(0, 0, 0.35)).normalize();
      const soma = at.clone().addScaledVector(normal, 0.17);
      const color = new Color(REGION_COLOR[regionOf(t.domain)]);
      const glow = glowOf(t);
      const rand = seeded([...t.id].reduce((h, c) => Math.imul(h, 31) + c.charCodeAt(0), 7));
      const crowd = this.topics.length > 24 ? 0.62 : this.topics.length > 10 ? 0.8 : 1;
      const strands: Strand[] = [];
      // More cards, more dendrites: a studied topic is visibly a bigger cell.
      const branches = Math.min(9, 5 + Math.floor(Math.log2(1 + t.totalCards)));
      for (let b = 0; b < branches; b++) {
        const dir = new Vector3(rand() - 0.5, rand() - 0.5, rand() - 0.5).normalize().addScaledVector(normal, 0.5);
        grow(rand, soma, dir, { length: (0.17 + rand() * 0.1) * crowd, radius: 0.017 * crowd, depth: 2, wander: 0.6 }, strands);
      }
      strands.push({ points: [soma, at.clone().addScaledVector(normal, 0.06), at.clone().addScaledVector(normal, -0.05)], from: 0.026 * crowd, to: 0.014, start: 0, end: 0.2 });
      fibres.add(strands, color, glow, i, rand());
      somas.push({ centre: soma, color, glow: Math.min(1, glow + 0.15), size: 0.115 * crowd, cellId: i });
      lights.push({ at, glow });
      return { id: t.id, soma, normal };
    });

    const preview = this.topics.length === 0;
    for (let v = 0; v < pos.count; v++) {
      let light = preview ? 0.62 : 0.1;
      if (!preview) {
        const x = pos.getX(v);
        const y = pos.getY(v);
        const z = pos.getZ(v);
        for (const l of lights) {
          const d = (x - l.at.x) ** 2 + (y - l.at.y) ** 2 + (z - l.at.z) ** 2;
          light = Math.max(light, l.glow * Math.exp(-d * 2.4));
        }
      }
      lit.setX(v, light);
    }
    lit.needsUpdate = true;

    if (this.topics.length > 0) {
      const m = new Mesh(fibres.build(), this.fibreMat);
      m.frustumCulled = false;
      m.renderOrder = 1;
      const s = this.addCells(somas);
      this.brain.add(m, s);
      this.topicMeshes = [m, s];
    }
  }

  // ---- clock -------------------------------------------------------------

  private wake(ms: number) {
    this.awakeUntil = Math.max(this.awakeUntil, performance.now() + ms);
    if (!this.raf && !this.disposed) {
      this.last = performance.now();
      this.raf = requestAnimationFrame(this.tick);
    }
  }

  /** Only entry and the cortex itself keep moving. Everywhere else the scene settles into a still. */
  private get live() {
    return !this.still && !document.hidden && (this.view === 'cortex' || this.view === 'threshold' || this.view === 'knowledge');
  }

  resume() {
    this.wake(100);
  }

  private tick = (t: number) => {
    this.raf = 0;
    if (this.disposed) return;
    const elapsed = Math.max(0, (t - this.last) / 1000);
    const dt = Math.min(0.05, elapsed);
    this.last = t;
    if (!this.still) this.time += dt;
    this.render(t, dt);
    this.adapt(Math.min(0.25, elapsed));
    // adapt() may already have asked for the next frame through resize().
    if (!this.raf && (this.live || t < this.awakeUntil)) this.raf = requestAnimationFrame(this.tick);
  };

  /**
   * Under about 40 fps for a second and a half: trade resolution for smoothness. If the lowest
   * resolution is no faster, pixels were not the limit (a battery saver cap, a busy CPU), so
   * full resolution comes back for good.
   */
  private adapt(dt: number) {
    if (this.settled) return;
    this.pace += (dt - this.pace) * 0.1;
    this.slowFor = Math.max(0, this.slowFor + (dt > 0.025 ? dt : -dt));
    if (this.slowFor < 1.5) return;
    this.slowFor = 0;
    if (this.quality <= 0.55) {
      this.settled = true;
      if (this.pace < this.paceAtFull * 0.92) return;
      this.quality = 1;
    } else {
      if (this.quality === 1) this.paceAtFull = this.pace;
      this.quality *= 0.82;
    }
    this.resize();
  }

  private render(t: number, dt: number) {
    const u = this.uniforms;
    u.uTime.value = this.time;

    if (this.moveStart >= 0) {
      const k = Math.max(0, Math.min(1, (t - this.moveStart) / this.moveFor));
      const e = smooth(k);
      this.now = {
        pos: this.from.pos.clone().lerp(this.to.pos, e),
        look: this.from.look.clone().lerp(this.to.look, e),
        shift: this.from.shift.clone().lerp(this.to.shift, e),
        far: this.from.far + (this.to.far - this.from.far) * e,
      };
      if (k >= 1) this.moveStart = -1;
    } else {
      this.now = this.to;
    }

    const ease = this.still ? 1 : 1 - Math.exp(-dt * 5);
    this.pointerSmooth.lerp(this.pointer, this.still ? 0 : ease * 0.5);
    u.uFocusAmt.value += ((this.focusId ? 1 : 0) - u.uFocusAmt.value) * ease;
    if (this.fireStart >= 0) {
      const k = (t - this.fireStart) / 1300;
      u.uFire.value = k >= 1 ? 0 : Math.max(0.002, k);
      if (k >= 1) this.fireStart = -1;
    }

    const inside = this.view === 'knowledge';
    const to = this.still ? AT_REST : this.driveTo;
    const follow = this.still ? 1 : 1 - Math.exp(-dt * 6);
    const dn = this.driveNow;
    for (const k of ['turn', 'tilt', 'x', 'y'] as const) dn[k] += (to[k] - dn[k]) * follow;
    dn.glass += ((inside ? 1 : to.glass) - dn.glass) * (this.still ? 1 : 1 - Math.exp(-dt * 3.2));
    dn.zoom += ((inside ? this.zoomTo : to.zoom) - dn.zoom) * (this.still ? 1 : 1 - Math.exp(-dt * 3.6));
    if (this.cold && this.cortex) {
      this.cold = false;
      this.see(1);
      this.renderer.render(this.scene, this.camera);
    }
    this.see(dn.glass);

    const drift = this.still ? 0 : Math.sin(this.time * 0.17) * 0.09;
    const roams = this.view === 'cortex' || this.view === 'threshold' ? 1 : 0;
    const yaw = inside ? this.orbitAt.x + (this.noteId ? drift * 0.4 : drift * 1.6) : (drift + this.pointerSmooth.x * 0.16 + dn.turn) * roams;
    const pitch = inside ? this.orbitAt.y : (this.pointerSmooth.y * 0.07 + dn.tilt) * roams;
    this.brain.rotation.y += (yaw - this.brain.rotation.y) * ease;
    this.brain.rotation.x += (pitch - this.brain.rotation.x) * ease;

    this.camera.position.copy(this.now.look).addScaledVector(this.now.pos.clone().sub(this.now.look), dn.zoom);
    this.camera.lookAt(this.now.look);
    const w = this.canvas.clientWidth || 1;
    const h = this.canvas.clientHeight || 1;
    const sx = this.now.shift.x + dn.x;
    const sy = this.now.shift.y + dn.y - this.notch / h;
    this.camera.setViewOffset(w, h, -sx * w, sy * h, w, h);
    u.uCentre.value.set(0.5 + sx, 0.5 + sy);
    const far = this.now.far * dn.zoom;
    // Inside the glass, the far half fades on purpose: it is what gives the points depth.
    u.uFog.value.set(far * 0.95 - dn.glass * 0.5, far + 5.5 - dn.glass * 3.4);

    this.renderer.render(this.scene, this.camera);
    if (this.onFrame && this.view === 'cortex') this.onFrame(this.project(w, h, this.cells.map((c) => ({ id: c.id, at: c.soma }))));
    if (this.onFrame && inside) this.onFrame(this.project(w, h, this.noteMarks()));
  }

  /** Turns the shell to glass. Opaque is a separate state, so home costs nothing extra. */
  private see(glass: number) {
    const g = glass < 0.004 ? 0 : glass > 0.996 ? 1 : glass;
    this.uniforms.uGlass.value = g;
    if (this.cortex) {
      const mat = this.cortex.material;
      // Only the blending changes. Switching transparent would rebuild the shader mid-scroll.
      mat.blending = g > 0 ? NormalBlending : NoBlending;
      mat.depthWrite = g < 0.7;
    }
    for (const m of [this.notes, this.links, this.chosenLinks]) if (m) m.visible = g > 0;
    for (const m of this.topicMeshes) m.visible = this.view !== 'knowledge' || g < 0.35;
  }

  private noteMarks() {
    const marks = this.noteId || this.hoverId ? [] : [...this.folderMarks];
    const add = (id: string) => {
      const i = this.noteIndex.get(id);
      if (i !== undefined && !marks.some((m) => m.id === id)) marks.push({ id, at: this.placeOf(i) });
    };
    if (this.hoverId) add(this.hoverId);
    if (this.noteId) {
      add(this.noteId);
      const near = [...(this.neighbours.get(this.noteId) ?? [])];
      near.sort((a, b) => (this.neighbours.get(b)?.length ?? 0) - (this.neighbours.get(a)?.length ?? 0));
      near.slice(0, 7).forEach(add);
    }
    return marks;
  }

  private project(w: number, h: number, marks: { id: string; at: Vector3 }[]): ScreenTopic[] {
    const p = new Vector3();
    return marks.map((m) => {
      p.copy(m.at).applyMatrix4(this.brain.matrixWorld);
      const back = p.z < -0.25;
      p.project(this.camera);
      return { id: m.id, x: (p.x * 0.5 + 0.5) * w, y: (-p.y * 0.5 + 0.5) * h, back };
    });
  }
}
