import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Trash2 } from 'lucide-react';
import type { LessonListItem } from '../../shared/learn';
import { AskBox } from '../components/AskBox';
import { api } from '../lib/api';

const METHODS = [
  {
    to: '/app/explain?mode=explain',
    name: 'Explain it simply',
    by: 'Feynman technique',
    text: 'Teach a topic to a twelve-year-old. Where your sentence gets stuck is where you do not know it yet.',
  },
  {
    to: '/app/explain?mode=blurt',
    name: 'Empty your head',
    by: 'Blurting',
    text: 'Three minutes, a blank page and one topic. Then see exactly what you left out.',
  },
  {
    to: '/app/drill?mode=mix',
    name: 'Mix everything',
    by: 'Interleaving',
    text: 'Cards from all your topics, never two from the same one in a row. It feels harder and lasts longer.',
  },
  {
    to: '/app/learn/sample',
    name: 'Play a system',
    by: 'Learning by doing',
    text: 'Keep a news site alive for six events. No AI key needed, and a good way to see how games work here.',
  },
];

export function LearnPage() {
  const [params] = useSearchParams();
  const asked = params.get('q') ?? '';
  const [notDeleted, setNotDeleted] = useState(false);
  const [made, setMade] = useState<LessonListItem[] | null>(null);

  useEffect(() => {
    let gone = false;
    api
      .listLessons()
      .then((r) => !gone && setMade(r.lessons))
      .catch(() => !gone && setMade([]));
    return () => {
      gone = true;
    };
  }, []);

  return (
    <div className="learn">
      <h1>Learn it once. Keep it for years.</h1>
      <AskBox key={asked} initial={asked} noteId={params.get('note') ?? undefined} />

      <section aria-labelledby="methods-title">
        <h2 id="methods-title">Make it stay</h2>
        <ul className="methods">
          {METHODS.map((m) => (
            <li key={m.to}>
              <Link to={m.to}>
                <span className="methods-name">{m.name}</span>
                <span className="methods-by">{m.by}</span>
                <span className="methods-text">{m.text}</span>
              </Link>
            </li>
          ))}
        </ul>
      </section>

      {made && made.length > 0 && (
        <section aria-labelledby="made-title">
          <h2 id="made-title">Your lessons and games</h2>
          {notDeleted && (
            <p role="alert" className="mind-error">
              That was not deleted. Try again.
            </p>
          )}
          <ul className="made">
            {made.map((l) => (
              <li key={l.id}>
                <Link to={`/app/learn/${l.id}`}>
                  <span>{l.title}</span>
                  <span>
                    {l.kind === 'game' ? 'Game' : 'Lesson'},{' '}
                    {new Date(l.createdAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}
                  </span>
                </Link>
                <button
                  type="button"
                  aria-label={`Delete ${l.title}`}
                  onClick={() => {
                    void api
                      .deleteLesson(l.id)
                      .then(() => setMade((prev) => prev?.filter((x) => x.id !== l.id) ?? null))
                      .catch(() => setNotDeleted(true));
                  }}
                >
                  <Trash2 size={16} />
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
