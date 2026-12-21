import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { motion, useReducedMotion } from 'motion/react';
import { ArrowLeft, ExternalLink, Sparkles, Zap } from 'lucide-react';
import type { CardDTO } from '../../shared/types';
import { MarkdownView } from '../components/MarkdownView';
import { MasteryStamp } from '../components/MasteryStamp';
import { api } from '../lib/api';

function formatTimestamp(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function DrillArenaPage() {
  const navigate = useNavigate();
  const reduce = useReducedMotion();
  const [params] = useSearchParams();
  const folderId = params.get('folderId') || undefined;
  const cram = params.get('mode') === 'cram';

  const [queue, setQueue] = useState<CardDTO[]>([]);
  const [idx, setIdx] = useState(0);
  const [loading, setLoading] = useState(true);
  const [revealed, setRevealed] = useState(false);
  const [userAnswer, setUserAnswer] = useState('');
  const [grading, setGrading] = useState(false);
  const [aiGrade, setAiGrade] = useState<{
    score: number;
    passed: boolean;
    recommendedRating: 1 | 2 | 3 | 4;
    feedback: string;
    missedPoints: string[];
  } | null>(null);
  const [reviewedCount, setReviewedCount] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [reexplaining, setReexplaining] = useState(false);
  const [reexplainNote, setReexplainNote] = useState<string | null>(null);
  const startedAtRef = useRef<number>(Date.now());

  const loadQueue = useCallback(async () => {
    setLoading(true);
    try {
      let res = await api.drillQueue({ folderId, cram });
      if (res.cards.length === 0 && !cram) {
        // Offer cram fallback automatically if zero due cards
        res = await api.drillQueue({ folderId, cram: true });
      }
      setQueue(res.cards);
      setIdx(0);
      setRevealed(false);
      setUserAnswer('');
      setAiGrade(null);
      startedAtRef.current = Date.now();
    } finally {
      setLoading(false);
    }
  }, [folderId, cram]);

  useEffect(() => {
    void loadQueue();
  }, [loadQueue]);

  const current = queue[idx];
  const isDone = !loading && queue.length > 0 && idx >= queue.length;

  const handleGrade = useCallback(async () => {
    if (!current || !userAnswer.trim() || grading) return;
    setGrading(true);
    try {
      const res = await api.gradeDrill(current.id, userAnswer.trim());
      setAiGrade(res.grade);
      setRevealed(true);
    } finally {
      setGrading(false);
    }
  }, [current, userAnswer, grading]);

  const handleRate = useCallback(
    async (rating: 1 | 2 | 3 | 4) => {
      if (!current || submitting) return;
      setSubmitting(true);
      try {
        await api.submitReview({
          cardId: current.id,
          rating,
          userAnswerText: userAnswer.trim() || undefined,
          aiScore: aiGrade?.score,
          aiFeedback: aiGrade?.feedback,
          durationMs: Date.now() - startedAtRef.current,
        });
        setReviewedCount((c) => c + 1);
        setIdx((i) => i + 1);
        setRevealed(false);
        setUserAnswer('');
        setAiGrade(null);
        setReexplainNote(null);
        startedAtRef.current = Date.now();
      } finally {
        setSubmitting(false);
      }
    },
    [current, submitting, userAnswer, aiGrade],
  );

  const handleReexplain = useCallback(async () => {
    if (!current || reexplaining) return;
    setReexplaining(true);
    setReexplainNote(null);
    try {
      const res = await api.reexplainCard(current.id);
      setQueue((prev) => prev.map((c) => (c.id === current.id ? res.card : c)));
      setRevealed(true);
      setReexplainNote(
        res.usedAi
          ? 'Card simplified with an AI mental model and leech status reset.'
          : 'Card simplified with core summary. Add a Gemini key in Settings for AI analogies.',
      );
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
          void handleGrade();
        }
        return;
      }
      if (!current) return;
      if (e.code === 'Space' && !revealed) {
        e.preventDefault();
        setRevealed(true);
      } else if (revealed && ['1', '2', '3', '4'].includes(e.key)) {
        e.preventDefault();
        void handleRate(Number(e.key) as 1 | 2 | 3 | 4);
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [current, revealed, handleGrade, handleRate]);

  if (loading) {
    return (
      <div className="py-16 text-center text-sm text-[var(--ink-muted)]">
        Preparing FSRS-5 recall queue…
      </div>
    );
  }

  if (queue.length === 0) {
    return (
      <div className="max-w-lg mx-auto text-center py-14 px-6 rounded-3xl border-2 border-[var(--border-ink)] bg-[var(--paper-elevated)]">
        <h1 className="font-display text-2xl mb-2">No active cards to drill yet</h1>
        <p className="text-sm text-[var(--ink-muted)] mb-6">
          Open a folder to add cards manually, verify your notes with AI, or watch a YouTube video.
        </p>
        <Link to="/app" className="btn-lime">
          Go to Folders
        </Link>
      </div>
    );
  }

  if (isDone) {
    return (
      <MasteryStamp
        title="Daily recall locked in."
        subtitle="FSRS-5 updated stability & next review intervals for every concept you drilled."
        reviewedCount={reviewedCount}
        onContinue={() => navigate('/app')}
      />
    );
  }

  const progressPct = Math.round((idx / queue.length) * 100);
  const videoLink =
    current.sourceUrl && current.sourceTimestampSec !== null
      ? `${current.sourceUrl}${current.sourceUrl.includes('?') ? '&' : '?'}t=${current.sourceTimestampSec}s`
      : current.sourceUrl;

  return (
    <div className="max-w-3xl mx-auto">
      <div className="flex items-center justify-between gap-3 mb-4">
        <Link
          to={folderId ? `/app/folders/${folderId}` : '/app'}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-[var(--ink-muted)] hover:text-[var(--ink)]"
        >
          <ArrowLeft size={15} />
          Exit drill
        </Link>

        <div className="text-xs font-medium tabular-nums text-[var(--ink-muted)]">
          Card {idx + 1} / {queue.length} · Retention now:{' '}
          <strong className="text-[var(--ink)]">{current.retrievability}%</strong>
        </div>
      </div>

      {/* Progress Bar */}
      <div className="h-2.5 w-full rounded-full bg-[var(--sand-deep)] border border-[var(--border-ink)] overflow-hidden mb-6">
        <div
          className="h-full bg-[var(--lime)] transition-[transform] duration-150 origin-left"
          style={{ transform: `scaleX(${Math.max(0.05, progressPct / 100)})` }}
        />
      </div>

      {/* Active Drill Card — Fast 140ms slide so 0ms keyboard flow is never slowed */}
      <motion.div
        key={current.id}
        initial={reduce ? false : { opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.15, ease: [0.23, 1, 0.32, 1] }}
        className="rounded-3xl border-2 border-[var(--border-ink)] bg-[var(--paper-elevated)] p-6 sm:p-8 shadow-[var(--shadow-hard-lg)]"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 mb-5">
          <div className="flex items-center gap-2">
            <span className="font-mono text-xs font-bold px-2.5 py-1 rounded-md bg-[var(--sand)] text-[var(--ink)]">
              {current.folderName ?? 'Folder'}
            </span>
            <span className="text-xs font-semibold px-2 py-0.5 rounded bg-[var(--ink)] text-[var(--lime)]">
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

        {/* Active Recall Input BEFORE Reveal */}
        {!revealed && (
          <div className="space-y-3">
            <textarea
              rows={3}
              value={userAnswer}
              onChange={(e) => setUserAnswer(e.target.value)}
              placeholder="Type your recall from memory first (Ctrl+Enter for AI rubric check, or press Space to reveal directly)…"
              className="w-full rounded-2xl border border-[var(--border-ink)] bg-[var(--paper)] p-3.5 text-sm text-[var(--ink)] resize-y"
            />
            <div className="flex flex-wrap items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => setRevealed(true)}
                className="btn-ink text-sm px-5 py-2.5"
              >
                Reveal Answer <span className="text-xs opacity-70 ml-1">[Space]</span>
              </button>
              <button
                type="button"
                onClick={() => void handleGrade()}
                disabled={!userAnswer.trim() || grading}
                className="btn-lime text-sm px-5 py-2.5 disabled:opacity-45"
              >
                <Sparkles size={15} />
                {grading ? 'Grading recall…' : 'Check with AI Rubric'}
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
                  Canonical answer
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
              <div className="text-xs font-mono text-[var(--ink-muted)] mb-2">
                Rate how honestly you recalled this (keys 1–4):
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
                      disabled={submitting}
                      onClick={() => void handleRate(btn.r)}
                      className="rounded-2xl border-2 px-3.5 py-3 text-left cursor-pointer transition-transform duration-100 active:scale-[0.97]"
                      style={{
                        borderColor: isRec ? btn.accent : 'var(--border-ink)',
                        backgroundColor: isRec ? 'var(--lime)' : 'var(--paper)',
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
