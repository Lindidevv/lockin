import { useEffect, useRef, useState, type ReactNode } from 'react';
import { clock, youtubeAt } from '../../shared/path';
import { shuffled, withBetter, type TodayItem } from '../../shared/today';
import { useCortex } from '../cortex/stage';
import { api, ApiError, type RecallGrade } from '../lib/api';
import { GradeView } from './GradeView';
import { MarkdownView } from './MarkdownView';

type Rating = 1 | 2 | 3 | 4;
interface Answered {
  rating: Rating;
  text?: string;
  grade?: RecallGrade;
}
export interface SessionResult {
  item: TodayItem;
  right: boolean;
  nextDueAt: number;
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
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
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

  async function next(answer: Answered) {
    if (saving) return;
    setSaving(true);
    setError(null);
    try {
      let retry: (TodayItem & { again: boolean }) | null = null;
      if (!item.again) {
        const { review } = await api.reviewToday({
          id: item.id,
          rating: answer.rating,
          userAnswerText: answer.text || undefined,
          aiScore: answer.grade?.score,
          aiFeedback: answer.grade?.feedback,
          durationMs: Date.now() - startedAt.current,
        });
        results.current.push({ item, right: answer.rating > 1, nextDueAt: review.nextDueAt });
        // Recognising an answer just seen is easy, so the second try is always in your own words.
        if (answer.rating === 1) retry = { ...item, format: item.format === 'picture' ? 'picture' : 'teach', again: true };
      }
      cortex.fire((answer.rating - 1) / 3);
      startedAt.current = Date.now();
      const second = retry;
      if (second) setQueue((q) => [...q, second]);
      if (!second && at + 1 >= queue.length) onDone(results.current);
      else setAt(at + 1);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'That answer was not saved. Try again.');
    } finally {
      setSaving(false);
    }
  }

  const shared = { item, saving, onNext: (a: Answered) => void next(a) };
  return (
    <div className="quizzing">
      <div className="quizzing-top">
        <span>
          {at + 1} of {queue.length}
        </span>
        <span>{item.folderName}</span>
      </div>
      <progress value={at} max={queue.length} aria-label="Questions answered" />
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
      {error && (
        <p role="alert" className="mind-error">
          {error}
        </p>
      )}
    </div>
  );
}

interface Props {
  item: TodayItem;
  saving: boolean;
  onNext: (a: Answered) => void;
}

function Verdict({ right, children, saving, onNext }: { right: boolean; children: ReactNode; saving: boolean; onNext: () => void }) {
  return (
    <div className="verdict" data-right={right}>
      <div role="status">
        <p>
          <b>{right ? 'Yes.' : 'Not this time. It comes back before you finish.'}</b>
        </p>
        {children}
      </div>
      <button type="button" className="btn-lime" autoFocus disabled={saving} onClick={onNext}>
        {saving ? 'Saving…' : 'Next'}
      </button>
    </div>
  );
}

function Choice({ item, choice, saving, onNext }: Props & { choice: NonNullable<TodayItem['choice']> }) {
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
        <Verdict right={right} saving={saving} onNext={() => onNext({ rating: right ? 3 : 1, text: choice.options[picked] })}>
          {!right && <p>It is: {choice.options[choice.answer]}</p>}
          {choice.why ? <p>{choice.why}</p> : item.back !== choice.options[choice.answer] && <MarkdownView content={item.back} />}
        </Verdict>
      )}
    </>
  );
}

function Order({ item, order, saving, onNext }: Props & { order: NonNullable<TodayItem['order']> }) {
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
        <Verdict right={right} saving={saving} onNext={() => onNext({ rating: right ? 3 : 1, text: placed.join(' > ') })}>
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

function Mistake({ mistake, saving, onNext }: Props & { mistake: NonNullable<TodayItem['mistake']> }) {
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
        <Verdict right={right} saving={saving} onNext={() => onNext({ rating: right ? 3 : 1, text: mistake.sentences[picked] })}>
          {!right && <p>The wrong one was: {mistake.sentences[mistake.wrong]}</p>}
          <p>It should say: {mistake.fix}</p>
        </Verdict>
      )}
    </>
  );
}

/** Saying it in your own words, about an idea or about a still from a video. */
function Teach({ item, saving, onNext }: Props) {
  const picture = item.format === 'picture' ? item.picture : undefined;
  const [text, setText] = useState('');
  const [checking, setChecking] = useState(false);
  const [grade, setGrade] = useState<RecallGrade | null>(null);
  const [shown, setShown] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const had = grade !== null && grade.recommendedRating >= 3;

  async function check() {
    if (!text.trim() || checking) return;
    setChecking(true);
    setError(null);
    try {
      setGrade((await api.gradeToday(item.id, picture ? 'picture' : 'teach', text.trim())).grade);
      setShown(true);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Your answer could not be checked. Try again, or compare it yourself.');
    } finally {
      setChecking(false);
    }
  }
  const finish = (rating: Rating) => onNext({ rating, text: text.trim(), grade: grade ?? undefined });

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
            void check();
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
                void check();
              }
            }}
          />
          <div className="ask-actions">
            <button type="submit" className="btn-lime" disabled={!text.trim() || checking}>
              {checking ? 'Reading it…' : 'Check my answer'}
            </button>
            <button type="button" className="btn-ghost" disabled={checking} onClick={() => setShown(true)}>
              {text.trim() ? 'Compare it myself' : 'I do not remember, show me'}
            </button>
          </div>
          {error && (
            <p role="alert" className="mind-error">
              {error}
            </p>
          )}
        </form>
      ) : (
        <>
          {text.trim() && (
            <div className="lesson-answer">
              <p className="ask-note">You said</p>
              <p>{text}</p>
            </div>
          )}
          {grade && <GradeView grade={grade} />}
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
          {text.trim() ? (
            <div className="ask-actions" role="group" aria-label="How did it go?">
              <button type="button" className={had || !grade ? 'btn-lime' : 'btn-ghost'} disabled={saving} onClick={() => finish(grade ? (had ? grade.recommendedRating : 2) : 3)}>
                I had it
              </button>
              <button type="button" className={had || !grade ? 'btn-ghost' : 'btn-lime'} disabled={saving} onClick={() => finish(1)}>
                Not yet, ask me again
              </button>
            </div>
          ) : (
            <button type="button" className="btn-lime" autoFocus disabled={saving} onClick={() => finish(1)}>
              {saving ? 'Saving…' : 'Got it, ask me again later'}
            </button>
          )}
        </>
      )}
    </>
  );
}
