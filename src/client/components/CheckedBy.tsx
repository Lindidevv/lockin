import type { Checked } from '../../shared/second-look';

/** Shown once Claude, on the student's PC, has read this. What it corrected can be opened. */
export function CheckedBy({ checked }: { checked?: Checked }) {
  if (!checked) return null;
  const { changes, doubts } = checked;
  if (changes.length === 0 && doubts.length === 0) return <p className="checked">Checked by Claude. Nothing to correct.</p>;
  return (
    <details className="checked">
      <summary>
        Checked by Claude.{changes.length > 0 && ` ${changes.length} ${changes.length === 1 ? 'correction' : 'corrections'}.`}
        {doubts.length > 0 && ` ${doubts.length} ${doubts.length === 1 ? 'thing' : 'things'} to be careful with.`}
      </summary>
      {changes.length > 0 && (
        <ul>
          {changes.map((c, i) => (
            <li key={i}>{c}</li>
          ))}
        </ul>
      )}
      {doubts.length > 0 && (
        <>
          <p>Claude also doubted this, but could not correct it here:</p>
          <ul>
            {doubts.map((c, i) => (
              <li key={i}>{c}</li>
            ))}
          </ul>
        </>
      )}
    </details>
  );
}
