import type { Checked, Proofed } from '../../shared/second-look';

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const List = ({ of }: { of: string[] }) => (
  <ul>
    {of.map((c, i) => (
      <li key={i}>{c}</li>
    ))}
  </ul>
);

/** Who checked the facts, and what was corrected: Gemini before the student saw it, and Claude on their PC afterwards. */
export function CheckedBy({ checked, proofed }: { checked?: Checked; proofed?: Proofed }) {
  return (
    <>
      {proofed &&
        (!proofed.ran ? (
          <p className="checked">The facts could not be checked this time. Look up anything that matters.</p>
        ) : proofed.changes.length === 0 ? (
          <p className="checked">The facts were checked a second time before you saw this. Nothing needed correcting.</p>
        ) : (
          <details className="checked">
            <summary>The facts were checked a second time before you saw this. {count(proofed.changes.length, 'correction', 'corrections')}.</summary>
            <List of={proofed.changes} />
          </details>
        ))}
      {checked &&
        (checked.changes.length === 0 && checked.doubts.length === 0 ? (
          <p className="checked">Checked by Claude. Nothing to correct.</p>
        ) : (
          <details className="checked">
            <summary>
              Checked by Claude.{checked.changes.length > 0 && ` ${count(checked.changes.length, 'correction', 'corrections')}.`}
              {checked.doubts.length > 0 && ` ${count(checked.doubts.length, 'thing', 'things')} to be careful with.`}
            </summary>
            {checked.changes.length > 0 && <List of={checked.changes} />}
            {checked.doubts.length > 0 && (
              <>
                <p>Claude also doubted this, but could not correct it here:</p>
                <List of={checked.doubts} />
              </>
            )}
          </details>
        ))}
    </>
  );
}
