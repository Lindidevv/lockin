import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { reasons, type GameState } from '../../shared/game';
import type { GameDTO, LessonDTO } from '../../shared/learn';
import { SAMPLE_GAME } from '../../shared/sample-game';
import { GameBoard } from '../components/GameBoard';
import { GradeView } from '../components/GradeView';
import { KeepBox } from '../components/KeepBox';
import { MarkdownView } from '../components/MarkdownView';
import { Reveal } from '../components/Reveal';
import { useCortex } from '../cortex/stage';
import { api, ApiError, type RecallGrade } from '../lib/api';

export function LessonPage() {
  const { id = '' } = useParams();
  const sample = id === 'sample';
  const [found, setFound] = useState<{ lesson?: LessonDTO; game?: GameDTO } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setFound(sample ? { game: { id, question: '', createdAt: 0, spec: SAMPLE_GAME, sources: [] } } : null);
    setError(null);
    if (sample) return;
    let gone = false;
    api
      .getLesson(id)
      .then((r) => !gone && setFound(r))
      .catch((err) => !gone && setError(err instanceof ApiError && err.status === 410 ? err.message : err instanceof ApiError && err.status === 404 ? 'This lesson does not exist any more.' : 'The lesson could not be loaded.'));
    return () => {
      gone = true;
    };
  }, [id, sample]);

  return (
    <div className="lesson">
      <Link to="/app/learn" className="know-back">
        <ArrowLeft size={16} /> Learn
      </Link>
      {error ? (
        <h1>{error}</h1>
      ) : !found ? (
        <p role="status" className="mind-empty">
          Opening…
        </p>
      ) : found.lesson ? (
        <Lesson key={id} lesson={found.lesson} />
      ) : found.game ? (
        <Game key={id} game={found.game} sample={sample} />
      ) : null}
    </div>
  );
}

function Sources({ sources, missing }: { sources: LessonDTO['sources']; missing?: string }) {
  if (sources.length === 0) {
    return <p className="lesson-from">None of your notes matched, so this comes from general knowledge. Check anything that matters.</p>;
  }
  return (
    <div className="lesson-from">
      <p>Built from {sources.length === 1 ? 'this note' : `these ${sources.length} notes`} of yours:</p>
      <ol>
        {sources.map((s, i) => (
          <li key={s.id} id={`source-${i + 1}`}>
            <Link to={`/app/knowledge?note=${encodeURIComponent(s.id)}`} className="text-link">
              {s.title}
            </Link>
          </li>
        ))}
      </ol>
      {missing && <p>Your notes do not cover: {missing}</p>}
    </div>
  );
}

function Lesson({ lesson }: { lesson: LessonDTO }) {
  const cortex = useCortex();
  const [guess, setGuess] = useState('');
  const [opened, setOpened] = useState(false);
  const [answer, setAnswer] = useState('');
  const [grading, setGrading] = useState(false);
  const [grade, setGrade] = useState<RecallGrade | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function check() {
    if (!answer.trim() || grading) return;
    setGrading(true);
    setError(null);
    try {
      const r = await api.explainLesson(lesson.id, answer.trim());
      setGrade(r.grade);
      cortex.fire(r.grade.score / 100);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Your explanation could not be checked. Try again.');
    } finally {
      setGrading(false);
    }
  }

  return (
    <>
      <h1>{lesson.title}</h1>
      <section className="lesson-guess" aria-labelledby="guess-title">
        <h2 id="guess-title">Guess first</h2>
        <p className="lesson-q">{lesson.guess.question}</p>
        {!opened ? (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              setOpened(true);
            }}
          >
            <label className="sr-only" htmlFor="guess">
              Your guess
            </label>
            <textarea id="guess" rows={3} value={guess} onChange={(e) => setGuess(e.target.value)} placeholder="A wrong guess still helps the right answer stick." />
            <button type="submit" className="btn-lime">
              {guess.trim() ? 'Open the lesson' : 'No idea, show me'}
            </button>
          </form>
        ) : (
          <dl>
            {guess.trim() && (
              <div>
                <dt>You said</dt>
                <dd>{guess}</dd>
              </div>
            )}
            <div>
              <dt>In short</dt>
              <dd>{lesson.guess.answer}</dd>
            </div>
          </dl>
        )}
      </section>

      {opened && (
        <>
          {lesson.parts.map((p, i) => (
            <Reveal key={i} className="lesson-part">
              <h2>{p.heading}</h2>
              <MarkdownView content={p.body} />
              {p.cites.length > 0 && (
                <p className="lesson-cites">
                  From{' '}
                  {p.cites.map((c, k) => {
                    const s = lesson.sources[c - 1];
                    return s ? (
                      <span key={c}>
                        {k > 0 && ', '}
                        <Link to={`/app/knowledge?note=${encodeURIComponent(s.id)}`} className="text-link">
                          {s.title}
                        </Link>
                      </span>
                    ) : null;
                  })}
                </p>
              )}
              {p.why && <p className="lesson-why">{p.why}</p>}
            </Reveal>
          ))}
          {lesson.analogy && (
            <Reveal className="lesson-part">
              <h2>Think of it as</h2>
              <MarkdownView content={lesson.analogy} />
            </Reveal>
          )}
          <Reveal className="lesson-back">
            <h2>Now say it back</h2>
            <p>{lesson.explainPrompt} Do it without scrolling up.</p>
            <label className="sr-only" htmlFor="explain">
              Your explanation
            </label>
            <textarea id="explain" rows={6} maxLength={8000} value={answer} onChange={(e) => setAnswer(e.target.value)} placeholder="In your own words…" />
            <button type="button" className="btn-lime" disabled={!answer.trim() || grading} onClick={() => void check()}>
              {grading ? 'Checking…' : grade ? 'Check again' : 'Check my explanation'}
            </button>
            {error && (
              <p role="alert" className="mind-error">
                {error}
              </p>
            )}
            {grade && <GradeView grade={grade} />}
          </Reveal>
          <Reveal>
            <KeepBox lessonId={lesson.id} cards={lesson.cards} suggested={lesson.sources[0]?.folderId} />
          </Reveal>
          <Sources sources={lesson.sources} missing={lesson.missing} />
        </>
      )}
    </>
  );
}

function Game({ game, sample }: { game: GameDTO; sample: boolean }) {
  const { spec } = game;
  const [end, setEnd] = useState<GameState | null>(null);
  const label = (nodeId: string) => spec.nodes.find((n) => n.id === nodeId)?.label ?? nodeId;

  // Mistakes make the best cards. Without any, the levers themselves are worth keeping.
  const cards = useMemo(() => {
    if (!end) return [];
    const wrong = end.mistakes.map((m) => ({
      frontMd: `${spec.title}: why does moving ${label(m.lever)} ${m.dir > 0 ? 'up' : 'down'} hurt ${label(m.vital)}?`,
      backMd: m.chain.join(' '),
    }));
    const links = spec.nodes
      .filter((n) => n.role === 'lever')
      .flatMap((n) =>
        spec.nodes
          .filter((v) => v.role === 'vital')
          .map((v) => ({ frontMd: `${spec.title}: how does ${n.label} affect ${v.label}?`, backMd: reasons(spec, n.id, v.id).join(' ') })),
      )
      .filter((c) => c.backMd);
    return [...wrong, ...links].filter((c, i, all) => all.findIndex((x) => x.backMd === c.backMd) === i).slice(0, 5);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [end, spec]);

  return (
    <>
      <h1>{spec.title}</h1>
      <GameBoard spec={spec} onEnd={setEnd} />
      {end && end.mistakes.length > 0 && (
        <section className="lesson-part">
          <h2>What your choices cost</h2>
          <ul className="game-costs">
            {end.mistakes.map((m, i) => (
              <li key={i}>
                <b>
                  {m.shock}: {label(m.lever)} {m.dir > 0 ? 'up' : 'down'} lowered {label(m.vital)}.
                </b>{' '}
                {m.chain.join(' ')}
              </li>
            ))}
          </ul>
        </section>
      )}
      {end && !sample && <KeepBox lessonId={game.id} cards={cards} suggested={game.sources[0]?.folderId} />}
      {!sample && <Sources sources={game.sources} />}
    </>
  );
}
