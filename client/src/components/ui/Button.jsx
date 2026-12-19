import { forwardRef } from 'react';
import { Link } from 'react-router-dom';
import { cn } from '../../lib/format';
import { Spinner } from './Feedback';

const VARIANTS = {
  primary: 'bg-brand text-white border-brand hover:bg-brand-hover hover:border-brand-hover',
  secondary: 'bg-surface text-ink border-line-strong hover:bg-subtle',
  ghost: 'bg-transparent text-ink border-transparent hover:bg-subtle',
  danger: 'bg-danger text-white border-danger hover:opacity-90',
  'danger-outline': 'bg-surface text-danger border-danger/60 hover:bg-danger-soft',
};

const SIZES = {
  sm: 'min-h-[36px] px-3 text-[0.9375rem] gap-1.5',
  md: 'min-h-[44px] px-4 text-base gap-2',
  lg: 'min-h-[52px] px-6 text-[1.0625rem] gap-2',
};

export const buttonClass = ({ variant = 'primary', size = 'md', block = false, className } = {}) =>
  cn(
    'inline-flex items-center justify-center rounded border font-semibold no-underline transition-colors select-none',
    'disabled:opacity-55 disabled:cursor-not-allowed',
    VARIANTS[variant],
    SIZES[size],
    block && 'w-full',
    className
  );

export const Button = forwardRef(function Button(
  { variant, size, block, loading = false, disabled, className, children, type = 'button', icon: Icon, ...props },
  ref
) {
  return (
    <button
      ref={ref}
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={buttonClass({ variant, size, block, className })}
      {...props}
    >
      {loading ? <Spinner className="h-4 w-4" /> : Icon ? <Icon aria-hidden className="h-[18px] w-[18px]" /> : null}
      {children}
    </button>
  );
});

export function ButtonLink({ to, variant, size, block, className, children, icon: Icon, ...props }) {
  return (
    <Link to={to} className={buttonClass({ variant, size, block, className })} {...props}>
      {Icon && <Icon aria-hidden className="h-[18px] w-[18px]" />}
      {children}
    </Link>
  );
}
