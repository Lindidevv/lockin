import { afterEach, describe, expect, it, vi } from 'vitest';
import { asMoments, parseSearch } from '../src/server/videos';
import { SAMPLE_ANATOMY } from '../src/shared/sample-anatomy';
import { nothingToCorrect, startApi } from './helpers/api';

const VIDEO = 'NI9wYuVIYcA';
const renderer = (videoId: string, title: string, length: string) => ({
  videoRenderer: { videoId, title: { runs: [{ text: title }] }, ownerText: { runs: [{ text: 'Net School' }] }, lengthText: { simpleText: length } },
});
const PAGE = `<script>var ytInitialData = ${JSON.stringify({ contents: [{ list: [renderer(VIDEO, 'TCP; explained {simply}', '12:41'), renderer('AAAAAAAAAAA', 'TCP in 3 hours', '3:02:10'), renderer('BBBBBBBBBBB', 'TCP basics', '8:05')] }] })};</script>`;

const ADVICE = {
  title: 'How TCP works',
  methods: [
    { method: 'video', fit: 90, why: 'The handshake is easier to see than to read.' },
    { method: 'text', fit: 80, why: 'You need the words first.' },
    { method: 'pieces', fit: 75, why: 'It has clear parts.' },
    { method: 'recall', fit: 70, why: 'So it stays.' },
    { method: 'game', fit: 30, why: 'Few causes to pull.' },
  ],
  best: ['video', 'text', 'recall'], order: ['text', 'video', 'recall'], videoQuery: 'tcp handshake animation',
  place: { topic: 'Networking', domain: 'cs', related: [] },
};
const LESSON = {
  title: 'TCP in words', guess: { question: 'What resends?', answer: 'TCP does.' },
  parts: [{ heading: 'Resending', body: 'TCP resends lost data.', why: 'Why?', whyAnswer: 'No reply came.', cites: [] }],
  analogy: '', explainPrompt: 'Explain TCP to a friend.', keyPoints: ['Lost data is sent again'], cards: [], missing: '',
  // The model files it somewhere else. The path decides.
  place: { topic: 'Computer Science', domain: 'cs', related: [] },
};
const ANALYSIS = {
  title: 'TCP', channelName: '', summaryMd: 'Three messages open it.', aiReferenceMd: '# TCP',
  keyMoments: [{ timestampSec: 61, label: 'SYN', concept: 'The first message asks to talk.', visualDetail: 'Two computers' }],
  formulasOrCode: [], suggestedCards: [],
};
const RECALL = {
  cards: [
    {
      front: 'What opens a TCP connection?', back: 'Three messages: SYN, SYN-ACK, ACK.', points: ['three messages'], moment: 1,
      choice: { question: 'What opens it?', options: ['A three message handshake', 'One lone message', 'A name lookup'], answer: 0, why: 'Both sides must agree.' },
      order: { question: 'Put the handshake in order', items: ['SYN', 'SYN-ACK', 'ACK'] },
      mistake: { sentences: ['SYN comes first.', 'ACK comes first.', 'SYN-ACK is second.'], wrong: 1, fix: 'ACK comes last.' },
    },
    { front: 'What does TCP do with lost data?', back: 'It sends it again.', points: [], moment: 0, choice: null, order: null, mistake: null },
  ],
};

describe('asMoments', () => {
  it('leaves out moments that come after the video ends', () => {
    const at = (timestampSec: number) => ({ timestampSec, label: `At ${timestampSec}`, concept: 'x' });
    expect(asMoments([at(718), at(84)], '9:52').map((m) => m.second)).toEqual([84]);
    expect(asMoments([at(718), at(84)]).map((m) => m.second)).toEqual([84, 718]);
  });
});

/** Google and YouTube at the network edge. Each prompt is answered by what it asks for. */
function world(over: { youtube?: number; ai?: number } = {}) {
  const prompts: string[] = [];
  vi.stubGlobal('fetch', async (input: string, init?: RequestInit) => {
    const url = String(input);
    if (url.includes('youtube.com/results')) return new Response(over.youtube ? '' : PAGE, { status: over.youtube ?? 200 });
    if (url.includes('youtube.com/oembed')) return Response.json({ title: 'Heart anatomy tour', author_name: 'Bio' });
    if (over.ai) return new Response('{}', { status: over.ai });
    const check = nothingToCorrect(init);
    if (check) return check;
    const body = String(init?.body);
    prompts.push(body);
    const reply = body.includes('fileUri') ? ANALYSIS
      : body.includes('best ways to learn') ? ADVICE
      : body.includes('Candidate videos') ? { picks: [{ n: 3, why: 'Short and clear.' }, { n: 1, why: 'Shows the handshake.' }, { n: 44, why: 'Made up.' }] }
      : body.includes('questions from memory') ? RECALL
      : body.includes('machine') ? { ...SAMPLE_ANATOMY, facts: ['a', 'b', 'c'] }
      : LESSON;
    return Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify(reply) }] } }] });
  });
  return prompts;
}
afterEach(() => vi.unstubAllGlobals());

const JPEG = `/9j/${'A'.repeat(400)}`;
async function start(env = {}) {
  const api = startApi({ GOOGLE_API_KEY: 'k', ...env });
  const me = await api.signUp('ana');
  await api.db.prepare('DELETE FROM cards').run(); // the starter set
  return { api, me };
}
async function makePath(me: any, methods = ['text', 'video', 'recall']) {
  const { data } = await me('POST', '/api/learn/advise', { question: 'How does TCP work?' });
  return (await me('POST', '/api/paths', { question: 'How does TCP work?', methods, advice: data.advice })).data.path;
}

describe('reading YouTube search', () => {
  it('takes real videos and survives braces and semicolons in titles', () => {
    expect(parseSearch(PAGE)[0]).toEqual({ videoId: VIDEO, title: 'TCP; explained {simply}', channel: 'Net School', length: '12:41', why: '' });
    expect(parseSearch('<html>Before you continue</html>')).toEqual([]);
  });
});

describe('choosing how to learn', () => {
  it('ranks the ways with reasons', async () => {
    const { me } = await start();
    world();
    const { data } = await me('POST', '/api/learn/advise', { question: 'How does TCP work?' });
    expect(data.advice).toMatchObject({ by: 'ai', best: ['video', 'text', 'recall'], topic: 'Networking', videoQuery: 'tcp handshake animation' });
  });
  it('still advises when the AI is down or there is no key', async () => {
    world({ ai: 500 });
    const { me } = await start();
    expect((await me('POST', '/api/learn/advise', { question: 'How does a car engine work?' })).data.advice).toMatchObject({ by: 'rules', best: ['pieces', 'text', 'recall'] });
    const { me: keyless } = await start({ GOOGLE_API_KEY: undefined });
    expect((await keyless('POST', '/api/learn/advise', { question: 'How does a car engine work?' })).status).toBe(200);
  });
  it('knows a pasted YouTube link and puts watching it first', async () => {
    const { me } = await start();
    const prompts = world();
    const url = `https://youtu.be/${VIDEO}`;
    const { data } = await me('POST', '/api/learn/advise', { question: url });
    expect(prompts[0]).toContain('Heart anatomy tour');
    expect(data.advice.videoId).toBe(VIDEO);
    const { data: made } = await me('POST', '/api/paths', { question: url, methods: ['text', 'video'], advice: data.advice });
    expect(made.path.methods).toEqual(['video', 'text']);
    expect(made.path.question).not.toContain('youtu.be');
  });
});

describe('one lesson made of several ways', () => {
  it('keeps its pieces together in one group, joined to it', async () => {
    const { me } = await start();
    world();
    const path = await makePath(me);
    expect(path.methods).toEqual(['text', 'video', 'recall']);
    const { data } = await me('POST', '/api/lessons', { question: path.question, fromId: path.id });
    expect(data.lesson.saved).toMatchObject({ folderName: 'Networking', related: ['How TCP works'] });
    const back = (await me('GET', `/api/lessons/${path.id}`)).data.path;
    expect(back.made).toEqual({ text: data.lesson.id });
    const list = (await me('GET', '/api/lessons')).data.lessons;
    expect(list.map((l: any) => l.kind)).toEqual(['path']);
  });

  it('recommends real videos only, best first', async () => {
    const { me } = await start();
    world();
    const path = await makePath(me);
    const { data } = await me('POST', `/api/paths/${path.id}/videos`);
    expect(data.path.videos.map((v: any) => [v.videoId, v.why])).toEqual([['BBBBBBBBBBB', 'Short and clear.'], [VIDEO, 'Shows the handshake.']]);
  });

  it('says YouTube would not answer, and takes what the PC helper finds instead', async () => {
    const { me, api } = await start();
    world({ youtube: 429 });
    const path = await makePath(me);
    expect((await me('POST', `/api/paths/${path.id}/videos`)).data.path).toMatchObject({ searchBlocked: true, videos: [] });
    const { data } = await me('POST', '/api/import-tokens', { label: 'pc' });
    const auth = { Authorization: `Bearer ${data.token ?? data.rawToken}`, 'Content-Type': 'application/json' };
    const work = (await (await api.request('/api/helper/work', { headers: auth })).json()) as any;
    expect(work.searches).toEqual([{ pathId: path.id, query: 'tcp handshake animation' }]);
    await api.request(`/api/helper/videos/${path.id}`, { method: 'POST', headers: auth, body: JSON.stringify({ videos: [{ videoId: VIDEO, title: 'TCP', length: '12:41' }] }) });
    expect((await me('GET', `/api/lessons/${path.id}`)).data.path).toMatchObject({ searchBlocked: false, videos: [{ videoId: VIDEO }] });
  });

  it('watches a video, asks the PC for pictures of its moments, and serves them only to their owner', async () => {
    const { me, api } = await start();
    world();
    const path = await makePath(me);
    await me('POST', `/api/paths/${path.id}/videos`);
    const { data } = await me('POST', `/api/paths/${path.id}/watch`, { videoId: VIDEO });
    expect(data.path.watched.moments).toEqual([{ second: 61, label: 'SYN', concept: 'The first message asks to talk.', visual: 'Two computers' }]);
    const token = (await me('POST', '/api/import-tokens', { label: 'pc' })).data;
    const auth = { Authorization: `Bearer ${token.token ?? token.rawToken}`, 'Content-Type': 'application/json' };
    expect(((await (await api.request('/api/helper/work', { headers: auth })).json()) as any).frames).toEqual([{ videoId: VIDEO, second: 61 }]);
    const put = (jpeg: string) => api.request(`/api/helper/frames/${VIDEO}/61`, { method: 'PUT', headers: auth, body: JSON.stringify({ jpeg }) });
    expect((await put('PHNjcmlwdD4=')).status).toBe(400);
    expect((await put(JPEG)).status).toBe(200);
    expect((await me('GET', `/api/lessons/${path.id}`)).data.path.frames).toEqual([61]);
    const other = await api.signUp('ben');
    expect((await other('GET', `/api/frames/${VIDEO}/61`)).status).toBe(404);
    expect((await api.request(`/api/helper/frames/${VIDEO}/61`, { method: 'PUT', body: '{}' })).status).toBe(401);
  });

  it('never replaces what the student wrote in the note of a lesson', async () => {
    const { me } = await start();
    world();
    const path = await makePath(me);
    const read = async () => (await me('GET', `/api/folders/${path.saved.folderId}`)).data.notes.find((n: any) => n.id === path.saved.noteId);
    const before = await read();
    await me('PUT', `/api/notes/${before.id}`, { folderId: path.saved.folderId, title: before.title, contentMd: `${before.contentMd}\n\nMy own line.` });
    await me('POST', `/api/paths/${path.id}/watch`, { videoId: VIDEO });
    const after = (await read()).contentMd;
    expect(after).toContain('My own line.');
    expect(after).toContain('Moments worth seeing');
  });

  it('recommends more videos next to the one the student brought', async () => {
    const { me } = await start();
    const prompts = world();
    const url = `https://youtu.be/${VIDEO}`;
    const { data } = await me('POST', '/api/learn/advise', { question: url });
    const { data: made } = await me('POST', '/api/paths', { question: url, methods: ['video'], advice: data.advice });
    // The page asks for both at once, and watching takes longer.
    const quick = globalThis.fetch;
    let found = () => {};
    const searched = new Promise<void>((done) => (found = done));
    vi.stubGlobal('fetch', async (input: string, init?: RequestInit) => {
      if (String(init?.body).includes('fileUri')) await searched;
      return quick(input, init);
    });
    const watching = me('POST', `/api/paths/${made.path.id}/watch`, { videoId: VIDEO });
    await me('POST', `/api/paths/${made.path.id}/videos`);
    found();
    await watching;
    const back = (await me('GET', `/api/lessons/${made.path.id}`)).data.path;
    expect(back.videos[0].videoId).toBe(VIDEO);
    expect(back.videos.length).toBeGreaterThan(1);
    expect(back.watched.videoId).toBe(VIDEO);
    expect(prompts.find((p) => p.includes('fileUri'))).toContain('responseJsonSchema');
  });

  it('takes the pictures of a deleted lesson with it', async () => {
    const { me, api } = await start();
    world();
    const path = await makePath(me);
    await me('POST', `/api/paths/${path.id}/watch`, { videoId: VIDEO });
    const left = async () => (await api.db.prepare('SELECT count(*) AS n FROM video_frames').first<{ n: number }>())!.n;
    expect(await left()).toBeGreaterThan(0);
    await me('DELETE', `/api/lessons/${path.id}`);
    expect(await left()).toBe(0);
  });

  it('ends in questions about what was really taught, which then come back on their own', async () => {
    const { me } = await start();
    const prompts = world();
    const path = await makePath(me);
    await me('POST', '/api/lessons', { question: path.question, fromId: path.id });
    const { data, status } = await me('POST', `/api/paths/${path.id}/recall`);
    expect(status).toBe(201);
    expect(prompts.at(-1)).toContain('TCP resends lost data.');
    expect(data.items).toHaveLength(2);
    expect(new Set(data.items.map((i: any) => i.format)).size).toBe(2);
    // Asking again does not make a second set.
    expect((await me('POST', `/api/paths/${path.id}/recall`)).data.items.map((i: any) => i.id)).toEqual(data.items.map((i: any) => i.id));
    expect((await me('GET', '/api/today')).data.items.map((i: any) => i.folderName)).toEqual(['Networking', 'Networking']);
    // Nor does it ask what was answered a moment ago.
    await me('POST', '/api/today/review', { id: data.items[0].id, rating: 3 });
    expect((await me('POST', `/api/paths/${path.id}/recall`)).data.items.map((i: any) => i.id)).toEqual([data.items[1].id]);
  });

  it('lets Claude correct those questions on their own cards', async () => {
    const { api, me } = await start();
    world();
    const path = await makePath(me, ['text', 'recall']);
    await me('POST', '/api/lessons', { question: path.question, fromId: path.id });
    const { items } = (await me('POST', `/api/paths/${path.id}/recall`)).data;
    const { data: token } = await me('POST', '/api/import-tokens', { label: 'pc' });
    const pc = async (method: string, at: string, body?: unknown) =>
      (await api.request(at, { method, headers: { Authorization: `Bearer ${token.token ?? token.rawToken}`, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined })).json() as any;
    vi.useFakeTimers({ now: Date.now() + 120_000, toFake: ['Date'] });
    try {
      const offered = (await pc('GET', '/api/helper/second-look')).items.find((i: any) => i.kind === 'path');
      const key = Object.keys(offered.content.cards)[0];
      expect(await pc('PUT', `/api/helper/second-look/${offered.id}`, { version: offered.version, fixes: [{ at: `cards.${key}.back`, to: 'The corrected answer.', why: 'It was wrong.' }] })).toMatchObject({ changed: 1 });
      const backs = (await api.db.prepare('SELECT back_md AS back FROM cards').all()).results.map((r: any) => r.back);
      expect(backs).toContain('The corrected answer.');
      expect(backs).toHaveLength(items.length);
      expect((await me('GET', `/api/lessons/${path.id}`)).data.path.checked.changes).toEqual(['It was wrong.']);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('a video that cannot be watched', () => {
  const answers = (...list: unknown[]) => {
    const usual = fetch;
    let n = 0;
    vi.stubGlobal('fetch', async (input: string, init?: RequestInit) => {
      if (!String(init?.body).includes('fileUri')) return usual(input, init);
      const one = list[Math.min(n++, list.length - 1)];
      return typeof one === 'number' ? new Response('{}', { status: one }) : Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify(one) }] } }] });
    });
    return () => n;
  };

  it('is asked about once more when the answer is garbled', async () => {
    world();
    const { me } = await start();
    const path = await makePath(me);
    const asked = answers({ nonsense: true }, ANALYSIS);
    const { status, data } = await me('POST', `/api/paths/${path.id}/watch`, { videoId: VIDEO });
    expect(status).toBe(201);
    expect(asked()).toBe(2);
    expect(data.path.watched.moments).toHaveLength(1);
  });

  it('leaves the reason with the lesson until a video works', async () => {
    world();
    const { me } = await start();
    const path = await makePath(me);
    answers(400);
    expect((await me('POST', `/api/paths/${path.id}/watch`, { videoId: VIDEO })).status).toBe(502);
    expect((await me('GET', `/api/lessons/${path.id}`)).data.path.videoProblem).toMatch(/HTTP 400/);
    world();
    await me('POST', `/api/paths/${path.id}/watch`, { videoId: VIDEO });
    expect((await me('GET', `/api/lessons/${path.id}`)).data.path.videoProblem).toBe('');
  });
});
