import { afterEach, describe, expect, it, vi } from 'vitest';
import { startApi } from './helpers/api';

const DAY = 86_400_000;
afterEach(() => vi.unstubAllGlobals());
const ai = (reply: unknown) => {
  let calls = 0;
  vi.stubGlobal('fetch', async () => (calls++, Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify(reply) }] } }] })));
  return () => calls;
};

async function withCards(n = 3, env = {}) {
  const api = startApi(env);
  const me = await api.signUp('ana');
  await api.db.prepare('DELETE FROM cards').run(); // the starter set
  const folder = (await me('POST', '/api/folders', { name: 'Networking', domain: 'cs' })).data.folder;
  for (let i = 0; i < n; i++) await me('POST', `/api/folders/${folder.id}/cards`, { frontMd: `Question ${i}?`, backMd: `Answer number ${i}`, cardType: 'recall' });
  const age = (d: number) => api.db.prepare(`UPDATE cards SET created_at = created_at - ${d * DAY}, due_at = due_at - ${d * DAY}, last_review_at = last_review_at - ${d * DAY}`).run();
  return { api, me, folder, age };
}

describe('today', () => {
  it('names what to revise and why, and says when it is done', async () => {
    const { me, age } = await withCards();
    await age(5);
    const { data } = await me('GET', '/api/today');
    expect(data).toMatchObject({ answered: 0, done: false, unprepared: true });
    expect(data.items[0]).toMatchObject({ folderName: 'Networking', reason: 'New, never tested' });
    for (const i of (await me('GET', '/api/today/items')).data.items) await me('POST', '/api/today/review', { id: i.id, rating: 3 });
    expect((await me('GET', '/api/today')).data).toMatchObject({ answered: 3, done: true, items: [] });
  });

  it('writes other ways to ask once, then never pays for them again', async () => {
    const { me, age } = await withCards(1, { GOOGLE_API_KEY: 'k' });
    await age(2);
    const calls = ai({ cards: [{ n: 1, choice: { question: 'Which?', options: ['One', 'Two', 'Three'], answer: 1, why: '' }, order: null, mistake: null }] });
    expect((await me('POST', '/api/today/prepare')).status).toBe(201);
    expect((await me('GET', '/api/today/items')).data.items[0]).toMatchObject({ format: 'choice', choice: { question: 'Which?' } });
    await me('POST', '/api/today/prepare');
    expect(calls()).toBe(1);
  });

  it('forgets the old ways to ask once the card is rewritten', async () => {
    const { me, age } = await withCards(1, { GOOGLE_API_KEY: 'k' });
    await age(2);
    ai({ cards: [{ n: 1, choice: { question: 'Which?', options: ['One', 'Two', 'Three'], answer: 1, why: '' }, order: null, mistake: null }] });
    await me('POST', '/api/today/prepare');
    const [item] = (await me('GET', '/api/today/items')).data.items;
    ai({ frontMd: 'Simpler?', backMd: 'Simpler answer.', analogy: 'Like post.', rubric: ['one'] });
    expect((await me('POST', `/api/cards/${item.id}/reexplain`)).status).toBe(200);
    expect((await me('GET', '/api/today/items')).data.items[0]).toMatchObject({ format: 'teach' });
  });

  it('asks you to teach a learned note nobody tested, and schedules it from then on', async () => {
    const { api, me, folder } = await withCards(0);
    await api.db.prepare(
      `INSERT INTO notes (id,user_id,folder_id,author_type,origin,title,content_md,content_hash,created_at,updated_at) SELECT 'nte_x', user_id, id, 'ai_summary', 'lesson', 'Why ships float', 'They push water aside.', 'lsn_1', ${Date.now() - 9 * DAY}, 1 FROM folders WHERE id = '${folder.id}'`,
    ).run();
    const [item] = (await me('GET', '/api/today/items')).data.items;
    expect(item).toMatchObject({ id: 'note:nte_x', format: 'teach', reason: 'Learned 9 days ago, never tested' });
    const grade = (await me('POST', '/api/today/grade', { id: item.id, format: 'teach', answer: 'They push water aside.' })).data.grade;
    expect(grade.score).toBeGreaterThan(50);
    const { data } = await me('POST', '/api/today/review', { id: item.id, rating: 3, aiScore: grade.score });
    expect(data.review.nextDueAt).toBeGreaterThan(Date.now());
    expect((await me('GET', '/api/today')).data.items).toEqual([]);
    expect((await me('POST', '/api/today/review', { id: 'note:nope', rating: 3 })).status).toBe(404);
  });

  it('waits less for an answer that was picked than for one that was explained', async () => {
    const { me, age, folder } = await withCards(2);
    const ids = (await me('GET', `/api/folders/${folder.id}`)).data.cards.map((c: any) => c.id);
    for (const day of [1, 1, 6]) {
      for (const id of ids) await me('POST', '/api/today/review', { id, rating: 3 });
      await age(day);
    }
    const said = (await me('POST', '/api/today/review', { id: ids[0], rating: 3, format: 'teach' })).data.review;
    const picked = (await me('POST', '/api/today/review', { id: ids[1], rating: 3, format: 'choice' })).data.review;
    expect(picked.nextDueAt - Date.now()).toBeLessThan((said.nextDueAt - Date.now()) * 0.7);
    expect((await me('GET', '/api/weak')).data.spots).toEqual([]);
  });

  it('counts an answer once, however often it is sent', async () => {
    const { me, age } = await withCards(1);
    await age(2);
    const [item] = (await me('GET', '/api/today/items')).data.items;
    const send = () => me('POST', '/api/today/review', { id: item.id, rating: 3, submission: 'one-answer' });
    const first = await send();
    const second = await send();
    expect(second.data.review.nextDueAt).toBe(first.data.review.nextDueAt);
    expect((await me('GET', '/api/folders')).data.folders.find((f: any) => f.name === 'Networking').dueCards).toBe(0);
  });

  it('gathers what keeps going wrong, with what was left out', async () => {
    const { me, age } = await withCards(2);
    const id = (await me('GET', '/api/folders')).data.folders.find((f: any) => f.name === 'Networking').id;
    const card = (await me('GET', `/api/folders/${id}`)).data.cards[0].id;
    for (let i = 0; i < 2; i++) {
      await me('POST', '/api/today/review', { id: card, rating: 1, missed: ['the handshake'] });
      await age(1);
    }
    await me('POST', '/api/drill/review', { cardId: card, rating: 2, missed: ['the handshake'] });
    const { data } = await me('GET', '/api/weak');
    expect(data.spots).toMatchObject([{ cardId: card, misses: 3, of: 3, missed: ['the handshake'], folderName: 'Networking' }]);
    expect(data.items).toEqual([]);
  });

  it('plans back from an exam date', async () => {
    const { me, folder } = await withCards(4);
    for (const card of (await me('GET', `/api/folders/${folder.id}`)).data.cards) await me('POST', '/api/today/review', { id: card.id, rating: 3 });
    expect((await me('PUT', `/api/folders/${folder.id}/exam`, { date: 'soon' })).status).toBe(400);
    const date = new Date(Date.now() + 20 * DAY).toISOString().slice(0, 10);
    expect((await me('PUT', `/api/folders/${folder.id}/exam`, { date })).status).toBe(200);
    expect((await me('GET', '/api/folders')).data.folders.find((f: any) => f.id === folder.id).examAt).toBe(Date.parse(date));
    expect((await me('PUT', `/api/folders/${folder.id}/exam`, { date: null })).data).toEqual({ examAt: null });
  });
});
