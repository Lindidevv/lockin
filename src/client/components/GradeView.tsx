import type { RecallGrade } from '../lib/api';

/** What came back from an explanation: the score, what was left out, and one question to chew on. */
export function GradeView({ grade, before }: { grade: RecallGrade; before?: number | null }) {
  // A count of matching words is not a score.
  if (grade.unchecked) return <p role="status" className="ask-note">{grade.feedback}</p>;
  const change = before === null || before === undefined ? 0 : grade.score - before;
  return (
    <div className="grade" role="status">
      <p className="grade-score">
        {grade.score}
        <span>% of the idea came through</span>
      </p>
      {before !== null && before !== undefined && (
        <p className="grade-change">{change > 0 ? `Up ${change} from your first try.` : change < 0 ? `Your first try scored ${before}. Look at what dropped out.` : 'The same as your first try.'}</p>
      )}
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
      {grade.nextQuestion && (
        <>
          <h3>Answer this next</h3>
          <p className="grade-next">{grade.nextQuestion}</p>
        </>
      )}
    </div>
  );
}
