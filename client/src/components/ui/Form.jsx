import { forwardRef, useId, cloneElement, isValidElement, Children } from 'react';
import { cn } from '../../lib/format';

const control =
  'block w-full rounded border bg-surface text-ink text-base min-h-[44px] px-3 py-2 placeholder:text-ink-muted/80 ' +
  'focus:outline-none focus:ring-2 focus:ring-brand/40 focus:border-brand disabled:bg-subtle disabled:text-ink-muted';

const border = (invalid) => (invalid ? 'border-danger' : 'border-line-strong');

/**
 * Label, hint and error around one form control. The control gets the id,
 * aria-describedby and aria-invalid automatically.
 */
export function Field({ label, hint, error, required, filter = false, children, className, id: givenId }) {
  const autoId = useId();
  const id = givenId || autoId;
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const child = Children.only(children);
  // A plain wrapper (e.g. <div> around an input and a button) is left alone:
  // pass the same `id` to the Field and to the input inside it.
  const control = isValidElement(child) && typeof child.type !== 'string'
    ? cloneElement(child, {
        id,
        invalid: Boolean(error),
        'aria-describedby': [hintId, errorId].filter(Boolean).join(' ') || undefined,
        'aria-required': required || undefined,
      })
    : child;
  return (
    <div className={cn('space-y-1.5', className)}>
      {label && (
        <label htmlFor={id} className="block font-semibold text-[0.9375rem] text-ink">
          {label}
          {!required && !filter && <span className="font-normal text-ink-muted"> (optional)</span>}
        </label>
      )}
      {hint && (
        <p id={hintId} className="text-sm text-ink-muted">
          {hint}
        </p>
      )}
      {control}
      {error && (
        <p id={errorId} className="text-sm font-medium text-danger" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

export const Input = forwardRef(function Input({ invalid, className, ...props }, ref) {
  return <input ref={ref} aria-invalid={invalid || undefined} className={cn(control, border(invalid), className)} {...props} />;
});

export const Textarea = forwardRef(function Textarea({ invalid, className, rows = 4, ...props }, ref) {
  return (
    <textarea ref={ref} rows={rows} aria-invalid={invalid || undefined} className={cn(control, border(invalid), 'leading-relaxed', className)} {...props} />
  );
});

export const Select = forwardRef(function Select({ invalid, className, children, placeholder, ...props }, ref) {
  return (
    <select ref={ref} aria-invalid={invalid || undefined} className={cn(control, border(invalid), 'pr-8', className)} {...props}>
      {placeholder !== undefined && <option value="">{placeholder}</option>}
      {children}
    </select>
  );
});

export function Checkbox({ label, description, className, invalid, ...props }) {
  const id = useId();
  return (
    <div className={cn('flex items-start gap-3', props.disabled && 'opacity-60', className)}>
      <input
        id={props.id || id}
        type="checkbox"
        className="mt-1 h-5 w-5 shrink-0 rounded border-line-strong accent-[rgb(var(--brand))]"
        aria-invalid={invalid || undefined}
        {...props}
      />
      <label htmlFor={props.id || id} className={props.disabled ? 'cursor-not-allowed' : 'cursor-pointer'}>
        <span className="font-medium">{label}</span>
        {description && <span className="block text-sm text-ink-muted">{description}</span>}
      </label>
    </div>
  );
}

/** Large radio choices, used where a choice matters (e.g. release mode). */
export function RadioGroup({ name, value, onChange, options, legend, className }) {
  return (
    <fieldset className={cn('space-y-2', className)}>
      {legend && <legend className="font-semibold text-[0.9375rem] mb-1.5">{legend}</legend>}
      {options.map((o) => (
        <label
          key={o.value}
          className={cn(
            'flex items-start gap-3 rounded border p-3 cursor-pointer',
            value === o.value ? 'border-brand bg-brand-soft' : 'border-line hover:bg-subtle'
          )}
        >
          <input
            type="radio"
            name={name}
            value={o.value}
            checked={value === o.value}
            onChange={() => onChange(o.value)}
            className="mt-1 h-5 w-5 accent-[rgb(var(--brand))]"
          />
          <span>
            <span className="font-semibold">{o.label}</span>
            {o.description && <span className="block text-sm text-ink-muted">{o.description}</span>}
          </span>
        </label>
      ))}
    </fieldset>
  );
}
