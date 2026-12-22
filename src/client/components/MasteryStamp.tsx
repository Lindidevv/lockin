import { useEffect } from 'react';
import { useCortex } from '../cortex/stage';
import { KineticButton } from './KineticButton';

interface MasteryStampProps {
  title: string;
  subtitle: string;
  reviewedCount: number;
  scorePct?: number;
  onContinue: () => void;
  actionLabel?: string;
}

/** End of a session: the cell fires once at full strength, then the way back. */
export function MasteryStamp({
  title,
  subtitle,
  reviewedCount,
  scorePct,
  onContinue,
  actionLabel = 'Back to the cortex',
}: MasteryStampProps) {
  const cortex = useCortex();
  useEffect(() => {
    cortex.fire(1);
  }, [cortex]);

  return (
    <div className="session-end">
      <h1>{title}</h1>
      <p>{subtitle}</p>
      <p className="session-count">
        {reviewedCount} {reviewedCount === 1 ? 'memory' : 'memories'} recalled
        {scorePct !== undefined ? `, ${scorePct}% correct` : ''}
      </p>
      <KineticButton onClick={onContinue} size="lg">
        {actionLabel}
      </KineticButton>
    </div>
  );
}
