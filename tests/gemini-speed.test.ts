import { afterEach, describe, expect, it, vi } from 'vitest';
import { callGeminiJson, gradeRecallAnswer } from '../src/server/gemini';

const answer = (value: unknown) => Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify(value) }] } }] });
const usedUp = () => Response.json({ error: { details: [{ violations: [{ quotaId: 'GenerateRequestsPerDayPerProjectPerModel-FreeTier' }] }] } }, { status: 429 });
type Sent = { model: string; config: Record<string, any> };

/** Google, answering each model as told. Every request it gets is written down. */
function google(reply: (model: string, sent: Sent) => Response) {
  const calls: Sent[] = [];
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    const sent = { model: String(url).match(/models\/([^:]+)/)![1], config: JSON.parse(String(init.body)).generationConfig };
    calls.push(sent);
    return reply(sent.model, sent);
  });
  return calls;
}
const grade = { score: 80, passed: true, recommendedRating: 3, feedback: 'Good.', missedPoints: [] };
const ask = (key: string) => gradeRecallAnswer({ apiKey: key, prompt: 'Q', modelAnswer: 'A', expectedKeyPoints: ['A'], userAnswer: 'something' });

afterEach(() => vi.unstubAllGlobals());

describe('answers from Gemini arrive quickly', () => {
  it('does not ask a model again after it has said its free day is over', async () => {
    const calls = google((model) => (model === 'gemini-3.8-flash' ? usedUp() : answer({ ok: 1 })));
    await callGeminiJson('key-day', 's', [{ text: 'x' }]);
    await callGeminiJson('key-day', 's', [{ text: 'x' }]);
    expect(calls.filter((c) => c.model === 'gemini-3.8-flash')).toHaveLength(1);
  });

  it('still asks when every model is resting, and keeps one person’s limit away from another', async () => {
    const calls = google(() => usedUp());
    await expect(callGeminiJson('key-all', 's', [{ text: 'x' }])).rejects.toThrow('used up');
    const first = calls.length;
    await expect(callGeminiJson('key-all', 's', [{ text: 'x' }])).rejects.toThrow('used up');
    expect(calls.length).toBeGreaterThan(first);
    calls.length = 0;
    vi.unstubAllGlobals();
    const other = google(() => answer({ ok: 1 }));
    await callGeminiJson('key-other', 's', [{ text: 'x' }]);
    expect(other[0].model).toBe('gemini-3.8-flash');
  });

  it('grades with the quickest model first, and holds it to the shape of a grade', async () => {
    const calls = google(() => answer(grade));
    expect((await ask('key-grade')).score).toBe(80);
    expect(calls).toHaveLength(1);
    expect(calls[0].model).toContain('lite');
    expect(calls[0].config.responseJsonSchema.required).toContain('score');
  });

  it('thinks briefly when asked to, and drops that for a model that will not take it', async () => {
    const calls = google((_, sent) => (sent.config.thinkingConfig ? new Response('{}', { status: 400 }) : answer({ ok: 1 })));
    await callGeminiJson('key-think', 's', [{ text: 'x' }], { brief: true });
    expect(calls[0].config.thinkingConfig).toEqual({ thinkingLevel: 'low' });
    expect(calls).toHaveLength(2);
  });
});
