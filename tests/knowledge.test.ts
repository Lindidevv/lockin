import { describe, expect, it } from 'vitest';
import { startApi } from './helpers/api';

const note = (title: string, contentMd: string, links: string[] = [], folderName = 'Vault') => ({
  folderName, domain: 'ai', title, contentMd, links, contentHash: `hash-${folderName}-${title}`,
});

describe('knowledge graph', () => {
  it('turns imported notes and their links into nodes and edges', async () => {
    const me = await startApi().signUp('ana');
    await me('POST', '/api/import/obsidian', {
      items: [note('Attention', 'Weights tokens', ['Softmax', 'Nowhere']), note('Softmax', 'Makes a distribution', ['attention'])],
    });
    const { data } = await me('GET', '/api/graph');
    const mine = data.nodes.filter((n: any) => n.folderName === 'Vault');
    expect(mine.map((n: any) => n.title).sort()).toEqual(['Attention', 'Softmax']);
    const ids = new Set(mine.map((n: any) => n.id));
    // Linked in both directions, still one connection; the missing page adds nothing.
    expect(data.edges.filter(([a, b]: string[]) => ids.has(a) && ids.has(b))).toHaveLength(1);
    expect(mine[0]).not.toHaveProperty('contentMd');
  });

  it('adds links to notes that were imported before links were kept', async () => {
    const me = await startApi().signUp('ana');
    const { links: _drop, ...old } = note('Attention', 'Weights tokens');
    await me('POST', '/api/import/obsidian', { items: [old, note('Softmax', 'x')] });
    const again = await me('POST', '/api/import/obsidian', { items: [note('Attention', 'Weights tokens', ['Softmax'])] });
    expect(again.data.importedNotes).toBe(0);
    const { data } = await me('GET', '/api/graph');
    expect(data.edges).toHaveLength(1);
  });

  it('prefers the linked page in the same topic when a title is used twice', async () => {
    const me = await startApi().signUp('ana');
    await me('POST', '/api/import/obsidian', {
      items: [note('Index', 'one', [], 'A'), note('Index', 'two', [], 'B'), note('Start', 'three', ['Index'], 'B')],
    });
    const { data } = await me('GET', '/api/graph');
    const byId = new Map<string, any>(data.nodes.map((n: any) => [n.id, n]));
    expect(data.edges[0].map((id: string) => byId.get(id).folderName)).toEqual(['B', 'B']);
  });

  it('links a handwritten note through [[double brackets]]', async () => {
    const me = await startApi().signUp('ana');
    const { data: f } = await me('POST', '/api/folders', { name: 'Maths', domain: 'cs' });
    await me('POST', `/api/folders/${f.folder.id}/notes`, { title: 'Sets', contentMd: 'Basics' });
    await me('POST', `/api/folders/${f.folder.id}/notes`, { title: 'Graphs', contentMd: 'Built on [[Sets|set theory]].' });
    expect((await me('GET', '/api/graph')).data.edges).toHaveLength(1);
  });

  it('never shows one person the notes of another', async () => {
    const api = startApi();
    const ana = await api.signUp('ana');
    const ben = await api.signUp('ben');
    await ana('POST', '/api/import/obsidian', { items: [note('Secret plan', 'private')] });
    const graph = (await ana('GET', '/api/graph')).data;
    const id = graph.nodes.find((n: any) => n.title === 'Secret plan').id;
    expect(JSON.stringify((await ben('GET', '/api/graph')).data)).not.toContain('Secret plan');
    expect((await ben('GET', `/api/notes/${id}`)).status).toBe(404);
    expect((await ana('GET', `/api/notes/${id}`)).data.note.contentMd).toBe('private');
  });
});

describe('notes from other places', () => {
  it('keeps where a pasted summary came from, through edits', async () => {
    const me = await startApi().signUp('ana');
    const { data: f } = await me('POST', '/api/folders', { name: 'Maths', domain: 'cs' });
    const made = await me('POST', `/api/folders/${f.folder.id}/notes`, {
      title: 'Limits, from a chat', contentMd: 'A limit is...', origin: 'chatgpt',
    });
    expect(made.data.note).toMatchObject({ authorType: 'ai_summary', origin: 'chatgpt' });
    await me('PUT', `/api/notes/${made.data.note.id}`, { folderId: f.folder.id, title: 'Limits', contentMd: 'Edited' });
    const { data } = await me('GET', `/api/folders/${f.folder.id}`);
    expect(data.notes[0]).toMatchObject({ title: 'Limits', authorType: 'ai_summary', origin: 'chatgpt' });
  });

  it('treats a note with no origin, or an uploaded file, as written by the person', async () => {
    const me = await startApi().signUp('ana');
    const { data: f } = await me('POST', '/api/folders', { name: 'Maths', domain: 'cs' });
    const own = await me('POST', `/api/folders/${f.folder.id}/notes`, { title: 'Mine', contentMd: 'x' });
    const file = await me('POST', `/api/folders/${f.folder.id}/notes`, { title: 'File', contentMd: 'x', origin: 'file' });
    expect(own.data.note).toMatchObject({ authorType: 'user', origin: 'hand' });
    expect(file.data.note).toMatchObject({ authorType: 'user', origin: 'file' });
    expect((await me('POST', `/api/folders/${f.folder.id}/notes`, { title: 'x', contentMd: 'x', origin: 'made-up' })).status).toBe(400);
  });
});

describe('mixed recall', () => {
  it('never asks the same topic twice in a row while another one is left', async () => {
    const me = await startApi().signUp('ana');
    for (const name of ['A', 'B', 'C']) {
      const { data } = await me('POST', '/api/folders', { name, domain: 'cs' });
      for (let i = 0; i < 3; i++) {
        await me('POST', `/api/folders/${data.folder.id}/cards`, { frontMd: `${name}${i} question`, backMd: 'answer' });
      }
    }
    const { data } = await me('GET', '/api/drill/queue?mode=mix');
    const seq = data.cards.map((c: any) => c.folderName);
    expect(seq.length).toBeGreaterThanOrEqual(9);
    for (let i = 1; i < seq.length; i++) expect(seq[i]).not.toBe(seq[i - 1]);
  });
});

describe('mixed recall with uneven topics', () => {
  it('gives small topics a turn before big ones repeat', async () => {
    const me = await startApi().signUp('ana');
    for (const [name, n] of [['Big', 20], ['Large', 18], ['Small', 4], ['Tiny', 4]] as const) {
      const { data } = await me('POST', '/api/folders', { name, domain: 'cs' });
      for (let i = 0; i < n; i++) {
        await me('POST', `/api/folders/${data.folder.id}/cards`, { frontMd: `${name}${i} question`, backMd: 'answer' });
      }
    }
    await me('PATCH', '/api/settings', { dailyNewCardCap: 50 });
    const { data } = await me('GET', '/api/drill/queue?mode=mix');
    expect(new Set(data.cards.slice(0, 4).map((c: any) => c.folderName)).size).toBe(4);
  });
});

describe('syncing the vault again', () => {
  const page = (contentMd: string, unique = true) => ({
    folderName: 'Vault', domain: 'ai', title: 'Agents', contentMd, links: [], contentHash: `hash-of-${contentMd}`, unique,
  });
  const titles = async (me: any) => (await me('GET', '/api/graph')).data.nodes.filter((n: any) => n.title === 'Agents');

  it('updates a page that changed instead of adding a second copy', async () => {
    const me = await startApi().signUp('ana');
    await me('POST', '/api/import/obsidian', { items: [page('First version')] });
    const [before] = await titles(me);
    await me('POST', '/api/import/obsidian', { items: [page('Second version')] });
    const after = await titles(me);
    expect(after.map((n: any) => n.id)).toEqual([before.id]);
    expect((await me('GET', `/api/notes/${before.id}`)).data.note.contentMd).toBe('Second version');
  });

  it('does not bring back a page that was edited here when the vault did not change', async () => {
    const me = await startApi().signUp('ana');
    await me('POST', '/api/import/obsidian', { items: [page('First version')] });
    const [n] = await titles(me);
    await me('PUT', `/api/notes/${n.id}`, { folderId: n.folderId, title: 'Agents', contentMd: 'My own words' });
    await me('POST', '/api/import/obsidian', { items: [page('First version')] });
    expect(await titles(me)).toHaveLength(1);
  });

  it('never overwrites a page the person edited here', async () => {
    const me = await startApi().signUp('ana');
    await me('POST', '/api/import/obsidian', { items: [page('First version')] });
    const [n] = await titles(me);
    await new Promise((r) => setTimeout(r, 5));
    await me('PUT', `/api/notes/${n.id}`, { folderId: n.folderId, title: 'Agents', contentMd: 'My own words' });
    await me('POST', '/api/import/obsidian', { items: [page('Second version')] });
    expect((await me('GET', `/api/notes/${n.id}`)).data.note.contentMd).toBe('My own words');
    expect(await titles(me)).toHaveLength(2);
  });
});

describe('a long pause on one card', () => {
  it('still saves the rating', async () => {
    const me = await startApi().signUp('ana');
    const { data: f } = await me('POST', '/api/folders', { name: 'A', domain: 'cs' });
    const { data: c } = await me('POST', `/api/folders/${f.folder.id}/cards`, { frontMd: 'Question', backMd: 'answer' });
    const res = await me('POST', '/api/drill/review', { cardId: c.card.id, rating: 3, durationMs: 3_600_000 });
    expect(res.status).toBe(200);
  });
});
