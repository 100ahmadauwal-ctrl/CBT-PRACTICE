import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api, errorMessage } from '../../lib/api';
import { Button, Alert } from '../../components/ui';
import { PasswordFields, checkNewPassword } from './PasswordFields';

export default function ResetPassword() {
  const { token } = useParams();
  const [pw, setPw] = useState('');
  const [confirm, setConfirm] = useState('');
  const [errors, setErrors] = useState({});
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    const local = checkNewPassword(pw, confirm);
    setErrors(local);
    if (Object.keys(local).length) return;
    setBusy(true);
    setError('');
    try {
      await api.post('/auth/reset-password', { token, password: pw });
      setDone(true);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  if (done) {
    return (
      <Alert tone="success" title="Password changed" action={<Link to="/login">Go to log in</Link>}>
        You can now log in with your new password.
      </Alert>
    );
  }

  return (
    <div>
      <h1 className="text-2xl">Choose a new password</h1>
      {error && (
        <Alert tone="danger" className="mt-5">
          {error}
        </Alert>
      )}
      <form onSubmit={submit} noValidate className="mt-6 space-y-5 bg-surface border border-line rounded p-5 sm:p-6">
        <PasswordFields value={pw} confirm={confirm} onChange={setPw} onConfirmChange={setConfirm} errors={errors} />
        <Button type="submit" block size="lg" loading={busy}>
          Save new password
        </Button>
      </form>
    </div>
  );
}
