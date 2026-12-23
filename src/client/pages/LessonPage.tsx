import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { cardsFor } from '../../shared/anatomy';
import { push, reasons, type Direction, type GameSpec, type GameState } from '../../shared/game';
import type { AnatomyDTO, GameDTO, LessonDTO, PathDTO } from '../../shared/learn';
import { SAMPLE_ANATOMY } from '../../shared/sample-anatomy';
import { SAMPLE_GAME } from '../../shared/sample-game';
import { AskAbout } from '../components/AskAbout';
import { AnatomyBoard } from '../components/AnatomyBoard';
import { GameBoard, type Prediction } from '../components/GameBoard';
import { GradeView } from '../components/GradeView';
import { KeepBox } from '../components/KeepBox';
import { MarkdownView } from '../components/MarkdownView';
import { PathLesson, type Piece } from '../components/PathLesson';
import { MoreWays } from '../components/MoreWays';
import { Reveal } from '../components/Reveal';
import { useCortex } from '../cortex/stage';
import { CheckedBy } from '../components/CheckedBy';
import { Making } from '../components/Making';
import { SpeakButton } from '../components/SpeakButton';
import { api, ApiError, type RecallGrade } from '../lib/api';
import { onDay } from '../lib/plain';
import { useMake } from '../lib/use-make';

type Found = Piece & { path?: PathDTO };
/** Set when a piece is one step of a guided lesson, which has its own title and its own questions. */
interface Step {
  keep: boolean;
}
const about = { question: '', createdAt: 0, sources: [] };
/** These two open without an account's data or an AI key. */
const SAMPLES: Record<string, Found | undefined> = {
  sample: { game: { id: 'sample', ...about, spec: SAMPLE_GAME } },
  'sample-anatomy': { anatomy: { id: 'sample-anatomy', ...about, spec: SAMPLE_ANATOMY } },
};

export function LessonPage() {
  const { id = '' } = useParams();
  const sample = SAMPLES[id];
  const [found, setFound] = useState<Found | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setFound(sample ?? null);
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
      ) : found.path ? (
        <PathLesson key={id} start={found.path} piece={(piece, keep) => <OnePiece found={piece} step={{ keep }} />} />
      ) : (
        <OnePiece key={id} found={found} sample={Boolean(sample)} />
      )}
    </div>
  );
}

function OnePiece({ found, sample = false, step }: { found: Piece; sample?: boolean; step?: Step }) {
  const made = found.lesson ?? found.game ?? found.anatomy;
  return (
    <>
      {found.lesson ? <Lesson lesson={found.lesson} step={step} /> : found.game ? <Game game={found.game} sample={sample} step={step} /> : found.anatomy && <Anatomy anatomy={found.anatomy} sample={sample} step={step} />}
      <CheckedBy checked={made?.checked} proofed={made?.proofed} />
      {made && !sample && <AskAbout lessonId={made.id} />}
      {made && !sample && !step && made.createdAt > 0 && <p className="lesson-from">Learned {onDay(made.createdAt)}.</p>}
    </>
  );
}

function Title({ children, step }: { children: string; step?: Step }) {
  return step ? <h2>{children}</h2> : <h1>{children}</h1>;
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

function Lesson({ lesson, step }: { lesson: LessonDTO; step?: Step }) {
  const cortex = useCortex();
  const [guess, setGuess] = useState('');
  const [opened, setOpened] = useState(false);
  const [answer, setAnswer] = useState('');
  const [speaking, setSpeaking] = useState(false);
  const [grading, setGrading] = useState(false);
  const [grade, setGrade] = useState<RecallGrade | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [first, setFirst] = useState<number | null>(null);
  // Parts open one at a time, so each has to be thought about before the next one arrives.
  const [part, setPart] = useState(0);
  const finished = opened && part >= lesson.parts.length;

  async function check() {
    if (!answer.trim() || grading) return;
    setGrading(true);
    setError(null);
    try {
      const r = await api.explainLesson(lesson.id, answer.trim());
      setFirst((f) => (grade && !grade.unchecked && f === null ? grade.score : f));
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
      <Title step={step}>{lesson.title}</Title>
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
          {lesson.parts.slice(0, part + 1).map((p, i) => (
            <Part key={i} part={p} sources={lesson.sources} last={i === lesson.parts.length - 1} done={i < part} onNext={() => setPart(i + 1)} />
          ))}
        </>
      )}
      {finished && (
        <>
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
            <SpeakButton onText={setAnswer} onBusy={setSpeaking} max={8000} disabled={grading} />
            <button type="button" className="btn-lime" disabled={!answer.trim() || grading || speaking} onClick={() => void check()}>
              {speaking ? 'Finish speaking first' : grading ? 'Checking…' : grade ? 'Check again' : 'Check my explanation'}
            </button>
            {grading && <Making work="grade" label="Reading your explanation." />}
            {error && (
              <p role="alert" className="mind-error">
                {error}
              </p>
            )}
            {grade && <GradeView grade={grade} before={first} />}
            {grade && grade.missedPoints.length > 0 && <p>Read those parts once more, then write it again from memory. The second try is the one that sticks.</p>}
          </Reveal>
          {(!step || step.keep) && (
            <Reveal>
              <KeepBox lessonId={lesson.id} cards={lesson.cards} saved={lesson.saved} suggested={lesson.sources[0]?.folderId} />
            </Reveal>
          )}
          {!step && <MoreWays kind="lesson" question={lesson.question || lesson.title} fromId={lesson.id} />}
          <Sources sources={lesson.sources} missing={lesson.missing} />
        </>
      )}
    </>
  );
}

function Part({ part, sources, last, done, onNext }: { part: LessonDTO['parts'][number]; sources: LessonDTO['sources']; last: boolean; done: boolean; onNext: () => void }) {
  const [thought, setThought] = useState('');
  const [shown, setShown] = useState(false);
  const ask = part.why && part.whyAnswer;
  return (
    <Reveal className="lesson-part">
      <h2>{part.heading}</h2>
      <MarkdownView content={part.body} />
      {part.cites.length > 0 && (
        <p className="lesson-cites">
          From{' '}
          {part.cites.map((c, k) => {
            const s = sources[c - 1];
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
      {part.why && <p className="lesson-why">{part.why}</p>}
      {ask && !shown && !done && (
        <div className="lesson-try">
          <textarea aria-label={part.why} rows={2} maxLength={1000} value={thought} onChange={(e) => setThought(e.target.value)} placeholder="One sentence is enough." />
          <button type="button" className="btn-lime" onClick={() => setShown(true)}>
            {thought.trim() ? 'Compare my answer' : 'I am not sure, show me'}
          </button>
        </div>
      )}
      {ask && (shown || done) && (
        <dl className="lesson-answer">
          {thought.trim() && (
            <div>
              <dt>You said</dt>
              <dd>{thought}</dd>
            </div>
          )}
          <div>
            <dt>Because</dt>
            <dd>{part.whyAnswer}</dd>
          </div>
        </dl>
      )}
      {!done && (!ask || shown) && (
        <button type="button" className="btn-lime lesson-next" onClick={onNext}>
          {last ? 'Say it back' : 'Next part'}
        </button>
      )}
    </Reveal>
  );
}

/** Cards built from what was missed. Once kept, they stop changing, so playing again cannot offer them twice. */
function useCards<T>(cards: T[]) {
  const frozen = useRef<T[] | null>(null);
  return {
    cards: frozen.current ?? cards,
    freeze: () => {
      frozen.current = cards;
    },
  };
}

function Anatomy({ anatomy, sample, step }: { anatomy: AnatomyDTO; sample: boolean; step?: Step }) {
  const { spec } = anatomy;
  const [missed, setMissed] = useState<string[] | null>(null);
  const [early, setEarly] = useState(false);
  const { make, making, error } = useMake();
  const { cards, freeze } = useCards(useMemo(() => cardsFor(spec, missed ?? []), [spec, missed]));

  return (
    <>
      <Title step={step}>{spec.title}</Title>
      <AnatomyBoard
        spec={spec}
        busy={making !== null}
        onInside={sample || step ? undefined : (name) => void make('anatomy', { question: `${name} in ${spec.title}`.slice(0, 500), fromId: anatomy.id })}
        onRebuilt={setMissed}
      />
      {error && (
        <p role="alert" className="mind-error">
          {error}
        </p>
      )}
      {sample ? (
        <p className="lesson-from">
          This one is an example.{' '}
          <Link to="/app/learn" className="text-link">
            Take your own topic to pieces
          </Link>
        </p>
      ) : (
        <>
          {step && !step.keep ? null : missed || early ? (
            <KeepBox key={cards.map((c) => c.frontMd).join()} lessonId={anatomy.id} cards={cards} saved={anatomy.saved} suggested={anatomy.sources[0]?.folderId} onKept={freeze} />
          ) : (
            <p className="lesson-from">
              {anatomy.saved ? `Saved in ${anatomy.saved.folderName}. ` : ''}Rebuild it and your misses become cards, or{' '}
              <button type="button" className="text-link" onClick={() => setEarly(true)}>
                choose cards now
              </button>
              .
            </p>
          )}
          {!step && <MoreWays kind="anatomy" question={anatomy.question || spec.title} fromId={anatomy.id} />}
          <Sources sources={anatomy.sources} />
        </>
      )}
    </>
  );
}

/** The one idea, then a question the game never showed. Getting it right means the idea travels. */
function Debrief({ spec, predictions }: { spec: GameSpec; predictions: Prediction[] }) {
  const [chosen, setChosen] = useState<number | null>(null);
  const t = spec.transfer;
  const right = predictions.filter((p) => p.right).length;
  return (
    <section className="lesson-part debrief">
      <h2>What to walk away with</h2>
      {spec.idea && <p className="anat-idea">{spec.idea}</p>}
      {predictions.length > 0 && (
        <p>
          You predicted {right} of {predictions.length} correctly.
        </p>
      )}
      {t && (
        <fieldset className="transfer">
          <legend>Now somewhere else: {t.question}</legend>
          {t.options.map((o, i) => (
            <button key={i} type="button" disabled={chosen !== null} data-right={chosen !== null && i === t.answer} data-wrong={chosen === i && i !== t.answer} onClick={() => setChosen(i)}>
              {o}
            </button>
          ))}
          {chosen !== null && (
            <p role="status">
              <b>{chosen === t.answer ? 'Yes, the idea travelled.' : `It is: ${t.options[t.answer]}`}</b> {t.why}
            </p>
          )}
        </fieldset>
      )}
    </section>
  );
}

function Game({ game, sample, step }: { game: GameDTO; sample: boolean; step?: Step }) {
  const { spec } = game;
  const [end, setEnd] = useState<GameState | null>(null);
  const [predictions, setPredictions] = useState<Prediction[]>([]);
  const label = (nodeId: string) => spec.nodes.find((n) => n.id === nodeId)?.label ?? nodeId;

  // Mistakes make the best cards. Without any, the levers themselves are worth keeping.
  const found = useMemo(() => {
    if (!end) return [];
    const why = (lever: string, dir: Direction, vital: string) => ({
      frontMd: `${spec.title}: what does moving ${label(lever)} ${dir > 0 ? 'up' : 'down'} do to ${label(vital)}, and why?`,
      backMd: reasons(spec, lever, vital).join(' '),
    });
    const moves = (p: Prediction) => Boolean(push(spec, p.lever, p.dir).vitals[p.vital]);
    const wrong = [...predictions.filter((p) => !p.right && moves(p)), ...end.mistakes].map((m) => why(m.lever, m.dir, m.vital));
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
  }, [end, spec, predictions]);
  const { cards, freeze } = useCards(found);

  return (
    <>
      {/* As one step of a guided lesson, the board's own heading is enough. */}
      {!step && <h1>{spec.title}</h1>}
      <GameBoard
        spec={spec}
        onEnd={(state, guesses) => {
          setEnd(state);
          setPredictions(guesses);
        }}
      />
      {end && <Debrief spec={spec} predictions={predictions} />}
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
      {end && !sample && (!step || step.keep) && <KeepBox lessonId={game.id} cards={cards} saved={game.saved} suggested={game.sources[0]?.folderId} onKept={freeze} />}
      {!sample && !step && <MoreWays kind="game" question={game.question || spec.title} fromId={game.id} />}
      {!sample && <Sources sources={game.sources} />}
    </>
  );
}
