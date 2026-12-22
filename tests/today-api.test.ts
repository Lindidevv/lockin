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
});
