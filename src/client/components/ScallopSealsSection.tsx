import { useRef, useState } from 'react';
import { motion, useReducedMotion, useScroll, useTransform } from 'motion/react';
import { Zap } from 'lucide-react';
import { KineticButton } from './KineticButton';

interface SealQuote {
  id: string;
  quote: string;
  role: string;
  domain: string;
  fill: string;
  baseRotate: number;
  scrollX: number;
}

const SEAL_QUOTES: SealQuote[] = [
  {
    id: 'cs-exam',
    quote:
      'I watch a 90-minute Algorithms or SQL video, understand every line, then blank completely in an interview 5 days later.',
    role: 'CS UNDERGRAD',
    domain: 'Algorithms · MySQL',
    fill: 'var(--vermilion-bright)',
    baseRotate: -7,
    scrollX: -24,
  },
  {
    id: 'ai-pace',
    quote:
      'RAG, MCP, tool calling, LoRA, quantization: AI engineering moves so fast that my Notion folders became a graveyard.',
    role: 'ASPIRING AI ENGINEER',
    domain: 'LLMs · Systems',
    fill: 'var(--vermilion)',
    baseRotate: 5,
    scrollX: -8,
  },
  {
    id: 'trading-rules',
    quote:
      'I study order blocks, liquidity sweeps, and macro catalysts all weekend, then forget half my checklist when the market opens.',
    role: 'SYSTEMATIC TRADER',
    domain: 'Market Structure',
    fill: 'var(--vermilion-deep)',
    baseRotate: -4,
    scrollX: 8,
  },
  {
    id: 'hackathon',
    quote:
      'At hackathons and live coding rounds, googling every basic pattern kills momentum. Real speed comes from recall.',
    role: 'HACKATHON BUILDER',
    domain: 'Full-Stack · AI',
    fill: 'var(--cobalt-deep)',
    baseRotate: 6,
    scrollX: 24,
  },
];

// Clean 16-lobe scalloped rosette SVG path (viewBox 0 0 280 280)
const ROSETTE_PATH = (() => {
  const cx = 140;
  const cy = 140;
  const lobes = 18;
  const outerR = 136;
  const innerR = 122;
  const pts: string[] = [];
  for (let i = 0; i < lobes; i++) {
    const a0 = (i / lobes) * Math.PI * 2;
    const aMid = ((i + 0.5) / lobes) * Math.PI * 2;
    const a1 = ((i + 1) / lobes) * Math.PI * 2;
    const x0 = cx + innerR * Math.cos(a0);
    const y0 = cy + innerR * Math.sin(a0);
    const xm = cx + outerR * Math.cos(aMid);
    const ym = cy + outerR * Math.sin(aMid);
    const x1 = cx + innerR * Math.cos(a1);
    const y1 = cy + innerR * Math.sin(a1);
    if (i === 0) pts.push(`M ${x0.toFixed(1)} ${y0.toFixed(1)}`);
    pts.push(`Q ${xm.toFixed(1)} ${ym.toFixed(1)} ${x1.toFixed(1)} ${y1.toFixed(1)}`);
  }
  pts.push('Z');
  return pts.join(' ');
})();

function SealCard({
  item,
  index,
  progress,
  reduce,
}: {
  item: SealQuote;
  index: number;
  progress: ReturnType<typeof useScroll>['scrollYProgress'];
  reduce: boolean;
}) {
  const [hovered, setHovered] = useState(false);
  const x = useTransform(progress, [0, 1], [reduce ? 0 : -item.scrollX, reduce ? 0 : item.scrollX]);
  const rotate = useTransform(
    progress,
    [0, 1],
    [reduce ? 0 : item.baseRotate - 5, reduce ? 0 : item.baseRotate + 5],
  );

  return (
    <motion.article
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      style={{
        x,
        rotate: hovered && !reduce ? 0 : rotate,
        zIndex: hovered ? 30 : 10 + index,
      }}
      animate={{
        scale: hovered && !reduce ? 1.08 : 1,
        y: hovered && !reduce ? -12 : 0,
      }}
      transition={{ type: 'spring', stiffness: 360, damping: 20 }}
      className="relative w-full max-w-[300px] aspect-square mx-auto lg:-mx-5 cursor-pointer select-none"
    >
      <svg
        viewBox="0 0 280 280"
        className="w-full h-full seal-shadow"
        aria-hidden="true"
      >
        <path d={ROSETTE_PATH} fill={item.fill} stroke="var(--ink)" strokeWidth="2.5" />
      </svg>

      <div className="absolute inset-0 flex flex-col justify-between p-9 sm:p-10 text-[var(--paper-pure)]">
        <div>
          <span className="font-display text-2xl leading-none text-[var(--lime)] block mb-1">“</span>
          <p className="text-xs sm:text-[13px] font-medium leading-snug">{item.quote}</p>
        </div>
        <div className="pt-2 border-t border-white/20">
          <div className="font-display text-xs text-[var(--lime)]">
            {item.role}
          </div>
          <div className="font-mono text-[10px] opacity-80">{item.domain}</div>
        </div>
      </div>
    </motion.article>
  );
}

/**
 * Full-bleed Deep Oxblood atmospheric band with scalloped wave edges &
 * 4 overlapping scroll-rotating rosette cards (inspired by Krackerz's "YOU'RE NOT ALONE").
 */
export function ScallopSealsSection({ ctaTo }: { ctaTo: string }) {
  const sectionRef = useRef<HTMLElement | null>(null);
  const reduce = useReducedMotion();
  const { scrollYProgress } = useScroll({
    target: sectionRef,
    offset: ['start end', 'end start'],
  });

  return (
    <section
      ref={sectionRef}
      className="relative bg-[var(--oxblood)] text-[var(--paper-pure)] py-24 sm:py-32 overflow-hidden"
    >
      {/* Top Scalloped Cut-In Edge */}
      <div
        aria-hidden="true"
        className="absolute top-0 left-0 right-0 h-5 pointer-events-none"
        style={{
          backgroundImage:
            'radial-gradient(circle at 20px 0px, var(--paper-pure) 20px, transparent 20.5px)',
          backgroundSize: '40px 20px',
          backgroundRepeat: 'repeat-x',
        }}
      />

      {/* Subtle architectural dot pattern inside dark band */}
      <div
        aria-hidden="true"
        className="absolute inset-0 opacity-15 pointer-events-none"
        style={{
          backgroundImage: 'radial-gradient(var(--paper-pure) 1px, transparent 1px)',
          backgroundSize: '24px 24px',
        }}
      />

      <div className="relative z-10 max-w-6xl mx-auto px-4 sm:px-6">
        <motion.div
          initial={reduce ? false : { opacity: 0, y: 24 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, amount: 0.4 }}
          transition={{ duration: 0.5, ease: [0.23, 1, 0.32, 1] }}
          className="text-center mb-12 sm:mb-16"
        >
          <h2 className="font-display text-4xl sm:text-5xl lg:text-6xl leading-tight inline-flex flex-wrap items-center justify-center gap-x-3 gap-y-1">
            <span>YOU’RE</span>
            <span className="font-script text-5xl sm:text-6xl lg:text-7xl text-[var(--lime)] font-normal px-1">
              not
            </span>
            <span>THE ONLY ONE FORGETTING</span>
            <motion.span
              animate={reduce ? undefined : { rotate: [-8, 10, -8], scale: [1, 1.12, 1] }}
              transition={{ duration: 2.6, repeat: Infinity, ease: 'easeInOut' }}
              className="inline-flex items-center justify-center w-11 h-11 rounded-xl bg-[var(--lime)] text-[var(--ink)] border-3 border-[var(--paper-pure)] shadow-[var(--shadow-sticker)]"
              aria-hidden="true"
            >
              <Zap size={22} strokeWidth={2.8} fill="currentColor" />
            </motion.span>
          </h2>
        </motion.div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 lg:gap-0 items-center justify-items-center mb-12">
          {SEAL_QUOTES.map((item, idx) => (
            <SealCard
              key={item.id}
              item={item}
              index={idx}
              progress={scrollYProgress}
              reduce={Boolean(reduce)}
            />
          ))}
        </div>

        <div className="text-center">
          <KineticButton to={ctaTo} size="lg">
            Beat the forgetting curve
          </KineticButton>
        </div>
      </div>

      {/* Bottom Scalloped Cut-In Edge */}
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
    </section>
  );
}
