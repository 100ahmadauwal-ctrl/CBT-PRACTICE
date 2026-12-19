import { Link } from 'react-router-dom';
import { ChevronRight, Search } from 'lucide-react';
import { cn } from '../../lib/format';

export function Breadcrumbs({ items }) {
  if (!items?.length) return null;
  return (
    <nav aria-label="Breadcrumb" className="mb-2 no-print">
      <ol className="flex flex-wrap items-center gap-1 text-[0.9375rem] text-ink-muted">
        {items.map((item, i) => (
          <li key={item.label} className="flex items-center gap-1">
            {i > 0 && <ChevronRight aria-hidden className="h-4 w-4" />}
            {item.to && i < items.length - 1 ? (
              <Link to={item.to} className="text-ink-muted hover:text-ink underline">
                {item.label}
              </Link>
            ) : (
              <span aria-current={i === items.length - 1 ? 'page' : undefined}>{item.label}</span>
            )}
          </li>
        ))}
      </ol>
    </nav>
  );
}

export function PageHeader({ title, description, actions, breadcrumbs, className }) {
  return (
    <header className={cn('mb-6', className)}>
      <Breadcrumbs items={breadcrumbs} />
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <h1 className="text-2xl sm:text-[1.75rem]">{title}</h1>
          {description && <p className="mt-1 text-ink-muted max-w-2xl">{description}</p>}
        </div>
        {actions && <div className="flex flex-wrap gap-2 shrink-0 no-print">{actions}</div>}
      </div>
    </header>
  );
}

/** A bordered section with an optional heading row. */
export function Panel({ title, description, actions, children, className, bodyClassName, as: As = 'section' }) {
  return (
    <As className={cn('bg-surface border border-line rounded', className)}>
      {(title || actions) && (
        <div className="flex flex-wrap items-start justify-between gap-2 px-4 sm:px-5 pt-4 pb-3 border-b border-line">
          <div>
            {title && <h2 className="text-lg">{title}</h2>}
            {description && <p className="text-[0.9375rem] text-ink-muted">{description}</p>}
          </div>
          {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
        </div>
      )}
      <div className={cn('p-4 sm:p-5', bodyClassName)}>{children}</div>
    </As>
  );
}

export function Tabs({ tabs, value, onChange, label = 'Sections', className }) {
  return (
    <div role="tablist" aria-label={label} className={cn('relative flex gap-1 border-b border-line overflow-x-auto', className)}>
      {tabs.map((t) => {
        const active = t.value === value;
        return (
          <button
            key={t.value}
            role="tab"
            type="button"
            aria-selected={active}
            onClick={() => onChange(t.value)}
            className={cn(
              'px-4 min-h-[44px] -mb-px border-b-[3px] font-semibold whitespace-nowrap',
              active ? 'border-brand text-ink' : 'border-transparent text-ink-muted hover:text-ink'
            )}
          >
            {t.label}
            {t.count !== undefined && <span className="ml-1.5 text-ink-muted font-normal">({t.count})</span>}
          </button>
        );
      })}
    </div>
  );
}

/** Progress for multi-step forms. */
export function Steps({ steps, current, onSelect }) {
  return (
    <nav aria-label="Progress" className="mb-6">
      <p className="text-[0.9375rem] text-ink-muted mb-2 sm:hidden">
        Step {current + 1} of {steps.length}: <strong className="text-ink">{steps[current]}</strong>
      </p>
      <ol className="hidden sm:flex border border-line rounded bg-surface overflow-hidden">
        {steps.map((s, i) => {
          const done = i < current;
          const active = i === current;
          return (
            <li key={s} className={cn('flex-1 border-r border-line last:border-r-0', active && 'bg-brand-soft')}>
              <button
                type="button"
                disabled={!done || !onSelect}
                onClick={() => onSelect?.(i)}
                aria-current={active ? 'step' : undefined}
                className="w-full text-left px-4 py-3 disabled:cursor-default"
              >
                <span className={cn('block text-[0.8125rem] font-semibold', active ? 'text-brand-text' : 'text-ink-muted')}>
                  Step {i + 1}
                  {done && ' · done'}
                </span>
                <span className={cn('block font-semibold', !active && !done && 'text-ink-muted')}>{s}</span>
              </button>
            </li>
          );
        })}
      </ol>
      <div className="sm:hidden h-1.5 bg-subtle rounded">
        <div className="h-1.5 bg-brand rounded" style={{ width: `${((current + 1) / steps.length) * 100}%` }} />
      </div>
    </nav>
  );
}

export function SearchInput({ value, onChange, placeholder = 'Search', label = 'Search', className }) {
  return (
    <div className={cn('relative', className)}>
      <Search aria-hidden className="absolute left-3 top-1/2 -translate-y-1/2 h-[18px] w-[18px] text-ink-muted" />
      <input
        type="search"
        aria-label={label}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="block w-full rounded border border-line-strong bg-surface min-h-[44px] pl-10 pr-3 text-base focus:outline-none focus:ring-2 focus:ring-brand/40 focus:border-brand"
      />
    </div>
  );
}

/** A row of key figures in one bordered strip (instead of a grid of cards). */
export function Figures({ items, className }) {
  return (
    <dl className={cn('grid grid-cols-2 md:flex border border-line rounded bg-surface', className)}>
      {items.map((it) => (
        <div key={it.label} className="flex-1 px-4 py-3 border-line border-b md:border-b-0 md:border-r last:border-r-0 odd:border-r md:odd:border-r">
          <dt className="text-[0.875rem] text-ink-muted">{it.label}</dt>
          <dd className="text-2xl font-semibold tabular-nums mt-0.5">
            {it.to ? (
              <Link to={it.to} className="text-ink no-underline hover:underline">
                {it.value}
              </Link>
            ) : (
              it.value
            )}
          </dd>
          {it.note && <dd className="text-[0.8125rem] text-ink-muted">{it.note}</dd>}
        </div>
      ))}
    </dl>
  );
}

export function Toolbar({ children, className }) {
  // Phones: search on its own row, filters two to a row. Wider screens: one wrapping row.
  return (
    <div
      className={cn(
        'grid grid-cols-2 items-end gap-x-2.5 gap-y-3 mb-4 [&>*]:min-w-0 [&>*:first-child]:col-span-2 [&>*:last-child:nth-child(even)]:col-span-2',
        'sm:flex sm:flex-row sm:flex-wrap sm:gap-3',
        className
      )}
    >
      {children}
    </div>
  );
}
