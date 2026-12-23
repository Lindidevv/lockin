import { afterEach, describe, expect, it, vi } from 'vitest';
import { needsReading, pageText, readableType } from '../src/shared/bring';
import { startApi } from './helpers/api';

afterEach(() => vi.unstubAllGlobals());
const topic = (title: string, over = {}) => ({ title, why: 'Because.', notes: `Everything about ${title}.`, video: 0, ...over });
const FOUND = { title: 'Biology chapter 3', topics: [topic('How cells divide'), topic('What DNA stores')], start: 2, place: { topic: 'Biology', domain: 'other', related: [], used: [] } };

/** Stands in for the web: one page, one video title, and the AI, which keeps what it was sent. */
function world(reply: unknown = FOUND) {
  const asked: any[] = [];
  const opened: string[] = [];
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const at = String(url);
    if (at.includes('generativelanguage')) {
      asked.push(JSON.parse(String(init?.body)));
      return Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify(reply) }] } }] });
    }
    opened.push(at);
    if (at.includes('oembed')) return Response.json({ title: 'Mitosis in 5 minutes', author_name: 'Bio' });
    if (at.includes('moved.example.com')) return new Response(null, { status: 302, headers: { location: 'http://127.0.0.1/secret' } });
    return new Response(`<title>Cells</title><script>evil()</script><p>${'Cells divide in two. '.repeat(20)}</p>`, { headers: { 'content-type': 'text/html' } });
  });
  return { asked, opened };
}
async function start() {
  const api = startApi({ GOOGLE_API_KEY: 'k' });
  const me = await api.signUp('ana');
  const login = await api.request('/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'ana@lockin.test', password: 'Password123!' }) });
  const Cookie = (login.headers.get('set-cookie') ?? '').split(';')[0];
  const bring = async (text: string, files: File[] = [], as = '') => {
    const form = new FormData();
    form.append('as', as);
    form.append('text', text);
    for (const f of files) form.append('files', f);
    const res = await api.request('/api/learn/bring', { method: 'POST', headers: { Cookie }, body: form });
    return { status: res.status, data: (await res.json()) as any };
  };
  return { me, bring };
}
const pdf = (name = 'bio.pdf', size = 20) => new File([new Uint8Array(size)], name, { type: 'application/pdf' });

describe('bringing material', () => {
  it('reads files and text together and lists the topics it found', async () => {
    const { asked } = world();
    const { me, bring } = await start();
    const { status, data } = await bring('My exam is on this', [pdf(), new File(['Meiosis makes four cells.'], 'notes.md')]);
    expect(status).toBe(201);
    expect(data.plan).toMatchObject({ title: 'Biology chapter 3', start: 1, topics: [{ title: 'How cells divide' }, { title: 'What DNA stores' }] });
    const [file, prompt] = asked[0].contents[0].parts;
    expect(file.inlineData.mimeType).toBe('application/pdf');
    expect(prompt.text).toContain('My exam is on this');
    expect(prompt.text).toContain('Meiosis makes four cells.');
    const note = (await me('GET', `/api/notes/${data.plan.topics[0].noteId}`)).data.note;
    expect(note.contentMd).toContain('Everything about How cells divide');
  });

  it('puts text, files and videos into one lesson, and builds every part from all of it', async () => {
    const { asked } = world();
    const { me, bring } = await start();
    const { plan } = (await bring('I only care about mitosis https://youtu.be/NI9wYuVIYcA https://youtu.be/AAAAAAAAAAA', [pdf()], 'one')).data;
    expect(asked[0].contents[0].parts.at(-1).text).toContain('exactly one topic');
    expect(plan.topics).toHaveLength(1);
    const [topic] = plan.topics;
    expect(topic).toMatchObject({ video: 'NI9wYuVIYcA', more: ['AAAAAAAAAAA'] });
    expect((await me('GET', '/api/plans')).data.plans).toEqual([]);

    const question = `${topic.title} https://youtu.be/${topic.video}`;
    const { advice } = (await me('POST', '/api/learn/advise', { question, noteId: topic.noteId })).data;
    const methods = ['text', 'video', 'pieces', 'game', 'recall'];
    const { path } = (await me('POST', '/api/paths', { question, noteId: topic.noteId, methods, advice, more: topic.more, unread: ['One page was left out.'] })).data;
    expect(path.methods[0]).toBe('video');
    expect(path.methods.at(-1)).toBe('recall');
    expect(path.methods).toHaveLength(5);
    expect(path.videos.map((v: any) => v.videoId)).toEqual(['NI9wYuVIYcA', 'AAAAAAAAAAA']);
    expect(path.unread).toEqual(['One page was left out.']);

    vi.unstubAllGlobals();
    const watching = world({ title: 'Mitosis', channelName: '', summaryMd: 'The film shows a spindle.', aiReferenceMd: '#', keyMoments: [], formulasOrCode: [], suggestedCards: [] });
    const watched = (await me('POST', `/api/paths/${path.id}/watch`, { videoId: 'NI9wYuVIYcA' })).data.path;
    expect(watching.asked).toHaveLength(1);
    // What the page asks for once the video was watched: its own note. The brought file must not be lost.
    await me('POST', '/api/games', { question: path.question, fromId: path.id, noteId: watched.saved.noteId });
    const { text } = watching.asked[1].contents[0].parts[0];
    expect(text).toContain('Everything about How cells divide.');
    expect(text).toContain('The film shows a spindle.');
  });

  it('keeps the plan and marks a topic once a lesson is built from it', async () => {
    world();
    const { me, bring } = await start();
    const { plan } = (await bring('x'.repeat(600))).data;
    const { advice } = (await me('POST', '/api/learn/advise', { question: 'How cells divide', noteId: plan.topics[0].noteId })).data;
    const made = await me('POST', '/api/paths', { question: 'How cells divide', noteId: plan.topics[0].noteId, methods: ['text'], advice });
    expect(made.status).toBe(201);
    const [kept] = (await me('GET', '/api/plans')).data.plans;
    expect(kept).toMatchObject({ id: plan.id, start: 1 });
    expect(kept.topics.map((t: any) => t.lessonId)).toEqual([made.data.path.id, undefined]);
    await me('DELETE', `/api/plans/${plan.id}`);
    expect((await me('GET', '/api/plans')).data.plans).toEqual([]);
    expect((await me('GET', `/api/notes/${plan.topics[0].noteId}`)).status).toBe(200);
  });

  it('opens web pages, keeps videos for later, and says what it could not open', async () => {
    const { asked, opened } = world({ ...FOUND, topics: [topic('Mitosis', { video: 1 })] });
    const { me, bring } = await start();
    const { plan } = (await bring('https://bio.example.com/cells and https://youtu.be/NI9wYuVIYcA, then http://localhost/admin and https://moved.example.com/x')).data;
    expect(plan.topics[0].video).toBe('NI9wYuVIYcA');
    expect(plan.unread).toEqual(['http://localhost/admin could not be opened.', 'https://moved.example.com/x could not be opened.']);
    expect(opened.some((u) => /localhost|127\.0/.test(u))).toBe(false);
    const { text } = asked[0].contents[0].parts[0];
    expect(text).toContain('Cells divide in two.');
    expect(text).not.toContain('evil()');
    // One topic goes straight on, so there is no plan to keep.
    expect((await me('GET', '/api/plans')).data.plans).toEqual([]);
  });

  it('says when a file was too long to read whole, and which links it left out', async () => {
    world();
    const { bring } = await start();
    const links = [1, 2, 3, 4, 5, 6].map((n) => `https://bio.example.com/${n}`).join(' ');
    const { plan } = (await bring(links, [new File(['a word '.repeat(40_000)], 'long.txt')])).data;
    expect(plan.unread.some((u: string) => u.includes('long.txt'))).toBe(true);
    expect(plan.unread.some((u: string) => u.includes('https://bio.example.com/6'))).toBe(true);
    expect(plan.unread.some((u: string) => u.includes('https://bio.example.com/5'))).toBe(false);
  });

  it('says plainly what is wrong with what was brought', async () => {
    world({ ...FOUND, topics: [] });
    const { bring } = await start();
    expect((await bring('')).status).toBe(400);
    expect((await bring('', [new File(['x'], 'essay.docx')])).data.error).toContain('essay.docx');
    expect((await bring('', [pdf('big.pdf', 21 * 1024 * 1024)])).status).toBe(413);
    expect((await bring('just some words that teach nothing at all')).data.error).toContain('nothing to learn');
  });
});

describe('what needs reading first', () => {
  it('lets a question or one video straight through', () => {
    expect(needsReading('Why do ships float?', 0)).toBe(false);
    expect(needsReading('https://youtu.be/NI9wYuVIYcA', 0)).toBe(false);
    expect(needsReading('https://en.wikipedia.org/wiki/Ship', 0)).toBe(true);
    expect(needsReading('', 1)).toBe(true);
  });
  it('goes by the name when a file has no type', () => {
    expect(readableType({ name: 'a.MD', type: '' })).toBe('text/markdown');
    expect(readableType({ name: 'a.docx', type: '' })).toBeNull();
  });
  it('keeps the words of a page and drops the rest', () => {
    expect(pageText('<title>A &amp; B</title><nav>Menu</nav><p>One</p><p>Two</p>', 100)).toMatchObject({ title: 'A & B' });
    expect(pageText('<nav>Menu</nav><p>One</p><p>Two</p>', 100).text).toBe('One\nTwo');
  });
});
