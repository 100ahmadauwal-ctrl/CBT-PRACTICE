import { Check, X } from 'lucide-react';
import { Field, Input } from '../../components/ui';
import { cn } from '../../lib/format';

export const passwordRules = (pw) => [
  { ok: pw.length >= 8, label: 'At least 8 characters' },
  { ok: /[A-Za-z]/.test(pw), label: 'At least one letter' },
  { ok: /\d/.test(pw), label: 'At least one number' },
];

/** New password + confirmation with a live checklist. */
export function PasswordFields({ value, confirm, onChange, onConfirmChange, errors = {} }) {
  const rules = passwordRules(value);
  return (
    <>
      <Field label="New password" error={errors.newPassword || errors.password} required>
        <Input type="password" autoComplete="new-password" value={value} onChange={(e) => onChange(e.target.value)} />
      </Field>
      <ul className="space-y-1 text-[0.9375rem]" aria-label="Password rules">
        {rules.map((r) => (
          <li key={r.label} className={cn('flex items-center gap-2', r.ok ? 'text-success' : 'text-ink-muted')}>
            {r.ok ? <Check className="h-4 w-4" aria-hidden /> : <X className="h-4 w-4" aria-hidden />}
            {r.label}
          </li>
        ))}
      </ul>
      <Field label="Type the new password again" error={errors.confirm} required>
        <Input type="password" autoComplete="new-password" value={confirm} onChange={(e) => onConfirmChange(e.target.value)} />
      </Field>
    </>
  );
}

export function checkNewPassword(pw, confirm) {
  const errors = {};
  if (!passwordRules(pw).every((r) => r.ok)) errors.newPassword = 'The new password does not meet all the rules below.';
  if (pw !== confirm) errors.confirm = 'The two passwords are not the same.';
  return errors;
}
