import { useEffect, useRef, useState } from 'react';
import { motion, useReducedMotion, useScroll, useTransform } from 'motion/react';
import { Check, Film, Layers, ShieldCheck, Sparkles, Target, Zap } from 'lucide-react';
import { KineticButton } from './KineticButton';
import { ScallopBurst } from './LockinMascot';

interface FolderFeature {
  id: string;
  earLabel: string;
  earOffsetClass: string;
  bg: string;
  fg: string;
  title: string;
  bullets: string[];
  icon: typeof Film;
  stickerLabel: string;
  stickerBg: string;
  stickerFg: string;
  stickerPosClass: string;
  demo: 'video' | 'dual' | 'radar' | 'interview';
}

const STACK_FOLDERS: FolderFeature[] = [
  {
    id: 'video-watcher',
    earLabel: '01 · AI Video Watcher',
    earOffsetClass: 'left-0',
    bg: 'var(--vermilion)',
    fg: 'var(--paper-pure)',
    title: 'AI ACTUALLY WATCHES YOUR VIDEOS',
    bullets: [
      'Reads slides, code on screen, and whiteboard math',
      'Extracts exact timestamps + concept breakdowns',
      'Spawns FSRS recall cards straight into your folder',
    ],
    icon: Film,
    stickerLabel: 'FRAME AI',
    stickerBg: 'var(--lime)',
    stickerFg: 'var(--ink)',
    stickerPosClass: 'right-8',
    demo: 'video',
  },
  {
    id: 'dual-layer',
    earLabel: '02 · Dual-Layer Folders',
    earOffsetClass: 'left-[10%] sm:left-[22%]',
    bg: 'var(--cobalt)',
    fg: 'var(--paper-pure)',
    title: 'YOUR NOTES + AI-VERIFIED TRUTH',
    bullets: [
      'Your personal Markdown notes never get overwritten',
      'Electric Cobalt layer flags hidden misconceptions',
      'Appends interview traps & canonical edge cases',
    ],
    icon: Layers,
    stickerLabel: 'VERIFIED',
    stickerBg: 'var(--lime)',
    stickerFg: 'var(--ink)',
    stickerPosClass: 'right-36',
    demo: 'dual',
  },
  {
    id: 'decay-radar',
    earLabel: '03 · FSRS-5 Decay Radar',
    earOffsetClass: 'left-[20%] sm:left-[44%]',
    bg: 'var(--oxblood)',
    fg: 'var(--paper-pure)',
    title: 'STOP FORGETTING BEFORE IT HAPPENS',
    bullets: [
      'Deterministic FSRS-5 math models every topic curve',
      'Auto-triggers a 5-min quiz when a folder dips below 75%',
      'Turns cramming into effortless long-term memory',
    ],
    icon: Target,
    stickerLabel: 'FSRS-5',
    stickerBg: 'var(--lime)',
    stickerFg: 'var(--ink)',
    stickerPosClass: 'right-10',
    demo: 'radar',
  },
  {
    id: 'interview-gauntlet',
    earLabel: '04 · Interview Gauntlet',
    earOffsetClass: 'left-[30%] sm:left-[66%]',
    bg: 'var(--ink)',
    fg: 'var(--paper-pure)',
    title: 'INTERVIEW & HACKATHON READY',
    bullets: [
      'Type your answer from memory before seeing solutions',
      'AI grades your explanation against a technical rubric',
      'Every quiz automatically credits your FSRS schedule',
    ],
    icon: ShieldCheck,
    stickerLabel: 'HIRED',
    stickerBg: 'var(--lime)',
    stickerFg: 'var(--ink)',
    stickerPosClass: 'right-32',
    demo: 'interview',
  },
];

function FolderLiveDemo({ kind }: { kind: FolderFeature['demo'] }) {
  const reduce = useReducedMotion();
  const [tick, setTick] = useState(0);
  const [layerView, setLayerView] = useState<'both' | 'mine' | 'ai'>('both');

  useEffect(() => {
    if (reduce) return;
    if (kind !== 'video' && kind !== 'interview') return;
    const id = window.setInterval(() => setTick((t) => (t + 1) % 3), 2400);
    return () => window.clearInterval(id);
  }, [kind, reduce]);

  if (kind === 'video') {
    const frames = [
      { ts: '04:18', label: 'Scaled Dot-Product Attention Q·Kᵀ / √d_k', card: '+1 Card' },
      { ts: '11:02', label: 'Softmax saturation gradient vanishing fix', card: '+2 Cards' },
      { ts: '18:45', label: 'KV-Cache O(N) memory footprint trade-off', card: '+1 Card' },
    ];
    return (
      <div className="rounded-2xl bg-[var(--paper-pure)] text-[var(--ink)] p-4 sm:p-5 border-4 border-[var(--paper-pure)] shadow-[var(--shadow-lift)]">
        <div className="flex items-center justify-between gap-2 mb-3">
          <span className="inline-flex items-center gap-1.5 text-xs font-bold px-2.5 py-1 rounded-md bg-[var(--ink)] text-[var(--lime)]">
            <Film size={12} />
            Gemini 3.8 Flash · Watching
          </span>
          <span className="font-mono text-xs text-[var(--ink-muted)]">42:10 lecture</span>
        </div>

        {/* Animated Filmstrip with Moving Scan Playhead */}
        <div className="relative rounded-xl bg-[var(--ink)] p-3 mb-3.5 overflow-hidden">
          <div className="grid grid-cols-3 gap-2">
            {frames.map((f, idx) => (
              <div
                key={f.ts}
                className="rounded-lg p-2.5 border transition-colors duration-200"
                style={{
                  borderColor: tick === idx ? 'var(--lime)' : 'rgba(255,255,255,0.16)',
                  backgroundColor: tick === idx ? 'rgba(200,255,46,0.14)' : 'rgba(255,255,255,0.06)',
                }}
              >
                <div className="font-mono text-[11px] font-bold text-[var(--lime)]">{f.ts}</div>
                <div className="text-[11px] text-white/80 line-clamp-2 mt-1 leading-tight">
                  {f.label}
                </div>
              </div>
            ))}
          </div>
          {!reduce && (
            <motion.div
              className="mt-2.5 h-1.5 rounded-full bg-white/15 overflow-hidden"
              aria-hidden="true"
            >
              <motion.div
                className="h-full bg-[var(--lime)] rounded-full"
                animate={{ width: `${((tick + 1) / 3) * 100}%` }}
                transition={{ duration: 0.45, ease: [0.23, 1, 0.32, 1] }}
              />
            </motion.div>
          )}
        </div>

        <div className="space-y-2">
          {frames.map((f, idx) => (
            <div
              key={f.ts}
              className="flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs transition-colors duration-200"
              style={{
                borderColor: tick === idx ? 'var(--border-ink)' : 'var(--border-soft)',
                backgroundColor: tick === idx ? 'var(--sand)' : 'var(--paper)',
              }}
            >
              <div className="flex items-center gap-2 min-w-0">
                <span className="font-mono font-bold text-[var(--vermilion)]">{f.ts}</span>
                <span className="truncate font-medium">{f.label}</span>
              </div>
              <span className="font-mono text-[10px] font-bold px-2 py-0.5 rounded bg-[var(--lime)] text-[var(--ink)] shrink-0">
                {f.card}
              </span>
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (kind === 'dual') {
    return (
      <div className="rounded-2xl bg-[var(--paper-pure)] text-[var(--ink)] p-4 sm:p-5 border-4 border-[var(--paper-pure)] shadow-[var(--shadow-lift)]">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <span className="text-xs font-bold text-[var(--ink)]">
            Folder: Databases · MySQL
          </span>
          <div className="inline-flex rounded-lg border border-[var(--border-ink)] p-0.5 bg-[var(--sand)]">
            {(['both', 'mine', 'ai'] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => setLayerView(mode)}
                className="px-2.5 py-1 rounded-md text-[11px] font-mono font-bold cursor-pointer transition-colors"
                style={{
                  backgroundColor: layerView === mode ? 'var(--ink)' : 'transparent',
                  color: layerView === mode ? 'var(--lime)' : 'var(--ink-muted)',
                }}
              >
                {mode === 'both' ? 'Split' : mode === 'mine' ? 'Mine' : 'AI Truth'}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {layerView !== 'ai' && (
            <div className="rounded-xl border border-[var(--border-soft)] bg-[var(--paper)] p-3.5">
              <div className="text-xs font-bold text-[var(--ink-subtle)] mb-1.5">
                Your notes (untouched)
              </div>
              <p className="text-xs leading-relaxed text-[var(--ink)]">
                “InnoDB uses B+ trees because Hash indexes are slower on strings and can’t hold
                large keys.”
              </p>
            </div>
          )}
          {layerView !== 'mine' && (
            <div className="rounded-xl border-2 border-[var(--cobalt)] bg-[var(--cobalt-soft)] p-3.5">
              <div className="text-xs font-bold text-[var(--cobalt)] mb-1.5">
                AI-verified correction
              </div>
              <p className="text-xs leading-relaxed text-[var(--ink)]">
                <strong>Misconception fixed:</strong> Hash indexes handle strings fine in O(1),
                while InnoDB picks B+ Trees because linked leaf nodes enable{' '}
                <strong>range scans (BETWEEN, ORDER BY)</strong> & disk page locality.
              </p>
            </div>
          )}
        </div>
      </div>
    );
  }

  if (kind === 'radar') {
    const folders = [
      { name: 'Networking · TCP/IP', pct: 61, status: 'AUTO-QUIZ READY', color: 'var(--vermilion)' },
      { name: 'AI Engineering · RAG', pct: 78, status: 'DRIFTING', color: 'var(--amber)' },
      { name: 'Trading · BOS + FVG', pct: 95, status: 'LOCKED IN', color: 'var(--emerald)' },
    ];
    return (
      <div className="rounded-2xl bg-[var(--paper-pure)] text-[var(--ink)] p-4 sm:p-5 border-4 border-[var(--paper-pure)] shadow-[var(--shadow-lift)] space-y-3">
        <div className="flex items-center justify-between">
          <span className="text-xs font-bold inline-flex items-center gap-1.5">
            <Zap size={13} className="text-[var(--vermilion)]" />
            Live FSRS-5 retention monitor
          </span>
          <span className="text-xs px-2 py-0.5 rounded bg-[var(--vermilion-soft)] text-[var(--vermilion)] font-bold">
            1 Decay Alert
          </span>
        </div>
        {folders.map((f) => (
          <div key={f.name} className="rounded-xl border border-[var(--border-soft)] bg-[var(--paper)] p-3">
            <div className="flex items-center justify-between text-xs mb-1.5">
              <span className="font-semibold">{f.name}</span>
              <span className="font-mono font-bold" style={{ color: f.color }}>
                {f.pct}% · {f.status}
              </span>
            </div>
            <div className="h-2.5 rounded-full bg-[var(--sand-deep)] overflow-hidden">
              <motion.div
                className="h-full rounded-full"
                style={{ backgroundColor: f.color }}
                initial={reduce ? false : { width: '12%' }}
                whileInView={{ width: `${f.pct}%` }}
                viewport={{ once: true, amount: 0.4 }}
                transition={{ duration: 0.8, ease: [0.23, 1, 0.32, 1] }}
              />
            </div>
          </div>
        ))}
      </div>
    );
  }

  // Interview gauntlet simulator
  const steps = [
    { label: 'Candidate recall typed', score: 'Checking…', badge: 'STEP 1' },
    { label: 'Rubric verified 3/3 mechanisms', score: '94%', badge: 'AI GRADED' },
    { label: 'FSRS stability boosted 3.2d → 14.8d', score: 'LOCKED', badge: 'SCHEDULED' },
  ];
  return (
    <div className="rounded-2xl bg-[var(--paper-pure)] text-[var(--ink)] p-4 sm:p-5 border-4 border-[var(--paper-pure)] shadow-[var(--shadow-lift)]">
      <div className="flex items-center justify-between gap-2 mb-3">
        <span className="text-xs font-bold text-[var(--ink)]">
          Interview mode · AI Engineer
        </span>
        <span className="font-mono text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-[var(--lime)] text-[var(--ink)] border border-[var(--border-ink)]">
          {steps[tick].score}
        </span>
      </div>
      <div className="rounded-xl bg-[var(--paper)] border border-[var(--border-ink)] p-3 mb-3 text-xs font-semibold">
        Q: “Why does hybrid BM25 + dense vector search outperform pure embeddings on codebases?”
      </div>
      <div className="space-y-2">
        {steps.map((s, idx) => (
          <div
            key={s.badge}
            className="flex items-center justify-between rounded-xl px-3 py-2 text-xs border transition-colors duration-200"
            style={{
              backgroundColor: idx <= tick ? 'var(--emerald-soft)' : 'var(--paper)',
              borderColor: idx <= tick ? 'var(--emerald)' : 'var(--border-soft)',
            }}
          >
            <span className="inline-flex items-center gap-2 font-medium">
              <Check size={14} className={idx <= tick ? 'text-[var(--emerald)]' : 'opacity-25'} />
              {s.label}
            </span>
            <span className="font-mono text-[10px] font-bold">{s.badge}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function StickyFolderCard({
  folder,
  index,
  ctaTo,
}: {
  folder: FolderFeature;
  index: number;
  ctaTo: string;
}) {
  const cardRef = useRef<HTMLDivElement | null>(null);
  const reduce = useReducedMotion();
  const Icon = folder.icon;

  const { scrollYProgress } = useScroll({
    target: cardRef,
    offset: ['start start', 'end start'],
  });

  // Gently recedes in physical depth as the next folder tab slides up over it
  const scale = useTransform(scrollYProgress, [0, 1], [1, reduce ? 1 : 0.955]);
  const topSticky = 82 + index * 22;

  return (
    <div
      ref={cardRef}
      className="sticky mb-12 sm:mb-16"
      style={{ top: `${topSticky}px`, zIndex: 10 + index }}
    >
      <motion.article style={{ scale }} className="relative pt-10 origin-top">
        {/* Stepped Physical Folder Ear */}
        <div
          className={`absolute top-0 ${folder.earOffsetClass} h-11 px-5 rounded-t-[20px] border-2 border-b-0 border-[var(--border-ink)] inline-flex items-center gap-2 text-xs sm:text-sm font-bold shadow-[var(--shadow-ear)]`}
          style={{ backgroundColor: folder.bg, color: folder.fg }}
        >
          <Icon size={15} strokeWidth={2.5} />
          <span className="whitespace-nowrap">{folder.earLabel}</span>
        </div>

        {/* Full-Width Color-Coded Folder Body */}
        <div
          className="relative rounded-[28px] border-2 border-[var(--border-ink)] p-6 sm:p-10 shadow-[var(--shadow-lift)]"
          style={{ backgroundColor: folder.bg, color: folder.fg }}
        >
          {/* Floating Bouncing Die-Cut Sticker */}
          <motion.div
            animate={reduce ? undefined : { y: [0, -7, 0], rotate: [-8, -2, -8] }}
            transition={{ duration: 3.6, repeat: Infinity, ease: 'easeInOut' }}
            className={`hidden sm:inline-flex absolute -top-5 ${folder.stickerPosClass} z-20 items-center gap-1.5 px-3.5 py-1.5 rounded-full border-3 border-[var(--paper-pure)] font-display text-xs tracking-wide shadow-[var(--shadow-sticker)]`}
            style={{ backgroundColor: folder.stickerBg, color: folder.stickerFg }}
          >
            <Sparkles size={13} />
            {folder.stickerLabel}
          </motion.div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-7 lg:gap-10 items-center">
            <div className="lg:col-span-5 min-w-0">
              <h3 className="font-display text-2xl sm:text-4xl leading-[1.04] mb-5">
                {folder.title}
              </h3>
              <ul className="space-y-2.5 mb-7">
                {folder.bullets.map((b) => (
                  <li key={b} className="flex items-start gap-2.5 text-sm sm:text-base opacity-95">
                    <span className="font-display text-[var(--lime)] leading-none mt-0.5">*</span>
                    <span>{b}</span>
                  </li>
                ))}
              </ul>
              <KineticButton to={ctaTo} size="md">
                Try it free
              </KineticButton>
            </div>

            <div className="lg:col-span-7 min-w-0">
              <FolderLiveDemo kind={folder.demo} />
            </div>
          </div>
        </div>
      </motion.article>
    </div>
  );
}

/**
 * Crown-Jewel Sticky Stacking Folder-Tab Section (Krackerz kinetic architecture,
 * original LOCKIN live interactive widgets).
 */
export function StackingFoldersSection({ ctaTo }: { ctaTo: string }) {
  const reduce = useReducedMotion();

  return (
    <section
      id="features"
      className="scallop-top-white bg-dot-grid pt-20 pb-16 sm:pt-28 sm:pb-24"
    >
      <div className="max-w-6xl mx-auto px-4 sm:px-6">
        {/* Centered Krackerz-Grade Display + Tilted Sticker Header */}
        <motion.div
          initial={reduce ? false : { opacity: 0, y: 24 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, amount: 0.4 }}
          transition={{ duration: 0.5, ease: [0.23, 1, 0.32, 1] }}
          className="text-center max-w-3xl mx-auto mb-14 sm:mb-20"
        >
          <div className="inline-flex items-center gap-2 mb-4">
            <span className="sticker-vermilion text-xs font-bold">
              <ScallopBurst size={18} fill="var(--lime)">
                <Zap size={10} color="var(--ink)" strokeWidth={3} />
              </ScallopBurst>
              Core engine
            </span>
          </div>
          <h2 className="font-display text-4xl sm:text-5xl lg:text-6xl leading-[1.02] text-[var(--ink)]">
            HOW YOU’LL{' '}
            <span className="sticker-lime inline-block mx-1 align-middle">LOCK IN</span>{' '}
            EVERYTHING
          </h2>
        </motion.div>

        {/* Stacking Sticky Folders */}
        <div className="relative">
          {STACK_FOLDERS.map((folder, index) => (
            <StickyFolderCard key={folder.id} folder={folder} index={index} ctaTo={ctaTo} />
          ))}
        </div>
      </div>
    </section>
  );
}
