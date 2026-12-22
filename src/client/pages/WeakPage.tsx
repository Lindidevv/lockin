import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import type { TodayItem } from '../../shared/today';
import type { WeakCard } from '../../shared/weak';
import { RecallSession, type SessionResult } from '../components/RecallSession';
import { api } from '../lib/api';
import { plain } from '../lib/plain';
import { Finished } from './TodayPage';

/** What keeps going wrong, what the answers leave out, and a short session on only that. */
export function WeakPage() {
  const [data, setData] = useState<{ spots: WeakCard[]; items: TodayItem[] } | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [started, setStarted] = useState(false);
  const [results, setResults] = useState<SessionResult[] | null>(null);

  useEffect(() => {
    let gone = false;
    setFailed(false);
    api
      .weak()
      .then((r) => !gone && setData(r))
      .catch(() => !gone && setFailed(true));
    return () => {
      gone = true;
    };
  }, [attempt]);

  return (
    <div className="lesson today-page">
      <Link to="/app" className="know-back">
        <ArrowLeft size={16} /> Back to the cortex
      </Link>
      {failed ? (
        <>
          <h1>Your weak spots could not be loaded.</h1>
          <button type="button" className="btn-lime" onClick={() => setAttempt((n) => n + 1)}>
            Try again
          </button>
        </>
      ) : !data ? (
        <p role="status" className="mind-empty">
          Looking through your answers…
        </p>
      ) : results ? (
        <Finished results={results} />
      ) : started ? (
        <>
          <h1 className="sr-only">Your weak spots</h1>
          <RecallSession items={data.items} better={[]} onDone={setResults} />
        </>
      ) : data.spots.length === 0 ? (
        <>
          <h1>No weak spots right now.</h1>
          <p className="mind-empty">A question lands here when you miss it more than once, and leaves after two good answers in a row.</p>
          <div className="ask-actions">
            <Link to="/app/today" className="btn-lime">
              Revise today
            </Link>
          </div>
        </>
      ) : (
        <>
          <h1>
            {data.spots.length} {data.spots.length === 1 ? 'thing keeps' : 'things keep'} slipping.
          </h1>
          <div className="ask-actions">
            {data.items.length > 0 ? (
              <button type="button" className="btn-lime" onClick={() => setStarted(true)}>
                Work on {data.items.length === 1 ? 'it' : `these ${data.items.length}`}
              </button>
            ) : (
              <p className="mind-empty">You have just been through these. Give them a few hours, so that remembering takes some effort.</p>
            )}
          </div>
          <ul className="weak">
            {data.spots.map((s) => (
              <li key={s.cardId}>
                <b>{plain(s.title)}</b>
                <span>
                  {s.folderName && `${s.folderName}. `}Missed {s.misses} of the last {s.of} times.
                </span>
                {s.missed.length > 0 && (
                  <>
                    <p>What your answers leave out</p>
                    <ul>
                      {s.missed.map((m) => (
                        <li key={m}>{m}</li>
                      ))}
                    </ul>
                  </>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
