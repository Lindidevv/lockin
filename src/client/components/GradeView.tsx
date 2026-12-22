import type { RecallGrade } from '../lib/api';

/** What came back from an explanation: the score, then only what was left out. */
export function GradeView({ grade }: { grade: RecallGrade }) {
  return (
    <div className="grade" role="status">
      <p className="grade-score">
        {grade.score}
        <span>% of the idea came through</span>
      </p>
      <p>{grade.feedback}</p>
      {grade.missedPoints.length > 0 && (
        <>
          <h3>You left out</h3>
          <ul>
            {grade.missedPoints.map((m) => (
              <li key={m}>{m}</li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
