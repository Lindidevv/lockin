import { useRef, type ReactNode } from 'react';
import { motion, useReducedMotion, useScroll, useSpring, useTransform, type MotionValue } from 'motion/react';

export interface Step {
  key: string;
  title: string;
  by?: string;
  body: ReactNode;
}

/** Steps strung along an axon. Scrolling sends the impulse down it, and each step lights as it passes. */
export function Pathway({ steps }: { steps: Step[] }) {
  const reduce = useReducedMotion();
  const ref = useRef<HTMLOListElement | null>(null);
  const { scrollYProgress } = useScroll({ target: ref, offset: ['start 0.72', 'end 0.6'] });
  const progress = useSpring(scrollYProgress, { stiffness: 140, damping: 28, restDelta: 0.001 });
  return (
    <ol ref={ref} className="path">
      <motion.span className="path-axon" aria-hidden="true" style={reduce ? undefined : { scaleY: progress }} />
      {steps.map((s, i) => (
        <PathStep key={s.key} step={s} at={steps.length > 1 ? i / (steps.length - 1) : 0} progress={progress} still={Boolean(reduce)} />
      ))}
    </ol>
  );
}

function PathStep({ step, at, progress, still }: { step: Step; at: number; progress: MotionValue<number>; still: boolean }) {
  const from = Math.max(0, at - 0.12);
  const lit = useTransform(progress, [from, Math.max(from + 0.01, at)], [0, 1]);
  const x = useTransform(lit, [0, 1], [18, 0]);
  return (
    <li>
      <motion.i aria-hidden="true" style={still ? undefined : { scale: lit }} />
      <motion.div style={still ? undefined : { x }}>
        <h3>{step.title}</h3>
        {step.by && <p className="path-by">{step.by}</p>}
        <div className="path-body">{step.body}</div>
      </motion.div>
    </li>
  );
}
