import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Eye, EyeOff } from 'lucide-react';
import { api, errorMessage, fieldErrors } from '../../lib/api';
import { useAuth, homePathFor } from '../../store/auth';
import { Button, Field, Input, Alert } from '../../components/ui';

export default function Login() {
  const [form, setForm] = useState({ identifier: '', password: '' });
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState('');
  const [busy, setBusy] = useState(false);
  const [show, setShow] = useState(false);
  const { setUser, notice, clearNotice } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const submit = async (e) => {
    e.preventDefault();
    const local = {};
    if (!form.identifier.trim()) local.identifier = 'Enter your registration number or username.';
    if (!form.password) local.password = 'Enter your password.';
    setErrors(local);
    if (Object.keys(local).length) return;

    setBusy(true);
    setFormError('');
    clearNotice();
    try {
      const { data } = await api.post('/auth/login', form);
      setUser(data.user);
      const from = location.state?.from;
      const target = data.user.mustChangePassword ? '/change-password' : from && from !== '/' ? from : homePathFor(data.user);
      navigate(target, { replace: true });
    } catch (err) {
      setErrors(fieldErrors(err));
      setFormError(errorMessage(err, 'We could not log you in. Please try again.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <h1 className="text-2xl">Log in</h1>
      <p className="text-ink-muted mt-1">Use the registration number and password given to you by the school.</p>

      {notice && !formError && (
        <Alert tone="info" className="mt-5">
          {notice}
        </Alert>
      )}
      {formError && (
        <Alert tone="danger" className="mt-5">
          {formError}
        </Alert>
      )}

      <form onSubmit={submit} noValidate className="mt-6 space-y-5 bg-surface border border-line rounded p-5 sm:p-6">
        <Field label="Registration number or username" error={errors.identifier} required hint="For example CBT/2026/014">
          <Input
            name="identifier"
            autoComplete="username"
            autoCapitalize="characters"
            autoFocus
            value={form.identifier}
            onChange={(e) => setForm({ ...form, identifier: e.target.value })}
          />
        </Field>
        <Field label="Password" error={errors.password} required id="login-password">
          <div className="relative">
            <Input
              id="login-password"
              aria-describedby={errors.password ? 'login-password-error' : undefined}
              aria-required
              name="password"
              type={show ? 'text' : 'password'}
              autoComplete="current-password"
              value={form.password}
              onChange={(e) => setForm({ ...form, password: e.target.value })}
              className="pr-20"
              invalid={Boolean(errors.password)}
            />
            <button
              type="button"
              onClick={() => setShow((s) => !s)}
              className="absolute right-1 top-1/2 -translate-y-1/2 px-2 py-1.5 text-[0.9375rem] font-semibold text-brand-text inline-flex items-center gap-1"
              aria-pressed={show}
            >
              {show ? <EyeOff className="h-4 w-4" aria-hidden /> : <Eye className="h-4 w-4" aria-hidden />}
              {show ? 'Hide' : 'Show'}
            </button>
          </div>
        </Field>
        <Button type="submit" block size="lg" loading={busy}>
          Log in
        </Button>
        <p className="text-center">
          <Link to="/forgot-password">Forgot your password?</Link>
        </p>
      </form>

      <p className="mt-6 text-[0.9375rem] text-ink-muted">
        There is no sign-up page. Accounts are created by the school. If you do not have one, please see the exam officer.
      </p>
    </div>
  );
}
