import { afterEach, describe, expect, it, vi } from 'vitest';
import { SAMPLE_GAME } from '../src/shared/sample-game';
import { startApi } from './helpers/api';

const LESSON = {
  title: 'Why attention works',
  guess: { question: 'What decides which word matters?', answer: 'A score between every pair.' },
  parts: [
    { heading: 'Scores', body: 'Each word asks a question.', why: 'Why not read in order?', cites: [1, 9] },
    { heading: 'Softmax', body: 'Scores become shares.', why: 'Why must they add to one?', cites: [2] },
  ],
  analogy: 'A room where everyone turns to the best speaker.',
  explainPrompt: 'Explain attention to a friend.',
  keyPoints: ['Scores between pairs of words', 'Softmax turns scores into shares'],
  cards: [{ frontMd: 'What does softmax do here?', backMd: 'Turns scores into shares.' }],
  missing: '',
};

/** Stands in for Google at the network edge and records what was sent. */
function gemini(...replies: unknown[]) {
  const sent: string[] = [];
  vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
    sent.push(String(init.body));
    const reply = replies[Math.min(sent.length - 1, replies.length - 1)];
    if (reply === 'down') return new Response('{}', { status: 500 });
    return Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify(reply) }] } }] });
  });
  return sent;
}
afterEach(() => vi.unstubAllGlobals());

const vault = (title: string, contentMd: string, links: string[] = []) => ({
  folderName: 'Vault', domain: 'ai', title, contentMd, links, contentHash: `hash-${title}-x`,
});
async function student(extra = {}) {
  const me = await startApi({ GOOGLE_API_KEY: 'k', ...extra }).signUp('ana');
  await me('POST', '/api/import/obsidian', {
    items: [
      vault('Transformer attention', '---\ntype: secret-frontmatter\n---\nAttention scores every pair of words.', ['Softmax']),
      vault('Softmax', 'Turns numbers into shares that add to one.'),
      vault('Sourdough', 'Feed the starter daily.'),
    ],
  });
  const graph = (await me('GET', '/api/graph')).data;
  return { me, folderId: graph.nodes.find((n: any) => n.title === 'Softmax').folderId as string };
}

describe('lessons built from your own notes', () => {
  it('reads the matching notes and the notes they link to, and nothing else', async () => {
    const { me } = await student();
    const sent = gemini(LESSON);
    const { status, data } = await me('POST', '/api/lessons', { question: 'How does attention work in a transformer?' });
    expect(status).toBe(201);
    expect(sent[0]).toContain('Attention scores every pair of words.');
    expect(sent[0]).toContain('Turns numbers into shares');
    expect(sent[0]).not.toContain('Feed the starter');
    expect(sent[0]).not.toContain('secret-frontmatter');
    expect(data.lesson.sources.map((s: any) => s.title)).toEqual(['Transformer attention', 'Softmax']);
    // A citation to a note that was never given is dropped.
    expect(data.lesson.parts[0].cites).toEqual([1]);
  });

  it('says so when no note matches', async () => {
    const { me } = await student();
    gemini(LESSON);
    const { data } = await me('POST', '/api/lessons', { question: 'Photosynthesis in cacti' });
    expect(data.lesson.sources).toEqual([]);
    expect(data.lesson.parts[0].cites).toEqual([]);
  });

  it('keeps a lesson as a note connected to its sources, with only the chosen cards', async () => {
    const { me, folderId } = await student();
    gemini(LESSON);
    const { data } = await me('POST', '/api/lessons', { question: 'How does attention work?' });
    const kept = await me('POST', `/api/lessons/${data.lesson.id}/keep`, { folderId, cards: [LESSON.cards[0]] });
    expect(kept.status).toBe(201);
    const graph = (await me('GET', '/api/graph')).data;
    const node = graph.nodes.find((n: any) => n.title === 'Why attention works');
    expect(node.degree).toBe(2);
    const topic = (await me('GET', `/api/folders/${folderId}`)).data;
    expect(topic.cards.map((c: any) => [c.frontMd, c.status])).toEqual([[LESSON.cards[0].frontMd, 'active']]);
  });

  it('marks an explanation, even when the AI is unreachable', async () => {
    const { me } = await student();
    gemini(LESSON, 'down');
    const { data } = await me('POST', '/api/lessons', { question: 'attention' });
    const { data: g } = await me('POST', `/api/lessons/${data.lesson.id}/explain`, {
      answer: 'There are scores between pairs of words in the sentence.',
    });
    expect(g.grade.score).toBe(50);
    expect(g.grade.missedPoints).toEqual(['Softmax turns scores into shares']);
  });

  it('gives the daily allowance back when the AI fails, and explains a missing key', async () => {
    const { me } = await student();
    gemini('down');
    expect((await me('POST', '/api/lessons', { question: 'attention' })).status).toBe(502);
    expect((await me('GET', '/api/radar')).data.quota.quizGensUsed).toBe(0);
    const { me: keyless } = await student({ GOOGLE_API_KEY: '' });
    const res = await keyless('POST', '/api/lessons', { question: 'attention' });
    expect(res.status).toBe(400);
    expect(res.data.error).toMatch(/Settings/);
  });

  it('keeps lessons private', async () => {
    const api = startApi({ GOOGLE_API_KEY: 'k' });
    const ana = await api.signUp('ana');
    const ben = await api.signUp('ben');
    gemini(LESSON);
    const { data } = await ana('POST', '/api/lessons', { question: 'attention' });
    const id = data.lesson.id;
    expect((await ben('GET', `/api/lessons/${id}`)).status).toBe(404);
    expect((await ben('POST', `/api/lessons/${id}/explain`, { answer: 'x' })).status).toBe(404);
    expect((await ben('DELETE', `/api/lessons/${id}`)).status).toBe(404);
    expect((await ben('GET', '/api/lessons')).data.lessons).toEqual([]);
    expect((await ana('GET', '/api/lessons')).data.lessons).toHaveLength(1);
  });
});

describe('games', () => {
  const broken = { ...SAMPLE_GAME, shocks: SAMPLE_GAME.shocks.slice(0, 3).map((s) => ({ ...s, node: 'nowhere' })) };

  it('sends an unfair game back once with the reasons, then plays the fixed one', async () => {
    const { me } = await student();
    const sent = gemini(broken, SAMPLE_GAME);
    const { status, data } = await me('POST', '/api/games', { question: 'web servers' });
    expect(status).toBe(201);
    expect(sent).toHaveLength(2);
    expect(sent[1]).toContain('nowhere');
    expect(data.game.spec.title).toBe(SAMPLE_GAME.title);
  });

  it('never serves a game that cannot be played', async () => {
    const { me } = await student();
    gemini(broken);
    const { status } = await me('POST', '/api/games', { question: 'web servers' });
    expect(status).toBe(502);
    expect((await me('GET', '/api/radar')).data.quota.quizGensUsed).toBe(0);
  });
});

describe('a lesson that comes back malformed', () => {
  it('is sent back once with the reasons, then saved', async () => {
    const { me } = await student();
    const sent = gemini({ ...LESSON, keyPoints: [] }, LESSON);
    const { status } = await me('POST', '/api/lessons', { question: 'How does attention work?' });
    expect(status).toBe(201);
    expect(sent[1]).toContain('keyPoints');
  });
});

describe('cards from a pasted summary', () => {
  it('proposes cards that wait for approval', async () => {
    const { me, folderId } = await student();
    const { data: n } = await me('POST', `/api/folders/${folderId}/notes`, { title: 'Chat', contentMd: 'Softmax...', origin: 'claude' });
    gemini({ cards: LESSON.cards });
    expect((await me('POST', `/api/notes/${n.note.id}/cards`)).data.proposed).toBe(1);
    const topic = (await me('GET', `/api/folders/${folderId}`)).data;
    expect(topic.cards[0].status).toBe('pending_approval');
  });
});

describe('explaining a whole topic', () => {
  it('checks the explanation against the cards in it', async () => {
    const { me, folderId } = await student({ GOOGLE_API_KEY: '' });
    expect((await me('POST', `/api/folders/${folderId}/explain`, { answer: 'x' })).status).toBe(400);
    await me('POST', `/api/folders/${folderId}/cards`, { frontMd: 'What is softmax?', backMd: 'Turns scores into shares' });
    await me('POST', `/api/folders/${folderId}/cards`, { frontMd: 'What is a query?', backMd: 'Question vector asked by every token' });
    const { data } = await me('POST', `/api/folders/${folderId}/explain`, { answer: 'It turns scores into shares.' });
    expect(data.grade.score).toBe(50);
    expect(data.missed.map((m: any) => m.frontMd)).toEqual(['What is a query?']);
  });
});

describe('when a free Gemini key runs into its daily limit', () => {
  const answering = (works: string | null) =>
    vi.stubGlobal('fetch', async (url: string) =>
      works && String(url).includes(works)
        ? Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify(LESSON) }] } }] })
        : new Response('{}', { status: 429 }),
    );

  it('moves on to the next model, because each has its own allowance', async () => {
    const { me } = await student();
    answering('flash-lite');
    expect((await me('POST', '/api/lessons', { question: 'How does attention work?' })).status).toBe(201);
  });

  it('says what happened and what to do once all of them are used up', async () => {
    const { me } = await student();
    answering(null);
    const { status, data } = await me('POST', '/api/lessons', { question: 'How does attention work?' });
    expect(status).toBe(502);
    expect(data.error).toMatch(/free requests.*used up/i);
  });
});

describe('a lesson about one open note', () => {
  it('always reads that note, even when its title says nothing', async () => {
    const { me } = await student();
    const { data: graph } = await me('GET', '/api/graph');
    const sent = gemini(LESSON);
    const noteId = graph.nodes.find((n: any) => n.title === 'Sourdough').id;
    const { data } = await me('POST', '/api/lessons', { question: 'How to use it', noteId });
    expect(sent[0]).toContain('Feed the starter daily.');
    expect(data.lesson.sources[0].title).toBe('Sourdough');
  });
});

describe('searching in Albanian', () => {
  it('finds a word whatever the case of its first letter', async () => {
    const { me, folderId } = await student();
    await me('POST', `/api/folders/${folderId}/notes`, { title: 'Tregu', contentMd: 'Çmimi rritet kur oferta bie.' });
    const sent = gemini(LESSON);
    await me('POST', '/api/lessons', { question: 'çmimi' });
    expect(sent[0]).toContain('oferta bie');
  });
});

describe('keeping a lesson twice', () => {
  it('does not add the same card again', async () => {
    const { me, folderId } = await student();
    gemini(LESSON);
    const { data } = await me('POST', '/api/lessons', { question: 'attention' });
    const keep = { folderId, cards: LESSON.cards };
    expect((await me('POST', `/api/lessons/${data.lesson.id}/keep`, keep)).data.cards).toBe(1);
    expect((await me('POST', `/api/lessons/${data.lesson.id}/keep`, keep)).data.cards).toBe(0);
    expect((await me('GET', `/api/folders/${folderId}`)).data.cards).toHaveLength(1);
  });
});

describe('explaining something back at length', () => {
  it('reads the whole explanation, and says so when it is too long', async () => {
    const { me } = await student();
    const grade = { score: 90, passed: true, recommendedRating: 3, feedback: 'Good.', missedPoints: [] };
    const sent = gemini(LESSON, grade);
    const { data } = await me('POST', '/api/lessons', { question: 'attention' });
    const path = `/api/lessons/${data.lesson.id}/explain`;
    await me('POST', path, { answer: `${'word '.repeat(1400)} the very last point` });
    expect(sent[1]).toContain('the very last point');
    const long = await me('POST', path, { answer: 'x'.repeat(8001) });
    expect(long.status).toBe(400);
    expect(long.data.error).toMatch(/8,000/);
  });

  it('counts against the daily allowance, then falls back to checking without AI', async () => {
    const { me } = await student();
    const sent = gemini(LESSON, { score: 90, passed: true, recommendedRating: 3, feedback: 'Good.', missedPoints: [] });
    const { data } = await me('POST', '/api/lessons', { question: 'attention' });
    for (let i = 0; i < 16; i++) {
      const r = await me('POST', `/api/lessons/${data.lesson.id}/explain`, { answer: 'Scores between pairs of words' });
      expect(r.status).toBe(200);
    }
    expect(sent).toHaveLength(1 + 15);
  });
});

describe('a saved lesson whose data is damaged', () => {
  it('says so instead of breaking', async () => {
    const api = startApi({ GOOGLE_API_KEY: 'k' });
    const me = await api.signUp('ana');
    gemini(LESSON);
    const { data } = await me('POST', '/api/lessons', { question: 'attention' });
    await api.db.prepare("UPDATE lessons SET body_json = '{\"title\":'").run();
    const res = await me('GET', `/api/lessons/${data.lesson.id}`);
    expect(res.status).toBe(410);
    expect(res.data.error).toMatch(/cannot be opened/);
  });
});

describe('learning from a video', () => {
  const VIDEO = {
    title: 'How caches work', channelName: 'Someone', summaryMd: 'Caches keep copies close.', aiReferenceMd: '## Caches\n\nCopies kept close to the reader.',
    keyMoments: [], formulasOrCode: [],
    suggestedCards: [{ cardType: 'recall', frontMd: 'Why keep a copy close?', backMd: 'It is faster to reach.', rubric: [] }],
  };

  it('answers only when the note and cards are saved, so nothing is cut off half way', async () => {
    const { me, folderId } = await student();
    gemini(VIDEO);
    const { data } = await me('POST', `/api/folders/${folderId}/sources/youtube`, { url: 'https://youtu.be/dQw4w9WgXcQ' });
    expect(data.status).toBe('ready');
    const topic = (await me('GET', `/api/folders/${folderId}`)).data;
    expect(topic.notes.some((n: any) => n.origin === 'video')).toBe(true);
    expect(topic.cards[0].status).toBe('pending_approval');
  });

  it('never leaves a video watching for ever', async () => {
    const api = startApi({ GOOGLE_API_KEY: 'k' });
    const me = await api.signUp('ana');
    const { data: f } = await me('POST', '/api/folders', { name: 'A', domain: 'cs' });
    gemini(VIDEO);
    await me('POST', `/api/folders/${f.folder.id}/sources/youtube`, { url: 'https://youtu.be/dQw4w9WgXcQ' });
    await api.db.prepare("UPDATE sources SET status = 'watching', updated_at = 1").run();
    const { sources } = (await me('GET', `/api/folders/${f.folder.id}`)).data;
    expect(sources[0].status).toBe('failed');
    expect(sources[0].errorMessage).toMatch(/again/i);
  });
});
