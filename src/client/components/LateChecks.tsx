import type { RecallGrade } from '../lib/api';
import { plain } from '../lib/plain';

/** What the AI said about answers after the student had gone on to the next question. */
export function LateChecks({ checks }: { checks: { id: string; front: string; grade?: RecallGrade }[] }) {
  const late = checks.filter((c) => c.grade);
  if (late.length === 0) return null;
  return (
    <section className="late-checks">
      <h2>What the AI said while you went on</h2>
      <ul>
        {late.map(({ id, front, grade }) => (
          <li key={id}>
            <b>{plain(front)}</b>
            <p>{grade?.feedback}</p>
            {(grade?.missedPoints?.length ?? 0) > 0 && <p>Still missing: {grade?.missedPoints.join('; ')}</p>}
          </li>
        ))}
      </ul>
    </section>
  );
}
