import { describe, expect, it } from 'vitest';
import { blendStops } from '../src/client/cortex/useSceneScroll';

describe('scrolling between scenes', () => {
  const stops = [
    { at: 100, stop: { turn: 0 } },
    { at: 300, stop: { turn: 2, glass: 1, veil: 0.5 } },
  ];
  it('holds the first and last pose beyond the ends', () => {
    expect(blendStops(stops, -50).turn).toBe(0);
    expect(blendStops(stops, 900)).toMatchObject({ turn: 2, glass: 1, veil: 0.5 });
  });
  it('is halfway between two sections when the screen is', () => {
    expect(blendStops(stops, 200)).toMatchObject({ turn: 1, glass: 0.5, veil: 0.25, zoom: 1 });
  });
  it('rests when a page has no scenes', () => {
    expect(blendStops([], 10)).toMatchObject({ turn: 0, glass: 0, zoom: 1, veil: 0 });
  });
});
