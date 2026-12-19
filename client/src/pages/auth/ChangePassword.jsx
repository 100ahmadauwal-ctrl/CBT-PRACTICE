import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, errorMessage, fieldErrors } from '../../lib/api';
import { useAuth, homePathFor } from '../../store/auth';
import { Button, Field, Input, Alert } from '../../components/ui';
import { PasswordFields, checkNewPassword } from './PasswordFields';
import { toast } from '../../store/ui';

/** Forced on first login (and reachable from the profile page). */
export default function ChangePassword() {
  const { user, setUser, clear } = useAuth();
  const navigate = useNavigate();
  const [current, setCurrent] = useState('');
  const [pw, setPw] = useState('');
  const [confirm, setConfirm] = useState('');
  const [errors, setErrors] = useState({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    const local = checkNewPassword(pw, confirm);
    if (!current) local.currentPassword = 'Enter the password you used to log in.';
    setErrors(local);
    if (Object.keys(local).length) return;
    setBusy(true);
    setError('');
    try {
      const { data } = await api.post('/auth/change-password', { currentPassword: current, newPassword: pw });
      setUser(data.user);
      toast.success('Your password has been changed.');
      navigate(homePathFor(data.user), { replace: true });
    } catch (err) {
      setErrors(fieldErrors(err));
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const logout = async () => {
    await api.post('/auth/logout').catch(() => {});
    clear();
    navigate('/login', { replace: true });
  };

  return (
    <div>
      <h1 className="text-2xl">Choose your own password</h1>
      <p className="text-ink-muted mt-1">
        {user?.name ? `${user.name}, this` : 'This'} is your first time logging in, or your password was reset by the school. Choose a new password that only you know before you continue.
      </p>
      {error && (
        <Alert tone="danger" className="mt-5">
          {error}
        </Alert>
      )}
      <form onSubmit={submit} noValidate className="mt-6 space-y-5 bg-surface border border-line rounded p-5 sm:p-6">
        <Field label="Current password" hint="The password the school gave you." error={errors.currentPassword} required>
          <Input type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} autoFocus />
        </Field>
        <PasswordFields value={pw} confirm={confirm} onChange={setPw} onConfirmChange={setConfirm} errors={errors} />
        <Button type="submit" block size="lg" loading={busy}>
          Save and continue
        </Button>
      </form>
      <p className="mt-5 text-[0.9375rem]">
        Not you?{' '}
        <button type="button" onClick={logout} className="text-brand-text underline font-semibold">
          Log out
        </button>
        {user && <span className="text-ink-muted"> · Signed in as {user.regNumber}</span>}
      </p>
    </div>
  );
}
