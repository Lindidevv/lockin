import { useRef, type ReactNode } from 'react';
import { motion, useReducedMotion, useScroll, useTransform, type MotionValue } from 'motion/react';

/** Rises into place the first time it is scrolled to. */
export function Reveal({ children, delay = 0, className }: { children: ReactNode; delay?: number; className?: string }) {
  const reduce = useReducedMotion();
  return (
    <motion.div
      className={className}
      initial={reduce ? false : { opacity: 0, y: 36 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.15 }}
      transition={{ duration: 0.8, delay, ease: [0.23, 1, 0.32, 1] }}
    >
      {children}
    </motion.div>
  );
}

function Word({ text, progress, from, to }: { text: string; progress: MotionValue<number>; from: number; to: number }) {
  const opacity = useTransform(progress, [from, to], [0.4, 1]);
  const y = useTransform(progress, [from, to], ['0.18em', '0em']);
  return (
    <motion.span style={{ opacity, y, display: 'inline-block' }}>
      {text}
    </motion.span>
  );
}

/** A heading that comes back word by word as it is scrolled into view, the way a memory does. */
export function RecalledHeading({ children, id }: { children: string; id?: string }) {
  const reduce = useReducedMotion();
  const ref = useRef<HTMLHeadingElement | null>(null);
  const { scrollYProgress } = useScroll({ target: ref, offset: ['start 0.95', 'end 0.55'] });
  const words = children.split(' ');
  if (reduce) return <h2 id={id}>{children}</h2>;
  return (
    <h2 ref={ref} id={id}>
      <span className="sr-only">{children}</span>
      <span aria-hidden="true">
        {words.map((w, i) => (
          <span key={i}>
            <Word text={w} progress={scrollYProgress} from={(i / words.length) * 0.8} to={(i / words.length) * 0.8 + 0.2} />{' '}
          </span>
        ))}
      </span>
    </h2>
  );
}
