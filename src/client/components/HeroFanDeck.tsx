import { useRef, useState } from 'react';
import { motion, useReducedMotion, useScroll, useTransform } from 'motion/react';
import { Brain, Code2, Film, Layers, ShieldCheck, TrendingUp } from 'lucide-react';

interface FanCard {
  id: string;
  tag: string;
  title: string;
  metric: string;
  baseRotate: number;
  baseY: number;
  scrollX: number;
  surfaceBg: string;
  bottomBg: string;
  bottomText: string;
  accent: string;
  icon: typeof Brain;
  visual: 'graph' | 'matrix' | 'video' | 'candles' | 'diff' | 'rubric';
}

const FAN_CARDS: FanCard[] = [
  {
    id: 'cs',
    tag: 'CS · ALGOS',
    title: 'Mastering B+ Trees, Big-O & TCP',
    metric: '94% R',
    baseRotate: -7,
    baseY: 22,
    scrollX: -36,
    surfaceBg: 'var(--sand)',
    bottomBg: 'var(--paper-pure)',
    bottomText: 'var(--ink)',
    accent: 'var(--vermilion)',
    icon: Code2,
    visual: 'graph',
  },
  {
    id: 'ai',
    tag: 'AI ENGINEERING',
    title: 'Transformers, RAG & Agent Loops',
    metric: '91% R',
    baseRotate: -3.5,
    baseY: 4,
    scrollX: -18,
    surfaceBg: 'var(--cobalt-soft)',
    bottomBg: 'var(--oxblood)',
    bottomText: 'var(--paper-pure)',
    accent: 'var(--cobalt)',
    icon: Brain,
    visual: 'matrix',
  },
  {
    id: 'video',
    tag: 'AI VIDEO WATCHER',
    title: 'YouTube lectures → recall cards',
    metric: '04:18',
    baseRotate: -1,
    baseY: 14,
    scrollX: -6,
    surfaceBg: 'var(--vermilion-soft)',
    bottomBg: 'var(--paper-pure)',
    bottomText: 'var(--ink)',
    accent: 'var(--vermilion)',
    icon: Film,
    visual: 'video',
  },
  {
    id: 'trading',
    tag: 'TRADING · MACRO',
    title: 'BOS, FVG & market structure',
    metric: '88% R',
    baseRotate: 1.5,
    baseY: 2,
    scrollX: 8,
    surfaceBg: 'var(--emerald-soft)',
    bottomBg: 'var(--oxblood)',
    bottomText: 'var(--paper-pure)',
    accent: 'var(--emerald)',
    icon: TrendingUp,
    visual: 'candles',
  },
  {
    id: 'dual',
    tag: 'DUAL-LAYER',
    title: 'Your notes + AI-verified truth',
    metric: '2 LAYERS',
    baseRotate: 4,
    baseY: 16,
    scrollX: 20,
    surfaceBg: 'var(--paper-elevated)',
    bottomBg: 'var(--paper-pure)',
    bottomText: 'var(--ink)',
    accent: 'var(--cobalt)',
    icon: Layers,
    visual: 'diff',
  },
  {
    id: 'interview',
    tag: 'GAUNTLET',
    title: 'Acing live technical interviews',
    metric: '0ms KEY',
    baseRotate: 7.5,
    baseY: 8,
    scrollX: 38,
    surfaceBg: 'var(--ink)',
    bottomBg: 'var(--oxblood)',
    bottomText: 'var(--paper-pure)',
    accent: 'var(--lime)',
    icon: ShieldCheck,
    visual: 'rubric',
  },
];

function CardMiniVisual({ kind, accent }: { kind: FanCard['visual']; accent: string }) {
  if (kind === 'graph') {
    return (
      <svg viewBox="0 0 180 110" className="w-full h-28" aria-hidden="true">
        <line x1="90" y1="22" x2="46" y2="62" stroke="var(--ink)" strokeWidth="2.5" />
        <line x1="90" y1="22" x2="134" y2="62" stroke="var(--ink)" strokeWidth="2.5" />
        <line x1="46" y1="62" x2="26" y2="94" stroke="var(--ink)" strokeWidth="2" opacity="0.5" />
        <line x1="46" y1="62" x2="66" y2="94" stroke="var(--ink)" strokeWidth="2" opacity="0.5" />
        <line x1="134" y1="62" x2="114" y2="94" stroke="var(--ink)" strokeWidth="2" opacity="0.5" />
        <line x1="134" y1="62" x2="154" y2="94" stroke="var(--ink)" strokeWidth="2" opacity="0.5" />
        <rect x="64" y="10" width="52" height="24" rx="8" fill={accent} stroke="var(--ink)" strokeWidth="2" />
        <text x="90" y="26" textAnchor="middle" fontSize="10" fontFamily="var(--font-mono)" fontWeight="700" fill="var(--paper-pure)">
          B+ [42]
        </text>
        <rect x="26" y="52" width="40" height="20" rx="6" fill="var(--lime)" stroke="var(--ink)" strokeWidth="2" />
        <text x="46" y="66" textAnchor="middle" fontSize="9" fontFamily="var(--font-mono)" fontWeight="700" fill="var(--ink)">
          12|28
        </text>
        <rect x="114" y="52" width="40" height="20" rx="6" fill="var(--paper-pure)" stroke="var(--ink)" strokeWidth="2" />
        <text x="134" y="66" textAnchor="middle" fontSize="9" fontFamily="var(--font-mono)" fontWeight="700" fill="var(--ink)">
          55|81
        </text>
      </svg>
    );
  }
  if (kind === 'matrix') {
    const cells = [0.95, 0.35, 0.15, 0.25, 0.85, 0.4, 0.2, 0.3, 0.9];
    return (
      <div className="w-full h-28 flex flex-col items-center justify-center gap-1.5">
        <div className="text-[11px] font-bold tabular-nums text-[var(--cobalt)]">Q · Kᵀ / √d_k</div>
        <div className="grid grid-cols-3 gap-1.5">
          {cells.map((op, i) => (
            <div
              key={i}
              className="w-7 h-7 rounded-md border border-[var(--ink)] flex items-center justify-center font-mono text-[9px] font-bold"
              style={{
                backgroundColor: op > 0.7 ? 'var(--cobalt)' : 'var(--paper-pure)',
                color: op > 0.7 ? 'var(--paper-pure)' : 'var(--ink)',
              }}
            >
              {op.toFixed(1)}
            </div>
          ))}
        </div>
      </div>
    );
  }
  if (kind === 'video') {
    return (
      <div className="w-full h-28 flex flex-col justify-between p-2 rounded-xl bg-[var(--ink)] text-[var(--paper-pure)] border border-[var(--ink)]">
        <div className="flex items-center justify-between text-[10px] font-semibold tabular-nums">
          <span className="text-[var(--lime)]">● Watching</span>
          <span>11:02</span>
        </div>
        <div className="grid grid-cols-3 gap-1 my-1">
          <div className="h-9 rounded bg-[var(--vermilion)]/85 border border-white/20" />
          <div className="h-9 rounded bg-[var(--cobalt)]/85 border border-[var(--lime)]" />
          <div className="h-9 rounded bg-[var(--oxblood)] border border-white/20" />
        </div>
        <div className="h-1.5 rounded-full bg-white/20 overflow-hidden">
          <div className="h-full w-2/3 bg-[var(--lime)] rounded-full" />
        </div>
      </div>
    );
  }
  if (kind === 'candles') {
    const bars = [
      { h: 24, y: 58, bull: false },
      { h: 32, y: 46, bull: true },
      { h: 20, y: 52, bull: false },
      { h: 42, y: 24, bull: true },
      { h: 30, y: 16, bull: true },
    ];
    return (
      <svg viewBox="0 0 180 110" className="w-full h-28" aria-hidden="true">
        <line x1="16" y1="36" x2="164" y2="36" stroke="var(--emerald)" strokeDasharray="4 3" strokeWidth="1.8" />
        <text x="18" y="31" fontSize="9" fontFamily="var(--font-mono)" fontWeight="700" fill="var(--emerald)">
          BOS BREAK
        </text>
        {bars.map((b, i) => (
          <g key={i} transform={`translate(${28 + i * 28}, 0)`}>
            <line x1="8" y1={b.y - 8} x2="8" y2={b.y + b.h + 8} stroke="var(--ink)" strokeWidth="2" />
            <rect
              x="2"
              y={b.y}
              width="12"
              height={b.h}
              rx="2"
              fill={b.bull ? 'var(--emerald)' : 'var(--vermilion)'}
              stroke="var(--ink)"
              strokeWidth="1.6"
            />
          </g>
        ))}
      </svg>
    );
  }
  if (kind === 'diff') {
    return (
      <div className="w-full h-28 flex flex-col justify-center gap-1.5">
        <div className="rounded-lg border border-[var(--border-ink)] bg-[var(--paper-pure)] px-2.5 py-1.5 font-mono text-[10px] text-[var(--ink-muted)]">
          YOU: Hash is O(1) always
        </div>
        <div className="rounded-lg border border-[var(--cobalt)] bg-[var(--cobalt-soft)] px-2.5 py-1.5 font-mono text-[10px] font-bold text-[var(--cobalt)]">
          AI: Watch worst-case O(n) + range scans!
        </div>
      </div>
    );
  }
  return (
    <div className="w-full h-28 flex flex-col items-center justify-center gap-2">
      <div className="px-3 py-1 rounded-lg bg-[var(--lime)] text-[var(--ink)] font-display text-sm -rotate-3 border-2 border-[var(--paper-pure)]">
        96% HIRED
      </div>
      <div className="text-[11px] font-semibold tabular-nums text-[var(--paper-pure)]/80">
        FSRS: +14.2 days
      </div>
    </div>
  );
}

/**
 * Krackerz-inspired 6-Card Hero Fan Deck with scroll-scrubbed spread + tactile spring lift.
 */
export function HeroFanDeck() {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const reduce = useReducedMotion();
  const [hoveredId, setHoveredId] = useState<string | null>(null);

  const { scrollYProgress } = useScroll({
    target: containerRef,
    offset: ['start end', 'end start'],
  });

  const fanSpread = useTransform(scrollYProgress, [0.15, 0.85], [0, 1]);

  return (
    <div ref={containerRef} className="relative w-full max-w-6xl mx-auto pt-6 pb-8 px-3 sm:px-6">
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 lg:gap-0 items-end justify-center">
        {FAN_CARDS.map((card, index) => {
          const Icon = card.icon;
          const isHovered = hoveredId === card.id;
          return (
            <FanCardItem
              key={card.id}
              card={card}
              index={index}
              isHovered={isHovered}
              onHover={() => setHoveredId(card.id)}
              onLeave={() => setHoveredId(null)}
              fanSpread={fanSpread}
              reduce={Boolean(reduce)}
              Icon={Icon}
            />
          );
        })}
      </div>
    </div>
  );
}

function FanCardItem({
  card,
  index,
  isHovered,
  onHover,
  onLeave,
  fanSpread,
  reduce,
  Icon,
}: {
  card: FanCard;
  index: number;
  isHovered: boolean;
  onHover: () => void;
  onLeave: () => void;
  fanSpread: ReturnType<typeof useTransform<number, number>>;
  reduce: boolean;
  Icon: typeof Brain;
}) {
  const xOffset = useTransform(fanSpread, [0, 1], [0, reduce ? 0 : card.scrollX]);
  const rotateScroll = useTransform(
    fanSpread,
    [0, 1],
    [reduce ? 0 : card.baseRotate, reduce ? 0 : card.baseRotate * 1.45],
  );

  return (
    <motion.article
      onMouseEnter={onHover}
      onMouseLeave={onLeave}
      initial={reduce ? false : { opacity: 0, y: 48, rotate: card.baseRotate * 1.6 }}
      animate={{
        opacity: 1,
        y: isHovered && !reduce ? card.baseY - 26 : card.baseY,
        scale: isHovered && !reduce ? 1.07 : 1,
        rotate: isHovered && !reduce ? 0 : undefined,
      }}
      style={{
        x: xOffset,
        rotate: isHovered && !reduce ? 0 : rotateScroll,
        zIndex: isHovered ? 30 : 10 + index,
      }}
      transition={{
        opacity: { duration: 0.45, delay: 0.14 + index * 0.06, ease: [0.23, 1, 0.32, 1] },
        y: { type: 'spring', stiffness: 360, damping: 22 },
        scale: { type: 'spring', stiffness: 380, damping: 20 },
      }}
      className="relative lg:-mx-2.5 rounded-[22px] border-2 border-[var(--border-ink)] overflow-hidden shadow-[var(--shadow-lift)] cursor-pointer select-none"
    >
      {/* Top Visual Stage */}
      <div className="p-3.5 pb-6" style={{ backgroundColor: card.surfaceBg }}>
        <div className="flex items-center justify-between gap-1 mb-2">
          <span className="inline-flex items-center gap-1 font-mono text-[10px] font-bold px-2 py-0.5 rounded-full bg-[var(--ink)] text-[var(--lime)]">
            <Icon size={10} />
            {card.tag}
          </span>
          <span
            className="font-mono text-[10px] font-bold"
            style={{ color: card.surfaceBg === 'var(--ink)' ? 'var(--lime)' : 'var(--ink)' }}
          >
            {card.metric}
          </span>
        </div>
        <CardMiniVisual kind={card.visual} accent={card.accent} />
      </div>

      {/* Scalloped Wave Caption Band (Krackerz Signature Card Footer) */}
      <div
        className="relative px-4 pt-3 pb-4 text-center"
        style={{ backgroundColor: card.bottomBg, color: card.bottomText }}
      >
        <svg
          viewBox="0 0 200 18"
          preserveAspectRatio="none"
          className="absolute -top-[14px] left-0 right-0 w-full h-[15px]"
          aria-hidden="true"
        >
          <path
            d="M0 18 Q12.5 0 25 18 Q37.5 0 50 18 Q62.5 0 75 18 Q87.5 0 100 18 Q112.5 0 125 18 Q137.5 0 150 18 Q162.5 0 175 18 Q187.5 0 200 18 L200 18 L0 18 Z"
            fill={card.bottomBg}
          />
        </svg>
        <p className="text-xs font-semibold leading-snug">{card.title}</p>
      </div>
    </motion.article>
  );
}
