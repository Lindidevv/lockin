import { afterEach, describe, expect, it, vi } from 'vitest';
import { inGroups } from '../src/shared/library';
import { nameKey } from '../src/shared/naming';
import { startApi } from './helpers/api';

const LESSON = (place: object, title = 'How routers find a path') => ({
  title,
  guess: { question: 'Who decides the route?', answer: 'Each router, one hop at a time.' },
  parts: [{ heading: 'Hops', body: 'Each router passes it on.', why: 'Why not plan it all at the start?', cites: [] }],
  analogy: '',
  explainPrompt: 'Explain routing to a friend.',
  keyPoints: ['Each router only picks the next hop'],
  cards: [],
  missing: '',
  place: { related: [], used: [], domain: 'cs', ...place },
});

function gemini(...replies: unknown[]) {
  const sent: string[] = [];
  vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
    sent.push(String(init.body));
    return Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify(replies[Math.min(sent.length - 1, replies.length - 1)]) }] } }] });
  });
  return sent;
}
afterEach(() => vi.unstubAllGlobals());

const start = () => startApi({ GOOGLE_API_KEY: 'k' }).signUp('ana');
type Me = Awaited<ReturnType<typeof start>>;
const learn = async (me: Me, place: object, title?: string) => {
  gemini(LESSON(place, title));
  return (await me('POST', '/api/lessons', { question: title ?? 'How does routing work?' })).data.lesson;
};
const topics = async (me: Me) => ((await me('GET', '/api/folders')).data.folders as any[]).map((f) => [f.name, f.category]);

describe('names that mean the same thing', () => {
  it.each([
    ['CS', 'Computer Science'],
    ['Maths', 'mathematics'],
    ['Data Structures & Algorithms', 'data structure and algorithms'],
    ['  AI ', 'Artificial intelligence'],
    ['Biología', 'biologia'],
  ])('%s is %s', (a, b) => expect(nameKey(a)).toBe(nameKey(b)));

  it.each([
    ['C', 'C++'],
    ['C', 'C#'],
    ['Economics', 'Home economics'],
    ['Business', 'Busy'],
  ])('%s is not %s', (a, b) => expect(nameKey(a)).not.toBe(nameKey(b)));
});

describe('topics and categories that organise themselves', () => {
  it('makes a new category when nothing fits, and reuses it when something does', async () => {
    const me = await start();
    await learn(me, { topic: 'Networking', category: 'Computer science' });
    await learn(me, { topic: 'Databases', category: 'CS' }, 'What an index is');
    await learn(me, { topic: 'Cell biology', category: 'Life sciences', domain: 'other' }, 'How a cell divides');
    expect((await topics(me)).filter(([n]) => ['Networking', 'Databases', 'Cell biology'].includes(n)).sort()).toEqual([
      ['Cell biology', 'Life sciences'],
      ['Databases', 'Computer science'],
      ['Networking', 'Computer science'],
    ]);
  });

  it('puts a near twin of a topic in the topic that is there, and leaves that topic as it was', async () => {
    const me = await start();
    await learn(me, { topic: 'Data structures', category: 'Computer science' });
    const lesson = await learn(me, { topic: 'data structure', category: 'Programming' }, 'Why hash maps are fast');
    expect(lesson.saved.folderName).toBe('Data structures');
    expect((await topics(me)).filter(([n]) => /data struct/i.test(n))).toEqual([['Data structures', 'Computer science']]);
  });

  it('tells the AI which categories exist, and never offers the catch-all as a topic', async () => {
    const me = await start();
    await learn(me, { topic: '', category: '' }, 'Something unplaced');
    await learn(me, { topic: 'Networking', category: 'Computer science' });
    const sent = gemini(LESSON({ topic: 'Networking', category: 'Computer science' }));
    await me('POST', '/api/lessons', { question: 'What is a subnet?' });
    const prompt = JSON.parse(sent[0]).contents[0].parts[0].text as string;
    expect(prompt).toMatch(/\d\. Computer science/);
    expect(prompt).toMatch(/\d\. Networking/);
    expect(prompt).not.toMatch(/\d\. Learned\b/);
  });

  it('moves a lesson with its cards, into a topic made on the spot', async () => {
    const me = await start();
    const lesson = await learn(me, { topic: 'Misc', category: 'Computer science' });
    await me('POST', `/api/lessons/${lesson.id}/keep`, { folderId: lesson.saved.folderId, cards: [{ frontMd: 'What does a router pick?', backMd: 'The next hop.' }] });
    const moved = await me('PUT', `/api/notes/${lesson.saved.noteId}/move`, { topic: 'Networking', category: 'computer sciences' });
    expect(moved.status).toBe(200);
    expect(moved.data.saved).toMatchObject({ folderName: 'Networking' });
    const topic = (await me('GET', `/api/folders/${moved.data.saved.folderId}`)).data;
    expect(topic.folder.category).toBe('Computer science');
    expect(topic.notes.map((n: any) => n.title)).toEqual(['How routers find a path']);
    expect(topic.cards.map((c: any) => c.frontMd)).toEqual(['What does a router pick?']);
    expect((await me('GET', `/api/lessons/${lesson.id}`)).data.lesson.saved.folderName).toBe('Networking');
  });

  it('refuses to move a note into somebody else\'s topic', async () => {
    const api = startApi({ GOOGLE_API_KEY: 'k' });
    const [ana, ben] = [await api.signUp('ana'), await api.signUp('ben')];
    const mine = await learn(ana, { topic: 'Networking', category: 'Computer science' });
    const theirs = await learn(ben, { topic: 'Secrets', category: 'Private' });
    expect((await ana('PUT', `/api/notes/${mine.saved.noteId}/move`, { folderId: theirs.saved.folderId })).status).toBe(404);
    expect((await ana('PUT', `/api/notes/${theirs.saved.noteId}/move`, { folderId: mine.saved.folderId })).status).toBe(404);
  });

  it('asks somebody who is not logged in to log in', async () => {
    expect((await startApi({ GOOGLE_API_KEY: 'k' }).request('/api/tidy', { method: 'POST' })).status).toBe(401);
  });

  it('suggests a tidy-up and changes nothing until it is accepted', async () => {
    const me = await start();
    const loose = await learn(me, { topic: '', category: '' }, 'Loose lesson');
    const { data: made } = await me('POST', '/api/folders', { name: 'Exam prep', domain: 'cs' });
    const before = await topics(me);
    gemini({ topics: [{ n: before.findIndex(([n]) => n === 'Exam prep') + 1, category: 'College' }], notes: [{ n: 1, topic: 'Networking', category: 'Computer science' }] });
    const { data: plan } = await me('POST', '/api/tidy');
    expect(plan.notes).toEqual([{ noteId: loose.saved.noteId, title: 'Loose lesson', topic: 'Networking', category: 'Computer science' }]);
    expect(await topics(me)).toEqual(before);
    const done = await me('POST', '/api/tidy/apply', { topics: [{ folderId: made.folder.id, category: 'College' }], notes: plan.notes });
    expect(done.data).toEqual({ topics: 1, notes: 1 });
    const after = await topics(me);
    expect(after).toContainEqual(['Exam prep', 'College']);
    expect(after).toContainEqual(['Networking', 'Computer science']);
  });

  it('keeps each request of a big tidy-up inside the 50 queries the free database plan allows', async () => {
    const api = startApi({ GOOGLE_API_KEY: 'k' });
    const me = await api.signUp('ana');
    const plan = { topics: [] as { folderId: string; category: string }[], notes: [] as { noteId: string; topic: string; category: string }[] };
    for (let i = 0; i < 25; i++) plan.topics.push({ folderId: (await me('POST', '/api/folders', { name: `Subject ${i}`, domain: 'cs' })).data.folder.id, category: `Area ${i}` });
    for (let i = 0; i < 6; i++) plan.notes.push({ noteId: (await learn(me, { topic: '', category: '' }, `Loose ${i}`)).saved.noteId, topic: `New ${i}`, category: 'College' });
    const asked = vi.spyOn(api.db, 'prepare');
    const done = { topics: 0, notes: 0 };
    for (const group of inGroups(plan)) {
      asked.mockClear();
      const { status, data } = await me('POST', '/api/tidy/apply', group);
      expect(status).toBe(200);
      expect(asked.mock.calls.length).toBeLessThanOrEqual(50);
      done.topics += data.topics;
      done.notes += data.notes;
    }
    expect(done).toEqual({ topics: 25, notes: 6 });
    expect((await me('POST', '/api/tidy/apply', plan)).status).toBe(400);
  });
});
