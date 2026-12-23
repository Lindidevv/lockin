import { describe, expect, it } from 'vitest';
import type { FolderWithHealth } from '../src/shared/types';
import { glowOf, headline, memoryState, placeTopics, rankTopics, sceneFor } from '../src/client/cortex/model';

function topic(patch: Partial<FolderWithHealth>): FolderWithHealth {
  return {
    id: 'a', parentId: null, name: 'A', domain: 'cs', category: '', description: '', lastReviewedAt: 1, createdAt: 1,
    updatedAt: 1, noteCount: 0, sourceCount: 0, totalCards: 4, dueCards: 0, pendingCards: 0,
    meanRetrievability: 90, decayAlert: false, daysSinceReview: 0, ...patch,
  };
}

describe('memory state', () => {
  it('separates held, drifting and fading topics', () => {
    expect(memoryState(topic({ meanRetrievability: 85 }))).toBe('held');
    expect(memoryState(topic({ meanRetrievability: 84 }))).toBe('drifting');
    expect(memoryState(topic({ meanRetrievability: 69 }))).toBe('fading');
  });

  it('never calls a topic forgotten before it has been learned', () => {
    expect(memoryState(topic({ lastReviewedAt: null, meanRetrievability: 0 }))).toBe('new');
    expect(memoryState(topic({ totalCards: 0, meanRetrievability: 0 }))).toBe('new');
  });
});

describe('glow', () => {
  it('gets brighter as retention rises', () => {
    expect(glowOf(topic({ meanRetrievability: 95 }))).toBeGreaterThan(glowOf(topic({ meanRetrievability: 60 })));
  });

  it('never goes dark, even for a fully forgotten topic', () => {
    expect(glowOf(topic({ meanRetrievability: 0 }))).toBeGreaterThanOrEqual(0.25);
  });
});

describe('topic ranking', () => {
  it('puts due topics first, weakest on top, and new topics last', () => {
    const ranked = rankTopics([
      topic({ id: 'new', lastReviewedAt: null, meanRetrievability: 0 }),
      topic({ id: 'strong', meanRetrievability: 95 }),
      topic({ id: 'due-ok', dueCards: 2, meanRetrievability: 80 }),
      topic({ id: 'due-weak', dueCards: 1, meanRetrievability: 40 }),
    ]);
    expect(ranked.map((t) => t.id)).toEqual(['due-weak', 'due-ok', 'strong', 'new']);
  });

  it('keeps a new topic with cards waiting above rested ones', () => {
    const ranked = rankTopics([
      topic({ id: 'rested', meanRetrievability: 75 }),
      topic({ id: 'new-due', lastReviewedAt: null, dueCards: 2 }),
    ]);
    expect(ranked[0].id).toBe('new-due');
  });
});

describe('headline', () => {
  it('counts what is waiting in plain language', () => {
    expect(headline({ dueTotal: 12, topicCount: 3 })).toBe('12 memories are waiting for you.');
    expect(headline({ dueTotal: 1, topicCount: 3 })).toBe('1 memory is waiting for you.');
  });
  it('confirms when nothing is due, and invites when the mind is empty', () => {
    expect(headline({ dueTotal: 0, topicCount: 3 })).toBe('Everything is holding.');
    // Topics without cards have nothing to hold yet.
    expect(headline({ dueTotal: 0, topicCount: 3, cardCount: 0 })).toBe('Your topics have no cards yet.');
    expect(headline({ dueTotal: 0, topicCount: 0 })).toBe('Nothing here yet. Plant a first memory.');
  });
});

describe('placing topics on the cortex', () => {
  const line = (y: number) => [0, 10, 20, 30, 40].map((x): [number, number, number] => [x, y, 0]);
  const sites = { cs: line(0), ai: line(100), tech: line(200), trading: line(300), economy: line(400), other: line(500) };

  it('puts each topic in the region of its own domain', () => {
    const placed = placeTopics([topic({ id: 'a', domain: 'cs' }), topic({ id: 'b', domain: 'economy' })], sites);
    expect(sites.cs).toContain(placed.get('a'));
    expect(sites.economy).toContain(placed.get('b'));
  });

  it('spreads topics apart inside one region', () => {
    const placed = placeTopics([topic({ id: 'a' }), topic({ id: 'b', createdAt: 2 })], sites);
    expect(placed.get('a')).toEqual([0, 0, 0]);
    expect(placed.get('b')).toEqual([40, 0, 0]);
  });

  it('never moves an existing topic when a new one is created', () => {
    const old = [topic({ id: 'a', createdAt: 1 }), topic({ id: 'b', createdAt: 2 })];
    const before = placeTopics(old, sites);
    const after = placeTopics([topic({ id: 'c', createdAt: 3 }), ...old], sites);
    expect(after.get('a')).toEqual(before.get('a'));
    expect(after.get('b')).toEqual(before.get('b'));
  });

  it('still places every topic when a region runs out of room, or its domain is unknown', () => {
    const many = Array.from({ length: 9 }, (_, i) => topic({ id: `t${i}`, createdAt: i }));
    expect(placeTopics(many, sites).size).toBe(9);
    const odd = placeTopics([topic({ id: 'x', domain: 'retired' as never })], sites);
    expect(sites.other).toContain(odd.get('x'));
  });
});

describe('which part of the mind a route shows', () => {
  it('maps every app route to a scene', () => {
    expect(sceneFor('/app')).toEqual({ view: 'cortex', topicId: null });
    expect(sceneFor('/app/folders/abc')).toEqual({ view: 'topic', topicId: 'abc' });
    expect(sceneFor('/app/drill')).toEqual({ view: 'neuron', topicId: null });
    expect(sceneFor('/app/quizzes/9')).toEqual({ view: 'rest', topicId: null });
    expect(sceneFor('/login')).toEqual({ view: 'threshold', topicId: null });
  });
});

describe('sceneFor with a broken address', () => {
  it('still resolves to a topic view instead of throwing', () => {
    expect(sceneFor('/app/folders/%zz')).toEqual({ view: 'topic', topicId: null });
  });
});
