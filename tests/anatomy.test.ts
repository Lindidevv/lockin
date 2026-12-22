import { describe, expect, it } from 'vitest';
import { AnatomySchema, cardsFor, answerRebuild, startRebuild, checkAnatomy, clue, cutOff, sameName } from '../src/shared/anatomy';
import { SAMPLE_ANATOMY } from '../src/shared/sample-anatomy';

const piece = (id: string, name = id, job = 'Does its work.') => ({ id, name, machine: 'make' as const, job, without: `No ${id}, no result.`, hook: 'A red bull.' });
const step = (from: string, to: string) => ({ from, to, text: `${from} feeds ${to}.` });
const chain = AnatomySchema.parse({
  title: 'A bakery', what: 'Turns flour into bread.', layout: 'line',
  pieces: [piece('mill'), piece('mixer', 'Mixer', 'The mixer turns flour into dough.'), piece('oven'), piece('shop')],
  steps: [step('mill', 'mixer'), step('mixer', 'oven'), step('oven', 'shop')],
});

describe('a topic taken to pieces', () => {
  it('knows what stops when one piece is taken out', () => {
    expect(cutOff(chain, 'mixer')).toEqual(['oven', 'shop']);
    expect(cutOff(chain, 'shop')).toEqual([]);
    expect(cutOff(chain, 'mill')).toEqual(['mixer', 'oven', 'shop']);
  });

  it('finds another way round when there is one', () => {
    const bypass = { ...chain, steps: [...chain.steps, step('mill', 'oven')] };
    expect(cutOff(bypass, 'mixer')).toEqual([]);
  });

  it('never gives the name away in the clue', () => {
    expect(clue(chain.pieces[1])).toBe('This piece turns flour into dough.');
  });

  it('accepts a name typed from memory with a small slip, and nothing else', () => {
    expect(sameName('mixr', 'Mixer')).toBe(true);
    expect(sameName('The Mixer ', 'mixer')).toBe(true);
    expect(sameName('oven', 'Mixer')).toBe(false);
    expect(sameName('', 'Mixer')).toBe(false);
    expect(sameName('RAM', 'ROM')).toBe(false);
  });

  it('turns the pieces you missed into cards first', () => {
    const cards = cardsFor(chain, ['oven']);
    expect(cards[0].frontMd).toContain('oven');
    expect(cards[0].backMd).toContain('No oven, no result.');
    expect(cards.length).toBeLessThanOrEqual(8);
  });

  it('says what is wrong with a breakdown that cannot be drawn', () => {
    expect(checkAnatomy(chain)).toEqual([]);
    expect(checkAnatomy({ ...chain, steps: [...chain.steps, step('oven', 'moon')] }).join()).toMatch(/moon/);
    expect(checkAnatomy({ ...chain, pieces: [...chain.pieces, piece('cat')] }).join()).toMatch(/cat/);
    expect(checkAnatomy({ ...chain, pieces: [...chain.pieces.slice(0, 3), piece('mill')] }).join()).toMatch(/same id/);
  });

  it('draws an unknown machine as a plain one', () => {
    const odd = AnatomySchema.parse({ ...chain, layout: 'spiral', pieces: chain.pieces.map((p) => ({ ...p, machine: 'warp drive' })) });
    expect(odd.pieces[0].machine).toBe('make');
    expect(odd.layout).toBe('line');
  });

  it('ships a sample that passes its own rules', () => {
    expect(checkAnatomy(SAMPLE_ANATOMY)).toEqual([]);
    for (const p of SAMPLE_ANATOMY.pieces) expect(clue(p).toLowerCase()).not.toContain(p.name.toLowerCase());
  });
});

describe('rebuilding a breakdown from memory', () => {
  const spec = SAMPLE_ANATOMY;
  const ids = spec.pieces.map((p) => p.id);
  const nameOf = (id: string) => spec.pieces.find((p) => p.id === id)!.name;

  it('asks for every place, then for every name, and ends', () => {
    let s = startRebuild(ids);
    for (const id of ids) {
      expect(s).toMatchObject({ phase: 'place' });
      expect(s.queue[0]).toBe(id);
      s = answerRebuild(spec, s, id).next;
    }
    expect(s.phase).toBe('name');
    while (s.phase === 'name') s = answerRebuild(spec, s, nameOf(s.queue[0])).next;
    expect(s).toMatchObject({ phase: 'done', missed: [] });
  });

  it('does not take one piece\'s name for another that is spelled almost the same', () => {
    const nerves = { ...chain, pieces: [piece('in', 'Afferent'), piece('out', 'Efferent'), ...chain.pieces.slice(2)] };
    const asked = { phase: 'name' as const, order: ['in', 'out'], queue: ['in', 'out'], missed: [] };
    expect(answerRebuild(nerves, asked, 'Efferent').right).toBe(false);
    expect(answerRebuild(nerves, asked, 'fferent').right).toBe(false);
    expect(answerRebuild(nerves, asked, 'Aferent').right).toBe(true);
    expect(answerRebuild(nerves, asked, 'afferent').right).toBe(true);
  });

  it('brings a missed piece back until it is right, and remembers that it was missed', () => {
    const first = answerRebuild(spec, startRebuild(ids), ids[1]);
    expect(first.right).toBe(false);
    expect(first.next.queue).toEqual([...ids.slice(1), ids[0]]);
    let s = first.next;
    while (s.phase === 'place') s = answerRebuild(spec, s, s.queue[0]).next;
    expect(s.phase).toBe('name');
    const wrong = answerRebuild(spec, s, 'no idea');
    expect(wrong.right).toBe(false);
    s = wrong.next;
    while (s.phase === 'name') s = answerRebuild(spec, s, nameOf(s.queue[0])).next;
    expect(s.phase).toBe('done');
    expect(new Set(s.missed).size).toBe(s.missed.length);
    expect(s.missed).toContain(ids[0]);
  });
});
