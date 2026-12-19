import { cn } from '../lib/format';

export const EXTRA_SUBJECTS = 3;

/**
 * Picks a JAMB combination: the compulsory subject is always included and
 * exactly three more are chosen. `value` holds the ids of the three extras.
 */
export function SubjectPicker({ subjects = [], value, onChange, error, legend = 'Subjects' }) {
  const compulsory = subjects.filter((s) => s.isCompulsory);
  const others = subjects.filter((s) => !s.isCompulsory && s.active !== false);
  const full = value.length >= EXTRA_SUBJECTS;

  const toggle = (id) => {
    if (value.includes(id)) onChange(value.filter((v) => v !== id));
    else if (!full) onChange([...value, id]);
  };

  return (
    <fieldset aria-describedby="subject-picker-status">
      <legend className="font-semibold text-[0.9375rem] mb-1">{legend}</legend>
      <p id="subject-picker-status" className={cn('text-sm mb-2', full ? 'text-success' : 'text-ink-muted')} aria-live="polite">
        {compulsory.length ? `${compulsory.map((s) => s.name).join(', ')} is compulsory. ` : ''}
        {full ? 'Three subjects chosen.' : `Choose ${EXTRA_SUBJECTS - value.length} more.`}
      </p>
      <div className="grid sm:grid-cols-2 gap-2">
        {compulsory.map((s) => (
          <label key={s._id} className="flex items-center gap-3 rounded border border-line bg-subtle px-3 min-h-[44px]">
            <input type="checkbox" checked disabled className="h-5 w-5 accent-[rgb(var(--brand))]" />
            <span className="font-medium">{s.name}</span>
            <span className="ml-auto text-[0.8125rem] text-ink-muted">Compulsory</span>
          </label>
        ))}
        {others.map((s) => {
          const checked = value.includes(s._id);
          return (
            <label
              key={s._id}
              className={cn(
                'flex items-center gap-3 rounded border px-3 min-h-[44px] cursor-pointer',
                checked ? 'border-brand bg-brand-soft' : 'border-line hover:bg-subtle',
                !checked && full && 'opacity-55 cursor-not-allowed'
              )}
            >
              <input
                type="checkbox"
                checked={checked}
                disabled={!checked && full}
                onChange={() => toggle(s._id)}
                className="h-5 w-5 accent-[rgb(var(--brand))]"
              />
              <span className="font-medium">{s.name}</span>
              <span className="ml-auto text-[0.8125rem] text-ink-muted">{s.code}</span>
            </label>
          );
        })}
      </div>
      {error && (
        <p className="text-sm font-medium text-danger mt-1" role="alert">
          {error}
        </p>
      )}
    </fieldset>
  );
}

/** A short password that meets the rules and is easy to read out to a student. */
export function suggestPassword() {
  const words = ['Chalk', 'River', 'Mango', 'Eagle', 'Cedar', 'Lotus', 'Baobab', 'Kola', 'Delta', 'Zebra'];
  const word = words[Math.floor(Math.random() * words.length)];
  const n = String(Math.floor(1000 + Math.random() * 9000));
  return `${word}${n}`;
}
