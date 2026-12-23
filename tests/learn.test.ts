import { afterEach, describe, expect, it, vi } from 'vitest';
import { SAMPLE_GAME } from '../src/shared/sample-game';
import { SAMPLE_ANATOMY } from '../src/shared/sample-anatomy';
import { nothingToCorrect, startApi } from './helpers/api';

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
    const check = nothingToCorrect(init);
    if (check) return check;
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
    expect(sent[1]).toContain('survives with nobody playing');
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

describe('what you learn is kept by itself', () => {
  const place = (topic: string, related: number[] = []) => ({ place: { topic, domain: 'ai', related } });

  it('files a lesson in a group and joins it to its sources without being asked', async () => {
    const { me } = await student();
    gemini({ ...LESSON, ...place('Transformers') });
    const { data } = await me('POST', '/api/lessons', { question: 'How does attention work?' });
    expect(data.lesson.saved.folderName).toBe('Transformers');
    const graph = (await me('GET', '/api/graph')).data;
    const node = graph.nodes.find((n: any) => n.title === 'Why attention works');
    expect(node).toMatchObject({ folderName: 'Transformers', domain: 'ai', degree: 2, learned: true });
    expect(graph.nodes.find((n: any) => n.title === 'Softmax').learned).toBe(false);
  });

  it('joins it only to the notes it really used, and numbers the citations to match', async () => {
    const { me } = await student();
    const second = { ...LESSON, parts: LESSON.parts.map((p) => ({ ...p, cites: [2] })) };
    gemini(second, { ...SAMPLE_ANATOMY, place: { topic: 'Transformers', domain: 'ai', related: [], used: [] } });
    const { data } = await me('POST', '/api/lessons', { question: 'How does attention work?' });
    expect(data.lesson.sources.map((s: any) => s.title)).toEqual(['Softmax']);
    expect(data.lesson.parts[0].cites).toEqual([1]);
    const { data: made } = await me('POST', '/api/anatomies', { question: 'How does attention work?' });
    expect(made.anatomy.sources).toEqual([]);
    const graph = (await me('GET', '/api/graph')).data;
    expect(graph.nodes.find((n: any) => n.title === SAMPLE_ANATOMY.title).degree).toBe(0);
  });

  it('puts the next thing in the same group and joins it to the earlier one', async () => {
    const { me } = await student();
    gemini({ ...LESSON, ...place('Transformers') }, { ...SAMPLE_GAME, ...place('transformers', [1]) }, { ...SAMPLE_ANATOMY, ...place('Transformers', [2, 99]) });
    await me('POST', '/api/lessons', { question: 'How does attention work?' });
    await me('POST', '/api/games', { question: 'zebra logistics' });
    const { status, data } = await me('POST', '/api/anatomies', { question: 'zebra anatomy' });
    expect(status).toBe(201);
    expect(data.anatomy.spec.pieces).toHaveLength(6);
    expect(data.anatomy.saved.related).toEqual(['Why attention works']);
    const graph = (await me('GET', '/api/graph')).data;
    const learned = graph.nodes.filter((n: any) => n.learned);
    expect(learned.map((n: any) => n.folderName)).toEqual(['Transformers', 'Transformers', 'Transformers']);
    const id = (title: string) => learned.find((n: any) => n.title === title).id;
    const joined = (a: string, b: string) => graph.edges.some((e: string[]) => e.includes(id(a)) && e.includes(id(b)));
    expect(joined('Keep the site up', 'Why attention works')).toBe(true);
    expect(joined('How a memory is kept', 'Why attention works')).toBe(true);
  });

  it('joins a piece you went inside to the breakdown it came from', async () => {
    const { me } = await student();
    gemini(SAMPLE_ANATOMY, { ...SAMPLE_ANATOMY, title: 'Inside the hippocampus' });
    const first = (await me('POST', '/api/anatomies', { question: 'memory in people' })).data.anatomy;
    await me('POST', '/api/anatomies', { question: 'the hippocampus', fromId: first.id });
    const graph = (await me('GET', '/api/graph')).data;
    const ends = graph.nodes.filter((n: any) => n.learned).map((n: any) => n.id);
    expect(graph.edges.some((e: string[]) => e.every((x) => ends.includes(x)))).toBe(true);
  });

  it('moves the note when you choose another topic, and never makes a second copy', async () => {
    const { me, folderId } = await student();
    gemini({ ...LESSON, ...place('Transformers') });
    const { data } = await me('POST', '/api/lessons', { question: 'How does attention work?' });
    await me('POST', `/api/lessons/${data.lesson.id}/keep`, { folderId, cards: [] });
    await me('POST', `/api/lessons/${data.lesson.id}/keep`, { folderId, cards: [] });
    const copies = (await me('GET', '/api/graph')).data.nodes.filter((n: any) => n.title === 'Why attention works');
    expect(copies.map((n: any) => n.folderId)).toEqual([folderId]);
  });

  it('adds your own words once they are good enough, replacing the last attempt', async () => {
    const { me } = await student();
    const grade = (score: number) => ({ score, passed: score > 60, recommendedRating: 3, feedback: 'Fine.', missedPoints: [], nextQuestion: 'What if two scores tie?' });
    gemini(LESSON, grade(30), grade(80), grade(90));
    const { data } = await me('POST', '/api/lessons', { question: 'How does attention work?' });
    const say = (answer: string) => me('POST', `/api/lessons/${data.lesson.id}/explain`, { answer });
    const note = async () => (await me('GET', `/api/notes/${data.lesson.saved.noteId}`)).data.note.contentMd as string;
    await say('Weak attempt that misses it.');
    expect(await note()).not.toContain('Weak attempt');
    expect((await say('Every word scores every other word.')).data.grade.nextQuestion).toBe('What if two scores tie?');
    expect(await note()).toContain('Every word scores every other word.');
    await say('Scores become shares, then a weighted mix.');
    expect(await note()).toContain('a weighted mix');
    expect(await note()).not.toContain('scores every other word');
  });

  it('keeps your best explanation, and never touches what you wrote around it', async () => {
    const { me } = await student();
    const grade = (score: number) => ({ score, passed: true, recommendedRating: 3, feedback: 'Fine.', missedPoints: [], nextQuestion: null });
    gemini(LESSON, grade(80), grade(62), grade(95), grade(99));
    const { data } = await me('POST', '/api/lessons', { question: 'How does attention work?' });
    const { noteId, folderId } = data.lesson.saved;
    const say = (answer: string) => me('POST', `/api/lessons/${data.lesson.id}/explain`, { answer });
    const note = async () => (await me('GET', `/api/notes/${noteId}`)).data.note.contentMd as string;
    const edit = (contentMd: string) => me('PUT', `/api/notes/${noteId}`, { folderId, title: 'Why attention works', contentMd });
    // A model that leaves the next question empty still counts as having answered.
    expect((await say('Every word scores every other word.')).data.grade.score).toBe(80);
    await say('A worse attempt.');
    expect(await note()).not.toContain('A worse attempt.');
    await edit(`${await note()}\n\nMy remark below.`);
    await say('The best attempt.');
    expect(await note()).toContain('The best attempt.');
    expect(await note()).toContain('My remark below.');
    await edit((await note()).replace('The best attempt.', 'I rewrote this by hand.'));
    await say('Even better.');
    expect(await note()).toContain('I rewrote this by hand.');
  });

  it('joins a lesson to the game made from it, even when both get the same title', async () => {
    const { me } = await student();
    gemini(LESSON, { ...SAMPLE_GAME, title: LESSON.title });
    const { data } = await me('POST', '/api/lessons', { question: 'How does attention work?' });
    const { data: made } = await me('POST', '/api/games', { question: 'zebra', fromId: data.lesson.id });
    const graph = (await me('GET', '/api/graph')).data;
    const ends = [data.lesson.saved.noteId, made.game.saved.noteId];
    expect(graph.edges.some((e: string[]) => ends.every((x) => e.includes(x)))).toBe(true);
  });

  it('offers notes from chats and videos as neighbours too, and joins a note that names one', async () => {
    const { me, folderId } = await student();
    await me('POST', `/api/folders/${folderId}/notes`, { title: 'Vector search basics', contentMd: 'From a chat.', origin: 'chatgpt' });
    await me('POST', `/api/folders/${folderId}/notes`, { title: 'RAG summary', contentMd: 'It starts with vector search basics, then ranks.', origin: 'claude' });
    const graph = (await me('GET', '/api/graph')).data;
    const id = (title: string) => graph.nodes.find((n: any) => n.title === title).id;
    expect(graph.edges.some((e: string[]) => e.includes(id('Vector search basics')) && e.includes(id('RAG summary')))).toBe(true);
    const sent = gemini(LESSON);
    await me('POST', '/api/lessons', { question: 'zebra' });
    expect(sent[0]).toContain('RAG summary');
  });

  it('never lets answers from the example game into a game about something else', async () => {
    const { me } = await student();
    const t = SAMPLE_GAME.transfer!;
    const body = { ...SAMPLE_GAME, title: 'Staying awake', nodes: SAMPLE_GAME.nodes.map((n, i) => ({ ...n, label: `Body part ${i}` })) };
    const leaky = { ...body, transfer: { ...t, options: ['It blocks the signal', `${SAMPLE_GAME.nodes[0].label}: it adds room`, 'It adds energy'] } };
    const sent = gemini(leaky, leaky);
    const { status, data } = await me('POST', '/api/games', { question: 'zebra' });
    expect(sent.length).toBe(2);
    expect(status).toBe(201);
    expect(data.game.spec.transfer).toBeUndefined();
  });

  it('sends back a game that mending made too small, instead of breaking', async () => {
    const { me } = await student();
    const n = (id: string, role: string) => ({ id, label: `Part ${id}`, role, what: 'Something real' });
    const e = (from: string, to: string, sign: number) => ({ from, to, sign, why: 'Because it does.' });
    const hit = { title: 'Hit', text: 'Something happens.', node: 'mid', delta: -1 };
    const small = {
      ...SAMPLE_GAME,
      nodes: [n('a', 'lever'), n('b', 'lever'), n('mid', 'link'), n('end', 'vital'), n('loose', 'link')],
      edges: [e('a', 'mid', 1), e('b', 'mid', 1), e('mid', 'end', 1), e('mid', 'loose', 1)],
      shocks: Array.from({ length: 6 }, () => hit),
    };
    const sent = gemini(small, SAMPLE_GAME);
    const { status, data } = await me('POST', '/api/games', { question: 'zebra' });
    expect(sent.length).toBe(2);
    expect(status).toBe(201);
    expect(data.game.spec.title).toBe(SAMPLE_GAME.title);
  });
});

describe('a breakdown', () => {
  it('is sent back once when a step points nowhere', async () => {
    const { me } = await student();
    const bad = { ...SAMPLE_ANATOMY, steps: [...SAMPLE_ANATOMY.steps, { from: 'cortex', to: 'moon', text: 'Up it goes.' }] };
    const sent = gemini(bad, SAMPLE_ANATOMY);
    const { data } = await me('POST', '/api/anatomies', { question: 'memory in people' });
    expect(sent[1]).toContain('moon');
    const again = (await me('GET', `/api/lessons/${data.anatomy.id}`)).data;
    expect(again.anatomy.spec.title).toBe(SAMPLE_ANATOMY.title);
  });
});

describe('sending what you learned to the vault', () => {
  it('hands over only what was made here, with its links, to the owner of the token', async () => {
    const api = startApi({ GOOGLE_API_KEY: 'k' });
    const ana = await api.signUp('ana');
    const ben = await api.signUp('ben');
    await ana('POST', '/api/import/obsidian', { items: [vault('Softmax', 'Turns numbers into shares that add to one.')] });
    gemini(LESSON);
    await ana('POST', '/api/lessons', { question: 'softmax' });
    const { items } = (await ana('GET', '/api/export/learned')).data;
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ title: 'Why attention works', kind: 'lesson', links: ['Softmax'] });
    expect(items[0].contentMd).toContain('Each word asks a question.');
    expect((await ben('GET', '/api/export/learned')).data.items).toEqual([]);
    // What you type yourself goes along too. The starter notes do not.
    const folderId = (await ana('GET', '/api/folders')).data.folders[0].id;
    await ana('POST', `/api/folders/${folderId}/notes`, { title: 'My own thought', contentMd: 'Shares sum to one.' });
    const titles = (await ana('GET', '/api/export/learned')).data.items.map((i: any) => i.title);
    expect(titles.sort()).toEqual(['My own thought', 'Why attention works']);
  });

  it('still says what kind it was after the lesson itself is deleted', async () => {
    const { me } = await student();
    gemini(SAMPLE_GAME);
    const { data } = await me('POST', '/api/games', { question: 'zebra' });
    await me('DELETE', `/api/lessons/${data.game.id}`);
    expect((await me('GET', '/api/export/learned')).data.items[0].kind).toBe('game');
  });

  it('lets a token read only when it was made for that', async () => {
    const api = startApi();
    const ana = await api.signUp('ana');
    const { token } = (await ana('POST', '/api/import-tokens', { label: 'x' })).data;
    const read = async () => (await api.request('/api/export/learned', { headers: { Authorization: `Bearer ${token}` } })).status;
    expect(await read()).toBe(200);
    // Tokens handed out before the vault sync existed were only ever for importing.
    await api.db.prepare("UPDATE import_tokens SET scopes = 'import'").run();
    expect(await read()).toBe(401);
  });

  it('needs a token or a login', async () => {
    const { token } = (await (await startApi().signUp('ana'))('POST', '/api/import-tokens', { label: 'x' })).data;
    expect(token).toMatch(/^lkin_/);
    const { createApp } = await import('../src/server/index');
    const { createTestD1 } = await import('./helpers/mock-d1');
    const res = await createApp().request('/api/export/learned', { headers: { Authorization: 'Bearer lkin_nope' } }, { DB: createTestD1(), BYOK_MASTER_KEY: 'test-master-key-32-bytes-minimum-ok' } as never);
    expect(res.status).toBe(401);
  });
});

describe('when Google is busy', () => {
  const answer = (status: number, body: unknown = {}) => new Response(JSON.stringify(body), { status });
  it('tries every model again before giving up, and says busy, not used up', async () => {
    const { me } = await student();
    let calls = 0;
    vi.stubGlobal('fetch', async () => (calls++, answer(503)));
    const { status, data } = await me('POST', '/api/lessons', { question: 'attention' });
    expect(status).toBe(502);
    expect(calls).toBeGreaterThan(5);
    expect(data.error).toMatch(/busy/i);
  });
  it('says used up only when every model is', async () => {
    const { me } = await student();
    vi.stubGlobal('fetch', async () => answer(429));
    expect((await me('POST', '/api/lessons', { question: 'attention' })).data.error).toMatch(/used up/);
  });
  it('drops the strict format for a model that refuses it', async () => {
    const { me } = await student();
    const good = { candidates: [{ content: { parts: [{ text: JSON.stringify(LESSON) }] } }] };
    vi.stubGlobal('fetch', async (_u: string, i: RequestInit) => (String(i.body).includes('responseJsonSchema') ? answer(400) : answer(200, good)));
    expect((await me('POST', '/api/lessons', { question: 'attention' })).status).toBe(201);
  });
});
