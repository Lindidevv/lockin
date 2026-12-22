import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, CheckCircle2, ClipboardCheck, Sparkles, XCircle } from 'lucide-react';
import type { FolderWithHealth, QuizSessionDTO } from '../../shared/types';
import { memoryState } from '../cortex/model';
import { MasteryStamp } from '../components/MasteryStamp';
import { Making } from '../components/Making';
import { SpeakButton } from '../components/SpeakButton';
import { api, ApiError } from '../lib/api';

export function QuizzesPage() {
  const { id } = useParams<{ id?: string }>();
  if (id) return <QuizRunner quizId={id} />;
  return <QuizHub />;
}

function QuizHub() {
  const navigate = useNavigate();
  const [folders, setFolders] = useState<FolderWithHealth[]>([]);
  const [quizzes, setQuizzes] = useState<QuizSessionDTO[]>([]);
  const [selectedFolder, setSelectedFolder] = useState<string>('');
  const [mode, setMode] = useState<'recall' | 'interview' | 'hackathon'>('interview');
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void Promise.all([api.listFolders(), api.listQuizzes()]).then(([f, q]) => {
      setFolders(f.folders);
      setQuizzes(q.quizzes);
    });
  }, []);

  async function launch(triggerType: 'weekly' | 'auto_decay') {
    setGenerating(true);
    setError(null);
    try {
      const res = await api.generateQuiz({
        folderId: triggerType === 'auto_decay' ? null : selectedFolder || null,
        mode,
        triggerType,
        questionCount: 6,
      });
      navigate(`/app/quizzes/${res.quiz.id}`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not build quiz');
      setGenerating(false);
    }
  }

  return (
    <div className="space-y-8">
      <div className="rounded-[20px] border border-[var(--border-soft)] bg-[var(--paper-elevated)] p-6 sm:p-7 shadow-[var(--shadow-hard-lg)]">
        <h1 className="font-display text-2xl sm:text-3xl text-[var(--ink)] mb-2">
          Quizzes
        </h1>
        <p className="text-sm text-[var(--ink-muted)] mb-6 max-w-2xl">
          Test yourself on any topic, using your notes, the checked reference and your videos. Or let LOCKIN
          pick whatever you are forgetting fastest.
        </p>

        <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
          <div className="sm:col-span-5">
            <label htmlFor="quiz-topic" className="block text-xs font-semibold mb-1">Topic</label>
            <select
              id="quiz-topic"
              value={selectedFolder}
              onChange={(e) => setSelectedFolder(e.target.value)}
              className="w-full rounded-xl border border-[var(--border-ink)] bg-[var(--paper)] px-3 py-2.5 text-sm"
            >
              <option value="">All topics mixed</option>
              {folders.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name} ({memoryState(f) === 'new' ? 'new' : `${f.meanRetrievability}% held`})
                </option>
              ))}
            </select>
          </div>
          <div className="sm:col-span-3">
            <label htmlFor="quiz-mode" className="block text-xs font-semibold mb-1">Quiz pressure mode</label>
            <select
              id="quiz-mode"
              value={mode}
              onChange={(e) => setMode(e.target.value as 'recall' | 'interview' | 'hackathon')}
              className="w-full rounded-xl border border-[var(--border-ink)] bg-[var(--paper)] px-3 py-2.5 text-sm"
            >
              <option value="recall">Active Recall</option>
              <option value="interview">Job Interview Gauntlet</option>
              <option value="hackathon">Hackathon / Applied</option>
            </select>
          </div>
          <div className="sm:col-span-4 flex flex-wrap gap-2">
            <button
              type="button"
              disabled={generating}
              onClick={() => void launch('weekly')}
              className="btn-lime flex-1 text-xs py-2.5 px-4"
            >
              <ClipboardCheck size={15} />
              {generating ? 'Building…' : 'Start Weekly Quiz'}
            </button>
            <button
              type="button"
              disabled={generating}
              onClick={() => void launch('auto_decay')}
              className="btn-vermilion flex-1 text-xs py-2.5 px-3.5"
            >
              <Sparkles size={14} />
              Fading topics
            </button>
          </div>
        </div>

        {generating && <Making work="quiz" label="Writing your quiz." />}
        {error && <p role="alert" className="text-xs text-[var(--vermilion)] mt-3 font-medium">{error}</p>}
      </div>

      {/* Past Quizzes */}
      <section className="space-y-3">
        <h2 className="font-display text-xl text-[var(--ink)]">Recent quizzes</h2>
        {quizzes.length === 0 ? (
          <div className="rounded-2xl border border-[var(--border-soft)] bg-[var(--paper-elevated)] p-8 text-center text-sm text-[var(--ink-muted)]">
            No quizzes yet. Start one above and it will be kept here.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {quizzes.map((q) => (
              <Link
                key={q.id}
                to={`/app/quizzes/${q.id}`}
                className="rounded-2xl border border-[var(--border-ink)] bg-[var(--paper-elevated)] p-5 card-hover-lift flex items-center justify-between gap-4"
              >
                <div>
                  <div className="flex items-center gap-2 text-xs font-semibold mb-1">
                    <span className="px-2 py-0.5 rounded bg-[var(--sand)]">{q.mode}</span>
                    <span className="px-2 py-0.5 rounded chip-on">
                      {q.triggerType === 'auto_decay' ? 'fading topics' : q.triggerType}
                    </span>
                  </div>
                  <div className="font-bold text-sm text-[var(--ink)]">{q.title}</div>
                  <div className="text-xs text-[var(--ink-muted)] mt-0.5">
                    {q.folderName} · {q.questions.length} questions
                  </div>
                </div>
                <div className="font-mono text-xl font-bold shrink-0">
                  {q.scorePct !== null ? `${Math.round(q.scorePct)}%` : 'Resume'}
                </div>
              </Link>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

function QuizRunner({ quizId }: { quizId: string }) {
  const navigate = useNavigate();
  const [quiz, setQuiz] = useState<QuizSessionDTO | null>(null);
  const [loading, setLoading] = useState(true);
  const [answers, setAnswers] = useState<Record<string, { text: string; option?: number }>>({});
  const [submitting, setSubmitting] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await api.getQuiz(quizId);
      setQuiz(res.quiz);
    } finally {
      setLoading(false);
    }
  }, [quizId]);

  useEffect(() => {
    void load();
  }, [load]);

  const [notSent, setNotSent] = useState<string | null>(null);
  // Which question is being spoken into. One microphone, so one at a time.
  const [speaking, setSpeaking] = useState<string | null>(null);
  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!quiz || speaking || submitting) return;
    setSubmitting(true);
    setNotSent(null);
    try {
      const responses = quiz.questions.map((q) => ({
        questionId: q.id,
        userAnswer: answers[q.id]?.text ?? '',
        selectedOptionIndex: answers[q.id]?.option,
      }));
      const res = await api.submitQuiz(quiz.id, responses);
      setQuiz(res.quiz);
    } catch (err) {
      setNotSent(err instanceof ApiError ? err.message : 'Your answers were not sent. They are still here, so try again.');
    } finally {
      setSubmitting(false);
    }
  }

  if (loading || !quiz) {
    return <div className="py-16 text-center text-sm">Loading quiz…</div>;
  }

  const completed = quiz.completedAt !== null;
  const answerMap = new Map(quiz.answers.map((a) => [a.questionId, a]));

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      <Link
        to="/app/quizzes"
        className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--ink-muted)] hover:text-[var(--ink)]"
      >
        <ArrowLeft size={14} />
        All quizzes
      </Link>

      {completed && (
        <MasteryStamp
          title={quiz.title}
          subtitle="Your review dates have been updated to match how well you recalled."
          reviewedCount={quiz.questions.length}
          scorePct={Math.round(quiz.scorePct ?? 0)}
          onContinue={() => navigate('/app')}
          actionLabel="Back to the cortex"
        />
      )}

      {!completed && (
        <div className="rounded-[20px] border border-[var(--border-soft)] bg-[var(--paper-elevated)] p-6 shadow-[var(--shadow-hard)]">
          <div className="flex items-center gap-2 text-xs font-semibold mb-2">
            <span className="px-2 py-0.5 rounded chip-on">
              {quiz.mode}
            </span>
            <span className="px-2 py-0.5 rounded bg-[var(--sand)]">{quiz.triggerType}</span>
            <span className="text-[var(--ink-muted)]">{quiz.folderName}</span>
          </div>
          <h1 className="font-display text-2xl text-[var(--ink)]">{quiz.title}</h1>
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-5">
        {quiz.questions.map((q, idx) => {
          const graded = answerMap.get(q.id);
          return (
            <div
              key={q.id}
              className="rounded-2xl border border-[var(--border-ink)] bg-[var(--paper-elevated)] p-5 space-y-3"
            >
              <div className="flex items-center justify-between gap-2 text-xs font-semibold tabular-nums">
                <span className="font-bold">
                  Q{idx + 1} · {q.type}
                </span>
                {graded && (
                  <span
                    className="inline-flex items-center gap-1 font-bold"
                    style={{ color: graded.passed ? 'var(--emerald)' : 'var(--vermilion)' }}
                  >
                    {graded.passed ? <CheckCircle2 size={14} /> : <XCircle size={14} />}
                    {graded.score}%
                  </span>
                )}
              </div>

              <p className="font-semibold text-base text-[var(--ink)]">{q.prompt}</p>

              {!completed ? (
                q.type === 'mcq' && q.options ? (
                  <div className="space-y-2">
                    {q.options.map((opt, optIdx) => {
                      const picked = answers[q.id]?.option === optIdx;
                      return (
                        <button
                          key={opt}
                          type="button"
                          onClick={() =>
                            setAnswers((prev) => ({
                              ...prev,
                              [q.id]: { text: opt, option: optIdx },
                            }))
                          }
                          className="w-full text-left px-3.5 py-2.5 rounded-xl border text-sm cursor-pointer transition-colors"
                          style={{
                            borderColor: picked ? 'var(--border-ink)' : 'var(--border-soft)',
                            backgroundColor: picked ? 'var(--lime)' : 'var(--paper)',
                            color: picked ? 'var(--lime-ink)' : 'var(--ink)',
                          }}
                        >
                          {opt}
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <>
                  <textarea
                    rows={3}
                    maxLength={8000}
                    aria-label={`Your answer to question ${idx + 1}`}
                    value={answers[q.id]?.text ?? ''}
                    onChange={(e) =>
                      setAnswers((prev) => ({ ...prev, [q.id]: { text: e.target.value } }))
                    }
                    placeholder="Write your recall / interview explanation clearly…"
                    className="w-full rounded-xl border border-[var(--border-soft)] bg-[var(--paper)] p-3 text-sm"
                  />
                  <SpokenAnswer
                    disabled={submitting || (speaking !== null && speaking !== q.id)}
                    id={q.id}
                    onBusy={setSpeaking}
                    onText={(change) => setAnswers((prev) => ({ ...prev, [q.id]: { text: change(prev[q.id]?.text ?? '') } }))}
                  />
                  </>
                )
              ) : (
                graded && (
                  <div className="space-y-2 pt-2 border-t border-[var(--border-soft)] text-sm">
                    <div className="text-xs text-[var(--ink-muted)]">
                      <strong>Your answer:</strong> {graded.userAnswer || '(blank)'}
                    </div>
                    <div className="rounded-xl bg-[var(--cobalt-soft)] p-3 text-xs">
                      <strong className="text-[var(--cobalt)]">Rubric feedback:</strong>{' '}
                      {graded.feedback}
                    </div>
                    <div className="rounded-xl bg-[var(--paper)] border border-[var(--border-soft)] p-3 text-xs">
                      <strong>Model answer:</strong> {q.modelAnswer}
                    </div>
                  </div>
                )
              )}
            </div>
          );
        })}

        {!completed && (
          <>
            <button type="submit" disabled={submitting || speaking !== null} className="btn-lime w-full py-3.5 text-base">
              {speaking ? 'Finish speaking first' : submitting ? 'Checking…' : 'Check my answers'}
            </button>
            {submitting && <Making work="grade" label="Reading all your answers." />}
            {notSent && (
              <p role="alert" className="mind-error">
                {notSent}
              </p>
            )}
          </>
        )}
      </form>
    </div>
  );
}

function SpokenAnswer({ id, disabled, onBusy, onText }: { id: string; disabled: boolean; onBusy: (id: string | null) => void; onText: (change: (before: string) => string) => void }) {
  const busy = useCallback((on: boolean) => onBusy(on ? id : null), [id, onBusy]);
  return <SpeakButton onText={onText} onBusy={busy} max={8000} disabled={disabled} />;
}
