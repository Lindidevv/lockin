import { useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { Check, RotateCcw, Sparkles, Zap } from 'lucide-react';

interface DemoPrompt {
  folder: string;
  domain: string;
  question: string;
  options: string[];
  correctIdx: number;
  takeaway: string;
}

const DEMO_PROMPTS: DemoPrompt[] = [
  {
    folder: 'Databases · MySQL',
    domain: 'CS',
    question: 'Why does InnoDB default to a B+ Tree index instead of a Hash index?',
    options: [
      'B+ Trees support sorted range queries & ORDER BY',
      'Hash indexes cannot store strings',
    ],
    correctIdx: 0,
    takeaway: 'Exact hit: stability jumped from 2.1d to 8.4d.',
  },
  {
    folder: 'AI Engineering · RAG',
    domain: 'AI',
    question: 'When does Hybrid Search (BM25 + Dense) beat pure vector similarity?',
    options: [
      'Only on images',
      'Exact IDs, error codes, acronyms & rare terms',
    ],
    correctIdx: 1,
    takeaway: 'Locked in: stability jumped from 3.4d to 14.2d.',
  },
  {
    folder: 'Trading · Market Structure',
    domain: 'TRD',
    question: 'What invalidates a bullish Break of Structure (BOS) pullback entry?',
    options: [
      'A decisive close below the origin swing low',
      'A single red wick inside the FVG',
    ],
    correctIdx: 0,
    takeaway: 'Locked in: stability jumped from 4.0d to 16.5d.',
  },
];

const DECAY_PATH = 'M 16 28 C 72 34, 128 96, 210 132 C 266 156, 312 164, 384 170';
const LOCKED_PATH = 'M 16 28 C 82 32, 134 84, 194 96 L 200 22 C 264 25, 322 36, 384 44';

export function DecayCurveInteractive() {
  const reduce = useReducedMotion();
  const [promptIdx, setPromptIdx] = useState(0);
  const [recalled, setRecalled] = useState(false);
  const [wrongAttempt, setWrongAttempt] = useState(false);

  const current = DEMO_PROMPTS[promptIdx];

  function handlePick(idx: number) {
    if (idx === current.correctIdx) {
      setWrongAttempt(false);
      setRecalled(true);
    } else {
      setWrongAttempt(true);
    }
  }

  function handleNext() {
    setRecalled(false);
    setWrongAttempt(false);
    setPromptIdx((i) => (i + 1) % DEMO_PROMPTS.length);
  }

  return (
    <div className="folder-tab-shell w-full">
      <div
        className="folder-tab-ear transition-colors duration-200"
        style={{
          backgroundColor: recalled ? 'var(--lime)' : 'var(--vermilion)',
          color: recalled ? 'var(--lime-ink)' : 'var(--paper-pure)',
        }}
      >
        <Zap size={14} strokeWidth={2.5} />
        <span>{recalled ? 'Memory Locked · 99%' : 'Decaying · 58% Retention'}</span>
      </div>

      <div className="folder-tab-body p-5 sm:p-7 relative overflow-hidden">
        {/* Celebratory Lock-In Corner Stamp */}
        <AnimatePresence>
          {recalled && (
            <motion.div
              initial={reduce ? false : { opacity: 0, scale: 1.5, rotate: -14 }}
              animate={{ opacity: 1, scale: 1, rotate: -6 }}
              exit={{ opacity: 0, scale: 0.9 }}
              transition={{ type: 'spring', stiffness: 420, damping: 18 }}
              className="hidden sm:inline-flex items-center gap-1.5 absolute top-5 right-5 z-20 px-3 py-1 rounded-xl border-2 border-[var(--border-ink)] bg-[var(--lime)] text-[var(--ink)] font-display text-xs shadow-[var(--shadow-hard)]"
            >
              <Sparkles size={13} />
              LOCKED IN
            </motion.div>
          )}
        </AnimatePresence>

        <div className="flex items-center justify-between gap-3 mb-3">
          <div className="flex items-center gap-2">
            <span className="font-mono text-xs font-bold px-2.5 py-1 rounded-md bg-[var(--ink)] text-[var(--lime)]">
              {current.domain}
            </span>
            <span className="font-mono text-xs font-semibold px-2.5 py-1 rounded-md bg-[var(--sand)] text-[var(--ink)]">
              {current.folder}
            </span>
          </div>
          <button
            type="button"
            onClick={handleNext}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--ink-muted)] hover:text-[var(--ink)] cursor-pointer"
          >
            <RotateCcw size={13} />
            Next topic
          </button>
        </div>

        {/* Live Ebbinghaus Curve SVG */}
        <div className="relative rounded-2xl border border-[var(--border-soft)] bg-[var(--paper)] p-3.5 mb-4">
          <div className="flex justify-between text-xs font-semibold tabular-nums text-[var(--ink-subtle)] mb-1">
            <span>100% Recall</span>
            <span
              className="font-bold"
              style={{ color: recalled ? 'var(--emerald)' : 'var(--vermilion)' }}
            >
              {recalled ? 'FSRS Spike → Next due in 12d' : 'Forgetting threshold (75%)'}
            </span>
          </div>

          <svg
            viewBox="0 0 400 184"
            className="w-full h-36 sm:h-44 overflow-visible"
            role="img"
            aria-label="Interactive forgetting curve showing memory decay and spaced-repetition recall spike"
          >
            {/* 75% Danger Threshold Line */}
            <line
              x1="12"
              y1="96"
              x2="388"
              y2="96"
              stroke="var(--vermilion)"
              strokeOpacity="0.45"
              strokeDasharray="5 5"
              strokeWidth="1.5"
            />
            <text
              x="16"
              y="90"
              fill="var(--vermilion)"
              fontSize="10"
              fontFamily="var(--font-mono)"
            >
              Auto-quiz trigger · 75%
            </text>

            {/* Ghost baseline curve */}
            <path
              d={DECAY_PATH}
              fill="none"
              stroke="var(--border-soft)"
              strokeWidth="2"
              strokeDasharray="4 4"
            />

            {/* Active animated memory wave */}
            <motion.path
              d={recalled ? LOCKED_PATH : DECAY_PATH}
              fill="none"
              stroke={recalled ? 'var(--emerald)' : 'var(--vermilion)'}
              strokeWidth="4.5"
              strokeLinecap="round"
              initial={false}
              animate={{ d: recalled ? LOCKED_PATH : DECAY_PATH }}
              transition={
                reduce
                  ? { duration: 0.01 }
                  : { type: 'spring', duration: 0.52, bounce: 0.22 }
              }
            />

            {/* Pulsing outer halo ring */}
            {!reduce && (
              <motion.circle
                r="14"
                fill="none"
                stroke={recalled ? 'var(--emerald)' : 'var(--vermilion)'}
                strokeWidth="2"
                initial={false}
                animate={{
                  cx: recalled ? 200 : 210,
                  cy: recalled ? 22 : 132,
                  scale: [1, 1.55, 1],
                  opacity: [0.65, 0, 0.65],
                }}
                transition={{
                  cx: { type: 'spring', duration: 0.48, bounce: 0.22 },
                  cy: { type: 'spring', duration: 0.48, bounce: 0.22 },
                  scale: { duration: 2, repeat: Infinity, ease: 'easeOut' },
                  opacity: { duration: 2, repeat: Infinity, ease: 'easeOut' },
                }}
              />
            )}

            {/* Active pulse node */}
            <motion.circle
              r="7.5"
              fill={recalled ? 'var(--lime)' : 'var(--vermilion)'}
              stroke="var(--ink)"
              strokeWidth="2.5"
              initial={false}
              animate={{
                cx: recalled ? 200 : 210,
                cy: recalled ? 22 : 132,
              }}
              transition={
                reduce
                  ? { duration: 0.01 }
                  : { type: 'spring', duration: 0.48, bounce: 0.24 }
              }
            />
          </svg>
        </div>

        {/* Live 1-Click Recall Test */}
        <p className="text-sm sm:text-base font-semibold text-[var(--ink)] mb-3">
          {current.question}
        </p>

        {!recalled ? (
          <div className="grid grid-cols-1 gap-2">
            {current.options.map((opt, idx) => (
              <button
                key={opt}
                type="button"
                onClick={() => handlePick(idx)}
                className="text-left px-4 py-3 rounded-xl border-2 border-[var(--border-ink)] bg-[var(--paper)] hover:bg-[var(--lime)] text-sm font-medium text-[var(--ink)] cursor-pointer transition-[background-color,transform] duration-150 active:scale-[0.99]"
              >
                <span className="font-mono text-xs font-bold mr-2 opacity-65">{idx + 1}.</span>
                {opt}
              </button>
            ))}
            {wrongAttempt && (
              <p className="text-xs font-semibold text-[var(--vermilion)] mt-1">
                Not quite. Try the other mechanism to snap the curve back up!
              </p>
            )}
          </div>
        ) : (
          <motion.div
            initial={reduce ? false : { opacity: 0, y: 6, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={{ type: 'spring', stiffness: 400, damping: 24 }}
            className="flex items-center justify-between gap-3 rounded-xl border-2 border-[var(--border-ink)] bg-[var(--lime)] px-4 py-3 text-sm font-semibold text-[var(--lime-ink)]"
          >
            <span className="inline-flex items-center gap-2">
              <Check size={16} strokeWidth={3} />
              {current.takeaway}
            </span>
            <button
              type="button"
              onClick={handleNext}
              className="underline font-bold text-xs shrink-0 cursor-pointer"
            >
              Try another
            </button>
          </motion.div>
        )}
      </div>
    </div>
  );
}
