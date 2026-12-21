import { useRef, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { Shuffle, RotateCcw, Sparkles } from 'lucide-react';
import { LockinMascot } from './LockinMascot';
import { KineticButton } from './KineticButton';

interface DeskSticker {
  id: string;
  label: string;
  sub?: string;
  bg: string;
  fg: string;
  rotate: number;
  x: number;
  y: number;
  shape: 'pill' | 'block' | 'badge' | 'mascot';
}

const INITIAL_STICKERS: DeskSticker[] = [
  {
    id: 'latch',
    label: 'LATCH',
    bg: 'var(--vermilion)',
    fg: 'var(--paper-pure)',
    rotate: -9,
    x: -230,
    y: -78,
    shape: 'mascot',
  },
  {
    id: 'lockin-big',
    label: 'LOCK IN\nYOUR BRAIN',
    bg: 'var(--lime)',
    fg: 'var(--ink)',
    rotate: -6,
    x: 185,
    y: -74,
    shape: 'block',
  },
  {
    id: 'fsrs',
    label: 'FSRS-5',
    sub: '99% R',
    bg: 'var(--ink)',
    fg: 'var(--lime)',
    rotate: 7,
    x: -14,
    y: -96,
    shape: 'badge',
  },
  {
    id: 'btree',
    label: 'B+ TREE O(log n)',
    bg: 'var(--vermilion)',
    fg: 'var(--paper-pure)',
    rotate: -5,
    x: -215,
    y: 44,
    shape: 'pill',
  },
  {
    id: 'rag',
    label: 'HYBRID RAG',
    bg: 'var(--cobalt)',
    fg: 'var(--paper-pure)',
    rotate: 8,
    x: 200,
    y: 36,
    shape: 'pill',
  },
  {
    id: 'trading',
    label: 'ICT · BOS + FVG',
    bg: 'var(--emerald)',
    fg: 'var(--paper-pure)',
    rotate: -4,
    x: -102,
    y: 92,
    shape: 'pill',
  },
  {
    id: 'video',
    label: 'AI WATCHED 42m',
    bg: 'var(--oxblood)',
    fg: 'var(--lime)',
    rotate: 5,
    x: 108,
    y: 96,
    shape: 'pill',
  },
  {
    id: 'drill',
    label: '0MS DRILL',
    bg: 'var(--lime)',
    fg: 'var(--ink)',
    rotate: -10,
    x: -135,
    y: -18,
    shape: 'badge',
  },
];

/**
 * Interactive Draggable "BUILD YOUR MEMORY STACK" Laptop-Lid Sticker Playground.
 * Visitors can literally grab, drag, fling, shuffle, and arrange die-cut stickers
 * with spring physics directly on the study laptop lid.
 */
export function StickerDeskPlayground({ ctaTo }: { ctaTo: string }) {
  const lidRef = useRef<HTMLDivElement | null>(null);
  const reduce = useReducedMotion();
  const [stickers, setStickers] = useState<DeskSticker[]>(INITIAL_STICKERS);
  const [dragCount, setDragCount] = useState(0);
  const [seed, setSeed] = useState(0);

  function handleShuffle() {
    setSeed((s) => s + 1);
    setStickers((prev) =>
      prev.map((st, idx) => {
        const angle = ((idx * 137.5 + (seed + 1) * 43) % 360) * (Math.PI / 180);
        const rx = 110 + ((idx * 47 + seed * 31) % 130);
        const ry = 46 + ((idx * 29 + seed * 19) % 68);
        return {
          ...st,
          x: Math.round(Math.cos(angle) * rx),
          y: Math.round(Math.sin(angle) * ry),
          rotate: ((idx * 19 + seed * 13) % 24) - 12,
        };
      }),
    );
  }

  function handleReset() {
    setSeed((s) => s + 1);
    setStickers(INITIAL_STICKERS);
  }

  return (
    <section
      id="stack"
      className="relative pt-20 pb-0 sm:pt-28 bg-[var(--ink)] text-[var(--paper-pure)] overflow-hidden"
    >
      {/* Atmospheric blurred gradient glow (purely CSS tokens) */}
      <div
        aria-hidden="true"
        className="absolute inset-0 opacity-30 pointer-events-none"
        style={{
          backgroundImage:
            'radial-gradient(circle at 20% 25%, var(--vermilion) 0%, transparent 45%), radial-gradient(circle at 80% 35%, var(--cobalt) 0%, transparent 45%)',
        }}
      />

      <div className="relative z-10 max-w-5xl mx-auto px-4 sm:px-6 text-center">
        <motion.div
          initial={reduce ? false : { opacity: 0, y: 20 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, amount: 0.4 }}
          transition={{ duration: 0.45, ease: [0.23, 1, 0.32, 1] }}
          className="mb-8"
        >
          <h2 className="font-display text-4xl sm:text-5xl lg:text-6xl leading-tight mb-2">
            BUILD YOUR{' '}
            <span className="sticker-lime inline-block mx-1 align-middle">MEMORY STACK</span>
          </h2>
          <p className="font-script text-3xl sm:text-4xl text-[var(--vermilion-bright)] mb-5">
            drag & toss the stickers onto your study deck
          </p>

          <div className="flex flex-wrap items-center justify-center gap-3">
            <KineticButton to={ctaTo} size="md">
              Launch workspace
            </KineticButton>
            <button
              type="button"
              onClick={handleShuffle}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-white/25 bg-white/10 hover:bg-white/20 text-xs font-bold text-[var(--paper-pure)] cursor-pointer transition-colors"
            >
              <Shuffle size={14} />
              Shuffle stickers
            </button>
            <button
              type="button"
              onClick={handleReset}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-white/25 bg-white/10 hover:bg-white/20 text-xs font-bold text-[var(--paper-pure)] cursor-pointer transition-colors"
            >
              <RotateCcw size={14} />
              Reset
            </button>
          </div>
        </motion.div>

        {/* Interactive Stylized Aluminum Study Laptop Lid */}
        <div className="relative max-w-3xl mx-auto mt-10">
          {/* Top Status Pill Bar */}
          <div className="relative z-20 mx-auto max-w-sm -mb-5 rounded-full border-2 border-[var(--border-ink)] bg-[var(--paper-pure)] text-[var(--ink)] px-4 py-2 flex items-center justify-between text-xs font-bold shadow-[var(--shadow-card)]">
            <span className="inline-flex items-center gap-1.5">
              <Sparkles size={13} className="text-[var(--vermilion)]" />
              Drag any sticker
            </span>
            <span className="px-2 py-0.5 rounded-full bg-[var(--lime)] text-[var(--ink)]">
              {dragCount > 0 ? `${dragCount} moved` : '8 die-cuts'}
            </span>
          </div>

          <div
            ref={lidRef}
            className="relative h-[360px] sm:h-[410px] rounded-t-[36px] border-3 border-b-0 border-[var(--border-ink)] overflow-hidden flex items-center justify-center shadow-[var(--shadow-lift)]"
            style={{
              background:
                'linear-gradient(160deg, var(--slate-deck) 0%, var(--slate-deck-deep) 100%)',
            }}
          >
            {/* Subtle Center Emblem on Laptop Lid */}
            <div
              aria-hidden="true"
              className="w-20 h-20 rounded-2xl bg-[var(--ink)]/12 border-2 border-[var(--ink)]/15 flex items-center justify-center font-display text-2xl text-[var(--ink)]/25 select-none pointer-events-none"
            >
              L
            </div>

            {/* Draggable Die-Cut Stickers */}
            {stickers.map((st) => (
              <motion.div
                key={`${st.id}-${seed}`}
                drag={!reduce}
                dragConstraints={lidRef}
                dragElastic={0.22}
                dragTransition={{ bounceStiffness: 320, bounceDamping: 20 }}
                onDragEnd={() => setDragCount((c) => c + 1)}
                initial={
                  reduce
                    ? { x: st.x, y: st.y, rotate: st.rotate }
                    : { x: st.x, y: st.y - 16, rotate: st.rotate, scale: 0.92, opacity: 0 }
                }
                animate={{ x: st.x, y: st.y, rotate: st.rotate, scale: 1, opacity: 1 }}
                whileHover={reduce ? undefined : { scale: 1.1, zIndex: 40 }}
                whileDrag={reduce ? undefined : { scale: 1.16, rotate: 0, zIndex: 50 }}
                transition={{ type: 'spring', stiffness: 320, damping: 20 }}
                className="absolute die-cut-sticker cursor-grab active:cursor-grabbing"
              >
                {st.shape === 'mascot' ? (
                  <LockinMascot size={74} interactive={false} />
                ) : st.shape === 'block' ? (
                  <div
                    className="px-4 py-2.5 rounded-2xl border-4 border-[var(--paper-pure)] font-display text-base sm:text-lg leading-none whitespace-pre-line text-center"
                    style={{ backgroundColor: st.bg, color: st.fg }}
                  >
                    {st.label}
                  </div>
                ) : st.shape === 'badge' ? (
                  <div
                    className="px-3.5 py-2 rounded-full border-3 border-[var(--paper-pure)] font-display text-xs sm:text-sm tracking-wide flex items-center gap-1.5"
                    style={{ backgroundColor: st.bg, color: st.fg }}
                  >
                    <span>{st.label}</span>
                    {st.sub && (
                      <span className="font-mono text-[10px] px-1.5 py-0.5 rounded-full bg-[var(--vermilion)] text-[var(--paper-pure)]">
                        {st.sub}
                      </span>
                    )}
                  </div>
                ) : (
                  <div
                    className="px-3.5 py-2 rounded-xl border-3 border-[var(--paper-pure)] font-mono text-xs font-bold tracking-tight"
                    style={{ backgroundColor: st.bg, color: st.fg }}
                  >
                    {st.label}
                  </div>
                )}
              </motion.div>
            ))}

            {/* Bottom Scalloped Cut-Out Edge */}
            <div
              aria-hidden="true"
              className="absolute bottom-0 left-0 right-0 h-5 pointer-events-none"
              style={{
                backgroundImage:
                  'radial-gradient(circle at 20px 20px, var(--paper) 20px, transparent 20.5px)',
                backgroundSize: '40px 20px',
                backgroundRepeat: 'repeat-x',
              }}
            />
          </div>
        </div>
      </div>
    </section>
  );
}
