import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  Check,
  Clock,
  ExternalLink,
  FileCheck2,
  Film,
  Flame,
  Plus,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import type {
  CardDTO,
  FolderWithHealth,
  NoteDTO,
  QuizSessionDTO,
  RetentionHistoryPoint,
  SourceDTO,
} from '../../shared/types';
import { FolderRetentionChart } from '../components/FolderRetentionChart';
import { MarkdownView } from '../components/MarkdownView';
import { api, ApiError } from '../lib/api';

function fmtTs(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function FolderDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();

  const [folder, setFolder] = useState<FolderWithHealth | null>(null);
  const [notes, setNotes] = useState<NoteDTO[]>([]);
  const [sources, setSources] = useState<SourceDTO[]>([]);
  const [cards, setCards] = useState<CardDTO[]>([]);
  const [quizzes, setQuizzes] = useState<QuizSessionDTO[]>([]);
  const [retentionHistory, setRetentionHistory] = useState<RetentionHistoryPoint[]>([]);
  const [decayThresholdPct, setDecayThresholdPct] = useState(75);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<'notes' | 'videos' | 'cards'>('notes');
  const [banner, setBanner] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  // User Note Editor State + Autosave
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [noteTitle, setNoteTitle] = useState('');
  const [noteBody, setNoteBody] = useState('');
  const [savingNote, setSavingNote] = useState(false);
  const [autosaveState, setAutosaveState] = useState<'idle' | 'saving' | 'saved' | 'draft'>('idle');
  const [verifying, setVerifying] = useState(false);
  const [reexplainingCardId, setReexplainingCardId] = useState<string | null>(null);

  // Video & Transcript Watcher State
  const [ytUrl, setYtUrl] = useState('');
  const [watchingYt, setWatchingYt] = useState(false);
  const [showTranscript, setShowTranscript] = useState(false);
  const [trTitle, setTrTitle] = useState('');
  const [trText, setTrText] = useState('');
  const [uploadingClip, setUploadingClip] = useState(false);

  // Manual Card State
  const [cardFront, setCardFront] = useState('');
  const [cardBack, setCardBack] = useState('');
  const [cardType, setCardType] = useState<'recall' | 'interview' | 'scenario'>('recall');
  const [launchingQuiz, setLaunchingQuiz] = useState(false);

  const loadFolder = useCallback(async () => {
    if (!id) return;
    try {
      const [data, hist] = await Promise.all([
        api.getFolder(id),
        api.folderRetentionHistory(id).catch(() => null),
      ]);
      setFolder(data.folder);
      setNotes(data.notes);
      setSources(data.sources);
      setCards(data.cards);
      setQuizzes(data.quizzes);
      if (hist) {
        setRetentionHistory(hist.history);
        setDecayThresholdPct(hist.decayThresholdPct);
      }
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    void loadFolder();
  }, [loadFolder]);

  // Restore unsaved new-note draft from localStorage on folder open
  useEffect(() => {
    if (!id || editingNoteId) return;
    try {
      const raw = localStorage.getItem(`lockin_note_draft_${id}`);
      if (!raw) return;
      const parsed = JSON.parse(raw) as { title?: string; body?: string };
      if (parsed.title || parsed.body) {
        setNoteTitle(parsed.title ?? '');
        setNoteBody(parsed.body ?? '');
        setAutosaveState('draft');
      }
    } catch {
      // ignore corrupted draft
    }
  }, [id, editingNoteId]);

  // Debounced Markdown autosave: saves existing notes to D1 every 1.2s, or persists new drafts locally
  useEffect(() => {
    if (!id) return;
    if (!editingNoteId) {
      if (!noteTitle.trim() && !noteBody.trim()) return;
      const timer = window.setTimeout(() => {
        try {
          localStorage.setItem(
            `lockin_note_draft_${id}`,
            JSON.stringify({ title: noteTitle, body: noteBody }),
          );
          setAutosaveState('draft');
        } catch {
          // ignore storage quota errors
        }
      }, 600);
      return () => window.clearTimeout(timer);
    }

    const existing = notes.find((n) => n.id === editingNoteId);
    if (
      !existing ||
      !noteTitle.trim() ||
      (existing.title === noteTitle.trim() && existing.contentMd === noteBody)
    ) {
      return;
    }

    setAutosaveState('saving');
    const timer = window.setTimeout(() => {
      void api
        .updateNote(editingNoteId, {
          folderId: id,
          title: noteTitle.trim(),
          contentMd: noteBody,
        })
        .then((res) => {
          setNotes((prev) => prev.map((n) => (n.id === res.note.id ? res.note : n)));
          setAutosaveState('saved');
        })
        .catch(() => {
          setAutosaveState('idle');
        });
    }, 1200);
    return () => window.clearTimeout(timer);
  }, [id, editingNoteId, noteTitle, noteBody, notes]);

  // Poll automatically whenever any video source is in "queued" or "watching" state
  const hasActiveJob = sources.some((s) => s.status === 'queued' || s.status === 'watching');
  useEffect(() => {
    if (!hasActiveJob) return;
    const timer = window.setInterval(() => {
      void loadFolder();
    }, 3500);
    return () => window.clearInterval(timer);
  }, [hasActiveJob, loadFolder]);

  async function handleSaveNote(e: FormEvent) {
    e.preventDefault();
    if (!id || !noteTitle.trim()) return;
    setSavingNote(true);
    setBanner(null);
    try {
      if (editingNoteId) {
        await api.updateNote(editingNoteId, {
          folderId: id,
          title: noteTitle.trim(),
          contentMd: noteBody,
        });
      } else {
        await api.createNote(id, { title: noteTitle.trim(), contentMd: noteBody });
      }
      setEditingNoteId(null);
      setNoteTitle('');
      setNoteBody('');
      setAutosaveState('idle');
      try {
        localStorage.removeItem(`lockin_note_draft_${id}`);
      } catch {
        // ignore
      }
      setBanner({ kind: 'ok', text: 'Note saved to your folder.' });
      await loadFolder();
    } catch (err) {
      setBanner({ kind: 'err', text: err instanceof ApiError ? err.message : 'Save failed' });
    } finally {
      setSavingNote(false);
    }
  }

  async function handleVerifyNotes() {
    if (!id || verifying) return;
    setVerifying(true);
    setBanner(null);
    try {
      const res = await api.verifyFolderNotes(id);
      setBanner({
        kind: 'ok',
        text: `AI-verified reference updated (${res.correctionsCount} corrections flagged, ${res.proposedCardsCount} cards proposed for approval).`,
      });
      await loadFolder();
    } catch (err) {
      setBanner({ kind: 'err', text: err instanceof ApiError ? err.message : 'Verification failed' });
    } finally {
      setVerifying(false);
    }
  }

  async function handleWatchYouTube(e: FormEvent) {
    e.preventDefault();
    if (!id || !ytUrl.trim()) return;
    setWatchingYt(true);
    setBanner(null);
    try {
      const res = await api.addYouTubeSource(id, { url: ytUrl.trim() });
      setYtUrl('');
      setBanner({
        kind: 'ok',
        text: res.cached
          ? 'Instant cache hit ($0 quota)! Video breakdown & proposed cards imported.'
          : 'Gemini is watching the video frames & transcript now. Breakdown will appear automatically.',
      });
      await loadFolder();
    } catch (err) {
      setBanner({ kind: 'err', text: err instanceof ApiError ? err.message : 'Video ingest failed' });
    } finally {
      setWatchingYt(false);
    }
  }

  async function handleAddTranscript(e: FormEvent) {
    e.preventDefault();
    if (!id || !trTitle.trim() || !trText.trim()) return;
    setWatchingYt(true);
    setBanner(null);
    try {
      await api.addTranscriptSource(id, { title: trTitle.trim(), transcript: trText.trim() });
      setTrTitle('');
      setTrText('');
      setShowTranscript(false);
      setBanner({ kind: 'ok', text: 'Transcript analyzed and imported into folder!' });
      await loadFolder();
    } catch (err) {
      setBanner({ kind: 'err', text: err instanceof ApiError ? err.message : 'Transcript failed' });
    } finally {
      setWatchingYt(false);
    }
  }

  async function handleUploadClip(file: File | null) {
    if (!id || !file) return;
    setUploadingClip(true);
    setBanner(null);
    try {
      await api.uploadVideoClip(id, file);
      setBanner({ kind: 'ok', text: 'Clip uploaded — Gemini is watching frames & audio now.' });
      await loadFolder();
    } catch (err) {
      setBanner({ kind: 'err', text: err instanceof ApiError ? err.message : 'Upload failed' });
    } finally {
      setUploadingClip(false);
    }
  }

  async function handleAddCard(e: FormEvent) {
    e.preventDefault();
    if (!id || !cardFront.trim() || !cardBack.trim()) return;
    await api.createCard(id, {
      cardType,
      frontMd: cardFront.trim(),
      backMd: cardBack.trim(),
    });
    setCardFront('');
    setCardBack('');
    await loadFolder();
  }

  async function handleApproveCards(cardIds: string[]) {
    if (cardIds.length === 0) return;
    await api.approveCards(cardIds);
    setBanner({ kind: 'ok', text: `Approved ${cardIds.length} card(s) into your active FSRS queue.` });
    await loadFolder();
  }

  async function handleReexplainCard(cardId: string) {
    if (reexplainingCardId) return;
    setReexplainingCardId(cardId);
    setBanner(null);
    try {
      const res = await api.reexplainCard(cardId);
      setCards((prev) => prev.map((c) => (c.id === res.card.id ? res.card : c)));
      setBanner({
        kind: 'ok',
        text: res.usedAi
          ? 'Card rewritten with a simpler AI mental model and leech flag cleared.'
          : 'Card simplified. Add a Gemini API key in Settings for AI-generated analogies.',
      });
    } catch (err) {
      setBanner({ kind: 'err', text: err instanceof ApiError ? err.message : 'Re-explain failed' });
    } finally {
      setReexplainingCardId(null);
    }
  }

  async function handleStartQuiz(mode: 'recall' | 'interview' | 'hackathon') {
    if (!id) return;
    setLaunchingQuiz(true);
    try {
      const res = await api.generateQuiz({
        folderId: id,
        mode,
        triggerType: 'weekly',
        questionCount: 6,
      });
      navigate(`/app/quizzes/${res.quiz.id}`);
    } catch (err) {
      setBanner({ kind: 'err', text: err instanceof ApiError ? err.message : 'Quiz error' });
      setLaunchingQuiz(false);
    }
  }

  if (loading) {
    return <div className="py-16 text-center text-sm">Loading folder…</div>;
  }
  if (!folder) {
    return (
      <div className="py-16 text-center">
        <p className="mb-4">Folder not found.</p>
        <Link to="/app" className="btn-lime">
          Back to Radar
        </Link>
      </div>
    );
  }

  const userNotes = notes.filter((n) => n.authorType === 'user');
  const aiNotes = notes.filter((n) => n.authorType === 'ai_verified');
  const pendingCards = cards.filter((c) => c.status === 'pending_approval');
  const activeCards = cards.filter((c) => c.status !== 'pending_approval');

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <Link
            to="/app"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--ink-muted)] hover:text-[var(--ink)] mb-2"
          >
            <ArrowLeft size={14} />
            Back to Radar
          </Link>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="font-display text-2xl sm:text-3xl text-[var(--ink)]">{folder.name}</h1>
            <span
              className="text-xs font-bold tabular-nums px-2.5 py-1 rounded-full border border-[var(--border-ink)]"
              style={{
                backgroundColor:
                  folder.meanRetrievability >= 85
                    ? 'var(--lime)'
                    : folder.meanRetrievability >= 70
                      ? 'var(--sand-deep)'
                      : 'var(--vermilion)',
                color: folder.meanRetrievability < 70 ? 'var(--paper-pure)' : 'var(--ink)',
              }}
            >
              {folder.meanRetrievability}% Retention
            </span>
          </div>
          {folder.description && (
            <p className="text-sm text-[var(--ink-muted)] mt-1">{folder.description}</p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <Link to={`/app/drill?folderId=${folder.id}`} className="btn-lime text-xs py-2.5 px-4">
            <Flame size={15} />
            Drill Folder ({folder.dueCards} due)
          </Link>
          <button
            type="button"
            disabled={launchingQuiz}
            onClick={() => void handleStartQuiz('interview')}
            className="btn-ink text-xs py-2.5 px-4"
          >
            <Sparkles size={14} />
            {launchingQuiz ? 'Building Quiz…' : 'Weekly Interview Quiz'}
          </button>
          <button
            type="button"
            disabled={launchingQuiz}
            onClick={() => void handleStartQuiz('hackathon')}
            className="btn-ghost text-xs py-2.5 px-3.5"
          >
            Hackathon Scenario
          </button>
        </div>
      </div>

      {banner && (
        <div
          role="status"
          className="rounded-xl border px-4 py-3 text-sm font-medium"
          style={{
            borderColor: banner.kind === 'err' ? 'var(--vermilion)' : 'var(--border-ink)',
            backgroundColor: banner.kind === 'err' ? 'var(--vermilion-soft)' : 'var(--lime)',
            color: banner.kind === 'err' ? 'var(--vermilion)' : 'var(--lime-ink)',
          }}
        >
          {banner.text}
        </div>
      )}

      {/* Folder 14-Day Retention Trend Chart */}
      {retentionHistory.length > 0 && (
        <FolderRetentionChart history={retentionHistory} thresholdPct={decayThresholdPct} />
      )}

      {/* Pending AI Cards Approval Strip */}
      {pendingCards.length > 0 && (
        <div className="rounded-2xl border-2 border-[var(--cobalt)] bg-[var(--cobalt-soft)] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="text-sm">
            <strong className="text-[var(--cobalt)]">
              {pendingCards.length} AI-proposed card{pendingCards.length === 1 ? '' : 's'}
            </strong>{' '}
            extracted from your videos & notes are waiting for your approval before entering FSRS.
          </div>
          <div className="flex gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setTab('cards')}
              className="btn-ghost text-xs py-2 px-3"
            >
              Review individually
            </button>
            <button
              type="button"
              onClick={() => void handleApproveCards(pendingCards.map((c) => c.id))}
              className="btn-lime text-xs py-2 px-3.5"
            >
              <Check size={14} />
              Approve all
            </button>
          </div>
        </div>
      )}

      {/* Section Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-soft)] pb-3">
        <div className="flex gap-2">
          {(
            [
              { id: 'notes' as const, label: `Dual-Layer Notes (${notes.length})` },
              { id: 'videos' as const, label: `Videos & Sources (${sources.length})` },
              {
                id: 'cards' as const,
                label: `Cards (${activeCards.length}${pendingCards.length ? ` + ${pendingCards.length} pending` : ''})`,
              },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`px-3.5 py-2 rounded-xl text-xs sm:text-sm font-semibold cursor-pointer border transition-colors ${
                tab === t.id
                  ? 'bg-[var(--ink)] text-[var(--lime)] border-[var(--border-ink)]'
                  : 'bg-[var(--paper-elevated)] text-[var(--ink-muted)] border-[var(--border-soft)] hover:border-[var(--border-ink)]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
        {quizzes.length > 0 && (
          <Link
            to={`/app/quizzes/${quizzes[0].id}`}
            className="text-xs font-semibold text-[var(--cobalt)] hover:underline"
          >
            Open last quiz ({quizzes[0].scorePct !== null ? `${quizzes[0].scorePct}%` : 'In progress'})
          </Link>
        )}
      </div>

      {/* TAB 1: DUAL-LAYER NOTES (User Notes Left | AI-Verified Notes Right) */}
      {tab === 'notes' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
          {/* LEFT: USER NOTES */}
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-lg text-[var(--ink)]">Your Notes</h2>
              <span className="text-xs font-semibold px-2 py-0.5 rounded bg-[var(--sand)] text-[var(--ink-muted)]">
                Written by you
              </span>
            </div>

            <form
              onSubmit={handleSaveNote}
              className="rounded-2xl border-1.5 border-[var(--border-ink)] bg-[var(--paper-elevated)] p-4 space-y-3 shadow-[var(--shadow-card)]"
            >
              <input
                type="text"
                required
                value={noteTitle}
                onChange={(e) => setNoteTitle(e.target.value)}
                placeholder="Note title (e.g. Dijkstra vs Bellman-Ford)"
                className="w-full rounded-xl border border-[var(--border-soft)] bg-[var(--paper)] px-3 py-2 text-sm font-semibold"
              />
              <textarea
                rows={6}
                required
                value={noteBody}
                onChange={(e) => setNoteBody(e.target.value)}
                placeholder="Write what you learned in Markdown (code blocks, bullet points, mental models)…"
                className="w-full rounded-xl border border-[var(--border-soft)] bg-[var(--paper)] px-3 py-2.5 text-sm font-mono resize-y"
              />
              <div className="flex items-center justify-between gap-2">
                {editingNoteId ? (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingNoteId(null);
                        setNoteTitle('');
                        setNoteBody('');
                        setAutosaveState('idle');
                      }}
                      className="btn-ghost text-xs py-2 px-3"
                    >
                      Done editing
                    </button>
                    <span className="text-xs text-[var(--ink-subtle)]">
                      {autosaveState === 'saving'
                        ? 'Autosaving…'
                        : autosaveState === 'saved'
                          ? 'Autosaved'
                          : 'Autosave active'}
                    </span>
                  </div>
                ) : (
                  <span className="text-xs text-[var(--ink-subtle)]">
                    {autosaveState === 'draft'
                      ? 'Draft autosaved locally'
                      : 'Markdown supported · Drafts autosave'}
                  </span>
                )}
                <button type="submit" disabled={savingNote} className="btn-lime text-xs py-2 px-4">
                  <Plus size={14} />
                  {savingNote ? 'Saving…' : editingNoteId ? 'Update note' : 'Save note'}
                </button>
              </div>
            </form>

            {userNotes.map((n) => (
              <article
                key={n.id}
                className="rounded-2xl border border-[var(--border-soft)] bg-[var(--paper-elevated)] p-5"
              >
                <div className="flex items-start justify-between gap-2 mb-2">
                  <h3 className="font-bold text-base text-[var(--ink)]">{n.title}</h3>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingNoteId(n.id);
                        setNoteTitle(n.title);
                        setNoteBody(n.contentMd);
                      }}
                      className="text-xs font-medium px-2 py-1 rounded bg-[var(--sand)] hover:bg-[var(--sand-deep)] cursor-pointer"
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await api.deleteNote(n.id);
                        await loadFolder();
                      }}
                      aria-label="Delete note"
                      className="p-1 text-[var(--ink-subtle)] hover:text-[var(--vermilion)] cursor-pointer"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
                <MarkdownView content={n.contentMd} />
              </article>
            ))}
          </div>

          {/* RIGHT: AI-VERIFIED REFERENCE NOTES */}
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <h2 className="font-display text-lg text-[var(--ink)]">AI-Verified Notes</h2>
                <span className="inline-flex items-center gap-1 text-xs font-bold px-2 py-0.5 rounded bg-[var(--cobalt)] text-[var(--paper-pure)]">
                  <FileCheck2 size={11} />
                  Verified layer
                </span>
              </div>
              <button
                type="button"
                disabled={verifying}
                onClick={() => void handleVerifyNotes()}
                className="btn-ink text-xs py-2 px-3.5"
              >
                <Sparkles size={13} />
                {verifying ? 'Verifying…' : 'Verify & Synthesize'}
              </button>
            </div>

            {aiNotes.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-[var(--cobalt)] bg-[var(--cobalt-soft)] p-6 text-sm text-[var(--ink-muted)]">
                Click <strong>Verify &amp; Synthesize</strong> (or watch a YouTube video) to
                generate a clean, fact-checked AI reference note alongside your own notes—complete
                with misconception corrections and interview traps.
              </div>
            ) : (
              aiNotes.map((n) => (
                <article
                  key={n.id}
                  className="rounded-2xl border-2 border-[var(--cobalt)] bg-[var(--paper-elevated)] p-5 shadow-[var(--shadow-card)]"
                >
                  <div className="flex items-center justify-between gap-2 mb-3 pb-2 border-b border-[var(--border-soft)]">
                    <h3 className="font-bold text-base text-[var(--cobalt)]">{n.title}</h3>
                    <button
                      type="button"
                      onClick={async () => {
                        await api.deleteNote(n.id);
                        await loadFolder();
                      }}
                      aria-label="Delete AI note"
                      className="p-1 text-[var(--ink-subtle)] hover:text-[var(--vermilion)] cursor-pointer"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                  <MarkdownView content={n.contentMd} />
                </article>
              ))
            )}
          </div>
        </div>
      )}

      {/* TAB 2: AI VIDEO WATCHER & SOURCES */}
      {tab === 'videos' && (
        <div className="space-y-6">
          <div className="rounded-3xl border-2 border-[var(--border-ink)] bg-[var(--paper-elevated)] p-5 sm:p-6 shadow-[var(--shadow-hard)] space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-display text-lg text-[var(--ink)]">
                  AI Video Watcher (Visual Frames + Transcript)
                </h2>
                <p className="text-xs text-[var(--ink-muted)]">
                  Paste any public YouTube lecture or upload a clip. Gemini 3.8 Flash watches the
                  diagrams, code, and speech, then imports key moments + recall cards directly into
                  this folder.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowTranscript((v) => !v)}
                className="btn-ghost text-xs py-1.5 px-3"
              >
                {showTranscript ? 'Hide transcript paste' : 'Paste transcript fallback'}
              </button>
            </div>

            <form onSubmit={handleWatchYouTube} className="flex flex-col sm:flex-row gap-2.5">
              <input
                type="url"
                required
                value={ytUrl}
                onChange={(e) => setYtUrl(e.target.value)}
                placeholder="https://www.youtube.com/watch?v=..."
                className="flex-1 rounded-xl border border-[var(--border-ink)] bg-[var(--paper)] px-3.5 py-2.5 text-sm"
              />
              <button type="submit" disabled={watchingYt} className="btn-lime text-sm px-5 py-2.5">
                <Film size={15} />
                {watchingYt ? 'Sending to Gemini…' : 'Watch & Extract'}
              </button>
              <label className="btn-ghost text-sm px-4 py-2.5 cursor-pointer">
                <Upload size={15} />
                <span>{uploadingClip ? 'Uploading…' : 'Upload Clip'}</span>
                <input
                  type="file"
                  accept="video/mp4,video/webm,video/quicktime"
                  className="hidden"
                  onChange={(e) => void handleUploadClip(e.target.files?.[0] ?? null)}
                />
              </label>
            </form>

            {showTranscript && (
              <form
                onSubmit={handleAddTranscript}
                className="pt-4 border-t border-[var(--border-soft)] space-y-2.5"
              >
                <input
                  type="text"
                  required
                  value={trTitle}
                  onChange={(e) => setTrTitle(e.target.value)}
                  placeholder="Private lecture / Reel / article title"
                  className="w-full rounded-xl border border-[var(--border-soft)] bg-[var(--paper)] px-3 py-2 text-sm"
                />
                <textarea
                  rows={4}
                  required
                  value={trText}
                  onChange={(e) => setTrText(e.target.value)}
                  placeholder="Paste transcript or lecture text (for private/age-gated videos)…"
                  className="w-full rounded-xl border border-[var(--border-soft)] bg-[var(--paper)] p-3 text-sm"
                />
                <button type="submit" disabled={watchingYt} className="btn-ink text-xs py-2 px-4">
                  Extract from Transcript
                </button>
              </form>
            )}
          </div>

          {/* Sources List */}
          {sources.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-[var(--border-ink)] p-8 text-center text-sm text-[var(--ink-muted)]">
              No videos watched in this folder yet. Paste a YouTube link above to test it.
            </div>
          ) : (
            <div className="space-y-4">
              {sources.map((src) => (
                <article
                  key={src.id}
                  className="rounded-2xl border-1.5 border-[var(--border-ink)] bg-[var(--paper-elevated)] p-5 shadow-[var(--shadow-card)]"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2 mb-3">
                    <div>
                      <div className="flex items-center gap-2 mb-1">
                        <span
                          className="text-xs font-bold px-2 py-0.5 rounded"
                          style={{
                            backgroundColor:
                              src.status === 'ready'
                                ? 'var(--lime)'
                                : src.status === 'failed'
                                  ? 'var(--vermilion)'
                                  : 'var(--sand-deep)',
                            color: src.status === 'failed' ? 'var(--paper-pure)' : 'var(--ink)',
                          }}
                        >
                          {src.status}
                        </span>
                        {src.channelName && (
                          <span className="text-xs text-[var(--ink-muted)]">{src.channelName}</span>
                        )}
                      </div>
                      <h3 className="font-display text-lg text-[var(--ink)]">{src.title}</h3>
                    </div>

                    {src.url && (
                      <a
                        href={src.url}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--cobalt)] hover:underline"
                      >
                        <ExternalLink size={13} />
                        Open video
                      </a>
                    )}
                  </div>

                  {src.errorMessage && (
                    <p className="text-xs text-[var(--vermilion)] mb-3">
                      Error: {src.errorMessage} (your daily quota was automatically refunded)
                    </p>
                  )}

                  {src.summaryMd && <MarkdownView content={src.summaryMd} className="mb-4" />}

                  {src.keyMoments.length > 0 && (
                    <div className="space-y-2 mb-4">
                      <div className="text-xs font-bold text-[var(--ink-subtle)]">
                        Timestamped key moments
                      </div>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                        {src.keyMoments.map((m, idx) => {
                          const tsUrl = src.url
                            ? `${src.url}${src.url.includes('?') ? '&' : '?'}t=${m.timestampSec}s`
                            : null;
                          return (
                            <div
                              key={`${src.id}-m-${idx}`}
                              className="rounded-xl border border-[var(--border-soft)] bg-[var(--paper)] p-3"
                            >
                              <div className="flex items-center justify-between gap-2 mb-1">
                                <span className="font-semibold text-xs text-[var(--ink)]">
                                  {m.label}
                                </span>
                                {tsUrl ? (
                                  <a
                                    href={tsUrl}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="inline-flex items-center gap-1 font-mono text-[11px] font-bold px-2 py-0.5 rounded bg-[var(--ink)] text-[var(--lime)]"
                                  >
                                    <Clock size={10} />
                                    {fmtTs(m.timestampSec)}
                                  </a>
                                ) : (
                                  <span className="font-mono text-[11px] text-[var(--ink-muted)]">
                                    {fmtTs(m.timestampSec)}
                                  </span>
                                )}
                              </div>
                              <p className="text-xs text-[var(--ink-muted)]">{m.concept}</p>
                              {m.visualDetail && (
                                <p className="text-xs font-medium text-[var(--cobalt)] mt-1">
                                  On screen: {m.visualDetail}
                                </p>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {src.formulasOrCode.length > 0 && (
                    <div className="space-y-2">
                      <div className="text-xs font-bold text-[var(--ink-subtle)]">
                        Extracted code, formulas &amp; patterns
                      </div>
                      {src.formulasOrCode.map((fc, idx) => (
                        <div
                          key={`${src.id}-f-${idx}`}
                          className="rounded-xl bg-[var(--code-bg)] text-[var(--code-fg)] p-3 text-xs overflow-x-auto"
                        >
                          <div className="text-[var(--lime)] font-bold mb-1">
                            {fc.title} ({fc.kind})
                          </div>
                          <pre className="m-0 whitespace-pre-wrap font-mono">{fc.content}</pre>
                        </div>
                      ))}
                    </div>
                  )}
                </article>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 3: CARDS & APPROVAL GATE */}
      {tab === 'cards' && (
        <div className="space-y-6">
          {pendingCards.length > 0 && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-lg text-[var(--cobalt)]">
                  Pending Approval ({pendingCards.length})
                </h2>
                <button
                  type="button"
                  onClick={() => void handleApproveCards(pendingCards.map((c) => c.id))}
                  className="btn-lime text-xs py-2 px-4"
                >
                  Approve all into FSRS
                </button>
              </div>
              {pendingCards.map((c) => (
                <div
                  key={c.id}
                  className="rounded-2xl border-2 border-[var(--cobalt)] bg-[var(--paper-elevated)] p-4 flex flex-col sm:flex-row sm:items-start justify-between gap-4"
                >
                  <div className="space-y-1.5 flex-1">
                    <span className="text-xs font-bold px-2 py-0.5 rounded bg-[var(--cobalt-soft)] text-[var(--cobalt)]">
                      {c.cardType}
                    </span>
                    <div className="font-semibold text-sm text-[var(--ink)]">{c.frontMd}</div>
                    <div className="text-xs text-[var(--ink-muted)]">{c.backMd}</div>
                  </div>
                  <div className="flex gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => void handleApproveCards([c.id])}
                      className="btn-lime text-xs py-1.5 px-3"
                    >
                      Approve
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await api.deleteCard(c.id);
                        await loadFolder();
                      }}
                      className="btn-ghost text-xs py-1.5 px-3"
                    >
                      Dismiss
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Add Custom Card */}
          <form
            onSubmit={handleAddCard}
            className="rounded-2xl border-1.5 border-[var(--border-ink)] bg-[var(--paper-elevated)] p-5 space-y-3"
          >
            <div className="flex items-center justify-between">
              <h2 className="font-display text-base">Add Atomic Recall Card</h2>
              <select
                value={cardType}
                onChange={(e) => setCardType(e.target.value as 'recall' | 'interview' | 'scenario')}
                className="rounded-lg border border-[var(--border-soft)] bg-[var(--paper)] px-2.5 py-1 text-xs font-semibold"
              >
                <option value="recall">Recall</option>
                <option value="interview">Interview</option>
                <option value="scenario">Scenario</option>
              </select>
            </div>
            <input
              type="text"
              required
              value={cardFront}
              onChange={(e) => setCardFront(e.target.value)}
              placeholder="Prompt / Question (what should you recall without peeking?)"
              className="w-full rounded-xl border border-[var(--border-soft)] bg-[var(--paper)] px-3 py-2 text-sm"
            />
            <textarea
              rows={3}
              required
              value={cardBack}
              onChange={(e) => setCardBack(e.target.value)}
              placeholder="Canonical answer & key mechanism…"
              className="w-full rounded-xl border border-[var(--border-soft)] bg-[var(--paper)] px-3 py-2 text-sm"
            />
            <button type="submit" className="btn-lime text-xs py-2 px-4">
              <Plus size={14} />
              Add card to FSRS
            </button>
          </form>

          {/* Active Cards */}
          <div className="space-y-2.5">
            <h2 className="font-display text-base">Active FSRS Cards ({activeCards.length})</h2>
            {activeCards.map((c) => (
              <div
                key={c.id}
                className="rounded-2xl border border-[var(--border-soft)] bg-[var(--paper-elevated)] p-4 flex items-start justify-between gap-3"
              >
                <div className="space-y-1 flex-1">
                  <div className="flex items-center gap-2 text-xs font-semibold tabular-nums">
                    <span className="px-2 py-0.5 rounded bg-[var(--sand)]">{c.cardType}</span>
                    <span>R: {c.retrievability}%</span>
                    <span>Reps: {c.reps}</span>
                    {c.status === 'leech' && (
                      <span className="text-[var(--vermilion)] font-bold">Leech</span>
                    )}
                  </div>
                  <div className="font-semibold text-sm text-[var(--ink)]">{c.frontMd}</div>
                  <div className="text-xs text-[var(--ink-muted)]">{c.backMd}</div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    disabled={reexplainingCardId === c.id}
                    onClick={() => void handleReexplainCard(c.id)}
                    className={`inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-1.5 rounded-lg border cursor-pointer transition-colors ${
                      c.status === 'leech'
                        ? 'border-[var(--vermilion)] bg-[var(--vermilion-soft)] text-[var(--vermilion)] hover:bg-[var(--vermilion)] hover:text-[var(--paper-pure)]'
                        : 'border-[var(--border-soft)] bg-[var(--paper)] text-[var(--cobalt)] hover:border-[var(--cobalt)]'
                    }`}
                    title="Rewrite this card with a simpler mental model"
                  >
                    <Sparkles size={12} />
                    {reexplainingCardId === c.id
                      ? 'Simplifying…'
                      : c.status === 'leech'
                        ? 'Re-explain simply'
                        : 'Simplify'}
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      await api.deleteCard(c.id);
                      await loadFolder();
                    }}
                    aria-label="Delete card"
                    className="p-1.5 text-[var(--ink-subtle)] hover:text-[var(--vermilion)] cursor-pointer"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
