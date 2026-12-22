import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import type { FolderWithHealth } from '../../shared/types';
import { GradeView } from '../components/GradeView';
import { MarkdownView } from '../components/MarkdownView';
import { rankTopics } from '../cortex/model';
import { useCortex } from '../cortex/stage';
import { Making } from '../components/Making';
import { SpeakButton } from '../components/SpeakButton';
import { api, ApiError, type RecallGrade } from '../lib/api';

const BLURT_SECONDS = 180;

/** Two ways to pull a whole topic out of your head: teach it, or empty everything onto the page. */
export function ExplainPage() {
  const cortex = useCortex();
  const [params] = useSearchParams();
  const blurt = params.get('mode') === 'blurt';
  const [topics, setTopics] = useState<FolderWithHealth[] | null>(null);
  const [topic, setTopic] = useState(params.get('folderId') ?? '');
  const [started, setStarted] = useState(false);
  const [left, setLeft] = useState(BLURT_SECONDS);
  const [answer, setAnswer] = useState('');
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ grade: RecallGrade; missed: { id: string; frontMd: string; backMd: string }[]; checked: number } | null>(null);
  const [first, setFirst] = useState<number | null>(null);
  const boxRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    let gone = false;
    api
      .listFolders()
      .then((r) => {
        if (gone) return;
        const usable = rankTopics(r.folders.filter((f) => f.totalCards > 0));
        setTopics(usable);
        setTopic((t) => (usable.some((f) => f.id === t) ? t : (usable[0]?.id ?? '')));
      })
      .catch(() => !gone && setError('Your topics could not be loaded.'));
    return () => {
      gone = true;
    };
  }, []);

  useEffect(() => {
    setStarted(false);
    setResult(null);
    setFirst(null);
    setAnswer('');
    setLeft(BLURT_SECONDS);
  }, [blurt]);

  const running = blurt && started && !result && left > 0;
  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(() => setLeft((s) => Math.max(0, s - 1)), 1000);
    return () => window.clearInterval(timer);
  }, [running]);
  useEffect(() => {
    if (started && !result) boxRef.current?.focus();
  }, [started, result]);

  const [speaking, setSpeaking] = useState(false);
  async function check() {
    if (!answer.trim() || checking) return;
    setChecking(true);
    setError(null);
    try {
      const r = await api.explainTopic(topic, answer.trim());
      setResult(r);
      cortex.fire(r.grade.score / 100);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'That could not be checked. Try again.');
    } finally {
      setChecking(false);
    }
  }

  function again() {
    if (result && !result.grade.unchecked) setFirst((f) => f ?? result.grade.score);
    setResult(null);
    setAnswer('');
    setLeft(BLURT_SECONDS);
    setStarted(true);
  }

  const name = topics?.find((t) => t.id === topic)?.name ?? 'this topic';
  return (
    <div className="lesson">
      <Link to="/app/learn" className="know-back">
        <ArrowLeft size={16} /> Learn
      </Link>
      <h1>{blurt ? 'Empty your head' : 'Explain it simply'}</h1>
      <p className="lesson-lede">
        {blurt
          ? 'Write everything you remember, in any order. No notes, no tidying. The gaps are what you came for.'
          : 'Teach it to someone who is twelve. Short words, no jargon, one example.'}
      </p>

      {topics && topics.length === 0 ? (
        <p>
          You need a topic with cards first, so there is something to check against.{' '}
          <Link to="/app" className="text-link">
            Open your cortex
          </Link>
        </p>
      ) : (
        !result && (
          <>
            <label className="explain-topic">
              Topic
              <select value={topic} disabled={!topics || checking || (blurt && started)} onChange={(e) => {
                  setTopic(e.target.value);
                  setFirst(null);
                }}
              >
                {(topics ?? []).map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </label>
            {blurt && !started ? (
              <button type="button" className="btn-lime" disabled={!topic} onClick={() => setStarted(true)}>
                Start three minutes
              </button>
            ) : (
              <>
                {blurt && (
                  <div className="explain-clock" role="timer" aria-label={`${left} seconds left`}>
                    <i style={{ transform: `scaleX(${left / BLURT_SECONDS})` }} />
                    <span>{left > 0 ? `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}` : 'Time. Finish your line.'}</span>
                  </div>
                )}
                <label className="sr-only" htmlFor="explain-text">
                  {`What you know about ${name}`}
                </label>
                <textarea ref={boxRef} id="explain-text" rows={11} maxLength={8000} value={answer} onChange={(e) => setAnswer(e.target.value)} placeholder={blurt ? 'Go.' : `${name} is…`} />
                <SpeakButton onText={setAnswer} onBusy={setSpeaking} max={8000} disabled={checking} />
                <button type="button" className="btn-lime" disabled={!answer.trim() || checking || speaking} onClick={() => void check()}>
                  {speaking ? 'Finish speaking first' : 'Show me the gaps'}
                </button>
                {checking && <Making work="grade" label="Checking against your cards." />}
              </>
            )}
          </>
        )
      )}
      {error && (
        <p role="alert" className="mind-error">
          {error}
        </p>
      )}

      {result && (
        <>
          <h2 className="sr-only">How it went</h2>
          <GradeView grade={result.grade} before={first} />
          {result.missed.length > 0 && (
            <section className="lesson-part">
              <h2>Close the gaps before you try again</h2>
              <p>Your explanation never touched these. Answer each one in your head, then look. Your mark moves its next review.</p>
              <ul className="explain-missed">
                {result.missed.map((m) => (
                  <Gap key={m.id} card={m} />
                ))}
              </ul>
            </section>
          )}
          <p className="lesson-from">
            Checked against {result.checked} {result.checked === 1 ? 'card' : 'cards'} from {name}, your weakest first.
          </p>
          <div className="ask-actions">
            <button type="button" className="btn-lime" onClick={again}>
              {blurt ? 'Empty it again, from memory' : 'Explain it again, from memory'}
            </button>
            <Link to={`/app/drill?folderId=${topic}`} className="btn-ghost">
              Recall this topic
            </Link>
          </div>
        </>
      )}
    </div>
  );
}

/** One card that was missed: a question first, the answer second, then an honest mark. */
function Gap({ card }: { card: { id: string; frontMd: string; backMd: string } }) {
  const [open, setOpen] = useState(false);
  const [marked, setMarked] = useState<'knew' | 'forgot' | null>(null);
  const [failed, setFailed] = useState(false);

  async function mark(as: 'knew' | 'forgot') {
    setMarked(as);
    setFailed(false);
    try {
      await api.submitReview({ cardId: card.id, rating: as === 'knew' ? 3 : 1 });
    } catch {
      setMarked(null);
      setFailed(true);
    }
  }

  return (
    <li>
      <div className="gap-front">
        <MarkdownView content={card.frontMd} />
      </div>
      {!open ? (
        <button type="button" className="btn-ghost" onClick={() => setOpen(true)}>
          Show the answer
        </button>
      ) : (
        <>
          <MarkdownView content={card.backMd} />
          {marked ? (
            <p role="status">{marked === 'knew' ? 'Good. You knew it but did not say it.' : 'It comes back soon.'}</p>
          ) : (
            <div className="ask-actions">
              <button type="button" className="btn-ghost" onClick={() => void mark('knew')}>
                I knew it
              </button>
              <button type="button" className="btn-ghost" onClick={() => void mark('forgot')}>
                I had forgotten
              </button>
            </div>
          )}
          {failed && (
            <p role="alert" className="mind-error">
              That was not saved. Try again.
            </p>
          )}
        </>
      )}
    </li>
  );
}
