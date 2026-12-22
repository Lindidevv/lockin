import { describe, expect, it } from 'vitest';
import { pickToday, type Recallable } from '../src/shared/today';

const DAY = 86_400_000;
const NOW = 20_000 * DAY + DAY / 2;
/** Well held today, but it will have slipped by the exam. */
const card = (i: number, over: Partial<Recallable> = {}): Recallable => ({ id: `c${i}`, folderId: 'exam', folderName: 'Biology', frontMd: `Q${i}`, backMd: 'A', dueAt: NOW + 30 * DAY, reps: 3, retrievability: 95, stability: 10, lastReviewAt: NOW - 2 * DAY, ...over });
const many = (n: number, over: Partial<Recallable> = {}) => Array.from({ length: n }, (_, i) => card(i, over));
const exam = (inDays: number) => ({ days: new Map([['exam', 20_000 + inDays]]), today: 20_000, midnight: 20_000 * DAY });

describe('an exam date', () => {
  it('spreads what would be forgotten by then over the days left', () => {
    expect(pickToday(many(20), NOW, 8, Infinity)).toEqual([]);
    const picked = pickToday(many(20), NOW, 8, Infinity, exam(10));
    expect(picked).toHaveLength(2);
    expect(picked[0].reason).toBe('Exam in 10 days');
  });
  it('asks for no more once today has had its share', () => {
    const list = many(20).map((c, i) => (i < 2 ? { ...c, lastReviewAt: NOW - 60_000 } : c));
    expect(pickToday(list, NOW, 6, Infinity, exam(10))).toEqual([]);
  });
  it('comes on top of a full session, but never by more than twenty', () => {
    const other = Array.from({ length: 12 }, (_, i) => card(100 + i, { folderId: 'other', folderName: 'Art', dueAt: NOW - DAY, retrievability: 60 }));
    expect(pickToday([...other, ...many(50, { stability: 3 })], NOW, 8, Infinity, exam(2))).toHaveLength(28);
  });
  it('leaves out what will still be held on the day, and stops after it', () => {
    expect(pickToday(many(5, { stability: 400 }), NOW, 8, Infinity, exam(5))).toEqual([]);
    expect(pickToday(many(5), NOW, 8, Infinity, exam(-1))).toEqual([]);
  });
  it('puts the weakest first on the last day', () => {
    const list = many(30).map((c, i) => ({ ...c, stability: 0.5 + i / 50 }));
    const picked = pickToday(list, NOW, 0, Infinity, exam(0));
    expect(new Set(picked.map((c) => c.id))).toEqual(new Set(list.slice(0, 20).map((c) => c.id)));
    expect(picked[0].reason).toBe('Exam today');
  });
});
