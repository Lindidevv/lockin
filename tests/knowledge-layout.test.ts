import { describe, expect, it } from 'vitest';
import { insideCortex, placeNotes } from '../src/client/cortex/knowledge';
import type { GraphNode, KnowledgeGraph } from '../src/shared/graph';

const node = (id: string, domain: GraphNode['domain'], folderId: string = domain): GraphNode => ({
  id, title: id, folderId, folderName: folderId, domain, degree: 0,
});
const many: KnowledgeGraph = {
  nodes: Array.from({ length: 300 }, (_, i) => node(`n${i}`, i % 2 ? 'ai' : 'economy')),
  edges: Array.from({ length: 200 }, (_, i) => [`n${i}`, `n${i + 2}`] as [string, string]),
};
const gap = (p: Float32Array, a: number, b: number) =>
  Math.hypot(p[a * 3] - p[b * 3], p[a * 3 + 1] - p[b * 3 + 1], p[a * 3 + 2] - p[b * 3 + 2]);

describe('where notes live inside the cortex', () => {
  it('keeps every note inside the shell', () => {
    const p = placeNotes(many);
    for (let i = 0; i < many.nodes.length; i++) {
      expect(insideCortex(p[i * 3], p[i * 3 + 1], p[i * 3 + 2])).toBe(true);
    }
  });

  it('puts the same mind in the same place every time', () => {
    expect([...placeNotes(many)]).toEqual([...placeNotes(many)]);
  });

  it('keeps subjects apart: planning at the front, vision-side economy at the back', () => {
    const p = placeNotes(many);
    const mean = (d: string) => {
      const ids = many.nodes.map((n, i) => (n.domain === d ? i : -1)).filter((i) => i >= 0);
      return ids.reduce((s, i) => s + p[i * 3], 0) / ids.length;
    };
    expect(mean('economy') - mean('ai')).toBeGreaterThan(0.8);
  });

  it('draws connected notes closer than unconnected ones', () => {
    const nodes = Array.from({ length: 40 }, (_, i) => node(`n${i}`, 'cs'));
    const edges: [string, string][] = Array.from({ length: 10 }, (_, i) => [`n${i * 2}`, `n${i * 2 + 1}`]);
    const p = placeNotes({ nodes, edges });
    const avg = (pairs: number[][]) => pairs.reduce((s, [a, b]) => s + gap(p, a, b), 0) / pairs.length;
    const linked = avg(Array.from({ length: 10 }, (_, i) => [i * 2, i * 2 + 1]));
    const loose = avg(Array.from({ length: 10 }, (_, i) => [20 + i, 39 - i]));
    expect(linked).toBeLessThan(loose * 0.7);
  });

  it('copes with an empty mind and with links to notes that are gone', () => {
    expect(placeNotes({ nodes: [], edges: [] }).length).toBe(0);
    expect(placeNotes({ nodes: [node('a', 'cs')], edges: [['a', 'ghost']] }).length).toBe(3);
  });
});
