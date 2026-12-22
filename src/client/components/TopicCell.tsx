import type { FolderWithHealth } from '../../shared/types';
import { glowOf, memoryState, regionOf } from '../cortex/model';
import { REGION_COLOR } from '../cortex/palette';

const ARMS = [
  'M12 12 C10 8 11 5 8 2',
  'M12 12 C15 9 17 7 21 5',
  'M12 12 C16 13 19 12 22 15',
  'M12 12 C13 16 16 18 15 22',
  'M12 12 C9 15 8 18 5 21',
  'M12 12 C8 12 5 10 2 11',
];

/** The topic's neuron, small. Same colour and brightness as its cell on the cortex. */
export function TopicCell({ topic, size = 26 }: { topic: FolderWithHealth; size?: number }) {
  const color = REGION_COLOR[regionOf(topic.domain)];
  const fresh = memoryState(topic) === 'new';
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true" className="shrink-0">
      <g style={{ opacity: glowOf(topic) }} stroke={color} fill="none" strokeWidth="1.5" strokeLinecap="round">
        {ARMS.map((d) => (
          <path key={d} d={d} strokeDasharray={fresh ? '2 2.6' : undefined} />
        ))}
      </g>
      <circle cx="12" cy="12" r="4" fill={fresh ? 'var(--paper)' : color} stroke={color} strokeWidth="1.5" />
    </svg>
  );
}
