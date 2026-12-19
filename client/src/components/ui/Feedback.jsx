import { CheckCircle2, AlertTriangle, Info, X, XCircle } from 'lucide-react';
import { cn } from '../../lib/format';
import { useToasts } from '../../store/ui';

export function Spinner({ className, label }) {
  return (
    <span role={label ? 'status' : undefined} className="inline-flex items-center gap-2">
      <svg className={cn('animate-spin h-5 w-5', className)} viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <circle cx="12" cy="12" r="9" stroke="currentColor" strokeOpacity="0.25" strokeWidth="3" />
        <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
      </svg>
      {label && <span>{label}</span>}
    </span>
  );
}

const BADGE_TONES = {
  neutral: 'bg-subtle text-ink-muted border-line',
  brand: 'bg-brand-soft text-brand-text border-brand/30',
  success: 'bg-success-soft text-success border-success/30',
  danger: 'bg-danger-soft text-danger border-danger/30',
  warning: 'bg-warning-soft text-warning border-warning/40',
  info: 'bg-info-soft text-info border-info/30',
};

export function Badge({ tone = 'neutral', children, className }) {
  return (
    <span className={cn('inline-flex items-center rounded border px-2 py-0.5 text-[0.8125rem] font-semibold whitespace-nowrap', BADGE_TONES[tone], className)}>
      {children}
    </span>
  );
}

export function Skeleton({ className }) {
  return <span aria-hidden="true" className={cn('skeleton block h-4', className)} />;
}

export function SkeletonLines({ lines = 3 }) {
  return (
    <div className="space-y-3" role="status" aria-label="Loading">
      {Array.from({ length: lines }).map((_, i) => (
        <Skeleton key={i} className={i === lines - 1 ? 'w-2/3' : 'w-full'} />
      ))}
    </div>
  );
}

export function EmptyState({ title, children, action, className }) {
  return (
    <div className={cn('border border-dashed border-line-strong rounded p-6 sm:p-8 bg-surface', className)}>
      <p className="font-semibold text-[1.0625rem]">{title}</p>
      {children && <div className="mt-1 text-ink-muted max-w-prose">{children}</div>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function ErrorState({ message = 'This page could not be loaded.', onRetry, className }) {
  return (
    <div role="alert" className={cn('border border-danger/40 bg-danger-soft rounded p-5', className)}>
      <p className="font-semibold text-danger">Something went wrong</p>
      <p className="mt-1">{message}</p>
      {onRetry && (
        <button type="button" onClick={onRetry} className="mt-3 font-semibold text-brand-text underline">
          Try again
        </button>
      )}
    </div>
  );
}

const ALERT = {
  info: { cls: 'border-info/40 bg-info-soft', Icon: Info, color: 'text-info' },
  success: { cls: 'border-success/40 bg-success-soft', Icon: CheckCircle2, color: 'text-success' },
  warning: { cls: 'border-warning/50 bg-warning-soft', Icon: AlertTriangle, color: 'text-warning' },
  danger: { cls: 'border-danger/40 bg-danger-soft', Icon: XCircle, color: 'text-danger' },
};

export function Alert({ tone = 'info', title, children, className, action }) {
  const { cls, Icon, color } = ALERT[tone];
  return (
    <div role={tone === 'danger' ? 'alert' : 'status'} className={cn('flex gap-3 rounded border p-4', cls, className)}>
      <Icon aria-hidden className={cn('h-5 w-5 mt-0.5 shrink-0', color)} />
      <div className="min-w-0 flex-1">
        {title && <p className="font-semibold">{title}</p>}
        {children && <div className={title ? 'mt-0.5' : ''}>{children}</div>}
        {action && <div className="mt-2">{action}</div>}
      </div>
    </div>
  );
}

export function Toaster() {
  const { toasts, dismiss } = useToasts();
  return (
    <div aria-live="polite" className="fixed z-[60] bottom-20 lg:bottom-6 left-1/2 -translate-x-1/2 lg:left-auto lg:right-6 lg:translate-x-0 w-[min(92vw,26rem)] space-y-2 no-print">
      {toasts.map((t) => (
        <div
          key={t.id}
          role={t.type === 'error' ? 'alert' : 'status'}
          className={cn(
            'flex items-start gap-3 rounded border bg-surface p-3.5 shadow-sm border-l-4',
            t.type === 'success' && 'border-l-success',
            t.type === 'error' && 'border-l-danger',
            t.type === 'info' && 'border-l-info'
          )}
        >
          <p className="flex-1">{t.message}</p>
          <button type="button" onClick={() => dismiss(t.id)} className="p-1 text-ink-muted hover:text-ink" aria-label="Dismiss message">
            <X className="h-4 w-4" />
          </button>
        </div>
      ))}
    </div>
  );
}
