import { BookOpen, Boxes, Gamepad2 } from 'lucide-react';
import type { PieceKind } from '../../shared/learn';
import { useMake } from '../lib/use-make';

const WAYS = [
  { kind: 'anatomy', icon: Boxes, label: 'Take it to pieces', busy: 'Taking it apart…' },
  { kind: 'game', icon: Gamepad2, label: 'Play it as a system', busy: 'Building the game…' },
  { kind: 'lesson', icon: BookOpen, label: 'Get the full lesson', busy: 'Writing the lesson…' },
] as const;

/** The same subject from another side. What is made next stays joined to where it came from. */
export function MoreWays({ kind, question, fromId }: { kind: PieceKind; question: string; fromId: string }) {
  const { make, making, error } = useMake();
  return (
    <section className="more-ways" aria-labelledby="more-ways-title">
      <h2 id="more-ways-title">See it from another side</h2>
      <p>Meeting the same idea twice in two shapes makes it far easier to find again.</p>
      <div className="ask-actions">
        {WAYS.filter((w) => w.kind !== kind).map((w) => (
          <button key={w.kind} type="button" className="btn-ghost" disabled={making !== null} onClick={() => void make(w.kind, { question, fromId })}>
            <w.icon size={16} /> {making === w.kind ? w.busy : w.label}
          </button>
        ))}
      </div>
      {error && (
        <p role="alert" className="mind-error">
          {error}
        </p>
      )}
    </section>
  );
}
