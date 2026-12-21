import { useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { ArrowRight } from 'lucide-react';

interface LockinMascotProps {
  size?: number;
  className?: string;
  interactive?: boolean;
  locked?: boolean;
}

/**
 * LATCH — LOCKIN's original animated padlock-spark mascot.
 * Click or hover to pop the shackle open and snap it shut with spring physics.
 */
export function LockinMascot({
  size = 64,
  className = '',
  interactive = true,
  locked: controlledLocked,
}: LockinMascotProps) {
  const reduce = useReducedMotion();
  const [unlatched, setUnlatched] = useState(false);
  const isOpen = controlledLocked !== undefined ? !controlledLocked : unlatched;

  return (
    <motion.span
      className={`inline-inline-flex items-center justify-center select-none ${
        interactive ? 'cursor-pointer' : ''
      } ${className}`}
      style={{ display: 'inline-flex', width: size, height: size }}
      onHoverStart={() => interactive && setUnlatched(true)}
      onHoverEnd={() => interactive && setUnlatched(false)}
      onTap={() => interactive && setUnlatched((v) => !v)}
      whileHover={reduce || !interactive ? undefined : { rotate: -6, scale: 1.08 }}
      whileTap={reduce || !interactive ? undefined : { scale: 0.92, rotate: 4 }}
      transition={{ type: 'spring', stiffness: 420, damping: 18 }}
      aria-hidden="true"
    >
      <svg
        viewBox="0 0 88 88"
        width={size}
        height={size}
        className="overflow-visible die-cut-sticker"
        aria-hidden="true"
      >
        {/* White die-cut sticker outline */}
        <g stroke="var(--paper-pure)" strokeWidth="7" strokeLinejoin="round" strokeLinecap="round">
          <path d="M27 38 V26 C27 14 61 14 61 26 V38" fill="none" />
          <rect x="16" y="34" width="56" height="44" rx="14" fill="var(--paper-pure)" />
        </g>

        {/* Animated Shackle */}
        <motion.path
          d="M27 38 V26 C27 14 61 14 61 26 V38"
          fill="none"
          stroke="var(--ink)"
          strokeWidth="9"
          strokeLinecap="round"
          initial={false}
          animate={
            reduce
              ? { y: 0, rotate: 0 }
              : isOpen
                ? { y: -7, rotate: -14 }
                : { y: 0, rotate: 0 }
          }
          style={{ originX: '27px', originY: '36px' }}
          transition={{ type: 'spring', stiffness: 460, damping: 18 }}
        />
        <motion.path
          d="M27 38 V26 C27 14 61 14 61 26 V38"
          fill="none"
          stroke="var(--lime)"
          strokeWidth="3.5"
          strokeLinecap="round"
          initial={false}
          animate={
            reduce
              ? { y: 0, rotate: 0 }
              : isOpen
                ? { y: -7, rotate: -14 }
                : { y: 0, rotate: 0 }
          }
          style={{ originX: '27px', originY: '36px' }}
          transition={{ type: 'spring', stiffness: 460, damping: 18 }}
        />

        {/* Padlock Body */}
        <rect
          x="16"
          y="34"
          width="56"
          height="44"
          rx="14"
          fill="var(--vermilion)"
          stroke="var(--ink)"
          strokeWidth="3.5"
        />

        {/* Expressive Eyes */}
        <motion.g
          animate={
            reduce
              ? undefined
              : {
                  scaleY: [1, 1, 0.12, 1, 1],
                }
          }
          transition={{ duration: 4.4, repeat: Infinity, times: [0, 0.9, 0.94, 0.98, 1] }}
          style={{ originY: '51px' }}
        >
          <circle cx="33" cy="51" r="6.5" fill="var(--paper-pure)" stroke="var(--ink)" strokeWidth="2.4" />
          <circle cx="55" cy="51" r="6.5" fill="var(--paper-pure)" stroke="var(--ink)" strokeWidth="2.4" />
          <circle cx="34.5" cy="51" r="3" fill="var(--ink)" />
          <circle cx="56.5" cy="51" r="3" fill="var(--ink)" />
        </motion.g>

        {/* Determined Brows */}
        <path
          d="M25 43 L39 45 M63 43 L49 45"
          stroke="var(--ink)"
          strokeWidth="3"
          strokeLinecap="round"
        />

        {/* Acid-Lime Spark Keyhole Smile */}
        <path
          d="M44 59 L40 67 H45 L42 73 L50 64 H45 L48 59 Z"
          fill="var(--lime)"
          stroke="var(--ink)"
          strokeWidth="1.8"
          strokeLinejoin="round"
        />
      </svg>
    </motion.span>
  );
}

/**
 * Custom Wordmark where the "O" is a tactile scalloped padlock badge.
 */
export function LockinWordmark({
  size = 'md',
  light = false,
}: {
  size?: 'sm' | 'md' | 'lg';
  light?: boolean;
}) {
  const textClass =
    size === 'lg' ? 'text-2xl sm:text-3xl' : size === 'sm' ? 'text-lg' : 'text-xl sm:text-2xl';
  const badgeSize = size === 'lg' ? 28 : size === 'sm' ? 19 : 23;

  return (
    <span
      className={`inline-flex items-center font-display tracking-tight leading-none select-none ${textClass}`}
      style={{ color: light ? 'var(--paper-pure)' : 'var(--ink)' }}
    >
      <span>L</span>
      <span
        className="inline-flex items-center justify-center mx-[1px] -translate-y-[1px]"
        style={{ width: badgeSize, height: badgeSize }}
        aria-hidden="true"
      >
        <svg viewBox="0 0 36 36" width={badgeSize} height={badgeSize}>
          <path
            d="M18 2 L22 5.5 L27 4.2 L28.8 9 L33.5 11 L32.2 16 L35 20.2 L31.2 23.8 L31.8 29 L26.8 30.2 L24 34.5 L19.2 32.5 L15 35 L11.8 30.8 L6.6 30.6 L6.2 25.4 L2 22.4 L4.2 17.6 L2.4 12.6 L7.2 10.2 L8.2 5 L13.4 5.8 Z"
            fill="var(--vermilion)"
            stroke="var(--ink)"
            strokeWidth="2"
          />
          <rect x="13" y="16" width="10" height="8" rx="2.5" fill="var(--lime)" stroke="var(--ink)" strokeWidth="1.8" />
          <path
            d="M15 16 V13 C15 10.5 21 10.5 21 13 V16"
            fill="none"
            stroke="var(--paper-pure)"
            strokeWidth="2.2"
            strokeLinecap="round"
          />
        </svg>
      </span>
      <span>CKIN</span>
    </span>
  );
}

/**
 * Reusable scalloped starburst seal (used inside CTA buttons, badges, and FAQ toggles).
 */
export function ScallopBurst({
  size = 28,
  fill = 'var(--vermilion)',
  stroke = 'var(--ink)',
  children,
  className = '',
}: {
  size?: number;
  fill?: string;
  stroke?: string;
  children?: React.ReactNode;
  className?: string;
}) {
  return (
    <span
      className={`relative inline-flex items-center justify-center shrink-0 ${className}`}
      style={{ width: size, height: size }}
    >
      <svg
        viewBox="0 0 36 36"
        width={size}
        height={size}
        className="absolute inset-0"
        aria-hidden="true"
      >
        <path
          d="M18 2 L22 5.5 L27 4.2 L28.8 9 L33.5 11 L32.2 16 L35 20.2 L31.2 23.8 L31.8 29 L26.8 30.2 L24 34.5 L19.2 32.5 L15 35 L11.8 30.8 L6.6 30.6 L6.2 25.4 L2 22.4 L4.2 17.6 L2.4 12.6 L7.2 10.2 L8.2 5 L13.4 5.8 Z"
          fill={fill}
          stroke={stroke}
          strokeWidth="2"
          strokeLinejoin="round"
        />
      </svg>
      <span className="relative z-10 inline-flex items-center justify-center">
        {children ?? <ArrowRight size={Math.round(size * 0.5)} strokeWidth={3} color="var(--paper-pure)" />}
      </span>
    </span>
  );
}
