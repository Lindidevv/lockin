import { afterEach, describe, expect, it, vi } from 'vitest';
import { applyFixes } from '../src/shared/second-look';
import { startApi } from './helpers/api';
// @ts-expect-error a plain Node tool without types
import { lookAgain } from '../tools/claude-check.mjs';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});
const LESSON = {
  title: 'How cells divide',
  guess: { question: 'What happens first?', answer: 'The DNA is copied.' },
  parts: [{ heading: 'Copying', body: 'A cell has 48 chromosomes.', why: 'Why copy first?', cites: [] }],
  explainPrompt: 'Explain it to a friend.',
  keyPoints: ['DNA is copied first'],
  cards: [],
};
async function start() {
  vi.stubGlobal('fetch', async () => Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify(LESSON) }] } }] }));
  const api = startApi({ GOOGLE_API_KEY: 'k' });
  const me = await api.signUp('ana');
  const { lesson } = (await me('POST', '/api/lessons', { question: 'How do cells divide?' })).data;
  const token = (await me('POST', '/api/import-tokens', { label: 'pc' })).data;
  const pc = async (method: string, path: string, body?: unknown) => {
    const res = await api.request(path, { method, headers: { Authorization: `Bearer ${token.token ?? token.rawToken}`, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    return { status: res.status, ...((await res.json()) as any) };
  };
  vi.useFakeTimers({ now: Date.now() + 120_000, toFake: ['Date'] });
  const note = async () => (await me('GET', `/api/notes/${lesson.saved.noteId}`)).data.note;
  return { me, api, pc, lesson, note };
}
const FIX = { at: 'parts.0.body', to: 'A cell has 46 chromosomes.', why: 'Human cells have 46, not 48.' };

describe('a second look by Claude', () => {
  it('corrects the lesson and its note once, and keeps what changed', async () => {
    const { me, pc, lesson, note } = await start();
    const report = await lookAgain({ call: pc, check: async () => [FIX] });
    expect(report).toEqual({ checked: 1, corrected: 1, later: 0 });
    const after = (await me('GET', `/api/lessons/${lesson.id}`)).data.lesson;
    expect(after.parts[0].body).toBe('A cell has 46 chromosomes.');
    expect(after.checked.changes).toEqual(['Human cells have 46, not 48.']);
    expect((await note()).contentMd).toContain('46 chromosomes');
    expect((await pc('GET', '/api/helper/second-look')).items).toEqual([]);
  });

  it('leaves a note the student rewrote alone', async () => {
    const { me, pc, note } = await start();
    const mine = await note();
    await me('PUT', `/api/notes/${mine.id}`, { title: mine.title, folderId: mine.folderId, contentMd: 'My own version.' });
    await lookAgain({ call: pc, check: async () => [FIX] });
    expect((await note()).contentMd).toBe('My own version.');
  });

  it('keeps the corrections that fit when another one does not, and says what it doubted', async () => {
    const { me, pc, lesson } = await start();
    await lookAgain({ call: pc, check: async () => [FIX, { at: 'parts.7.body', to: 'x', why: 'The last part is unclear.' }, { at: 'no path!', to: 'x', why: 'The guess is odd.' }] });
    const after = (await me('GET', `/api/lessons/${lesson.id}`)).data.lesson;
    expect(after.parts[0].body).toBe('A cell has 46 chromosomes.');
    expect(after.checked).toMatchObject({ changes: ['Human cells have 46, not 48.'], doubts: ['The last part is unclear.', 'The guess is odd.'] });
  });

  it('goes on to the next lesson when only one cannot be read', async () => {
    const items = [1, 2].map((n) => ({ id: `l${n}`, content: { title: `L${n}` } }));
    const call = async (method: string) => (method === 'GET' ? { items } : { ok: true, changed: 0 });
    const check = async (item: { id: string }) => {
      if (item.id === 'l1') throw new Error('no answer');
      return [];
    };
    expect(await lookAgain({ call, check })).toEqual({ checked: 1, corrected: 0, later: 1 });
  });

  it('does not write over something that changed while Claude was reading', async () => {
    const { pc, lesson } = await start();
    expect((await pc('PUT', `/api/helper/second-look/${lesson.id}`, { fixes: [FIX], version: 'older' })).status).toBe(409);
  });

  it('drops corrections that would break the lesson, and waits when Claude cannot answer', async () => {
    const { me, pc, lesson } = await start();
    const busy = await lookAgain({ call: pc, check: async () => { throw new Error('limit'); } });
    expect(busy).toEqual({ checked: 0, corrected: 0, later: 1 });
    await lookAgain({ call: pc, check: async () => [{ ...FIX, at: 'parts.7.body' }] });
    const after = (await me('GET', `/api/lessons/${lesson.id}`)).data.lesson;
    expect(after.parts[0].body).toBe('A cell has 48 chromosomes.');
    expect(after.checked).toMatchObject({ changes: [], doubts: ['Human cells have 46, not 48.'] });
  });

  it('is only for the owner of the token', async () => {
    const { api, lesson } = await start();
    expect((await api.request('/api/helper/second-look')).status).toBe(401);
    const ben = await api.signUp('ben');
    const token = (await ben('POST', '/api/import-tokens', { label: 'pc' })).data;
    const res = await api.request(`/api/helper/second-look/${lesson.id}`, { method: 'PUT', headers: { Authorization: `Bearer ${token.token ?? token.rawToken}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ fixes: [FIX] }) });
    expect(res.status).toBe(404);
  });

  it('never changes the shape', () => {
    const body = { title: 'T', edges: [{ from: 'a', sign: 1, why: 'x' }] };
    expect(applyFixes(body, [{ at: 'edges.0.sign', to: -1, why: 'why' }])).toEqual({ title: 'T', edges: [{ from: 'a', sign: -1, why: 'x' }] });
    for (const at of ['title', 'edges.0.from', 'edges.0.nope', 'edges.0', 'constructor.name']) expect(applyFixes(body, [{ at, to: 'z', why: 'why' }])).toBeNull();
    expect(applyFixes(body, [{ at: 'edges.0.sign', to: 'up', why: 'why' }])).toBeNull();
  });
});
