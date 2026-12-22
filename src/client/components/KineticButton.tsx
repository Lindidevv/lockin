import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';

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

/** The one primary action on a screen. On hover an impulse runs along its axon to the arrow. */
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
  const cls = `btn-kinetic btn-kinetic-${size} ${className}`;
  const content = (
    <>
      <span>{children}</span>
      <span className="axon" aria-hidden="true">
        <ArrowRight size={size === 'lg' ? 20 : 17} strokeWidth={2.2} />
      </span>
    </>
  );
  if (to) return <Link to={to} className={cls}>{content}</Link>;
  if (href) return <a href={href} className={cls}>{content}</a>;
  return (
    <button type={type} onClick={onClick} disabled={disabled} className={cls}>
      {content}
    </button>
  );
}
