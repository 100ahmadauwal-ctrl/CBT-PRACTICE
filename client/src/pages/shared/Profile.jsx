import { useRef, useState } from 'react';
import { api, errorMessage, fieldErrors } from '../../lib/api';
import { useAuth } from '../../store/auth';
import { PageHeader, Panel, Field, Input, Button, Alert } from '../../components/ui';
import { PasswordFields, checkNewPassword } from '../auth/PasswordFields';
import { ROLE_LABELS } from '../../lib/format';
import { toast } from '../../store/ui';

function Detail({ label, children }) {
  return (
    <div className="py-2.5 grid sm:grid-cols-[180px_1fr] gap-1">
      <dt className="text-ink-muted">{label}</dt>
      <dd className="font-semibold">{children || '—'}</dd>
    </div>
  );
}

async function reloadMe(setUser) {
  const { data } = await api.get('/auth/me');
  setUser(data.user);
}

function ContactForm({ user, setUser }) {
  const [email, setEmail] = useState(user.email || '');
  const [phone, setPhone] = useState(user.phone || '');
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);

  const save = async (e) => {
    e.preventDefault();
    const local = {};
    if (email && !/^\S+@\S+\.\S+$/.test(email)) local.email = 'Enter a valid email address, e.g. name@example.com.';
    if (phone && !/^[+\d][\d\s-]{6,19}$/.test(phone)) local.phone = 'Enter a valid phone number, e.g. 0803 123 4567.';
    setErrors(local);
    if (Object.keys(local).length) return;
    setBusy(true);
    try {
      await api.patch('/profile', { email: email.trim(), phone: phone.trim() });
      await reloadMe(setUser);
      toast.success('Your contact details have been saved.');
    } catch (err) {
      setErrors(fieldErrors(err));
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={save} noValidate className="space-y-4">
      <Field label="Email address" hint="Used to reset your password if you forget it, and for result notices." error={errors.email}>
        <Input type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
      </Field>
      <Field label="Phone number" error={errors.phone}>
        <Input type="tel" autoComplete="tel" value={phone} onChange={(e) => setPhone(e.target.value)} />
      </Field>
      <Button type="submit" loading={busy}>
        Save contact details
      </Button>
    </form>
  );
}

function PasswordForm({ setUser }) {
  const [current, setCurrent] = useState('');
  const [pw, setPw] = useState('');
  const [confirm, setConfirm] = useState('');
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);

  const save = async (e) => {
    e.preventDefault();
    const local = checkNewPassword(pw, confirm);
    if (!current) local.currentPassword = 'Enter your current password.';
    setErrors(local);
    if (Object.keys(local).length) return;
    setBusy(true);
    try {
      const { data } = await api.post('/auth/change-password', { currentPassword: current, newPassword: pw });
      setUser(data.user);
      setCurrent('');
      setPw('');
      setConfirm('');
      toast.success('Your password has been changed. You have been logged out on other devices.');
    } catch (err) {
      setErrors(fieldErrors(err));
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={save} noValidate className="space-y-4 max-w-md">
      <Field label="Current password" error={errors.currentPassword} required>
        <Input type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} />
      </Field>
      <PasswordFields value={pw} confirm={confirm} onChange={setPw} onConfirmChange={setConfirm} errors={errors} />
      <Button type="submit" loading={busy}>
        Change password
      </Button>
    </form>
  );
}

function AvatarForm({ user, setUser }) {
  const input = useRef(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const upload = async (file) => {
    if (!file) return;
    if (!/^image\/(png|jpe?g|webp)$/.test(file.type)) return setError('Choose a JPG, PNG or WebP photo.');
    if (file.size > 2 * 1024 * 1024) return setError('The photo is too large. Choose one smaller than 2 MB.');
    setError('');
    setBusy(true);
    try {
      const form = new FormData();
      form.append('file', file);
      await api.post('/profile/avatar', form);
      await reloadMe(setUser);
      toast.success('Your photo has been updated.');
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
      if (input.current) input.current.value = '';
    }
  };

  const initials = user.name.split(' ').map((w) => w[0]).join('').slice(0, 2).toUpperCase();
  return (
    <div className="flex items-center gap-4">
      {user.avatar?.url ? (
        <img src={user.avatar.url} alt="Your photo" className="h-20 w-20 rounded object-cover border border-line" />
      ) : (
        <span aria-hidden className="h-20 w-20 rounded bg-subtle border border-line inline-flex items-center justify-center text-2xl font-bold text-ink-muted">
          {initials}
        </span>
      )}
      <div>
        <input ref={input} type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" id="avatar-file" onChange={(e) => upload(e.target.files?.[0])} />
        <Button variant="secondary" loading={busy} onClick={() => input.current?.click()}>
          {user.avatar?.url ? 'Change photo' : 'Add a photo'}
        </Button>
        <p className="text-[0.875rem] text-ink-muted mt-1">JPG, PNG or WebP, up to 2 MB.</p>
        {error && (
          <p className="text-sm text-danger font-medium mt-1" role="alert">
            {error}
          </p>
        )}
      </div>
    </div>
  );
}

export default function Profile() {
  const { user, setUser } = useAuth();
  if (!user) return null;
  const idLabel = user.role === 'student' ? 'Registration number' : 'Username';

  return (
    <div className="max-w-3xl space-y-5">
      <PageHeader title="My profile" />

      <Panel title="Your details" description="Only the school administrator can change your name, class or subjects. If something is wrong, please tell them.">
        <AvatarForm user={user} setUser={setUser} />
        <dl className="divide-y divide-line mt-4">
          <Detail label="Name">{user.name}</Detail>
          <Detail label={idLabel}>{user.regNumber}</Detail>
          <Detail label="Account type">{ROLE_LABELS[user.role]}</Detail>
          {user.role === 'student' && (
            <>
              <Detail label="Class">{user.class?.name}</Detail>
              <Detail label="Subjects">{user.subjects?.length ? user.subjects.map((s) => s.name).join(', ') : 'Not assigned yet'}</Detail>
            </>
          )}
          {user.role === 'staff' && (
            <>
              <Detail label="Classes">{user.staffClasses?.map((c) => c.name).join(', ')}</Detail>
              <Detail label="Subjects">{user.staffSubjects?.map((s) => s.name).join(', ')}</Detail>
            </>
          )}
        </dl>
        {user.role === 'student' && user.subjects?.length > 0 && user.subjects.length < 4 && (
          <Alert tone="warning" className="mt-4">
            You have only {user.subjects.length} of your 4 subjects. Please see the school administrator.
          </Alert>
        )}
      </Panel>

      <Panel title="Contact details">
        <ContactForm user={user} setUser={setUser} />
      </Panel>

      <Panel title="Password" description="Use at least 8 characters with letters and numbers. Do not share your password with anyone.">
        <PasswordForm setUser={setUser} />
      </Panel>
    </div>
  );
}
