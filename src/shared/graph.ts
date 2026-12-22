import type { DomainId } from './brand';

export interface GraphNode {
  id: string;
  title: string;
  folderId: string;
  folderName: string;
  domain: DomainId;
  /** Made here by learning something, not brought in or typed. */
  learned?: boolean;
  /** How many other notes this one is connected to. */
  degree: number;
}

export interface KnowledgeGraph {
  nodes: GraphNode[];
  /** Pairs of note ids. Each connection appears once, whichever way it was written. */
  edges: [string, string][];
}

const key = (title: string) => title.trim().toLowerCase();

/** The page names inside [[Page]], [[folder/Page|label]] and [[Page#heading]]. */
export function extractLinks(md: string): string[] {
  const found = new Set<string>();
  for (const m of md.matchAll(/\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|[^\]]*)?\]\]/g)) {
    const name = m[1].split('/').pop()?.replace(/\.md$/i, '').trim();
    if (name) found.add(name);
  }
  return [...found].slice(0, 200);
}

/** Titles of other notes that a text names word for word. One-word titles are left out: they turn up by chance. */
export function mentions(text: string, titles: string[], own: string): string[] {
  const words = (s: string) => ` ${s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()} `;
  const said = words(text);
  const found = titles.filter((t) => key(t) !== key(own) && words(t).trim().includes(' ') && said.includes(words(t)));
  return [...new Set(found)].slice(0, 12);
}

export function buildGraph(
  notes: (Omit<GraphNode, 'degree'> & { links: string[] })[],
): KnowledgeGraph {
  const byTitle = new Map<string, typeof notes>();
  for (const n of notes) {
    const k = key(n.title);
    byTitle.set(k, [...(byTitle.get(k) ?? []), n]);
  }
  const edges = new Map<string, [string, string]>();
  const degree = new Map<string, number>();
  for (const n of notes) {
    for (const link of n.links) {
      const matches = byTitle.get(key(link));
      const target = matches?.find((m) => m.folderId === n.folderId) ?? matches?.[0];
      if (!target || target.id === n.id) continue;
      const pair: [string, string] = n.id < target.id ? [n.id, target.id] : [target.id, n.id];
      const id = pair.join(' ');
      if (edges.has(id)) continue;
      edges.set(id, pair);
      for (const p of pair) degree.set(p, (degree.get(p) ?? 0) + 1);
    }
  }
  return {
    nodes: notes.map(({ links: _links, ...n }) => ({ ...n, degree: degree.get(n.id) ?? 0 })),
    edges: [...edges.values()],
  };
}

/**
 * Interleaving: one card from each topic in turn, so small topics come up as early as big ones and
 * the topic changes whenever another one still has cards. Order inside a topic is kept.
 */
export function interleave<T extends { folderId: string }>(cards: T[]): T[] {
  const piles = new Map<string, T[]>();
  for (const c of cards) piles.set(c.folderId, [...(piles.get(c.folderId) ?? []), c]);
  const out: T[] = [];
  for (let turn = 0; out.length < cards.length; turn++) {
    for (const pile of piles.values()) if (turn < pile.length) out.push(pile[turn]);
  }
  return out;
}
