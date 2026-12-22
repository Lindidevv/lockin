import { describe, expect, it } from 'vitest';
import { guessAdvice, inOrder, settleAdvice } from '../src/shared/path';

describe('which way of learning fits', () => {
  it('without AI, reads the kind of question', () => {
    expect(guessAdvice('How does a car engine work?').methods[0].method).toBe('pieces');
    expect(guessAdvice('Why does inflation rise when rates fall?').methods[0].method).toBe('game');
    expect(guessAdvice('How to tie a bowline knot').methods[0].method).toBe('video');
  });
  it('always ranks all five and always gives a reason', () => {
    const { methods, best } = guessAdvice('Photosynthesis');
    expect(methods.map((m) => m.method).sort()).toEqual(['game', 'pieces', 'recall', 'text', 'video']);
    expect(methods.every((m) => m.why.length > 10)).toBe(true);
    expect(best.length).toBeGreaterThanOrEqual(2);
  });
  it('fills in what the model left out and drops what it made up', () => {
    const a = settleAdvice({ title: 'TCP', methods: [{ method: 'game', fit: 95, why: 'It is a loop of causes.' }, { method: 'hypnosis', fit: 99, why: 'Sleep on it.' }], best: ['game', 'hypnosis'], order: ['recall', 'game'] }, 'How does TCP work?');
    expect(a.methods[0]).toMatchObject({ method: 'game', why: 'It is a loop of causes.' });
    expect(a.methods).toHaveLength(5);
    expect(a.best).toEqual(['game']);
  });
  it('tests you last, and starts with the video when you brought one', () => {
    expect(inOrder(['recall', 'game', 'text'], ['recall', 'text', 'game'])).toEqual(['text', 'game', 'recall']);
    expect(inOrder(['text', 'video', 'recall'], [], true)).toEqual(['video', 'text', 'recall']);
  });
});
