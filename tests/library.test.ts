import { describe, expect, it } from 'vitest';
import { inOrder, matches, stillThere, type LibraryItem } from '../src/shared/library';
import { startApi } from './helpers/api';

const DAY = 86_400_000;
const NOW = Date.now();

describe('what was still there after a while', () => {
  const log = (cardId: string, day: number, rating: number) => ({ cardId, reviewedAt: day * DAY, rating });
  it('counts only answers that waited long enough since the time before', () => {
    const born = new Map([['a', 0], ['b', 0]]);
    const logs = [log('a', 1, 3), log('a', 9, 3), log('a', 45, 1), log('b', 8, 4)];
    expect(stillThere(logs, born, 7)).toEqual({ of: 3, held: 2 });
    expect(stillThere(logs, born, 30)).toEqual({ of: 1, held: 0 });
  });
  it('says nothing has waited that long yet', () => expect(stillThere([log('a', 1, 3)], new Map([['a', 0]]), 7)).toEqual({ of: 0, held: 0 }));
});

describe('choosing from the library', () => {
  const item = (id: string, over: Partial<LibraryItem>): LibraryItem => ({ id, title: id, kind: 'lesson', folderId: 'f', topic: 'Networking', category: 'Computer science', learnedAt: 0, added: false, cardIds: [], held: null, lastAt: null, dueAt: null, ...over });
  const all = [item('old', { learnedAt: 1 * DAY, held: 90 }), item('new', { learnedAt: 9 * DAY }), item('weak', { learnedAt: 5 * DAY, held: 20, category: 'Biology' })];
  it('filters by category and by the day it was learned, both ends included', () => {
    expect(all.filter((i) => matches(i, { category: 'Biology' })).map((i) => i.id)).toEqual(['weak']);
    expect(all.filter((i) => matches(i, { from: 5 * DAY, to: 9 * DAY })).map((i) => i.id)).toEqual(['new', 'weak']);
  });
  it('puts the newest first, or what was never tested and then the weakest', () => {
    expect(inOrder(all, 'newest').map((i) => i.id)).toEqual(['new', 'weak', 'old']);
    expect(inOrder(all, 'weakest').map((i) => i.id)).toEqual(['new', 'weak', 'old']);
    expect(inOrder(all, 'oldest').map((i) => i.id)).toEqual(['old', 'weak', 'new']);
  });
});

async function filled() {
  const api = startApi();
  const me = await api.signUp('ana');
  await api.db.prepare('DELETE FROM cards').run();
  const folder = (await me('POST', '/api/folders', { name: 'Data structures', domain: 'cs' })).data.folder;
  const note = (id: string, origin: string, title: string, text: string, day: number, hash = id) =>
    api.db.prepare(`INSERT INTO notes (id,user_id,folder_id,author_type,origin,title,content_md,content_hash,created_at,updated_at) SELECT '${id}', user_id, id, 'ai_summary', '${origin}', '${title}', '${text}', '${hash}', ${NOW - day * DAY}, 1 FROM folders WHERE id = '${folder.id}'`).run();
  const card = (id: string, noteId: string | null, front: string, more = `0, 0, NULL, 'active'`) =>
    api.db.prepare(`INSERT INTO cards (id,user_id,folder_id,note_id,front_md,back_md,reps,stability,last_review_at,status,due_at,created_at,updated_at) SELECT '${id}', user_id, id, ${noteId ? `'${noteId}'` : 'NULL'}, '${front}', 'The answer', ${more}, ${NOW - DAY}, ${NOW - 40 * DAY}, 1 FROM folders WHERE id = '${folder.id}'`).run();
  await note('n_path', 'lesson', 'Hash maps', 'A key becomes a slot.', 10, 'pth_1');
  await note('n_piece', 'lesson', 'Hash maps, taken apart', 'Buckets hold a linked list.', 10, 'anm_1');
  await note('n_vault', 'vault', 'Shopping list', 'Buy a bucket.', 3);
  await api.db.prepare(`INSERT INTO lessons (id,user_id,kind,title,question,body_json,created_at) SELECT 'pth_1', user_id, 'path', 'Hash maps', 'q', '{"made":{"pieces":"anm_1","recall":"done"}}', 1 FROM folders WHERE id = '${folder.id}'`).run();
  await api.db.prepare(`INSERT INTO lessons (id,user_id,kind,title,question,body_json,created_at) SELECT 'anm_1', user_id, 'anatomy', 'x', 'q', '{}', 1 FROM folders WHERE id = '${folder.id}'`).run();
  await card('c1', 'n_path', 'What is a collision?', `2, 5, ${NOW - 20 * DAY}, 'active'`);
  await card('c2', null, 'What is a heap?');
  const find = async (q = '') => (await me('GET', `/api/library?${q}`)).data;
  return { api, me, find, folder };
}

describe('the library', () => {
  it('still opens when one stored lesson cannot be read', async () => {
    const { api, me } = await filled();
    await api.db.prepare("UPDATE lessons SET body_json = '{broken' WHERE id = 'anm_1'").run();
    const { status, data } = await me('GET', '/api/library');
    expect(status).toBe(200);
    expect(data.items.map((i: LibraryItem) => i.title).sort()).toEqual(['Hash maps', 'What is a heap?']);
  });

  it('lists what was learned, with its date and how much is held, a guided lesson as one thing', async () => {
    const { find, folder } = await filled();
    const { items } = await find();
    expect(items.map((i: LibraryItem) => i.title).sort()).toEqual(['Hash maps', 'What is a heap?']);
    const maps = items.find((i: LibraryItem) => i.title === 'Hash maps');
    expect(maps).toMatchObject({ kind: 'path', lessonId: 'pth_1', noteId: 'n_path', folderId: folder.id, topic: 'Data structures', cardIds: ['c1'], learnedAt: NOW - 10 * DAY, lastAt: NOW - 20 * DAY });
    expect(maps.held).toBeGreaterThan(0);
    expect(maps.held).toBeLessThan(90);
  });

  it('finds every word wherever it is: the text, a piece, a card or the topic', async () => {
    const { find } = await filled();
    const titles = async (q: string) => (await find(`q=${encodeURIComponent(q)}`)).items.map((i: LibraryItem) => i.title);
    expect(await titles('COLLISION slot')).toEqual(['Hash maps']);
    expect(await titles('linked')).toEqual(['Hash maps']);
    expect(await titles('structures heap')).toEqual(['What is a heap?']);
    expect((await titles('bucket')).sort()).toEqual(['Hash maps', 'Shopping list']);
    expect(await titles("100%_'")).toEqual([]);
  });

  it('starts a revision on exactly what was chosen, weakest first, even when it was just seen', async () => {
    const { api, me } = await filled();
    await api.db.prepare(`UPDATE cards SET last_review_at = ${NOW - 60_000} WHERE id = 'c1'`).run();
    const { data } = await me('POST', '/api/revise', { noteIds: ['n_vault'], cardIds: ['c1', 'c2', 'nope'] });
    expect(data.items.map((i: any) => i.id).sort()).toEqual(['c1', 'c2', 'note:n_vault']);
    expect(data.items.at(-1).id).toBe('c1');
    expect(data.items.find((i: any) => i.id === 'note:n_vault').front).toContain('Shopping list');
  });

  it("never shows or revises somebody else's", async () => {
    const { api } = await filled();
    const other = await api.signUp('ben');
    expect(JSON.stringify((await other('GET', '/api/library?q=hash')).data.items)).not.toContain('Hash maps');
    expect((await other('POST', '/api/revise', { noteIds: ['n_path'], cardIds: ['c1'] })).data.items).toEqual([]);
  });
});
