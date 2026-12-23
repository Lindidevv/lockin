import { useEffect, useRef, useState, type ReactNode } from 'react';
import { clock, youtubeAt } from '../../shared/path';
import { shuffled, withBetter, type TodayItem } from '../../shared/today';
import { useCortex } from '../cortex/stage';
import { api, ApiError, type RecallGrade } from '../lib/api';
import { useSaves } from '../lib/use-saves';
import { GradeView } from './GradeView';
import { Making } from './Making';
import { MarkdownView } from './MarkdownView';
import { SpeakButton } from './SpeakButton';
import { Unsaved } from './Unsaved';

type Rating = 1 | 2 | 3 | 4;
interface Answered {
  rating: Rating;
  text?: string;
  grade?: RecallGrade;
  /** The AI is still reading the answer. It never holds up the next question. */
  late?: Promise<RecallGrade | null>;
}
/** How long the end of a session may wait for a check that is still running. */
const LATE_MS = 10_000;
export interface SessionResult {
  item: TodayItem;
  right: boolean;
  nextDueAt: number;
  /** What the AI said after the student had already gone on. */
  late?: RecallGrade;
}

const ASK: Record<TodayItem['format'], string> = {
  teach: 'Teach it',
  choice: 'Pick the right one',
  order: 'Put it in order',
  mistake: 'Find the mistake',
  picture: 'Describe the picture',
};

/** Questions of changing kinds. What was missed comes back once at the end, to be said in your own words. */
export function RecallSession({ items, better, onDone }: { items: TodayItem[]; better?: TodayItem[]; onDone: (results: SessionResult[]) => void }) {
  const cortex = useCortex();
  const [queue, setQueue] = useState<(TodayItem & { again?: boolean })[]>(items);
  const [at, setAt] = useState(0);
  const [ending, setEnding] = useState(false);
  const [unsaved, setUnsaved] = useState(0);
  const { saves, failed } = useSaves();
  const results = useRef<SessionResult[]>([]);
  const startedAt = useRef(Date.now());
  const item = queue[at];
  const current = useRef(at);
  current.current = at;
  const asked = useRef<HTMLDivElement | null>(null);
  // The button that was pressed is gone with its question, so the keyboard and screen reader follow to the new one.
  useEffect(() => {
    if (at > 0) asked.current?.focus();
  }, [at]);
  useEffect(() => {
    if (better?.length) setQueue((q) => withBetter(q, current.current, better));
  }, [better]);
  if (!item) return null;

  function next(answer: Answered) {
    let more = queue.length;
    // Anything that failed earlier gets another chance while there is still time.
    saves.retry();
    if (!item.again) {
      const durationMs = Date.now() - startedAt.current;
      const submission = crypto.randomUUID();
      saves.add(async () => {
        const late = answer.grade ? null : await saves.inTime(answer.late, LATE_MS);
        const grade = answer.grade ?? late;
        // "I had it" was said before the AI had read the answer. What it found decides when the card returns.
        const rating = late && answer.rating === 3 ? (late.recommendedRating >= 3 ? late.recommendedRating : 2) : answer.rating;
        const { review } = await api.reviewToday({
          id: item.id,
          rating,
          format: item.format,
          userAnswerText: answer.text || undefined,
          aiScore: grade?.score,
          aiFeedback: grade?.feedback,
          missed: grade?.missedPoints,
          durationMs,
          submission,
        });
        results.current.push({ item, right: rating > 1, nextDueAt: review.nextDueAt, late: late ?? undefined });
      });
      // Recognising an answer just seen is easy, so the second try is always in your own words.
      if (answer.rating === 1) {
        setQueue((q) => [...q, { ...item, format: item.format === 'picture' ? 'picture' : 'teach', again: true }]);
        more++;
      }
    }
    cortex.fire((answer.rating - 1) / 3);
    startedAt.current = Date.now();
    if (at + 1 >= more) void finish();
    else setAt(at + 1);
  }

  async function finish() {
    setEnding(true);
    const lost = await saves.settle();
    setUnsaved(lost);
    if (lost === 0) done();
  }
  function done() {
    const place = (r: SessionResult) => items.findIndex((i) => i.id === r.item.id);
    onDone([...results.current].sort((a, b) => place(a) - place(b)));
  }

  if (ending)
    return unsaved > 0 ? (
      <Unsaved
        count={unsaved}
        onRetry={() => {
          setUnsaved(0);
          saves.retry();
          void finish();
        }}
        onSkip={results.current.length > 0 ? done : undefined}
      />
    ) : (
      <p role="status" className="mind-empty">
        Saving your answers…
      </p>
    );

  const shared = { item, onNext: next };
  return (
    <div className="quizzing">
      <div className="quizzing-top">
        <span>
          {at + 1} of {queue.length}
        </span>
        <span>{item.folderName}</span>
      </div>
      <progress value={at} max={queue.length} aria-label="Questions answered" />
      {failed > 0 && <Unsaved count={failed} onRetry={saves.retry} />}
      <div key={at} ref={asked} tabIndex={-1} role="group" aria-label={`Question ${at + 1}`} className="quizzing-item">
        <p className="quizzing-kind">
          <b>{item.again ? 'Second try' : ASK[item.format]}</b>
          {item.reason && !item.again && <span>{item.reason}</span>}
        </p>
        {item.format === 'choice' && item.choice ? (
          <Choice {...shared} choice={item.choice} />
        ) : item.format === 'order' && item.order ? (
          <Order {...shared} order={item.order} />
        ) : item.format === 'mistake' && item.mistake ? (
          <Mistake {...shared} mistake={item.mistake} />
        ) : (
          <Teach {...shared} />
        )}
      </div>
    </div>
  );
}

interface Props {
  item: TodayItem;
  onNext: (a: Answered) => void;
}

function Verdict({ right, children, onNext }: { right: boolean; children: ReactNode; onNext: () => void }) {
  return (
    <div className="verdict" data-right={right}>
      <div role="status">
        <p>
          <b>{right ? 'Yes.' : 'Not this time. It comes back before you finish.'}</b>
        </p>
        {children}
      </div>
      <button type="button" className="btn-lime" autoFocus onClick={onNext}>
        Next
      </button>
    </div>
  );
}

function Choice({ item, choice, onNext }: Props & { choice: NonNullable<TodayItem['choice']> }) {
  const [picked, setPicked] = useState<number | null>(null);
  const right = picked === choice.answer;
  return (
    <>
      <h2>{choice.question}</h2>
      <div className="transfer">
        {choice.options.map((o, i) => (
          <button key={i} type="button" disabled={picked !== null} data-right={picked !== null && i === choice.answer} data-wrong={picked === i && !right} onClick={() => setPicked(i)}>
            {o}
          </button>
        ))}
      </div>
      {picked !== null && (
        <Verdict right={right} onNext={() => onNext({ rating: right ? 3 : 1, text: choice.options[picked] })}>
          {!right && <p>It is: {choice.options[choice.answer]}</p>}
          {choice.why ? <p>{choice.why}</p> : item.back !== choice.options[choice.answer] && <MarkdownView content={item.back} />}
        </Verdict>
      )}
    </>
  );
}

function Order({ item, order, onNext }: Props & { order: NonNullable<TodayItem['order']> }) {
  const [start] = useState(() => {
    const mixed = shuffled(order.items, item.id);
    return mixed.every((x, i) => x === order.items[i]) ? mixed.reverse() : mixed;
  });
  const [placed, setPlaced] = useState<string[]>([]);
  const [checked, setChecked] = useState(false);
  const right = placed.every((x, i) => x === order.items[i]);
  const left = start.filter((x) => !placed.includes(x));
  const toPlace = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (placed.length > 0) toPlace.current?.querySelector('button')?.focus();
  }, [placed]);
  return (
    <>
      <h2>{order.question}</h2>
      <p className="ask-note">Press them in the order they happen. Press one in your list to take it out again.</p>
      <ol className="placed" aria-label="Your order">
        {placed.map((x, i) => (
          <li key={x}>
            <button type="button" disabled={checked} data-right={checked && x === order.items[i]} data-wrong={checked && x !== order.items[i]} onClick={() => setPlaced((p) => p.filter((y) => y !== x))}>
              {x}
            </button>
          </li>
        ))}
      </ol>
      {left.length > 0 && (
        <div ref={toPlace} className="transfer" role="group" aria-label="Still to place">
          {left.map((x) => (
            <button key={x} type="button" onClick={() => setPlaced((p) => [...p, x])}>
              {x}
            </button>
          ))}
        </div>
      )}
      {left.length === 0 && !checked && (
        <button type="button" className="btn-lime" autoFocus onClick={() => setChecked(true)}>
          Check my order
        </button>
      )}
      {checked && (
        <Verdict right={right} onNext={() => onNext({ rating: right ? 3 : 1, text: placed.join(' > ') })}>
          {!right && (
            <ol className="placed-right">
              {order.items.map((x) => (
                <li key={x}>{x}</li>
              ))}
            </ol>
          )}
          <MarkdownView content={item.back} />
        </Verdict>
      )}
    </>
  );
}

function Mistake({ mistake, onNext }: Props & { mistake: NonNullable<TodayItem['mistake']> }) {
  const [picked, setPicked] = useState<number | null>(null);
  const right = picked === mistake.wrong;
  return (
    <>
      <h2>One of these is wrong. Which one?</h2>
      <div className="transfer">
        {mistake.sentences.map((s, i) => (
          <button key={i} type="button" disabled={picked !== null} data-right={picked !== null && i === mistake.wrong} data-wrong={picked === i && !right} onClick={() => setPicked(i)}>
            {s}
          </button>
        ))}
      </div>
      {picked !== null && (
        <Verdict right={right} onNext={() => onNext({ rating: right ? 3 : 1, text: mistake.sentences[picked] })}>
          {!right && <p>The wrong one was: {mistake.sentences[mistake.wrong]}</p>}
          <p>It should say: {mistake.fix}</p>
        </Verdict>
      )}
    </>
  );
}

/** Saying it in your own words, about an idea or about a still from a video. */
function Teach({ item, onNext }: Props) {
  const picture = item.format === 'picture' ? item.picture : undefined;
  const [text, setText] = useState('');
  const [speaking, setSpeaking] = useState(false);
  const [checking, setChecking] = useState(false);
  const late = useRef<Promise<RecallGrade | null> | null>(null);
  const [grade, setGrade] = useState<RecallGrade | null>(null);
  const [shown, setShown] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const had = grade !== null && grade.recommendedRating >= 3;

  /** The answer is shown at once, to compare with. The AI's opinion joins it when it is ready. */
  function check() {
    if (!text.trim() || shown || speaking) return;
    setShown(true);
    setChecking(true);
    late.current = api.gradeToday(item.id, picture ? 'picture' : 'teach', text.trim()).then(
      (r) => {
        // Only the words were compared. That is worth reading, but it is no opinion to schedule by.
        if (r.grade.unchecked) {
          setNote(r.grade.feedback);
          return null;
        }
        setGrade(r.grade);
        return r.grade;
      },
      (err) => {
        setError(err instanceof ApiError ? err.message : 'The AI could not check this one. Compare it yourself.');
        return null;
      },
    );
    void late.current.finally(() => setChecking(false));
  }
  const finish = (rating: Rating) => onNext({ rating, text: text.trim(), grade: grade ?? undefined, late: late.current ?? undefined });

  return (
    <>
      {picture ? (
        <>
          <h2>What does this show, and what does it explain?</h2>
          <img className="quizzing-picture" src={`/api/frames/${picture.videoId}/${picture.second}`} alt="A still from a video you learned from. Describe it from what you remember." />
        </>
      ) : (
        <MarkdownView className="quizzing-front" content={item.front} />
      )}
      {!shown ? (
        <form
          className="quizzing-teach"
          onSubmit={(e) => {
            e.preventDefault();
            check();
          }}
        >
          <label htmlFor="teach">{picture ? 'Your description' : 'Explain it like a teacher, to somebody who has never heard of it'}</label>
          <textarea
            id="teach"
            rows={5}
            maxLength={8000}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                e.preventDefault();
                check();
              }
            }}
          />
          <div className="ask-actions">
            <button type="submit" className="btn-lime" disabled={!text.trim() || speaking}>
              {speaking ? 'Finish speaking first' : 'Check my answer'}
            </button>
            <SpeakButton onText={setText} onBusy={setSpeaking} max={8000} />
            <button type="button" className="btn-ghost" disabled={speaking} onClick={() => setShown(true)}>
              {text.trim() ? 'Compare it myself' : 'I do not remember, show me'}
            </button>
          </div>
        </form>
      ) : (
        <>
          {text.trim() && (
            <div className="lesson-answer">
              <p className="ask-note">You said</p>
              <p>{text}</p>
            </div>
          )}
          <div className="lesson-answer">
            <p className="ask-note">The answer</p>
            {picture?.shows && <p>{picture.shows}</p>}
            <MarkdownView content={item.back} />
            {picture && (
              <a className="text-link" href={youtubeAt(picture.videoId, picture.second)} target="_blank" rel="noreferrer">
                Watch it from {clock(picture.second)}
              </a>
            )}
          </div>
          {checking && <Making work="grade" label="The AI is reading your answer. You can go on." />}
          {grade && <GradeView grade={grade} />}
          {note && <p className="ask-note" role="status">{note}</p>}
          {error && (
            <p role="alert" className="mind-error">
              {error}
            </p>
          )}
          {text.trim() ? (
            <div className="ask-actions" role="group" aria-label="How did it go?">
              <button type="button" className={had || !grade ? 'btn-lime' : 'btn-ghost'} onClick={() => finish(grade ? (had ? grade.recommendedRating : 2) : 3)}>
                I had it
              </button>
              <button type="button" className={had || !grade ? 'btn-ghost' : 'btn-lime'} onClick={() => finish(1)}>
                Not yet, ask me again
              </button>
            </div>
          ) : (
            <button type="button" className="btn-lime" autoFocus onClick={() => finish(1)}>
              Got it, ask me again later
            </button>
          )}
        </>
      )}
    </>
  );
}
