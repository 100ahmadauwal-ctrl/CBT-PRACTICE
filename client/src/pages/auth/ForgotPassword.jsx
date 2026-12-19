import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api, errorMessage } from '../../lib/api';
import { Button, Field, Input, Alert } from '../../components/ui';

export default function ForgotPassword() {
  const [identifier, setIdentifier] = useState('');
  const [error, setError] = useState('');
  const [done, setDone] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    if (!identifier.trim()) {
      setError('Enter your registration number or email address.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const { data } = await api.post('/auth/forgot-password', { identifier });
      setDone(data.message);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <h1 className="text-2xl">Forgot your password?</h1>
      <p className="text-ink-muted mt-1">
        If your account has an email address, we will send you a link to choose a new password. If not, the school administrator can reset it for you.
      </p>
      {done ? (
        <Alert tone="success" className="mt-6" title="Check your email">
          {done}
        </Alert>
      ) : (
        <form onSubmit={submit} noValidate className="mt-6 space-y-5 bg-surface border border-line rounded p-5 sm:p-6">
          <Field label="Registration number or email address" error={error} required>
            <Input value={identifier} onChange={(e) => setIdentifier(e.target.value)} autoFocus autoComplete="username" />
          </Field>
          <Button type="submit" block size="lg" loading={busy}>
            Send reset link
          </Button>
        </form>
      )}
      <p className="mt-6">
        <Link to="/login">Back to log in</Link>
      </p>
    </div>
  );
}
