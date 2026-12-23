import { afterEach, describe, expect, it, vi } from 'vitest';
import { SAMPLE_GAME } from '../src/shared/sample-game';
import { startApi } from './helpers/api';

const LESSON = {
  title: 'How cells divide',
  guess: { question: 'What happens first?', answer: 'The DNA is copied.' },
  parts: [{ heading: 'Copying', body: 'A human cell has 48 chromosomes.', why: 'Why copy first?', cites: [] }],
  explainPrompt: 'Explain it to a friend.',
  keyPoints: ['DNA is copied first'],
  cards: [{ frontMd: 'How many chromosomes?', backMd: '48.' }],
  place: { topic: 'Cell biology', category: 'Life sciences', domain: 'other', related: [], used: [] },
};
const FIX = { at: 'parts.0.body', to: 'A human cell has 46 chromosomes.', why: 'Human cells have 46, not 48.' };

/** Answers each request in turn, the last one for ever. */
function gemini(...replies: unknown[]) {
  const sent: string[] = [];
  vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
    const reply = replies[Math.min(sent.push(String(init.body)) - 1, replies.length - 1)];
    if (reply === 'down') return new Response('{}', { status: 400 });
    return Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify(reply) }] } }] });
  });
  return sent;
}
afterEach(() => vi.unstubAllGlobals());
const start = () => startApi({ GOOGLE_API_KEY: 'k' }).signUp('ana');

describe('facts are checked before the student sees them', () => {
  it('corrects the lesson, its cards and its note, and says what was wrong', async () => {
    const me = await start();
    const sent = gemini(LESSON, { fixes: [FIX, { at: 'cards.0.backMd', to: '46.', why: 'The card had the old number.' }] });
    const { data } = await me('POST', '/api/lessons', { question: 'How do cells divide?' });
    expect(sent).toHaveLength(2);
    expect(sent[1]).toContain('48 chromosomes');
    expect(data.lesson.parts[0].body).toBe('A human cell has 46 chromosomes.');
    expect(data.lesson.cards[0].backMd).toBe('46.');
    expect(data.lesson.proofed).toMatchObject({ ran: true, changes: ['Human cells have 46, not 48.', 'The card had the old number.'] });
    const again = (await me('GET', `/api/lessons/${data.lesson.id}`)).data.lesson;
    expect(again.proofed.changes).toHaveLength(2);
    expect((await me('GET', `/api/notes/${data.lesson.saved.noteId}`)).data.note.contentMd).toContain('46 chromosomes');
  });

  it('still gives the lesson when the check fails, and says it was not checked', async () => {
    const me = await start();
    gemini(LESSON, 'down');
    const { status, data } = await me('POST', '/api/lessons', { question: 'How do cells divide?' });
    expect(status).toBe(201);
    expect(data.lesson.proofed.ran).toBe(false);
    expect(data.lesson.parts[0].body).toBe(LESSON.parts[0].body);
  });

  it('never lets a correction break a game', async () => {
    const me = await start();
    const flip = SAMPLE_GAME.edges[0].sign * -1;
    gemini({ facts: [], ...SAMPLE_GAME, place: LESSON.place }, { fixes: [{ at: 'edges.0.why', to: 'A better reason for this.', why: 'The reason was backwards.' }, { at: 'nodes.0.id', to: 'x', why: 'Not allowed.' }, { at: 'edges.0.sign', to: String(flip * 5), why: 'Not a sign.' }] });
    const { data } = await me('POST', '/api/games', { question: 'Spaced repetition as a system' });
    expect(data.game.spec.edges[0].why).toBe('A better reason for this.');
    expect(data.game.spec.edges[0].sign).toBe(SAMPLE_GAME.edges[0].sign);
    expect(data.game.spec.nodes[0].id).toBe(SAMPLE_GAME.nodes[0].id);
    expect(data.game.proofed.changes).toEqual(['The reason was backwards.']);
  });
});

describe('cards worth keeping', () => {
  it('asks for ideas and rules out trivia', async () => {
    const me = await start();
    const sent = gemini(LESSON, { fixes: [] });
    const { data } = await me('POST', '/api/lessons', { question: 'How do cells divide?' });
    expect(sent[0]).toMatch(/a year from now/);
    const asked = gemini({ cards: [{ frontMd: 'Why copy first?', backMd: 'So both get a set.' }] });
    await me('POST', `/api/notes/${data.lesson.saved.noteId}/cards`);
    expect(asked[0]).toMatch(/a year from now/);
  });
});
