import { describe, expect, it } from 'vitest';
import {
  extractYouTubeVideoId,
  heuristicGrade,
  sanitizeMarkdown,
  VideoAnalysisSchema,
  extractJsonText,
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

  it('reads video times written like a clock, so 1:24 is never taken for 124 seconds', () => {
    const { keyMoments, suggestedCards } = VideoAnalysisSchema.parse({
      title: 'Engines',
      summaryMd: 'Four strokes',
      aiReferenceMd: 'Four strokes',
      keyMoments: [
        { timestamp: '1:24', label: 'Intake', concept: 'Air goes in' },
        { timestamp: '01:02:03', label: 'Exhaust', concept: 'Gas goes out' },
        { timestamp: 'near the end', label: 'Recap', concept: 'All four' },
      ],
      suggestedCards: [{ frontMd: 'First stroke?', backMd: 'Intake', timestamp: '0:45' }],
    });
    expect(keyMoments.map((m) => m.timestampSec)).toEqual([84, 3723]);
    expect(suggestedCards[0].sourceTimestampSec).toBe(45);
  });

  it('keeps a whole video when one label runs long or one kind is new', () => {
    const out = VideoAnalysisSchema.parse({
      title: 'T'.repeat(300),
      summaryMd: 's',
      aiReferenceMd: 'r',
      keyMoments: [{ timestamp: '0:10', label: 'L'.repeat(200), concept: 'C'.repeat(900), visualDetail: 'V'.repeat(900) }],
      formulasOrCode: [{ title: 'Order', kind: 'table', content: '1-3-4-2' }],
    });
    expect(out.keyMoments[0].label).toHaveLength(120);
    expect(out.formulasOrCode[0].kind).toBe('diagram');
  });

  it('reads JSON whose text contains a code block', () => {
    const answer = { summaryMd: 'Run this:\n```json\n{"a":1}\n```\nDone' };
    expect(JSON.parse(extractJsonText(JSON.stringify(answer)))).toEqual(answer);
    expect(JSON.parse(extractJsonText('```json\n{"a":1}\n```'))).toEqual({ a: 1 });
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
