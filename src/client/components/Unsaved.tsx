/** Answers are saved while the next question is on screen. If some were not, this says so before anything else. */
export function Unsaved({ count, onRetry, onSkip }: { count: number; onRetry: () => void; onSkip?: () => void }) {
  return (
    <div role="alert" className="mind-error">
      <p>
        {count} {count === 1 ? 'answer was' : 'answers were'} not saved. Check your connection.
      </p>
      <div className="ask-actions">
        <button type="button" className="btn-lime" onClick={onRetry}>
          Save again
        </button>
        {onSkip && (
          <button type="button" className="btn-ghost" onClick={onSkip}>
            Go on without
          </button>
        )}
      </div>
    </div>
  );
}
