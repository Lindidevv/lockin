import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { ScallopBurst } from './LockinMascot';

interface KineticButtonProps {
  to?: string;
  href?: string;
  onClick?: () => void;
  children: React.ReactNode;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
  type?: 'button' | 'submit';
  disabled?: boolean;
}

/**
 * Signature Krackerz-inspired double-framed acid-lime CTA with rotating
 * scalloped vermilion arrow starburst.
 */
export function KineticButton({
  to,
  href,
  onClick,
  children,
  size = 'md',
  className = '',
  type = 'button',
  disabled = false,
}: KineticButtonProps) {
  const sizeClass =
    size === 'sm'
      ? 'text-[11px] sm:text-xs py-1.5 pl-3.5 sm:pl-4 pr-1.5 sm:pr-2 gap-2 sm:gap-2.5 whitespace-nowrap'
      : size === 'lg'
        ? 'text-sm sm:text-base py-2.5 pl-6 pr-3 gap-3.5 whitespace-nowrap'
        : 'text-xs sm:text-sm py-2 pl-5 pr-2.5 gap-3 whitespace-nowrap';

  const burstSize = size === 'sm' ? 24 : size === 'lg' ? 32 : 28;

  const content = (
    <>
      <span>{children}</span>
      <span className="kinetic-burst">
        <ScallopBurst size={burstSize} fill="var(--vermilion)">
          <ArrowRight size={Math.round(burstSize * 0.52)} strokeWidth={3} color="var(--paper-pure)" />
        </ScallopBurst>
      </span>
    </>
  );

  if (to) {
    return (
      <Link to={to} className={`btn-kinetic ${sizeClass} ${className}`}>
        {content}
      </Link>
    );
  }

  if (href) {
    return (
      <a href={href} className={`btn-kinetic ${sizeClass} ${className}`}>
        {content}
      </a>
    );
  }

  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      className={`btn-kinetic ${sizeClass} ${className}`}
    >
      {content}
    </button>
  );
}
