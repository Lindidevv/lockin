import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { motion, useReducedMotion } from 'motion/react';
import { ArrowLeft, ExternalLink, Sparkles, Zap } from 'lucide-react';
import type { CardDTO } from '../../shared/types';
import { SpeakButton } from '../components/SpeakButton';
import { Making } from '../components/Making';
import { LateChecks } from '../components/LateChecks';
import { MarkdownView } from '../components/MarkdownView';
import { MasteryStamp } from '../components/MasteryStamp';
import { Unsaved } from '../components/Unsaved';
import { useCortex } from '../cortex/stage';
import { api, ApiError, type RecallGrade } from '../lib/api';
import { useSaves } from '../lib/use-saves';

function formatTimestamp(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

type Confidence = 'guess' | 'fair' | 'certain';
const CONFIDENCE: { id: Confidence; label: string }[] = [
  { id: 'guess', label: 'Guessing' },
  { id: 'fair', label: 'Fairly sure' },
  { id: 'certain', label: 'Certain' },
];

export function DrillArenaPage() {
  const navigate = useNavigate();
  const reduce = useReducedMotion();
  const cortex = useCortex();
  const [params] = useSearchParams();
  const folderId = params.get('folderId') || undefined;
  const cram = params.get('mode') === 'cram';
  const mix = params.get('mode') === 'mix';

  // A forgotten card comes back at the end of the session, as practice that is not scheduled twice.
  const [sorted, setSorted] = useState<string | null>(null);
  const [queue, setQueue] = useState<(CardDTO & { again?: boolean })[]>([]);
  const [sure, setSure] = useState<Confidence | null>(null);
  const [certain, setCertain] = useState({ said: 0, right: 0 });
  const [lesson, setLesson] = useState<string | null>(null);
  const [idx, setIdx] = useState(0);
  const [error, setError] = useState<string | null>(null);
  // The card on screen now, for answers that arrive after the person has moved on.
  const idxRef = useRef(0);
  idxRef.current = idx;
  const [loading, setLoading] = useState(true);
  const [revealed, setRevealed] = useState(false);
  const [userAnswer, setUserAnswer] = useState('');
  const [grading, setGrading] = useState(false);
  const [aiGrade, setAiGrade] = useState<RecallGrade | null>(null);
  const [reviewedCount, setReviewedCount] = useState(0);
  const { saves, failed } = useSaves();
  const [speaking, setSpeaking] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [lateChecks, setLateChecks] = useState<{ id: string; front: string; grade: RecallGrade }[]>([]);
  const [unsaved, setUnsaved] = useState(0);
  const late = useRef<Promise<RecallGrade | null> | null>(null);
  const [reexplaining, setReexplaining] = useState(false);
  const [reexplainNote, setReexplainNote] = useState<string | null>(null);
  const startedAtRef = useRef<number>(Date.now());

  const loadQueue = useCallback(async () => {
    setLoading(true);
    try {
      let res = await api.drillQueue({ folderId, cram, mix });
      if (res.cards.length === 0 && !cram) {
        // Offer cram fallback automatically if zero due cards
        res = await api.drillQueue({ folderId, cram: true });
      }
      setQueue(res.cards);
      setIdx(0);
      setSure(null);
      setSorted(null);
      setLesson(null);
      setCertain({ said: 0, right: 0 });
      setReviewedCount(0);
      setLateChecks([]);
      setRevealed(false);
      setUserAnswer('');
      setAiGrade(null);
      startedAtRef.current = Date.now();
    } finally {
      setLoading(false);
    }
  }, [folderId, cram, mix]);

  useEffect(() => {
    void loadQueue();
  }, [loadQueue]);

  const current = queue[idx];
  // Mixed practice works because you must first work out what kind of question it is.
  const choices = useMemo(() => {
    const own = current?.folderName;
    if (!mix || !own) return [];
    const others = [...new Set(queue.map((c) => c.folderName).filter((n): n is string => Boolean(n) && n !== own))];
    const at = others.length ? idx % others.length : 0;
    const near = [...others.slice(at), ...others.slice(0, at)].slice(0, 3);
    return near.length ? [own, ...near].sort((a, b) => a.localeCompare(b)) : [];
  }, [mix, current?.folderName, queue, idx]);
  const hideTopic = choices.length > 0 && !sorted && !revealed;
  const isDone = !loading && queue.length > 0 && idx >= queue.length;

  /** The answer is shown at once. The AI's opinion joins it when it is ready. */
  const handleGrade = useCallback(() => {
    if (!current || !userAnswer.trim() || revealed || speaking) return;
    setGrading(true);
    setError(null);
    setRevealed(true);
    const asked = idxRef.current;
    late.current = api.gradeDrill(current.id, userAnswer.trim()).then(
      (res) => {
        // Only the words were compared. That is worth reading, but it is no opinion.
        if (res.grade.unchecked) {
          if (idxRef.current === asked) setNote(res.grade.feedback);
          return null;
        }
        if (idxRef.current === asked) setAiGrade(res.grade);
        return res.grade;
      },
      (err) => {
        if (idxRef.current === asked) setError(err instanceof ApiError ? err.message : 'The AI could not check this one. Compare it yourself.');
        return null;
      },
    );
    void late.current.finally(() => idxRef.current === asked && setGrading(false));
  }, [current, userAnswer, revealed, speaking]);

  const handleRate = useCallback(
    (rating: 1 | 2 | 3 | 4) => {
      if (!current) return;
      setError(null);
      saves.retry();
      if (!current.again) {
        const review = { cardId: current.id, rating, userAnswerText: userAnswer.trim() || undefined, durationMs: Math.min(600_000, Date.now() - startedAtRef.current), submission: crypto.randomUUID() };
        const seen = aiGrade;
        const coming = late.current ?? undefined;
        saves.add(async () => {
          const later = seen ? null : await saves.inTime(coming, 10_000);
          if (later) setLateChecks((l) => (l.some((x) => x.id === current.id) ? l : [...l, { id: current.id, front: current.frontMd, grade: later }]));
          const grade = seen ?? later;
          await api.submitReview({ ...review, aiScore: grade?.score, aiFeedback: grade?.feedback.slice(0, 1000), missed: grade?.missedPoints });
        });
        setReviewedCount((c) => c + 1);
        if (sure === 'certain') setCertain((c) => ({ said: c.said + 1, right: c.right + (rating >= 3 ? 1 : 0) }));
      }
      late.current = null;
      setGrading(false);
      cortex.fire((rating - 1) / 3);
      if (rating === 1) setQueue((prev) => [...prev, { ...current, again: true }]);
      setLesson(
        rating === 1 && sure === 'certain'
          ? 'You were certain and it was wrong. Those corrections stick best, so this card comes back before you finish.'
          : rating === 1
            ? 'That one comes back before you finish.'
            : sure === 'guess' && rating >= 3
              ? 'You called that a guess and got it. You know more than you think.'
              : null,
      );
      setSure(null);
      setSorted(null);
      setIdx((i) => i + 1);
      setRevealed(false);
      setUserAnswer('');
      setAiGrade(null);
      setNote(null);
      setReexplainNote(null);
      startedAtRef.current = Date.now();
    },
    [current, userAnswer, aiGrade, cortex, sure, saves],
  );

  const checkSaved = useCallback(() => void saves.settle().then(setUnsaved), [saves]);
  useEffect(() => {
    if (isDone) checkSaved();
  }, [isDone, checkSaved]);

  const handleReexplain = useCallback(async () => {
    if (!current || reexplaining) return;
    setReexplaining(true);
    setReexplainNote(null);
    setError(null);
    const asked = idxRef.current;
    try {
      const res = await api.reexplainCard(current.id);
      setQueue((prev) => prev.map((c) => (c.id === current.id ? { ...res.card, again: c.again } : c)));
      if (idxRef.current !== asked) return;
      setRevealed(true);
      setReexplainNote(
        res.usedAi
          ? 'Card simplified with an AI mental model and leech status reset.'
          : 'Card simplified with core summary. Add a Gemini key in Settings for AI analogies.',
      );
    } catch (err) {
      if (idxRef.current === asked) setError(err instanceof ApiError ? err.message : 'The card could not be rewritten. Try again.');
    } finally {
      setReexplaining(false);
    }
  }, [current, reexplaining]);

  // Keyboard-first 0ms cadence: Space reveals, 1-4 rates (disabled while typing inside textarea)
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      const target = e.target as HTMLElement | null;
      const inInput = target?.tagName === 'TEXTAREA' || target?.tagName === 'INPUT';
      if (inInput) {
        if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && !revealed) {
          e.preventDefault();
          handleGrade();
        }
        return;
      }
      if (!current || speaking) return;
      // Space on a focused button presses that button.
      if (e.code === 'Space' && target?.closest('button')) return;
      if (e.code === 'Space' && !revealed) {
        e.preventDefault();
        setRevealed(true);
      } else if (!revealed && !e.repeat && ['1', '2', '3'].includes(e.key)) {
        e.preventDefault();
        setSure(CONFIDENCE[Number(e.key) - 1].id);
        setRevealed(true);
      } else if (revealed && !e.repeat && ['1', '2', '3', '4'].includes(e.key)) {
        e.preventDefault();
        handleRate(Number(e.key) as 1 | 2 | 3 | 4);
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [current, revealed, speaking, handleGrade, handleRate]);

  if (loading) {
    return (
      <div className="py-16 text-center text-sm text-[var(--ink-muted)]">
        Gathering what is due…
      </div>
    );
  }

  if (queue.length === 0) {
    return (
      <div className="max-w-lg mx-auto text-center py-14 px-6 rounded-[20px] border border-[var(--border-soft)] bg-[var(--paper-elevated)]">
        <h1 className="font-display text-2xl mb-2">Nothing to recall yet</h1>
        <p className="text-sm text-[var(--ink-muted)] mb-6">
          Open a topic to write cards, check your notes with AI, or learn from a video.
        </p>
        <Link to="/app" className="btn-lime">
          Back to the cortex
        </Link>
      </div>
    );
  }

  if (isDone) {
    return (
      <>
      {unsaved > 0 && (
        <Unsaved
          count={unsaved}
          onRetry={() => {
            setUnsaved(0);
            saves.retry();
            checkSaved();
          }}
        />
      )}
      <MasteryStamp
        title="Recall complete."
        subtitle={
          certain.said > 0
            ? `You were certain ${certain.said} ${certain.said === 1 ? 'time' : 'times'} and right ${certain.right}. Each card now has a new review date.`
            : 'Each one now has a new review date, set just before you would forget it.'
        }
        reviewedCount={reviewedCount}
        onContinue={() => navigate('/app')}
      />
      <div className="lesson">
        <LateChecks checks={lateChecks} />
      </div>
      </>
    );
  }

  const progressPct = Math.round((idx / queue.length) * 100);
  const videoLink =
    current.sourceUrl && current.sourceTimestampSec !== null
      ? `${current.sourceUrl}${current.sourceUrl.includes('?') ? '&' : '?'}t=${current.sourceTimestampSec}s`
      : current.sourceUrl;

  return (
    <div className="max-w-3xl mx-auto drill">
      <h1 className="sr-only">Recall</h1>
      {failed > 0 && <Unsaved count={failed} onRetry={saves.retry} />}
      <div className="flex items-center justify-between gap-3 mb-4">
        <Link
          to={folderId ? `/app/folders/${folderId}` : '/app'}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-[var(--ink-muted)] hover:text-[var(--ink)]"
        >
          <ArrowLeft size={15} />
          Leave recall
        </Link>

        <div className="text-xs font-medium tabular-nums text-[var(--ink-muted)]">
          {mix ? 'Mixed recall, card' : 'Card'} {idx + 1} of {queue.length},{' '}
          <strong className="text-[var(--ink)]">{current.again ? 'second try' : `${current.retrievability}% held`}</strong>
        </div>
      </div>

      {/* Progress Bar */}
      <div className="h-2.5 w-full rounded-full bg-[var(--sand-deep)] border border-[var(--border-ink)] overflow-hidden mb-6">
        <div
          className="h-full bg-[var(--lime)] transition-[transform] duration-150 origin-left"
          style={{ transform: `scaleX(${Math.max(0.05, progressPct / 100)})` }}
        />
      </div>

      {reexplaining && <Making work="reexplain" label="Making this card simpler." />}
      {error && (
        <p role="alert" className="mind-error">
          {error}
        </p>
      )}

      {lesson && (
        <p role="status" className="drill-lesson">
          {lesson}
        </p>
      )}

      {/* Active Drill Card — Fast 140ms slide so 0ms keyboard flow is never slowed */}
      <motion.div
        key={`${current.id}-${idx}`}
        initial={reduce ? false : { opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.15, ease: [0.23, 1, 0.32, 1] }}
        className="rounded-[20px] border border-[var(--border-soft)] bg-[var(--paper-elevated)] p-6 sm:p-8 shadow-[var(--shadow-hard-lg)]"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 mb-5">
          <div className="flex items-center gap-2">
            <span className="font-mono text-xs font-bold px-2.5 py-1 rounded-md bg-[var(--sand)] text-[var(--ink)]">
              {hideTopic ? 'Topic hidden' : (current.folderName ?? 'Topic')}
            </span>
            <span className="text-xs font-semibold px-2 py-0.5 rounded chip-on">
              {current.cardType}
            </span>
            {current.status === 'leech' && (
              <>
                <span className="text-xs font-semibold px-2 py-0.5 rounded bg-[var(--vermilion-soft)] text-[var(--vermilion)]">
                  Leech · Needs simpler mental model
                </span>
                <button
                  type="button"
                  disabled={reexplaining}
                  onClick={() => void handleReexplain()}
                  className="inline-flex items-center gap-1 text-xs font-bold px-2.5 py-1 rounded-lg border border-[var(--cobalt)] bg-[var(--cobalt-soft)] text-[var(--cobalt)] cursor-pointer hover:bg-[var(--cobalt)] hover:text-[var(--paper-pure)] transition-colors"
                >
                  <Sparkles size={12} />
                  {reexplaining ? 'Simplifying…' : 'Re-explain simply'}
                </button>
              </>
            )}
          </div>

          {videoLink && (
            <a
              href={videoLink}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 font-mono text-xs text-[var(--cobalt)] hover:underline"
            >
              <ExternalLink size={12} />
              {current.sourceTimestampSec !== null
                ? `Video @ ${formatTimestamp(current.sourceTimestampSec)}`
                : 'Source link'}
            </a>
          )}
        </div>

        {/* Question Prompt */}
        <div className="text-lg sm:text-xl font-semibold text-[var(--ink)] mb-6">
          <MarkdownView content={current.frontMd} className="text-base sm:text-lg" />
        </div>

        {choices.length > 0 && !revealed && (
          <div className="drill-sort" role="group" aria-label="Which topic is this from?">
            {!sorted ? (
              <>
                <span>Which topic is this from?</span>
                {choices.map((c) => (
                  <button key={c} type="button" onClick={() => setSorted(c)}>
                    {c}
                  </button>
                ))}
              </>
            ) : (
              <span role="status">
                {sorted === current.folderName ? `Yes, ${sorted}. Now answer it.` : `It is ${current.folderName}, not ${sorted}. Look for what gives it away, then answer.`}
              </span>
            )}
          </div>
        )}

        {/* Active Recall Input BEFORE Reveal */}
        {!revealed && (
          <div className="space-y-3">
            <textarea
              rows={3}
              maxLength={4000}
              value={userAnswer}
              onChange={(e) => setUserAnswer(e.target.value)}
              placeholder="Say it from memory before you look. Ctrl+Enter checks it with AI."
              className="w-full rounded-2xl border border-[var(--border-ink)] bg-[var(--paper)] p-3.5 text-sm text-[var(--ink)] resize-y"
            />
            <SpeakButton onText={setUserAnswer} onBusy={setSpeaking} max={4000} />
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="drill-sure" role="group" aria-label="Show the answer. How sure are you?">
                <span>
                  How sure are you? <kbd>Space</kbd> skips
                </span>
                {CONFIDENCE.map((c, i) => (
                  <button
                    key={c.id}
                    type="button"
                    disabled={speaking}
                    onClick={() => {
                      setSure(c.id);
                      setRevealed(true);
                    }}
                  >
                    {c.label} <kbd>{i + 1}</kbd>
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => handleGrade()}
                disabled={!userAnswer.trim() || speaking}
                className="btn-lime text-sm px-5 py-2.5 disabled:opacity-45"
              >
                <Sparkles size={15} />
                {speaking ? 'Finish speaking first' : 'Check with AI'}
              </button>
            </div>
          </div>
        )}

        {/* Revealed Answer + AI Rubric + 1-4 FSRS Rating Bar */}
        {revealed && (
          <motion.div
            initial={reduce ? false : { opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.14, ease: [0.23, 1, 0.32, 1] }}
            className="space-y-5 pt-5 border-t border-[var(--border-soft)]"
          >
            {grading && !aiGrade && <Making work="grade" label="The AI is reading your answer. You can go on." />}
            {note && <p role="status" className="text-sm text-[var(--ink-muted)]">{note}</p>}
            {aiGrade && (
              <div className="rounded-2xl border border-[var(--cobalt)] bg-[var(--cobalt-soft)] p-4">
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold tabular-nums text-[var(--cobalt)]">
                    <Zap size={13} />
                    AI Recall Grade: {aiGrade.score}%
                  </span>
                  <span className="font-mono text-xs text-[var(--ink-muted)]">
                    Suggested rating: <strong>{aiGrade.recommendedRating}</strong> (override freely)
                  </span>
                </div>
                <p className="text-sm text-[var(--ink)]">{aiGrade.feedback}</p>
                {aiGrade.missedPoints.length > 0 && (
                  <ul className="mt-2 list-disc pl-5 text-xs text-[var(--ink-muted)]">
                    {aiGrade.missedPoints.map((pt) => (
                      <li key={pt}>{pt}</li>
                    ))}
                  </ul>
                )}
              </div>
            )}

            {reexplainNote && (
              <div className="rounded-xl border border-[var(--cobalt)] bg-[var(--cobalt-soft)] px-3.5 py-2 text-xs font-semibold text-[var(--cobalt)]">
                {reexplainNote}
              </div>
            )}

            <div className="rounded-2xl bg-[var(--paper)] border border-[var(--border-soft)] p-4">
              <div className="flex items-center justify-between gap-2 mb-2">
                <div className="text-xs font-bold text-[var(--ink-subtle)]">
                  Answer
                </div>
                <button
                  type="button"
                  disabled={reexplaining}
                  onClick={() => void handleReexplain()}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--cobalt)] hover:underline cursor-pointer"
                >
                  <Sparkles size={12} />
                  {reexplaining ? 'Rewriting…' : 'Re-explain simply'}
                </button>
              </div>
              <MarkdownView content={current.backMd} />
            </div>

            <div>
              <div className="text-sm text-[var(--ink-muted)] mb-2">
                How well did it come back? Keys 1 to 4.
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                {(
                  [
                    { r: 1 as const, label: 'Again', sub: 'Forgot', accent: 'var(--vermilion)' },
                    { r: 2 as const, label: 'Hard', sub: 'Struggled', accent: 'var(--amber)' },
                    { r: 3 as const, label: 'Good', sub: 'Recalled', accent: 'var(--emerald)' },
                    { r: 4 as const, label: 'Easy', sub: 'Instant', accent: 'var(--cobalt)' },
                  ] as const
                ).map((btn) => {
                  const isRec = aiGrade?.recommendedRating === btn.r;
                  return (
                    <button
                      key={btn.r}
                      type="button"
                      onClick={() => handleRate(btn.r)}
                      className="rounded-2xl border-2 px-3.5 py-3 text-left cursor-pointer transition-transform duration-100 active:scale-[0.97]"
                      style={{
                        borderColor: isRec ? btn.accent : 'var(--border-ink)',
                        backgroundColor: isRec ? 'var(--sand-deep)' : 'var(--paper)',
                      }}
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-sm text-[var(--ink)]">{btn.label}</span>
                        <span className="font-mono text-xs px-1.5 py-0.5 rounded bg-[var(--sand)] text-[var(--ink)]">
                          {btn.r}
                        </span>
                      </div>
                      <div className="text-xs text-[var(--ink-muted)] mt-0.5">{btn.sub}</div>
                    </button>
                  );
                })}
              </div>
            </div>
          </motion.div>
        )}
      </motion.div>
    </div>
  );
}
