import { afterEach, describe, expect, it, vi } from 'vitest';
import { nothingToCorrect, startApi } from './helpers/api';

const LESSON = {
  title: 'How cells divide',
  guess: { question: 'What happens first?', answer: 'The DNA is copied.' },
  parts: [{ heading: 'Copying', body: 'The cell copies its DNA before it splits.', why: 'Why copy first?', cites: [] }],
  explainPrompt: 'Explain it to a friend.',
  keyPoints: ['DNA is copied first'],
  cards: [],
  place: { topic: 'Cell biology', category: 'Life sciences', domain: 'other', related: [], used: [] },
};
const ANSWER = { answer: 'So that both new cells get a full set. What would go wrong without it?', card: { front: 'Why copy DNA before dividing?', back: 'So each new cell gets a full set.' } };

function gemini(...replies: unknown[]) {
  const sent: string[] = [];
  vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
    const check = nothingToCorrect(init);
    if (check) return check;
    const reply = replies[Math.min(sent.push(String(init.body)) - 1, replies.length - 1)];
    return Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify(reply) }] } }] });
  });
  return sent;
}
afterEach(() => vi.unstubAllGlobals());

async function start() {
  const api = startApi({ GOOGLE_API_KEY: 'k' });
  const [me, other] = [await api.signUp('ana'), await api.signUp('ben')];
  gemini(LESSON);
  const { lesson } = (await me('POST', '/api/lessons', { question: 'How do cells divide?' })).data;
  return { api, me, other, lesson, at: `/api/lessons/${lesson.id}` };
}

describe('asking about a lesson', () => {
  it('answers from the lesson, remembers what was said, and is still there later', async () => {
    const { me, at } = await start();
    const sent = gemini(ANSWER, { answer: 'One cell would be missing instructions.', card: { front: '', back: '' } });
    const first = await me('POST', `${at}/ask`, { question: 'Why does it copy first?' });
    expect(first.status).toBe(201);
    expect(first.data.ask).toMatchObject({ question: 'Why does it copy first?', answer: ANSWER.answer, card: ANSWER.card, kept: false });
    expect(sent[0]).toContain('The cell copies its DNA before it splits.');
    await me('POST', `${at}/ask`, { question: 'A cell without DNA?' });
    expect(sent[1]).toContain('Why does it copy first?');
    expect(sent[1]).toContain('both new cells get a full set');
    const { asks } = (await me('GET', `${at}/asks`)).data;
    expect(asks.map((a: any) => [a.question, Boolean(a.card)])).toEqual([['Why does it copy first?', true], ['A cell without DNA?', false]]);
  });

  it('keeps an answer as a card with the lesson, once', async () => {
    const { api, me, at, lesson } = await start();
    gemini(ANSWER);
    const { ask } = (await me('POST', `${at}/ask`, { question: 'Why does it copy first?' })).data;
    expect((await me('POST', `/api/asks/${ask.id}/keep`)).status).toBe(201);
    expect((await me('POST', `/api/asks/${ask.id}/keep`)).status).toBe(200);
    const { results } = await api.db.prepare(`SELECT front_md, folder_id FROM cards WHERE note_id = '${lesson.saved.noteId}'`).all();
    expect(results).toEqual([{ front_md: ANSWER.card.front, folder_id: lesson.saved.folderId }]);
    expect((await me('GET', `${at}/asks`)).data.asks[0].kept).toBe(true);
  });

  it('belongs to the student who asked, and goes with the lesson', async () => {
    const { me, other, at } = await start();
    gemini(ANSWER);
    const { ask } = (await me('POST', `${at}/ask`, { question: 'Why does it copy first?' })).data;
    expect((await other('POST', `${at}/ask`, { question: 'Let me in?' })).status).toBe(404);
    expect((await other('GET', `${at}/asks`)).status).toBe(404);
    expect((await other('POST', `/api/asks/${ask.id}/keep`)).status).toBe(404);
    expect((await me('POST', `${at}/ask`, { question: ' ' })).status).toBe(400);
  });
});
