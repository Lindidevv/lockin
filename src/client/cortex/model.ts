import { DOMAINS, type DomainId } from '../../shared/brand';
import type { KnowledgeGraph } from '../../shared/graph';
import type { FolderWithHealth } from '../../shared/types';
import { seeded } from './seeded';

export type Vec3 = [number, number, number];
export type MemoryState = 'held' | 'drifting' | 'fading' | 'new';
export type CortexView = 'threshold' | 'cortex' | 'topic' | 'neuron' | 'rest' | 'knowledge';

/** Never-reviewed topics are "new", so nobody is told they forgot something they have not learned. */
export function memoryState(t: FolderWithHealth): MemoryState {
  if (t.totalCards === 0 || t.lastReviewedAt == null) return 'new';
  if (t.meanRetrievability >= 85) return 'held';
  if (t.meanRetrievability >= 70) return 'drifting';
  return 'fading';
}

export const STATE_LABEL: Record<MemoryState, string> = {
  held: 'Holding',
  drifting: 'Drifting',
  fading: 'Fading',
  new: 'New',
};

/** 0.3..1. The floor keeps a neglected mind readable instead of dead. */
export function glowOf(t: FolderWithHealth): number {
  if (memoryState(t) === 'new') return 0.5;
  const r = Math.max(0, Math.min(100, t.meanRetrievability)) / 100;
  return 0.3 + 0.7 * r * r;
}

export function rankTopics(topics: FolderWithHealth[]): FolderWithHealth[] {
  const group = (t: FolderWithHealth) => (t.dueCards > 0 ? 0 : memoryState(t) === 'new' ? 2 : 1);
  return [...topics].sort(
    (a, b) => group(a) - group(b) || a.meanRetrievability - b.meanRetrievability || a.createdAt - b.createdAt,
  );
}

export function headline({
  dueTotal,
  topicCount,
  cardCount,
}: {
  dueTotal: number;
  topicCount: number;
  cardCount?: number;
}): string {
  if (topicCount === 0) return 'Nothing here yet. Plant a first memory.';
  if (cardCount === 0) return 'Your topics have no cards yet.';
  if (dueTotal === 0) return 'Everything is holding.';
  return dueTotal === 1 ? '1 memory is waiting for you.' : `${dueTotal} memories are waiting for you.`;
}

export function regionOf(domain: string): DomainId {
  return DOMAINS.find((d) => d.id === domain)?.id ?? 'other';
}

const dist2 = (a: Vec3, b: Vec3) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;

/**
 * Oldest first, each topic takes the free site farthest from its neighbours. Adding a topic
 * therefore never moves an existing one: a memory keeps its place in the mind.
 */
export function placeTopics(
  topics: Pick<FolderWithHealth, 'id' | 'domain' | 'createdAt'>[],
  sites: Record<DomainId, Vec3[]>,
): Map<string, Vec3> {
  const placed = new Map<string, Vec3>();
  const used: Partial<Record<DomainId, Vec3[]>> = {};
  const ordered = [...topics].sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id));
  for (const t of ordered) {
    const region = regionOf(t.domain);
    const pool = sites[region];
    const taken = (used[region] ??= []);
    let best = pool[taken.length % pool.length];
    if (taken.length > 0 && taken.length < pool.length) {
      let bestGap = -1;
      for (const site of pool) {
        const gap = Math.min(...taken.map((u) => dist2(site, u)));
        if (gap > bestGap) {
          bestGap = gap;
          best = site;
        }
      }
    }
    taken.push(best);
    placed.set(t.id, best);
  }
  return placed;
}

export function sceneFor(pathname: string): { view: CortexView; topicId: string | null } {
  const topic = pathname.match(/^\/app\/folders\/([^/]+)/);
  if (topic) {
    try {
      return { view: 'topic', topicId: decodeURIComponent(topic[1]) };
    } catch {
      return { view: 'topic', topicId: null };
    }
  }
  if (pathname.startsWith('/app/knowledge')) return { view: 'knowledge', topicId: null };
  if (pathname.startsWith('/app/drill')) return { view: 'neuron', topicId: null };
  if (/^\/app\/?$/.test(pathname)) return { view: 'cortex', topicId: null };
  if (pathname.startsWith('/app')) return { view: 'rest', topicId: null };
  return { view: 'threshold', topicId: null };
}

/** What a signed-out visitor sees: an example mind. Never shown as anyone's data. */
export const GUEST_TOPICS: FolderWithHealth[] = DOMAINS.flatMap((d, i) =>
  [96, 78, 58].slice(0, i % 3 === 2 ? 1 : 2 + (i % 2)).map((held, k) => ({
    id: `guest-${d.id}-${k}`,
    parentId: null,
    name: d.id,
    domain: d.id,
    category: '',
    description: '',
    lastReviewedAt: 1,
    createdAt: i * 10 + k,
    updatedAt: 0,
    noteCount: 0,
    sourceCount: 0,
    totalCards: 12,
    dueCards: 0,
    pendingCards: 0,
    meanRetrievability: held,
    decayAlert: false,
    daysSinceReview: null,
  })),
);

/** Example notes for the entrance, linked the way real ones are: a few hubs, many small pages. */
export const GUEST_GRAPH: KnowledgeGraph = (() => {
  const rand = seeded(4);
  const nodes = DOMAINS.flatMap((d) =>
    Array.from({ length: 70 }, (_, i) => ({
      id: `guest-note-${d.id}-${i}`,
      title: '',
      folderId: `${d.id}-${i % 3}`,
      folderName: '',
      domain: d.id,
      degree: i < 4 ? 16 : 1 + Math.floor(rand() * 4),
    })),
  );
  const edges = nodes.flatMap((n, i): [string, string][] => {
    const region = Math.floor(i / 70) * 70;
    const hub = nodes[region + Math.floor(rand() * 4)];
    const far = nodes[Math.floor(rand() * nodes.length)];
    return [[n.id, hub.id], ...(rand() > 0.7 ? [[n.id, far.id] as [string, string]] : [])];
  });
  return { nodes, edges: edges.filter(([a, b]) => a !== b) };
})();
