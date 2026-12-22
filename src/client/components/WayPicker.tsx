import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { inOrder, METHOD_INFO, type Advice, type Method } from '../../shared/path';
import { api, ApiError } from '../lib/api';
import { Making } from './Making';

/** Every way to learn one thing, best first. The student has the last word. */
export function WayPicker({ advice, question, noteId, onBack, onAgain, asking, error: unread }: { advice: Advice; question: string; noteId?: string; onBack: () => void; onAgain: () => void; asking: boolean; error: string | null }) {
  const navigate = useNavigate();
  const [chosen, setChosen] = useState<Method[]>(advice.best);
  const [building, setBuilding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const heading = useRef<HTMLHeadingElement | null>(null);
  useEffect(() => heading.current?.focus(), []);
  const plan = inOrder(chosen, advice.order, Boolean(advice.videoId));
  const top = advice.methods[0];

  async function build() {
    if (building || plan.length === 0) return;
    setBuilding(true);
    setError(null);
    try {
      const { path } = await api.createPath({ question, noteId, methods: plan, advice });
      navigate(`/app/learn/${path.id}`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'The lesson was not started. Try again.');
      setBuilding(false);
    }
  }

  return (
    <section className="ways" aria-labelledby="ways-title">
      <h2 id="ways-title" tabIndex={-1} ref={heading}>
        {advice.title}
      </h2>
      <p className="ways-top">
        Best way in: <b>{METHOD_INFO[top.method].label.toLowerCase()}</b>. {top.why}
      </p>
      {advice.by === 'rules' &&
        (asking ? (
          <Making work="advise" label="Asking the AI again." />
        ) : (
          <div className="ask-actions">
            <p className="ask-note">The AI could not be asked just now, so this is ranked from your wording.</p>
            <button type="button" className="btn-ghost" onClick={onAgain}>
              Ask the AI again
            </button>
          </div>
        ))}
      <fieldset>
        <legend>Pick one, or combine several</legend>
        {advice.methods.map((m) => (
          <label key={m.method} className="way">
            <input
              type="checkbox"
              checked={chosen.includes(m.method)}
              onChange={() => setChosen((prev) => (prev.includes(m.method) ? prev.filter((x) => x !== m.method) : [...prev, m.method]))}
            />
            <span>
              <b>{METHOD_INFO[m.method].label}</b>
              {advice.best.includes(m.method) && <i>Recommended</i>}
              <small>{METHOD_INFO[m.method].technique}</small>
              <span>{m.why}</span>
            </span>
          </label>
        ))}
      </fieldset>
      {plan.length > 1 && <p className="ways-plan">Your lesson: {plan.map((m) => METHOD_INFO[m].label.toLowerCase()).join(', then ')}.</p>}
      <div className="ask-actions">
        <button type="button" className="btn-lime" disabled={building || asking || plan.length === 0} onClick={() => void build()}>
          {building ? 'Starting…' : 'Build my lesson'}
        </button>
        <button type="button" className="btn-ghost" onClick={onBack}>
          Change the question
        </button>
      </div>
      {(error ?? unread) && (
        <p role="alert" className="mind-error">
          {error ?? unread}
        </p>
      )}
    </section>
  );
}
