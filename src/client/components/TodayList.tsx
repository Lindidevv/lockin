import { Link } from 'react-router-dom';
import type { TodayPlan } from '../../shared/today';
import { plain } from '../lib/plain';

/** What to revise today and why, before anything has been pressed. */
export function TodayList({ plan }: { plan: TodayPlan }) {
  if (plan.items.length === 0 && !plan.done) return null;
  return (
    <section className="today" aria-labelledby="today-title">
      <h2 id="today-title">{plan.done ? 'Revised for today' : 'Revise today'}</h2>
      {plan.done ? (
        <>
          <p>
            {plan.answered} brought back. {plan.more ? 'More is slipping, if you have time.' : 'Nothing else is slipping right now.'}
          </p>
          {plan.more && (
            <Link to="/app/today?more=1" className="btn-ghost">
              Keep going
            </Link>
          )}
        </>
      ) : (
        <>
          <p>{plan.answered > 0 ? `${plan.answered} done, ${plan.items.length} to go.` : 'About ten minutes, the most forgotten first.'}</p>
          <ol>
            {plan.items.map((i) => (
              <li key={i.id}>
                <b>{plain(i.title)}</b>
                <span>
                  {i.folderName}. {i.reason}
                </span>
              </li>
            ))}
          </ol>
          <Link to="/app/today" className="btn-lime">
            {plan.answered > 0 ? 'Carry on' : 'Start'}
          </Link>
        </>
      )}
      <Link to="/app/weak" className="text-link">
        See your weak spots
      </Link>
    </section>
  );
}
