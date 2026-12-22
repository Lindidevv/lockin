import { useEffect, useState } from 'react';
import { leftWords, percentAt, together, type Part, type Work } from '../../shared/progress';
import { expected, startedAt } from '../lib/timed';

function useNow() {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(t);
  }, []);
  return now;
}

function Bar({ label, percent, left }: { label: string; percent: number; left: number }) {
  return (
    <div className="making">
      <p>
        {/* Only the words are announced. A number that changes twice a second would never stop talking. */}
        <span role="status">{label}</span>
        <span aria-hidden="true">
          {percent}%, {leftWords(left)}
        </span>
      </p>
      <progress value={percent} max={100} aria-label={`${label} Estimated progress`} />
    </div>
  );
}

/** Something the AI is making, with an estimate of how far it is from how long the last ones took. */
export function Making({ work, label }: { work: Work; label: string }) {
  const now = useNow();
  const [opened] = useState(Date.now);
  const [usual] = useState(() => expected(work));
  const spent = now - (startedAt(work) ?? opened);
  return <Bar label={label} percent={percentAt(spent, usual)} left={usual - spent} />;
}

/** Several things being made, as one number. */
export function MakingAll({ label, parts }: { label: string; parts: (Omit<Part, 'expected' | 'startedAt'> & { work: Work })[] }) {
  const now = useNow();
  const { percent, left } = together(
    parts.map((p) => ({ state: p.state, expected: expected(p.work), startedAt: startedAt(p.work) })),
    now,
  );
  return <Bar label={label} percent={percent} left={left} />;
}
