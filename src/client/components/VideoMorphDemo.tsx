import { useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { Film, FileCheck2, Sparkles, Clock } from 'lucide-react';

const STEPS = [
  {
    id: 'video',
    label: '1. Drop YouTube URL',
    timestamp: '04:18 · 11:02 · 18:45',
    headline: 'Gemini watches frames + audio',
    items: [
      { tag: '04:18', text: 'Attention Q/K/V matrix shapes captured directly from slide diagram' },
      { tag: '11:02', text: 'Why scaling by 1/sqrt(d_k) stops softmax saturation' },
      { tag: '18:45', text: 'KV-Cache memory trade-off during autoregressive decoding' },
    ],
  },
  {
    id: 'folder',
    label: '2. Folder Synthesis',
    timestamp: 'Dual-Layer Notes',
    headline: 'Your notes + AI-verified truth side by side',
    items: [
      { tag: 'YOUR NOTE', text: 'Your rough lecture takeaways stay untouched & editable' },
      { tag: 'AI VERIFIED', text: 'Misconceptions flagged + canonical formulas & edge cases added' },
      { tag: 'PROVENANCE', text: 'Every card links straight back to exact video timestamp' },
    ],
  },
  {
    id: 'quiz',
    label: '3. Auto Decay Quiz',
    timestamp: 'FSRS-5 Active Recall',
    headline: 'Interview & hackathon pressure drills',
    items: [
      { tag: 'INTERVIEW', text: '"Walk me through why KV-cache grows linearly with sequence length."' },
      { tag: 'RUBRIC', text: 'AI grades your typed recall before reveal & credits FSRS schedule' },
      { tag: 'DECAY RADAR', text: 'Auto-triggers a 5-min quiz before retention drops under 75%' },
    ],
  },
] as const;

export function VideoMorphDemo() {
  const [active, setActive] = useState(0);
  const reduce = useReducedMotion();
  const current = STEPS[active];

  return (
    <div className="rounded-3xl border-2 border-[var(--border-ink)] bg-[var(--paper-elevated)] p-6 sm:p-8 shadow-[var(--shadow-hard-lg)]">
      <div className="flex flex-wrap gap-2 mb-6">
        {STEPS.map((step, i) => {
          const isSelected = i === active;
          return (
            <button
              key={step.id}
              type="button"
              onClick={() => setActive(i)}
              className="relative px-4 py-2 rounded-xl text-sm font-semibold cursor-pointer border border-[var(--border-ink)] transition-colors duration-150"
              style={{
                color: isSelected ? 'var(--lime-ink)' : 'var(--ink)',
                backgroundColor: isSelected ? 'transparent' : 'var(--paper)',
              }}
            >
              {isSelected && (
                <motion.span
                  layoutId="morph-tab-pill"
                  className="absolute inset-0 rounded-[10px] bg-[var(--lime)] -z-0"
                  transition={
                    reduce
                      ? { duration: 0.01 }
                      : { type: 'spring', duration: 0.32, bounce: 0.12 }
                  }
                />
              )}
              <span className="relative z-10 inline-flex items-center gap-1.5">
                {i === 0 ? <Film size={14} /> : i === 1 ? <FileCheck2 size={14} /> : <Sparkles size={14} />}
                {step.label}
              </span>
            </button>
          );
        })}
      </div>

      <motion.div
        key={current.id}
        initial={reduce ? false : { opacity: 0, transform: 'translateY(8px)' }}
        animate={{ opacity: 1, transform: 'translateY(0px)' }}
        transition={{ duration: 0.22, ease: [0.23, 1, 0.32, 1] }}
      >
        <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
          <h3 className="text-xl sm:text-2xl font-display text-[var(--ink)]">{current.headline}</h3>
          <span className="inline-flex items-center gap-1.5 font-mono text-xs px-3 py-1 rounded-full bg-[var(--sand)] text-[var(--ink)]">
            <Clock size={12} />
            {current.timestamp}
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {current.items.map((item) => (
            <div
              key={item.tag}
              className="rounded-2xl border border-[var(--border-soft)] bg-[var(--paper)] p-4"
            >
              <span className="inline-block font-mono text-[11px] font-bold px-2 py-0.5 rounded bg-[var(--ink)] text-[var(--lime)] mb-2">
                {item.tag}
              </span>
              <p className="text-sm text-[var(--ink)] leading-snug">{item.text}</p>
            </div>
          ))}
        </div>
      </motion.div>
    </div>
  );
}
