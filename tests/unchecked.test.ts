import { afterEach, describe, expect, it, vi } from 'vitest';
import { gradeRecallAnswer } from '../src/server/gemini';

afterEach(() => vi.unstubAllGlobals());
const ASK = { prompt: 'What do mitochondria do?', userAnswer: 'They make ATP for the cell', modelAnswer: 'They make ATP.', expectedKeyPoints: ['make ATP'] };

describe('an answer no AI could read', () => {
  it('says so instead of passing a word count off as a grade', async () => {
    vi.stubGlobal('fetch', async () => new Response('busy', { status: 400 }));
    for (const apiKey of [undefined, 'k']) {
      const grade = await gradeRecallAnswer({ ...ASK, apiKey } as Parameters<typeof gradeRecallAnswer>[0]);
      expect(grade.unchecked).toBe(true);
      expect(grade.feedback).toContain('could not check');
    }
  });
});
