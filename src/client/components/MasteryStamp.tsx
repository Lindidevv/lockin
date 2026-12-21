import { motion, useReducedMotion } from 'motion/react';
import { CheckCircle2 } from 'lucide-react';
import { KineticButton } from './KineticButton';
import { LockinMascot } from './LockinMascot';

interface MasteryStampProps {
  title: string;
  subtitle: string;
  reviewedCount: number;
  scorePct?: number;
  onContinue: () => void;
  actionLabel?: string;
}

export function MasteryStamp({
  title,
  subtitle,
  reviewedCount,
  scorePct,
  onContinue,
  actionLabel = 'Back to Radar',
}: MasteryStampProps) {
  const reduce = useReducedMotion();

  return (
    <motion.div
      initial={reduce ? false : { opacity: 0, scale: 0.94, y: 14 }}
      animate={{ opacity: 1, scale: 1, y: 0 }}
      transition={{ type: 'spring', stiffness: 360, damping: 24 }}
      className="max-w-lg mx-auto text-center py-10 px-6 rounded-3xl border-2 border-[var(--border-ink)] bg-[var(--paper-elevated)] shadow-[var(--shadow-hard-lg)]"
    >
      <div className="flex justify-center mb-3">
        <LockinMascot size={74} locked />
      </div>

      <div className="inline-flex items-center gap-2 px-5 py-2.5 rounded-2xl border-2 border-[var(--border-ink)] bg-[var(--lime)] text-[var(--lime-ink)] font-display text-lg uppercase tracking-tight animate-stamp-slam mb-5">
        <CheckCircle2 size={22} strokeWidth={2.5} />
        <span>LOCKED IN</span>
      </div>

      <h2 className="text-2xl sm:text-3xl font-display text-[var(--ink)] mb-2">{title}</h2>
      <p className="text-sm text-[var(--ink-muted)] mb-6">{subtitle}</p>

      <div className="grid grid-cols-2 gap-3 mb-6">
        <div className="rounded-2xl border border-[var(--border-soft)] bg-[var(--paper)] p-4">
          <div className="font-mono text-2xl font-bold text-[var(--ink)]">{reviewedCount}</div>
          <div className="text-xs text-[var(--ink-muted)]">Items scheduled by FSRS-5</div>
        </div>
        <div className="rounded-2xl border border-[var(--border-soft)] bg-[var(--paper)] p-4">
          <div className="font-mono text-2xl font-bold text-[var(--emerald)]">
            {typeof scorePct === 'number' ? `${scorePct}%` : 'Reset'}
          </div>
          <div className="text-xs text-[var(--ink-muted)]">
            {typeof scorePct === 'number' ? 'Quiz Mastery Score' : 'Forgetting Curve'}
          </div>
        </div>
      </div>

      <KineticButton onClick={onContinue} size="md" className="w-full">
        {actionLabel}
      </KineticButton>
    </motion.div>
  );
}
