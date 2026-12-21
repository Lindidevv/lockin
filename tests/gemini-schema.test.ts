import { describe, expect, it } from 'vitest';
import {
  extractYouTubeVideoId,
  heuristicGrade,
  sanitizeMarkdown,
  VideoAnalysisSchema,
} from '../src/server/gemini';

describe('Gemini YouTube extractor, sanitizer & rubric grader', () => {
  it('extracts 11-char video IDs from all YouTube URL formats and rejects non-YouTube URLs', () => {
    expect(extractYouTubeVideoId('https://www.youtube.com/watch?v=dQw4w9WgXcQ')).toBe('dQw4w9WgXcQ');
    expect(extractYouTubeVideoId('https://youtu.be/aircAruvnKk?t=120')).toBe('aircAruvnKk');
    expect(extractYouTubeVideoId('https://youtube.com/shorts/abcdefghijk')).toBe('abcdefghijk');
    expect(extractYouTubeVideoId('https://vimeo.com/123456')).toBeNull();
    expect(extractYouTubeVideoId('not-a-url')).toBeNull();
  });

  it('strips script/iframe tags and inline event handlers from untrusted Markdown', () => {
    const dirty = '## Notes\n<script>alert(1)</script><img src=x onerror="evil()">\nSafe text.';
    const clean = sanitizeMarkdown(dirty);
    expect(clean).not.toContain('<script');
    expect(clean).not.toContain('onerror');
    expect(clean).toContain('Safe text.');
  });

  it('validates strict VideoAnalysisSchema and rejects malformed output', () => {
    const valid = VideoAnalysisSchema.parse({
      title: 'Attention Is All You Need Explained',
      channelName: '3Blue1Brown',
      summaryMd: '- Self-attention weights token pairs dynamically',
      aiReferenceMd: '## Core Mental Model\nScaled dot-product attention.',
      keyMoments: [
        {
          timestampSec: 120,
          label: 'QKV projection',
          concept: 'Queries match Keys to weight Values',
          visualDetail: 'Matrix multiplication diagram',
        },
      ],
      suggestedCards: [
        {
          cardType: 'interview',
          frontMd: 'Why divide QK^T by sqrt(d_k)?',
          backMd: 'Prevents dot products from growing large and pushing softmax into tiny gradients.',
          rubric: ['Prevents large variance', 'Avoids vanishing softmax gradients'],
          sourceTimestampSec: 180,
        },
      ],
    });
    expect(valid.keyMoments).toHaveLength(1);
    expect(valid.suggestedCards[0].cardType).toBe('interview');

    expect(() => VideoAnalysisSchema.parse({ title: '' })).toThrow();
  });

  it('scores free-recall answers deterministically against rubric key points', () => {
    const strong = heuristicGrade(
      'B+ Trees preserve sorted key order and support range queries and ORDER BY efficiently',
      'B+ Trees keep keys sorted for range queries.',
      ['B+ Trees preserve sorted key order', 'Supports range queries and ORDER BY'],
    );
    expect(strong.score).toBe(100);
    expect(strong.passed).toBe(true);
    expect(strong.recommendedRating).toBe(4);

    const weak = heuristicGrade(
      'Because databases like trees',
      'B+ Trees keep keys sorted for range queries.',
      ['B+ Trees preserve sorted key order', 'Supports range queries and ORDER BY'],
    );
    expect(weak.score).toBeLessThan(55);
    expect(weak.passed).toBe(false);
    expect(weak.recommendedRating).toBe(1);
  });
});
