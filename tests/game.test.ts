import { describe, expect, it } from 'vitest';
import { SAMPLE_GAME } from '../src/shared/sample-game';
import { checkGame, moves, play, push, startGame, winnable, type GameSpec } from '../src/shared/game';

/** Two levers, two vitals. Fan cools the room but burns money; blinds cool it for free but darken it. */
const room: GameSpec = {
  title: 'A hot room',
  premise: 'Keep it cool and affordable.',
  nodes: [
    { id: 'fan', label: 'Fan', role: 'lever', what: 'Moves air' },
    { id: 'blinds', label: 'Blinds', role: 'lever', what: 'Block sun' },
    { id: 'heat', label: 'Heat', role: 'link', what: 'Warmth in the room' },
    { id: 'power', label: 'Power use', role: 'link', what: 'Electricity' },
    { id: 'comfort', label: 'Comfort', role: 'vital', what: 'How it feels' },
    { id: 'money', label: 'Money', role: 'vital', what: 'What is left' },
  ],
  edges: [
    { from: 'fan', to: 'heat', sign: -1, why: 'Moving air carries heat away.' },
    { from: 'fan', to: 'power', sign: 1, why: 'The motor draws current.' },
    { from: 'blinds', to: 'heat', sign: -1, why: 'Less sun gets in.' },
    { from: 'heat', to: 'comfort', sign: -1, why: 'Too warm to think.' },
    { from: 'power', to: 'money', sign: -1, why: 'The bill grows.' },
  ],
  shocks: [
    { title: 'Noon', text: 'The sun is overhead.', node: 'heat', delta: 1 },
    { title: 'Heatwave', text: 'It lasts all week.', node: 'heat', delta: 1 },
    { title: 'Oven', text: 'Someone bakes bread.', node: 'heat', delta: 1 },
  ],
};
const without = (from: string, to: string): GameSpec => ({
  ...room, edges: room.edges.filter((e) => !(e.from === from && e.to === to)),
});

describe('how a push travels', () => {
  it('flips at every opposing link and reaches each vital', () => {
    expect(push(room, 'fan', 1).vitals).toEqual({ comfort: 1, money: -1 });
    expect(push(room, 'fan', -1).vitals).toEqual({ comfort: -1, money: 1 });
    expect(push(room, 'heat', 1).vitals).toEqual({ comfort: -1, money: 0 });
  });

  it('lists each link it crossed, cause before consequence', () => {
    const { steps } = push(room, 'blinds', 1);
    expect(steps.map((s) => [s.from, s.to, s.amount])).toEqual([['blinds', 'heat', -1], ['heat', 'comfort', 1]]);
  });
});

describe('playing a round', () => {
  it('hits with the shock first, then waits for a move', () => {
    const s = startGame(room);
    expect(s.meters).toEqual({ comfort: 2, money: 3 });
    expect(s.status).toBe('playing');
  });

  it('applies the move, then the next shock', () => {
    const s = play(room, startGame(room), 'blinds', 1);
    // 2, +1 from the blinds, -1 from the heatwave
    expect(s.meters).toEqual({ comfort: 2, money: 3 });
    expect(s.round).toBe(1);
  });

  it('rests the lever that just fired', () => {
    const s = play(room, startGame(room), 'blinds', 1);
    expect(moves(room, s).some((m) => m.lever === 'blinds')).toBe(false);
    expect(moves(room, s).some((m) => m.lever === 'fan')).toBe(true);
    expect(() => play(room, s, 'blinds', 1)).toThrow();
  });

  it('is won by answering every shock and lost when a vital runs out', () => {
    let win = startGame(room);
    for (const lever of ['blinds', 'fan', 'blinds']) win = play(room, win, lever, 1);
    expect(win.status).toBe('won');

    // Warming the room: 2, -1 = 1, shock 0, then the fan makes it worse.
    let lose = play(room, startGame(room), 'blinds', -1);
    lose = play(room, lose, 'fan', -1);
    expect(lose.status).toBe('lost');
    expect(lose.fell).toBe('comfort');
  });

  it('remembers a move that made the shocked vital worse, with the reasons why', () => {
    const s = play(room, startGame(room), 'fan', -1);
    expect(s.mistakes).toHaveLength(1);
    expect(s.mistakes[0]).toMatchObject({ lever: 'fan', dir: -1, vital: 'comfort' });
    expect(s.mistakes[0].chain).toEqual(['Moving air carries heat away.', 'Too warm to think.']);
    expect(play(room, startGame(room), 'fan', 1).mistakes).toHaveLength(0);
  });
});

describe('only fair games are played', () => {
  it('accepts a system that can be won and needs a player', () => {
    expect(checkGame(room)).toEqual([]);
    expect(winnable(room)).toBe(true);
  });

  it('refuses loops, dead ends and unknown parts', () => {
    const loop = { ...room, edges: [...room.edges, { from: 'comfort', to: 'heat', sign: 1 as const, why: 'x' }] };
    expect(checkGame(loop).join()).toMatch(/loop/);
    expect(checkGame(without('blinds', 'heat')).join()).toMatch(/Blinds/);
    const ghost = { ...room, shocks: [{ ...room.shocks[0], node: 'nope' }, ...room.shocks.slice(1)] };
    expect(checkGame(ghost).join()).toMatch(/nope/);
  });

  it('refuses a system that survives with nobody playing', () => {
    expect(checkGame({ ...room, shocks: room.shocks.slice(0, 2) }).join()).toMatch(/nobody/);
  });

  it('refuses a system nobody could save', () => {
    const doomed = { ...room, shocks: Array.from({ length: 8 }, () => ({ ...room.shocks[0] })) };
    const oneSided = { ...doomed, nodes: doomed.nodes.filter((n) => n.id !== 'blinds'), edges: doomed.edges.filter((e) => e.from !== 'blinds') };
    expect(checkGame(oneSided).length).toBeGreaterThan(0);
  });

  it('ships a sample that is fair, and that careless play loses', () => {
    expect(checkGame(SAMPLE_GAME)).toEqual([]);
    let lost = 0;
    let seed = 7;
    const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 300; i++) {
      let s = startGame(SAMPLE_GAME);
      while (s.status === 'playing') {
        const options = moves(SAMPLE_GAME, s);
        const m = options[Math.floor(rand() * options.length)];
        s = play(SAMPLE_GAME, s, m.lever, m.dir);
      }
      if (s.status === 'lost') lost++;
    }
    expect(lost / 300).toBeGreaterThan(0.7);
  });
});

describe('a vital at the bottom', () => {
  it('never sinks out of sight, so one good move can still save it', () => {
    const spec = { ...SAMPLE_GAME, shocks: SAMPLE_GAME.shocks.map((s) => ({ ...s, node: 'load', delta: 1 as const })) };
    let state = startGame(spec);
    for (let i = 0; i < 6 && state.status === 'playing'; i++) {
      expect(Math.min(...Object.values(state.meters))).toBeGreaterThanOrEqual(0);
      const m = moves(spec, state)[0];
      state = play(spec, state, m.lever, m.dir);
    }
    expect(Math.min(...Object.values(state.meters))).toBeGreaterThanOrEqual(0);
  });
});
