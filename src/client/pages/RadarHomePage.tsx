import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { motion, useReducedMotion } from 'motion/react';
import {
  AlertTriangle,
  Flame,
  FolderPlus,
  Layers,
  Sparkles,
  Zap,
} from 'lucide-react';
import { DOMAINS, type DomainId } from '../../shared/brand';
import type { RadarSummary } from '../../shared/types';
import { KineticButton } from '../components/KineticButton';
import { LockinMascot } from '../components/LockinMascot';
import { api } from '../lib/api';

function retentionTone(pct: number): { bg: string; text: string; ring: string; label: string } {
  if (pct >= 85) {
    return { bg: 'var(--lime)', text: 'var(--lime-ink)', ring: 'var(--emerald)', label: 'Locked' };
  }
  if (pct >= 70) {
    return { bg: 'var(--sand-deep)', text: 'var(--ink)', ring: 'var(--amber)', label: 'Drifting' };
  }
  return {
    bg: 'var(--vermilion)',
    text: 'var(--paper-pure)',
    ring: 'var(--vermilion)',
    label: 'Decaying',
  };
}

function RetentionRing({ pct, color, reduce }: { pct: number; color: string; reduce: boolean }) {
  const r = 16;
  const circ = 2 * Math.PI * r;
  const dashOffset = circ * (1 - Math.max(0, Math.min(100, pct)) / 100);
  return (
    <svg viewBox="0 0 40 40" width="38" height="38" className="shrink-0 -rotate-90" aria-hidden="true">
      <circle cx="20" cy="20" r={r} fill="none" stroke="var(--sand-deep)" strokeWidth="4" />
      <motion.circle
        cx="20"
        cy="20"
        r={r}
        fill="none"
        stroke={color}
        strokeWidth="4"
        strokeLinecap="round"
        strokeDasharray={circ}
        initial={reduce ? { strokeDashoffset: dashOffset } : { strokeDashoffset: circ }}
        animate={{ strokeDashoffset: dashOffset }}
        transition={{ duration: 0.65, ease: [0.23, 1, 0.32, 1] }}
      />
    </svg>
  );
}

export function RadarHomePage() {
  const navigate = useNavigate();
  const reduce = useReducedMotion();
  const [radar, setRadar] = useState<RadarSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [domainFilter, setDomainFilter] = useState<string>('all');
  const [showCreate, setShowCreate] = useState(false);
  const [newName, setNewName] = useState('');
  const [newDomain, setNewDomain] = useState<DomainId>('cs');
  const [newDesc, setNewDesc] = useState('');
  const [creating, setCreating] = useState(false);
  const [launchingDecay, setLaunchingDecay] = useState(false);

  const loadRadar = useCallback(async () => {
    try {
      const data = await api.radar();
      setRadar(data);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadRadar();
  }, [loadRadar]);

  // Press Space on Radar Home (outside form inputs) to jump directly into Daily Drill
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      const target = e.target as HTMLElement | null;
      const inField =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.tagName === 'SELECT';
      if (inField) return;
      if (e.code === 'Space' && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        navigate('/app/drill');
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [navigate]);

  async function handleCreateFolder(e: FormEvent) {
    e.preventDefault();
    if (!newName.trim()) return;
    setCreating(true);
    try {
      const res = await api.createFolder({
        name: newName.trim(),
        domain: newDomain,
        description: newDesc.trim(),
      });
      setShowCreate(false);
      setNewName('');
      setNewDesc('');
      navigate(`/app/folders/${res.folder.id}`);
    } finally {
      setCreating(false);
    }
  }

  async function handleLaunchDecayQuiz(folderId?: string) {
    setLaunchingDecay(true);
    try {
      const res = await api.generateQuiz({
        folderId: folderId ?? null,
        mode: 'interview',
        triggerType: 'auto_decay',
        questionCount: 5,
      });
      navigate(`/app/quizzes/${res.quiz.id}`);
    } finally {
      setLaunchingDecay(false);
    }
  }

  if (loading || !radar) {
    return (
      <div className="py-16 text-center text-sm text-[var(--ink-muted)]">
        Loading forgetting-curve radar…
      </div>
    );
  }

  const visibleFolders =
    domainFilter === 'all'
      ? radar.folders
      : radar.folders.filter((f) => f.domain === domainFilter);

  const worstDecaying = radar.decayingFolders[0];

  return (
    <div className="space-y-8">
      {/* Drill-First Forgetting Curve Radar Banner */}
      <motion.section
        initial={reduce ? false : { opacity: 0, y: 14 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.35, ease: [0.23, 1, 0.32, 1] }}
        className="rounded-3xl border-2 border-[var(--border-ink)] bg-[var(--paper-elevated)] p-6 sm:p-7 shadow-[var(--shadow-hard-lg)]"
      >
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="flex items-start gap-4">
            <div className="hidden sm:block shrink-0 pt-1">
              <LockinMascot size={60} locked={radar.dueTotal === 0} />
            </div>
            <div>
              <div className="inline-flex items-center gap-2 text-xs font-bold px-2.5 py-1 rounded-lg bg-[var(--ink)] text-[var(--lime)] mb-3">
                <Zap size={13} />
                <span>FSRS-5 Forgetting-Curve Radar · Press Space to Drill</span>
              </div>
              <h1 className="font-display text-2xl sm:text-3xl text-[var(--ink)] mb-2">
                {radar.dueTotal > 0
                  ? `${radar.dueTotal} concept${radar.dueTotal === 1 ? '' : 's'} due before memory slips.`
                  : 'Memory curve is locked in for today.'}
              </h1>
              <p className="text-sm text-[var(--ink-muted)] max-w-xl">
                Drill first while recall is sharp, then drop new notes or YouTube videos into your
                folders.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <KineticButton to="/app/drill" size="md">
              <Flame size={15} className="inline mr-1" />
              {radar.dueTotal > 0 ? `Start Drill (${radar.dueTotal})` : 'Cram Drill'}
            </KineticButton>
            <button
              type="button"
              onClick={() => handleLaunchDecayQuiz(worstDecaying?.id)}
              disabled={launchingDecay}
              className="btn-ink px-4 py-3 text-sm"
            >
              <Sparkles size={15} />
              {launchingDecay ? 'Generating…' : 'Auto-Decay Quiz'}
            </button>
          </div>
        </div>

        {/* Crisp 4-metric strip */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-6 pt-5 border-t border-[var(--border-soft)]">
          <div className="rounded-2xl bg-[var(--paper)] border border-[var(--border-soft)] p-3.5">
            <div className="font-mono text-2xl font-bold text-[var(--ink)]">
              {radar.overallRetention}%
            </div>
            <div className="text-xs text-[var(--ink-muted)]">Mean retention</div>
          </div>
          <div className="rounded-2xl bg-[var(--paper)] border border-[var(--border-soft)] p-3.5">
            <div className="font-mono text-2xl font-bold text-[var(--ink)]">
              {radar.reviewedToday}
            </div>
            <div className="text-xs text-[var(--ink-muted)]">Reviewed today</div>
          </div>
          <div className="rounded-2xl bg-[var(--paper)] border border-[var(--border-soft)] p-3.5">
            <div className="font-mono text-2xl font-bold text-[var(--ink)]">
              {radar.streakDays}d
            </div>
            <div className="text-xs text-[var(--ink-muted)]">Active streak</div>
          </div>
          <div className="rounded-2xl bg-[var(--paper)] border border-[var(--border-soft)] p-3.5">
            <div className="font-mono text-2xl font-bold text-[var(--ink)]">
              {radar.quota.hasByokKey || radar.quota.plan === 'admin'
                ? 'Unlimited'
                : `${radar.quota.videoWatchesUsed}/${radar.quota.videoWatchesLimit}`}
            </div>
            <div className="text-xs text-[var(--ink-muted)]">Video watches today</div>
          </div>
        </div>
      </motion.section>

      {/* Auto-Decay Alert Banner when any folder is slipping */}
      {worstDecaying && (
        <motion.div
          initial={reduce ? false : { opacity: 0, scale: 0.98 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: 0.3, ease: [0.23, 1, 0.32, 1] }}
          className="rounded-2xl border-2 border-[var(--vermilion)] bg-[var(--vermilion-soft)] p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
        >
          <div className="flex items-start gap-3">
            <AlertTriangle size={20} className="text-[var(--vermilion)] shrink-0 mt-0.5" />
            <div>
              <div className="font-semibold text-sm text-[var(--ink)]">
                Decay alert: <span className="underline">{worstDecaying.name}</span> dropped to{' '}
                <span className="font-mono font-bold text-[var(--vermilion)]">
                  {worstDecaying.meanRetrievability}%
                </span>{' '}
                retention
              </div>
              <p className="text-xs text-[var(--ink-muted)] mt-0.5">
                {worstDecaying.dueCards} cards waiting · Taking a 5-minute recovery quiz refreshes
                your FSRS intervals automatically.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => handleLaunchDecayQuiz(worstDecaying.id)}
            disabled={launchingDecay}
            className="btn-vermilion text-xs py-2.5 px-4 shrink-0"
          >
            Recover {worstDecaying.name}
          </button>
        </motion.div>
      )}

      {/* Physical Folder-Tab Vault */}
      <section>
        <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
          <div>
            <h2 className="font-display text-xl sm:text-2xl text-[var(--ink)]">Topic Folders</h2>
            <p className="text-xs text-[var(--ink-muted)]">
              Each folder pairs your notes, AI-verified truth, watched videos, and FSRS cards.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowCreate((v) => !v)}
            className="btn-lime text-xs py-2.5 px-4"
          >
            <FolderPlus size={15} />
            New folder
          </button>
        </div>

        {/* Domain Filter Pills */}
        <div className="flex flex-wrap gap-2 mb-6">
          <button
            type="button"
            onClick={() => setDomainFilter('all')}
            className={`px-3 py-1.5 rounded-full text-xs font-semibold border cursor-pointer transition-colors ${
              domainFilter === 'all'
                ? 'bg-[var(--ink)] text-[var(--lime)] border-[var(--border-ink)]'
                : 'bg-[var(--paper-elevated)] text-[var(--ink-muted)] border-[var(--border-soft)] hover:border-[var(--border-ink)]'
            }`}
          >
            All ({radar.folders.length})
          </button>
          {DOMAINS.map((d) => {
            const count = radar.folders.filter((f) => f.domain === d.id).length;
            return (
              <button
                key={d.id}
                type="button"
                onClick={() => setDomainFilter(d.id)}
                className={`px-3 py-1.5 rounded-full text-xs font-semibold border cursor-pointer transition-colors ${
                  domainFilter === d.id
                    ? 'bg-[var(--ink)] text-[var(--lime)] border-[var(--border-ink)]'
                    : 'bg-[var(--paper-elevated)] text-[var(--ink-muted)] border-[var(--border-soft)] hover:border-[var(--border-ink)]'
                }`}
              >
                {d.label} ({count})
              </button>
            );
          })}
        </div>

        {/* Inline New Folder Form */}
        {showCreate && (
          <form
            onSubmit={handleCreateFolder}
            className="mb-6 rounded-2xl border-2 border-[var(--border-ink)] bg-[var(--paper-elevated)] p-5 shadow-[var(--shadow-hard)] grid grid-cols-1 sm:grid-cols-12 gap-3 items-end"
          >
            <div className="sm:col-span-4">
              <label className="block text-xs font-semibold mb-1">Folder name</label>
              <input
                type="text"
                required
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="e.g. Discrete Structures, LLM Agents, ICT Order Blocks"
                className="w-full rounded-xl border border-[var(--border-ink)] bg-[var(--paper)] px-3 py-2 text-sm"
              />
            </div>
            <div className="sm:col-span-3">
              <label className="block text-xs font-semibold mb-1">Domain</label>
              <select
                value={newDomain}
                onChange={(e) => setNewDomain(e.target.value as DomainId)}
                className="w-full rounded-xl border border-[var(--border-ink)] bg-[var(--paper)] px-3 py-2 text-sm"
              >
                {DOMAINS.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="sm:col-span-3">
              <label className="block text-xs font-semibold mb-1">Focus (optional)</label>
              <input
                type="text"
                value={newDesc}
                onChange={(e) => setNewDesc(e.target.value)}
                placeholder="Exam prep, interview, trading..."
                className="w-full rounded-xl border border-[var(--border-ink)] bg-[var(--paper)] px-3 py-2 text-sm"
              />
            </div>
            <div className="sm:col-span-2 flex gap-2">
              <button type="submit" disabled={creating} className="btn-lime w-full py-2 text-xs">
                {creating ? 'Saving…' : 'Create'}
              </button>
            </div>
          </form>
        )}

        {/* Folder Cards Grid with Staggered Entrance + Live SVG Retention Rings */}
        {visibleFolders.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-[var(--border-ink)] p-10 text-center">
            <Layers size={28} className="mx-auto mb-2 text-[var(--ink-subtle)]" />
            <p className="text-sm font-medium text-[var(--ink)]">No folders in this domain yet.</p>
            <p className="text-xs text-[var(--ink-muted)] mt-1">
              Create one above or sync your Obsidian vault from Settings.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {visibleFolders.map((folder, index) => {
              const tone = retentionTone(folder.meanRetrievability);
              const domainMeta = DOMAINS.find((d) => d.id === folder.domain) ?? DOMAINS[5];
              return (
                <motion.div
                  key={folder.id}
                  initial={reduce ? false : { opacity: 0, y: 18 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{
                    duration: 0.34,
                    delay: Math.min(index * 0.045, 0.3),
                    ease: [0.23, 1, 0.32, 1],
                  }}
                >
                  <Link
                    to={`/app/folders/${folder.id}`}
                    className="folder-tab-shell block group h-full"
                  >
                    <div
                      className="folder-tab-ear"
                      style={{ backgroundColor: tone.bg, color: tone.text }}
                    >
                      <span className="font-mono text-xs font-bold">
                        {folder.meanRetrievability}%
                      </span>
                      <span>{tone.label}</span>
                    </div>
                    <div className="folder-tab-body card-hover-lift p-5 h-full flex flex-col justify-between">
                      <div>
                        <div className="flex items-start justify-between gap-2 mb-2.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              className="font-mono text-[11px] font-bold px-2 py-0.5 rounded text-white"
                              style={{ backgroundColor: `var(${domainMeta.colorToken})` }}
                            >
                              {domainMeta.badge}
                            </span>
                            {folder.pendingCards > 0 && (
                              <span className="text-xs font-semibold px-2 py-0.5 rounded bg-[var(--cobalt-soft)] text-[var(--cobalt)]">
                                +{folder.pendingCards} AI cards
                              </span>
                            )}
                          </div>
                          <RetentionRing
                            pct={folder.meanRetrievability}
                            color={tone.ring}
                            reduce={Boolean(reduce)}
                          />
                        </div>
                        <h3 className="font-display text-lg text-[var(--ink)] mb-1">
                          {folder.name}
                        </h3>
                        {folder.description && (
                          <p className="text-xs text-[var(--ink-muted)] line-clamp-2 mb-3">
                            {folder.description}
                          </p>
                        )}
                      </div>

                      <div className="pt-3 mt-3 border-t border-[var(--border-soft)] flex items-center justify-between text-xs font-semibold tabular-nums text-[var(--ink-muted)]">
                        <span>
                          {folder.noteCount} notes · {folder.sourceCount} videos
                        </span>
                        <span
                          className="font-bold"
                          style={{
                            color: folder.dueCards > 0 ? 'var(--vermilion)' : 'var(--ink)',
                          }}
                        >
                          {folder.dueCards} due
                        </span>
                      </div>
                    </div>
                  </Link>
                </motion.div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
