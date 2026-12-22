import { describe, expect, it } from 'vitest';
import { pickToday, readVariants, toItems, toVariants, withBetter, type Recallable } from '../src/shared/today';

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 11, 22, 9);
const card = (id: string, over: Partial<Recallable> = {}): Recallable => ({
  id, folderId: 'net', folderName: 'Networking', frontMd: `Question ${id}`, backMd: `Answer ${id}`,
  dueAt: NOW - DAY, reps: 3, retrievability: 70, lastReviewAt: NOW - 10 * DAY, ...over,
});

describe('what to revise today', () => {
  it('takes what is closest to being forgotten, and says why in plain words', () => {
    const picked = pickToday([card('strong', { retrievability: 84 }), card('weak', { retrievability: 41, lastReviewAt: NOW - 23 * DAY })], NOW);
    expect(picked.map((c) => c.id)).toEqual(['weak', 'strong']);
    expect(picked[0].reason).toBe('Not seen for 23 days, about 41% held');
  });
  it('leaves alone what is safe and what was answered a moment ago', () => {
    const picked = pickToday([card('safe', { dueAt: NOW + 9 * DAY, retrievability: 97 }), card('just', { lastReviewAt: NOW - 60_000 })], NOW);
    expect(picked).toEqual([]);
  });
  it('brings back something not due yet once it is slipping', () => {
    expect(pickToday([card('slipping', { dueAt: NOW + DAY, retrievability: 78 })], NOW)).toHaveLength(1);
  });
  it('stops at eight, keeps new cards to three, and switches topic each time', () => {
    const many = [
      ...Array.from({ length: 6 }, (_, i) => card(`n${i}`, { reps: 0, lastReviewAt: null, retrievability: 55 })),
      ...Array.from({ length: 6 }, (_, i) => card(`b${i}`, { folderId: 'bio', folderName: 'Biology' })),
      ...Array.from({ length: 6 }, (_, i) => card(`a${i}`)),
    ];
    const picked = pickToday(many, NOW);
    expect(picked).toHaveLength(8);
    expect(picked.filter((c) => c.reps === 0)).toHaveLength(3);
    expect(picked[0].folderId).not.toBe(picked[1].folderId);
    expect(picked.find((c) => c.reps === 0)!.reason).toBe('New, never tested');
  });
  it('never asks more than there is room for, however little is left of the day', () => {
    const many = [...Array.from({ length: 20 }, (_, i) => card(`s${i}`)), ...Array.from({ length: 5 }, (_, i) => card(`n${i}`, { reps: 0, lastReviewAt: null }))];
    for (const room of [1, 2, 3, 8]) expect(pickToday(many, NOW, room)).toHaveLength(room);
    expect(pickToday(many, NOW, 1)[0].reps).toBe(3);
  });
  it('takes the most forgotten even when they are all from one topic', () => {
    const weak = Array.from({ length: 8 }, (_, i) => card(`w${i}`, { retrievability: 10 + i }));
    const fine = Array.from({ length: 7 }, (_, i) => card(`f${i}`, { retrievability: 79, folderId: `t${i}` }));
    expect(pickToday([...fine, ...weak], NOW).every((c) => c.id.startsWith('w'))).toBe(true);
  });
  it('starts no more new cards than the student allows in a day', () => {
    const fresh = Array.from({ length: 12 }, (_, i) => card(`n${i}`, { reps: 0, lastReviewAt: null }));
    expect(pickToday([card('old'), ...fresh], NOW, 8, 2)).toHaveLength(3);
  });
  it('fills a day of only new cards', () => {
    expect(pickToday(Array.from({ length: 12 }, (_, i) => card(`n${i}`, { reps: 0, lastReviewAt: null })), NOW)).toHaveLength(8);
  });
});

const VARIANTS = {
  choice: { question: 'Which one resends?', options: ['TCP', 'UDP', 'IP'], answer: 0, why: 'TCP waits for a reply.' },
  order: { question: 'Order the handshake', items: ['SYN', 'SYN-ACK', 'ACK'] },
  mistake: { sentences: ['TCP numbers bytes.', 'UDP resends lost data.', 'IP finds a route.'], wrong: 1, fix: 'UDP never resends.' },
};

describe('asking the same thing in different ways', () => {
  it('throws out only the variants that cannot be asked fairly', () => {
    const v = readVariants(JSON.stringify({ ...VARIANTS, choice: { ...VARIANTS.choice, answer: 7 }, order: { question: 'x?', items: ['a', 'a', 'b'] } }));
    expect(v.choice).toBeUndefined();
    expect(v.order).toBeUndefined();
    expect(v.mistake?.wrong).toBe(1);
    expect(readVariants('not json')).toEqual({});
  });
  it('mixes the kinds of question in one session', () => {
    const cards = Array.from({ length: 8 }, (_, i) => ({ ...pickToday([card(`c${i}`)], NOW)[0], variants: readVariants(JSON.stringify(VARIANTS)) }));
    const formats = toItems(cards, new Set()).map((i) => i.format);
    expect(new Set(formats)).toEqual(new Set(['teach', 'choice', 'order', 'mistake']));
    expect(formats.filter((f) => f === 'teach').length).toBeGreaterThanOrEqual(2);
    expect(formats.some((f, i) => i > 0 && f === formats[i - 1])).toBe(false);
  });
  it('asks about a picture only when the picture exists', () => {
    const pic = { ...pickToday([card('p')], NOW)[0], variants: readVariants(JSON.stringify({ picture: { videoId: 'NI9wYuVIYcA', second: 60 } })) };
    expect(toItems([pic], new Set())[0].format).toBe('teach');
    expect(toItems([pic], new Set(['NI9wYuVIYcA:60'])).map((i) => i.format)).toEqual(['picture']);
  });
  it('makes a choice out of your other answers when no AI wrote one', () => {
    const cards = pickToday(Array.from({ length: 6 }, (_, i) => card(`c${i}`, { reps: 1 })), NOW);
    const choice = toItems(cards, new Set()).find((i) => i.format === 'choice')!;
    expect(choice.choice!.options).toHaveLength(3);
    expect(choice.choice!.options[choice.choice!.answer]).toBe(choice.back);
    expect(new Set(choice.choice!.options).size).toBe(3);
  });
});

describe('why an option is right', () => {
  const why = (text: string) => toVariants({ choice: { question: 'What speeds it up?', options: ['Memory cells', 'More doses', 'Rest at home'], answer: 0, why: text } }).choice?.why;

  it('never talks about options by position, because they are shuffled on screen', () => {
    expect(why('Memory cells react at once. The first option is wrong because the innate system is fixed, and the third is wrong too.')).toBe('Memory cells react at once.');
    expect(why('Option B is tempting. Memory cells react at once.')).toBe('Memory cells react at once.');
    expect(why('The first exposure makes the memory cells. The second one uses them.')).toBe('The first exposure makes the memory cells. The second one uses them.');
  });
});

describe('questions written while the session is already running', () => {
  it('replaces only the ones still to come', () => {
    const plain = toItems(pickToday(['a', 'b', 'c'].map((id) => card(id)), NOW).map((c) => ({ ...c, backMd: 'x'.repeat(300) })), new Set());
    const written = plain.map((i) => ({ ...i, format: 'mistake' as const }));
    const queue = [...plain, { ...plain[0], again: true }];
    expect(withBetter(queue, 1, written).map((i) => i.format)).toEqual(['teach', 'teach', 'mistake', 'teach']);
  });
});
