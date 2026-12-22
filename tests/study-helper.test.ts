import { describe, expect, it } from 'vitest';
// @ts-expect-error a plain Node tool without types
import { helpOut, toVideos } from '../tools/study-helper.mjs';

describe('the study helper', () => {
  it('sends back videos and pictures, and says which moments could not be captured', async () => {
    const sent: [string, string, unknown][] = [];
    const call = async (method: string, path: string, body?: unknown) => {
      if (method === 'GET') return { searches: [{ pathId: 'pth_1', query: 'tides' }], frames: [{ videoId: 'aaaaaaaaaaa', second: 5 }, { videoId: 'aaaaaaaaaaa', second: 9 }] };
      sent.push([method, path, body]);
      return {};
    };
    const report = await helpOut({ call, search: async () => [{ videoId: 'bbbbbbbbbbb', title: 'Tides' }], capture: async (_: string, s: number) => (s === 5 ? 'abc' : null) });
    expect(sent).toEqual([
      ['POST', '/api/helper/videos/pth_1', { videos: [{ videoId: 'bbbbbbbbbbb', title: 'Tides' }] }],
      ['PUT', '/api/helper/frames/aaaaaaaaaaa/5', { jpeg: 'abc' }],
      ['PUT', '/api/helper/frames/aaaaaaaaaaa/9', { failed: true }],
    ]);
    expect(report).toEqual({ searched: 1, captured: 1, failed: 1, later: 0 });
  });

  it('leaves work for the next run when YouTube refuses, instead of marking it failed', async () => {
    const sent: unknown[] = [];
    const call = async (method: string, ...rest: unknown[]) => (method === 'GET' ? { searches: [{ pathId: 'p', query: 'q' }], frames: [{ videoId: 'aaaaaaaaaaa', second: 5 }, { videoId: 'aaaaaaaaaaa', second: 9 }] } : (sent.push(rest), {}));
    const refuse = async () => {
      throw new Error('429');
    };
    expect(await helpOut({ call, search: refuse, capture: refuse })).toEqual({ searched: 0, captured: 0, failed: 0, later: 3 });
    expect(sent).toEqual([]);
  });

  it('keeps only real YouTube videos from a search', () => {
    expect(toVideos([{ title: 'A', url: 'https://www.youtube.com/watch?v=ccccccccccc', author: 'Ch' }, { title: 'Channel', url: 'https://www.youtube.com/@x' }, null])).toEqual([{ videoId: 'ccccccccccc', title: 'A', channel: 'Ch' }]);
  });
});
