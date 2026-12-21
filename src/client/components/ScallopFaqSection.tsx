import { useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { Plus } from 'lucide-react';
import { LockinMascot, ScallopBurst } from './LockinMascot';

const FAQS = [
  {
    q: 'How does the AI Video Watcher actually work?',
    a: 'Paste any YouTube URL, upload a short lecture clip (up to 20 MB), or paste a transcript. Gemini 3.8 Flash inspects visual slides, code on screen, whiteboard equations, and spoken explanation, then imports timestamped key moments and candidate FSRS recall cards directly into your topic folder.',
  },
  {
    q: 'Does LOCKIN overwrite my own notes when AI verifies them?',
    a: 'Never. Every topic folder strictly separates Your Notes (editable Markdown on the left) from AI-Verified Reference Notes (Electric Cobalt layer on the right) that flags misconceptions, confirms correct mental models, and appends interview edge cases.',
  },
  {
    q: 'What is FSRS-5 and how do Auto-Decay Quizzes trigger?',
    a: 'FSRS-5 (Free Spaced Repetition Scheduler) models your exact stability and retrievability percentage for each card. Whenever a folder’s average retention drops below 75%, LOCKIN flags it on your Radar and builds a targeted 5-minute recovery quiz that credits your FSRS intervals when you finish.',
  },
  {
    q: 'Can I use LOCKIN for trading, economy, and AI engineering, not just college CS?',
    a: 'Yes! Folders support CS & College, AI Engineering, Technology, Trading & Patterns, Macro Economy, and Custom domains, each with independent retention tracking, video breakdowns, and Interview or Hackathon Gauntlet quiz modes.',
  },
  {
    q: 'Is it really free, and what is BYOK mode?',
    a: 'Every account gets unlimited FSRS-5 daily drills, dual-layer folders, and free daily AI video/quiz quotas. Power learners can optionally save their own encrypted Gemini API key in Settings (AES-256-GCM) for unlimited video watching and rubric grading.',
  },
];

export function ScallopFaqSection() {
  const [openIdx, setOpenIdx] = useState<number | null>(0);
  const reduce = useReducedMotion();

  return (
    <section id="faq" className="py-20 sm:py-28 bg-[var(--paper)]">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-start">
        {/* Left Sticky Mascot & Poster Heading */}
        <div className="lg:col-span-5 lg:sticky lg:top-24">
          <h2 className="font-display text-4xl sm:text-5xl leading-[1.03] text-[var(--ink)] mb-6">
            BEFORE YOU{' '}
            <span className="sticker-lime inline-block mt-2">LOCK IN</span>
          </h2>
          <p className="text-sm sm:text-base text-[var(--ink-muted)] max-w-sm mb-8">
            Straight answers on how LOCKIN watches lectures, separates AI notes from yours, and
            schedules recall before memory decays.
          </p>

          <motion.div
            animate={reduce ? undefined : { y: [0, -10, 0], rotate: [-4, 4, -4] }}
            transition={{ duration: 4.2, repeat: Infinity, ease: 'easeInOut' }}
            className="inline-flex items-center gap-4"
          >
            <LockinMascot size={108} interactive />
            <div className="rounded-2xl border-2 border-[var(--border-ink)] bg-[var(--paper-pure)] px-4 py-2.5 shadow-[var(--shadow-hard)] text-xs font-bold text-[var(--ink)] max-w-[180px]">
              Tap Latch to test the spring shackle!
            </div>
          </motion.div>
        </div>

        {/* Right Animated Accordion with Spinning Scalloped Lime "+" Starburst */}
        <div className="lg:col-span-7 space-y-3.5">
          {FAQS.map((item, idx) => {
            const isOpen = openIdx === idx;
            return (
              <div
                key={item.q}
                className="rounded-2xl border-2 border-[var(--border-ink)] bg-[var(--paper-pure)] shadow-[var(--shadow-card)] overflow-hidden transition-shadow duration-200 hover:shadow-[var(--shadow-hard)]"
              >
                <button
                  type="button"
                  onClick={() => setOpenIdx(isOpen ? null : idx)}
                  aria-expanded={isOpen}
                  className="w-full px-5 sm:px-6 py-4 sm:py-5 flex items-center justify-between gap-4 text-left cursor-pointer"
                >
                  <span className="font-semibold text-sm sm:text-base text-[var(--ink)]">
                    {item.q}
                  </span>
                  <motion.span
                    animate={{ rotate: isOpen ? 45 : 0 }}
                    transition={
                      reduce
                        ? { duration: 0.01 }
                        : { type: 'spring', stiffness: 420, damping: 22 }
                    }
                    className="shrink-0"
                  >
                    <ScallopBurst size={34} fill="var(--lime)" stroke="var(--ink)">
                      <Plus size={16} strokeWidth={3} color="var(--ink)" />
                    </ScallopBurst>
                  </motion.span>
                </button>

                <AnimatePresence initial={false}>
                  {isOpen && (
                    <motion.div
                      key="answer"
                      initial={reduce ? false : { height: 0, opacity: 0 }}
                      animate={{ height: 'auto', opacity: 1 }}
                      exit={reduce ? undefined : { height: 0, opacity: 0 }}
                      transition={{ duration: 0.26, ease: [0.23, 1, 0.32, 1] }}
                      className="overflow-hidden"
                    >
                      <div className="px-5 sm:px-6 pb-5 pt-1 text-sm text-[var(--ink-muted)] leading-relaxed border-t border-[var(--border-soft)]">
                        {item.a}
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
