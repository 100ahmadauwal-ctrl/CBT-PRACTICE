import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient, keepPreviousData } from '@tanstack/react-query';
import { Upload, UserPlus } from 'lucide-react';
import { api, qs, errorMessage, fieldErrors } from '../../lib/api';
import { useAuth } from '../../store/auth';
import {
  PageHeader, Button, ButtonLink, DataTable, Pagination, Toolbar, SearchInput, Field, Select, Input, Badge, Modal,
  ConfirmDialog, Checkbox, Alert, EmptyState,
} from '../../components/ui';
import { SubjectPicker, suggestPassword, EXTRA_SUBJECTS } from '../../components/SubjectPicker';
import { useTableState, useSearchBox } from '../../hooks/useCommon';
import { timeAgo, formatDateTime } from '../../lib/format';
import { toast } from '../../store/ui';

const TEXT = {
  student: { title: 'Students', one: 'student', idLabel: 'Registration number', idHint: 'Students log in with this, e.g. CBT/2026/025.', add: 'Add student' },
  staff: { title: 'Staff', one: 'staff member', idLabel: 'Username', idHint: 'Staff log in with this, e.g. STF004.', add: 'Add staff member' },
};

function useLookups(enabled = true) {
  const classes = useQuery({ queryKey: ['classes', 'all'], queryFn: () => api.get('/classes?limit=200').then((r) => r.data.items), enabled });
  const subjects = useQuery({ queryKey: ['subjects', 'all'], queryFn: () => api.get('/subjects').then((r) => r.data.items), enabled });
  return { classes: classes.data || [], subjects: subjects.data || [] };
}

const extrasOf = (user) => (user?.subjects || []).filter((s) => !s.isCompulsory).map((s) => s._id);
const idList = (arr) => (arr || []).map((x) => x._id || x);

function UserForm({ role, initial, onClose, onSaved }) {
  const t = TEXT[role];
  const { classes, subjects } = useLookups();
  const editing = Boolean(initial);
  const [form, setForm] = useState(() => ({
    name: initial?.name || '',
    regNumber: initial?.regNumber || '',
    email: initial?.email || '',
    phone: initial?.phone || '',
    password: editing ? '' : suggestPassword(),
    classId: initial?.class?._id || '',
    extras: extrasOf(initial),
    staffClasses: idList(initial?.staffClasses),
    staffSubjects: idList(initial?.staffSubjects),
    viewUnreleased: Boolean(initial?.permissions?.viewUnreleasedResults),
  }));
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));
  const toggleIn = (k, id) => set(k, form[k].includes(id) ? form[k].filter((x) => x !== id) : [...form[k], id]);

  const save = async (e) => {
    e.preventDefault();
    const local = {};
    if (form.name.trim().length < 2) local.name = 'Enter the full name.';
    if (!/^[A-Za-z0-9/._-]{2,40}$/.test(form.regNumber.trim())) local.regNumber = `Enter a ${t.idLabel.toLowerCase()} using letters, numbers and / . _ - only.`;
    if (form.email && !/^\S+@\S+\.\S+$/.test(form.email)) local.email = 'Enter a valid email address.';
    if (!editing && !(form.password.length >= 8 && /[A-Za-z]/.test(form.password) && /\d/.test(form.password))) {
      local.password = 'Use at least 8 characters with letters and numbers.';
    }
    if (role === 'student') {
      if (!form.classId) local.classId = 'Choose a class.';
      const n = form.extras.length;
      const hadSubjects = extrasOf(initial).length > 0;
      if (n > 0 && n < EXTRA_SUBJECTS) local.subjects = `Choose ${EXTRA_SUBJECTS - n} more subject${EXTRA_SUBJECTS - n === 1 ? '' : 's'}, or clear them all and assign later.`;
      if (n === 0 && hadSubjects) local.subjects = `A student must keep ${EXTRA_SUBJECTS} subjects besides Use of English.`;
    }
    setErrors(local);
    if (Object.keys(local).length) return;

    setBusy(true);
    const common = { name: form.name.trim(), regNumber: form.regNumber.trim(), email: form.email.trim(), phone: form.phone.trim() };
    const roleFields =
      role === 'student'
        ? { classId: form.classId }
        : { staffClasses: form.staffClasses, staffSubjects: form.staffSubjects, permissions: { viewUnreleasedResults: form.viewUnreleased } };
    try {
      if (editing) {
        await api.patch(`/users/${initial._id}`, { ...common, ...roleFields });
        const original = extrasOf(initial);
        const changed = original.length !== form.extras.length || form.extras.some((x) => !original.includes(x));
        if (role === 'student' && changed && form.extras.length === EXTRA_SUBJECTS) {
          await api.put(`/combinations/${initial._id}`, { subjects: form.extras });
        }
        toast.success(`${form.name}'s details have been saved.`);
      } else {
        await api.post('/users', {
          role,
          ...common,
          ...roleFields,
          password: form.password,
          ...(role === 'student' && form.extras.length ? { subjects: form.extras } : {}),
        });
        toast.success(`Account created for ${form.name}.`);
      }
      onSaved(editing ? null : { name: form.name, regNumber: form.regNumber.trim().toUpperCase(), password: form.password });
    } catch (err) {
      setErrors(fieldErrors(err));
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title={editing ? `Edit ${initial.name}` : t.add}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="user-form" loading={busy}>
            {editing ? 'Save changes' : 'Create account'}
          </Button>
        </>
      }
    >
      <form id="user-form" onSubmit={save} noValidate className="space-y-4">
        <div className="grid sm:grid-cols-2 gap-4">
          <Field label="Full name" error={errors.name} required>
            <Input value={form.name} onChange={(e) => set('name', e.target.value)} placeholder="Surname first, e.g. Bello Aisha" data-autofocus />
          </Field>
          <Field label={t.idLabel} hint={t.idHint} error={errors.regNumber} required>
            <Input value={form.regNumber} onChange={(e) => set('regNumber', e.target.value.toUpperCase())} autoComplete="off" />
          </Field>
          <Field label="Email address" error={errors.email}>
            <Input type="email" value={form.email} onChange={(e) => set('email', e.target.value)} />
          </Field>
          <Field label="Phone number" error={errors.phone}>
            <Input type="tel" value={form.phone} onChange={(e) => set('phone', e.target.value)} />
          </Field>
          {role === 'student' && (
            <Field label="Class" error={errors.classId} required>
              <Select value={form.classId} onChange={(e) => set('classId', e.target.value)} placeholder="Choose a class">
                {classes.map((c) => (
                  <option key={c._id} value={c._id}>
                    {c.name}
                  </option>
                ))}
              </Select>
            </Field>
          )}
          {!editing && (
            <div>
              <Field label="Starting password" hint="They will be asked to change it at first login." error={errors.password} required>
                <Input value={form.password} onChange={(e) => set('password', e.target.value)} autoComplete="off" className="font-mono" />
              </Field>
              <button type="button" className="mt-1 text-[0.9375rem] font-semibold text-brand-text underline" onClick={() => set('password', suggestPassword())}>
                Suggest another password
              </button>
            </div>
          )}
        </div>

        {role === 'student' && (
          <SubjectPicker
            subjects={subjects}
            value={form.extras}
            onChange={(v) => set('extras', v)}
            error={errors.subjects}
            legend={editing ? 'Subjects' : 'Subjects (you can also assign them later)'}
          />
        )}

        {role === 'staff' && (
          <>
            <fieldset>
              <legend className="font-semibold text-[0.9375rem] mb-2">Classes they teach</legend>
              <div className="grid sm:grid-cols-2 gap-2">
                {classes.map((c) => (
                  <Checkbox key={c._id} label={c.name} checked={form.staffClasses.includes(c._id)} onChange={() => toggleIn('staffClasses', c._id)} />
                ))}
              </div>
            </fieldset>
            <fieldset>
              <legend className="font-semibold text-[0.9375rem] mb-2">Subjects they teach</legend>
              <div className="grid sm:grid-cols-2 gap-2">
                {subjects.map((s) => (
                  <Checkbox key={s._id} label={s.name} checked={form.staffSubjects.includes(s._id)} onChange={() => toggleIn('staffSubjects', s._id)} />
                ))}
              </div>
            </fieldset>
            <Checkbox
              label="Can see results before they are released"
              description="Leave this off for most teachers. Results are normally visible only after release."
              checked={form.viewUnreleased}
              onChange={(e) => set('viewUnreleased', e.target.checked)}
            />
          </>
        )}
      </form>
    </Modal>
  );
}

function ResetPassword({ user, onClose }) {
  const [password, setPassword] = useState(suggestPassword);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const submit = async () => {
    if (!(password.length >= 8 && /[A-Za-z]/.test(password) && /\d/.test(password))) return setError('Use at least 8 characters with letters and numbers.');
    setBusy(true);
    try {
      await api.post(`/users/${user._id}/reset-password`, { password });
      setDone(true);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      open
      onClose={onClose}
      size="sm"
      title={done ? 'Password reset' : `Reset password for ${user.name}`}
      footer={
        done ? (
          <Button onClick={onClose}>Done</Button>
        ) : (
          <>
            <Button variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button loading={busy} onClick={submit}>
              Reset password
            </Button>
          </>
        )
      }
    >
      {done ? (
        <div className="space-y-3">
          <p>Give these details to {user.name}. They will be asked to choose a new password when they log in.</p>
          <dl className="border border-line rounded divide-y divide-line">
            <div className="flex justify-between px-3 py-2">
              <dt className="text-ink-muted">Login</dt>
              <dd className="font-mono font-semibold">{user.regNumber}</dd>
            </div>
            <div className="flex justify-between px-3 py-2">
              <dt className="text-ink-muted">Password</dt>
              <dd className="font-mono font-semibold">{password}</dd>
            </div>
          </dl>
        </div>
      ) : (
        <div className="space-y-3">
          <p>They will be logged out everywhere and must choose a new password at their next login.</p>
          <Field label="New password" error={error} required>
            <Input value={password} onChange={(e) => setPassword(e.target.value)} className="font-mono" data-autofocus />
          </Field>
        </div>
      )}
    </Modal>
  );
}

function CreatedNotice({ created, onClose }) {
  if (!created) return null;
  return (
    <Modal open onClose={onClose} size="sm" title="Account created" footer={<Button onClick={onClose}>Done</Button>}>
      <p className="mb-3">Give these login details to {created.name}. They will choose their own password at first login.</p>
      <dl className="border border-line rounded divide-y divide-line">
        <div className="flex justify-between px-3 py-2">
          <dt className="text-ink-muted">Login</dt>
          <dd className="font-mono font-semibold">{created.regNumber}</dd>
        </div>
        <div className="flex justify-between px-3 py-2">
          <dt className="text-ink-muted">Password</dt>
          <dd className="font-mono font-semibold">{created.password}</dd>
        </div>
      </dl>
    </Modal>
  );
}

export default function Users({ role }) {
  const t = TEXT[role];
  const me = useAuth((s) => s.user);
  const qc = useQueryClient();
  const [params, setParams] = useSearchParams();
  const [state, update] = useTableState({ class: '', status: '' });
  const [search, setSearch] = useSearchBox(state.q, update);
  const [form, setForm] = useState(null); // 'new' | user
  const [created, setCreated] = useState(null);
  const [resetting, setResetting] = useState(null);
  const [statusChange, setStatusChange] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const { classes } = useLookups(role === 'student');

  // "Add student" links from other pages open the form straight away
  useEffect(() => {
    if (params.get('add')) {
      setForm('new');
      const next = new URLSearchParams(params);
      next.delete('add');
      setParams(next, { replace: true });
    }
  }, [params, setParams]);

  const q = useQuery({
    queryKey: ['users', role, state],
    queryFn: () => api.get(`/users${qs({ role, page: state.page, q: state.q, class: state.class, status: state.status })}`).then((r) => r.data),
    placeholderData: keepPreviousData,
  });
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['users'] });
    qc.invalidateQueries({ queryKey: ['classes'] });
    qc.invalidateQueries({ queryKey: ['combinations'] });
  };

  const changeStatus = async () => {
    const action = statusChange.status === 'active' ? 'suspend' : 'reactivate';
    try {
      await api.post(`/users/${statusChange._id}/${action}`);
      toast.success(action === 'suspend' ? `${statusChange.name} has been suspended.` : `${statusChange.name} can log in again.`);
      refresh();
    } catch (err) {
      toast.error(errorMessage(err));
      throw err;
    }
  };

  const remove = async () => {
    try {
      await api.delete(`/users/${deleting._id}`);
      toast.success(`${deleting.name}'s account has been deleted.`);
      refresh();
    } catch (err) {
      toast.error(errorMessage(err));
      throw err;
    }
  };

  const statusBadge = (u) => {
    if (u.status === 'suspended') return <Badge tone="danger">Suspended</Badge>;
    if (u.mustChangePassword) return <Badge tone="warning">Not logged in yet</Badge>;
    return <Badge tone="success">Active</Badge>;
  };

  const columns = [
    {
      key: 'name',
      header: 'Name',
      render: (u) => (
        <>
          <span className="font-semibold">{u.name}</span>
          {u.email && <span className="block text-[0.875rem] text-ink-muted">{u.email}</span>}
        </>
      ),
    },
    { key: 'regNumber', header: t.idLabel, className: 'font-mono text-[0.9375rem] whitespace-nowrap' },
    ...(role === 'student'
      ? [
          { key: 'class', header: 'Class', render: (u) => u.class?.name || <span className="text-ink-muted">—</span> },
          {
            key: 'subjects',
            header: 'Subjects',
            render: (u) =>
              u.subjects?.length === 4 ? (
                <span title={u.subjects.map((s) => s.name).join(', ')}>{u.subjects.map((s) => s.code).join(', ')}</span>
              ) : (
                <Badge tone="warning">Not assigned</Badge>
              ),
          },
        ]
      : [
          { key: 'classes', header: 'Classes', render: (u) => u.staffClasses?.map((c) => c.name).join(', ') || '—' },
          { key: 'subjects', header: 'Subjects', render: (u) => u.staffSubjects?.map((s) => s.code).join(', ') || '—' },
        ]),
    { key: 'status', header: 'Status', render: statusBadge },
    {
      key: 'login',
      header: 'Last login',
      render: (u) => (u.lastLoginAt ? <span title={formatDateTime(u.lastLoginAt)}>{timeAgo(u.lastLoginAt)}</span> : <span className="text-ink-muted">Never</span>),
    },
    {
      key: 'actions',
      header: <span className="sr-only">Actions</span>,
      render: (u) => (
        <div className="flex flex-wrap gap-x-3 gap-y-1 whitespace-nowrap">
          <button type="button" className="font-semibold text-brand-text underline" onClick={() => setForm(u)}>
            Edit
          </button>
          <button type="button" className="font-semibold text-brand-text underline" onClick={() => setResetting(u)}>
            Reset password
          </button>
          {u._id !== me._id && (
            <>
              <button type="button" className="font-semibold text-brand-text underline" onClick={() => setStatusChange(u)}>
                {u.status === 'active' ? 'Suspend' : 'Reactivate'}
              </button>
              <button type="button" className="font-semibold text-danger underline" onClick={() => setDeleting(u)}>
                Delete
              </button>
            </>
          )}
        </div>
      ),
    },
  ];

  const filtered = state.q || state.class || state.status;

  return (
    <div>
      <PageHeader
        title={t.title}
        breadcrumbs={[{ label: 'Overview', to: '/admin' }, { label: t.title }]}
        actions={
          <>
            <ButtonLink to={`/admin/${role === 'student' ? 'students' : 'staff'}/import`} variant="secondary" icon={Upload}>
              Upload a list
            </ButtonLink>
            <Button icon={UserPlus} onClick={() => setForm('new')}>
              {t.add}
            </Button>
          </>
        }
      />
      <Toolbar>
        <SearchInput value={search} onChange={setSearch} placeholder={`Search name, ${t.idLabel.toLowerCase()} or email`} className="sm:w-80" />
        {role === 'student' && (
          <Field label="Class" filter className="sm:w-52">
            <Select value={state.class} onChange={(e) => update({ class: e.target.value })}>
              <option value="">All classes</option>
              {classes.map((c) => (
                <option key={c._id} value={c._id}>
                  {c.name}
                </option>
              ))}
            </Select>
          </Field>
        )}
        <Field label="Status" filter className="sm:w-44">
          <Select value={state.status} onChange={(e) => update({ status: e.target.value })}>
            <option value="">Everyone</option>
            <option value="active">Active</option>
            <option value="suspended">Suspended</option>
          </Select>
        </Field>
      </Toolbar>
      {q.data && <p className="text-[0.9375rem] text-ink-muted mb-2">{q.data.total} found</p>}
      <DataTable
        query={q}
        rows={q.data?.items}
        caption={t.title}
        columns={columns}
        rowClassName={(u) => (u.status === 'suspended' ? 'text-ink-muted' : '')}
        empty={
          <EmptyState
            title={filtered ? `No ${t.title.toLowerCase()} match these filters.` : `No ${t.title.toLowerCase()} yet.`}
            action={!filtered && <Button onClick={() => setForm('new')}>{t.add}</Button>}
          >
            {!filtered && `Add ${t.one}s one at a time, or upload a list from a spreadsheet.`}
          </EmptyState>
        }
      />
      {q.data && <Pagination {...q.data} onChange={(page) => update({ page })} />}

      {form && (
        <UserForm
          role={role}
          initial={form === 'new' ? null : form}
          onClose={() => setForm(null)}
          onSaved={(info) => {
            setForm(null);
            refresh();
            if (info) setCreated(info);
          }}
        />
      )}
      <CreatedNotice created={created} onClose={() => setCreated(null)} />
      {resetting && <ResetPassword user={resetting} onClose={() => setResetting(null)} />}
      <ConfirmDialog
        open={Boolean(statusChange)}
        onClose={() => setStatusChange(null)}
        onConfirm={changeStatus}
        title={statusChange?.status === 'active' ? `Suspend ${statusChange?.name}?` : `Reactivate ${statusChange?.name}?`}
        confirmLabel={statusChange?.status === 'active' ? 'Suspend' : 'Reactivate'}
        danger={statusChange?.status === 'active'}
      >
        {statusChange?.status === 'active' ? (
          <p>They will be logged out straight away and will not be able to log in until you reactivate the account. Their results are kept.</p>
        ) : (
          <p>They will be able to log in again with their current password.</p>
        )}
      </ConfirmDialog>
      <ConfirmDialog
        open={Boolean(deleting)}
        onClose={() => setDeleting(null)}
        onConfirm={remove}
        title={`Delete ${deleting?.name}?`}
        confirmLabel="Delete account"
        danger
        typeToConfirm="DELETE"
      >
        <Alert tone="danger">
          This permanently deletes the account together with all exam results, practice history and bookmarks. This cannot be undone. To stop someone logging in but keep their
          records, suspend the account instead.
        </Alert>
      </ConfirmDialog>
    </div>
  );
}
