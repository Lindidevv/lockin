import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Trash2 } from 'lucide-react';
import type { LessonListItem } from '../../shared/learn';
import { AskBox } from '../components/AskBox';
import { api } from '../lib/api';

const METHODS = [
  {
    to: '/app/learn/sample-anatomy',
    name: 'Take it to pieces',
    by: 'Dual coding',
    text: 'Any topic drawn as small machines you can open, run, break and rebuild from memory. This example needs no AI.',
  },
  {
    to: '/app/explain?mode=explain',
    name: 'Explain it simply',
    by: 'Feynman technique',
    text: 'Teach a topic to a twelve-year-old, close the gaps it finds, then teach it again and beat your first try.',
  },
  {
    to: '/app/explain?mode=blurt',
    name: 'Empty your head',
    by: 'Blurting',
    text: 'Three minutes, a blank page and one topic. Answer what you left out, then empty your head again.',
  },
  {
    to: '/app/drill?mode=mix',
    name: 'Mix everything',
    by: 'Interleaving',
    text: 'Cards from all your topics with the topic hidden. First work out what kind of question it is, then answer it.',
  },
  {
    to: '/app/learn/sample',
    name: 'Play a system',
    by: 'Predict, watch, explain',
    text: 'Keep a news site alive for six events. Predict what each lever will do before it moves. No AI needed.',
  },
];

const KIND = { lesson: 'Lesson', game: 'Game', anatomy: 'Breakdown', path: 'Guided lesson' };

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
          <h2 id="made-title">What you have made</h2>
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
                    {KIND[l.kind] ?? 'Lesson'},{' '}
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
