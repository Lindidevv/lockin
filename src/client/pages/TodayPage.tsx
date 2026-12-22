import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import type { TodayItem } from '../../shared/today';
import { LateChecks } from '../components/LateChecks';
import { RecallSession, type SessionResult } from '../components/RecallSession';
import { api } from '../lib/api';
import { prepare, prepareToday } from '../lib/prepare';
import { plain, whenNext } from '../lib/plain';

/** Today's revision: about eight questions on what is closest to being forgotten. */
export function TodayPage() {
  const [params] = useSearchParams();
  const more = params.get('more');
  const [items, setItems] = useState<TodayItem[] | null>(null);
  const [better, setBetter] = useState<TodayItem[]>([]);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [results, setResults] = useState<SessionResult[] | null>(null);

  useEffect(() => {
    let gone = false;
    setItems(null);
    setBetter([]);
    setResults(null);
    setFailed(false);
    api
      .todayItems(Boolean(more))
      .then((r) => !gone && setItems(r.items))
      .catch(() => !gone && setFailed(true));
    // Somebody who starts at once still gets the mixed questions, as soon as they are written.
    void (more ? prepare(true) : prepareToday())
      .then(async (written) => {
        if (written === 0 || gone) return;
        const { items: mixed } = await api.todayItems(Boolean(more));
        if (!gone) setBetter(mixed);
      })
      .catch(() => {});
    return () => {
      gone = true;
    };
  }, [more, attempt]);

  const again = `/app/today?more=${Number(more ?? 0) + 1}`;
  return (
    <div className="lesson today-page">
      <Link to="/app" className="know-back">
        <ArrowLeft size={16} /> Back to the cortex
      </Link>
      {failed ? (
        <>
          <h1>Today's questions could not be loaded.</h1>
          <button type="button" className="btn-lime" onClick={() => setAttempt((n) => n + 1)}>
            Try again
          </button>
        </>
      ) : !items ? (
        <p role="status" className="mind-empty">
          Finding what is slipping…
        </p>
      ) : results ? (
        <Finished results={results} again={again} />
      ) : items.length === 0 ? (
        <>
          <h1>{more ? 'Nothing else is slipping.' : 'Done for today.'}</h1>
          <p className="mind-empty">
            {more ? 'Everything you know is holding. Learn something new, or come back tomorrow.' : 'Keep going if you have time, learn something new, or come back tomorrow.'}
          </p>
          <div className="ask-actions">
            <Link to="/app/learn" className="btn-lime">
              Learn something new
            </Link>
            {!more && (
              <Link to={again} className="btn-ghost">
                Keep going
              </Link>
            )}
          </div>
        </>
      ) : (
        <>
          <h1 className="sr-only">Today's revision</h1>
          <RecallSession key={more ?? 'today'} items={items} better={better} onDone={setResults} />
        </>
      )}
    </div>
  );
}

export function Finished({ results, again }: { results: SessionResult[]; again?: string }) {
  const right = results.filter((r) => r.right).length;
  return (
    <>
      <h1>
        {right} of {results.length} came back.
      </h1>
      <p className="mind-empty">{right === results.length ? 'Each one now waits longer before it returns.' : 'The ones you missed return soonest. The rest wait longer.'}</p>
      <ul className="today-results">
        {results.map((r) => (
          <li key={r.item.id}>
            <span>{plain(r.item.front)}</span>
            <span data-right={r.right}>
              {r.right ? 'Held' : 'Slipped'}, back {whenNext(r.nextDueAt)}
            </span>
          </li>
        ))}
      </ul>
      <LateChecks checks={results.map((r) => ({ id: r.item.id, front: r.item.front, grade: r.late }))} />
      <div className="ask-actions">
        <Link to="/app" className="btn-lime">
          Back to the cortex
        </Link>
        {again && (
          <Link to={again} className="btn-ghost">
            Keep going
          </Link>
        )}
      </div>
    </>
  );
}
