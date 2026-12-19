import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { api, errorMessage, fieldErrors } from '../../lib/api';
import { PageHeader, Button, DataTable, Modal, ConfirmDialog, Field, Input, EmptyState } from '../../components/ui';
import { toast } from '../../store/ui';

function ClassForm({ initial, onClose, onSaved }) {
  const [form, setForm] = useState({ name: initial?.name || '', session: initial?.session || '', description: initial?.description || '' });
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));

  const save = async (e) => {
    e.preventDefault();
    if (!form.name.trim()) return setErrors({ name: 'Enter a class name, e.g. SS3 Science A.' });
    setBusy(true);
    try {
      const body = { name: form.name.trim(), session: form.session.trim(), description: form.description.trim() };
      if (initial) await api.patch(`/classes/${initial._id}`, body);
      else await api.post('/classes', body);
      toast.success(initial ? 'The class has been updated.' : `${body.name} has been created.`);
      onSaved();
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
      title={initial ? `Edit ${initial.name}` : 'Add a class'}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="class-form" loading={busy}>
            {initial ? 'Save changes' : 'Add class'}
          </Button>
        </>
      }
    >
      <form id="class-form" onSubmit={save} noValidate className="space-y-4">
        <Field label="Class name" error={errors.name} required>
          <Input value={form.name} onChange={(e) => set('name', e.target.value)} placeholder="e.g. SS3 Science A" maxLength={60} data-autofocus />
        </Field>
        <Field label="Session" hint="e.g. 2026/2027" error={errors.session}>
          <Input value={form.session} onChange={(e) => set('session', e.target.value)} maxLength={20} />
        </Field>
        <Field label="Note" hint="Anything that helps staff, e.g. the class teacher's name." error={errors.description}>
          <Input value={form.description} onChange={(e) => set('description', e.target.value)} maxLength={300} />
        </Field>
      </form>
    </Modal>
  );
}

export default function Classes() {
  const qc = useQueryClient();
  const [editing, setEditing] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const q = useQuery({ queryKey: ['classes', 'all'], queryFn: () => api.get('/classes?limit=200').then((r) => r.data.items) });
  const refresh = () => qc.invalidateQueries({ queryKey: ['classes'] });

  const remove = async () => {
    try {
      await api.delete(`/classes/${deleting._id}`);
      toast.success(`${deleting.name} has been deleted.`);
      refresh();
    } catch (err) {
      toast.error(errorMessage(err));
      throw err;
    }
  };

  return (
    <div className="max-w-4xl">
      <PageHeader
        title="Classes"
        breadcrumbs={[{ label: 'Overview', to: '/admin' }, { label: 'Classes' }]}
        description="Students belong to one class. Exams, announcements and teacher access are set by class."
        actions={
          <Button icon={Plus} onClick={() => setEditing('new')}>
            Add class
          </Button>
        }
      />
      <DataTable
        query={q}
        rows={q.data}
        caption="Classes"
        empty={<EmptyState title="No classes yet." action={<Button onClick={() => setEditing('new')}>Add the first class</Button>}>Add your classes before adding students.</EmptyState>}
        columns={[
          {
            key: 'name',
            header: 'Class',
            render: (c) => (
              <>
                <span className="font-semibold">{c.name}</span>
                {c.description && <span className="block text-[0.875rem] text-ink-muted">{c.description}</span>}
              </>
            ),
          },
          { key: 'session', header: 'Session', render: (c) => c.session || '—' },
          {
            key: 'students',
            header: 'Students',
            className: 'tabular-nums',
            render: (c) => <Link to={`/admin/students?class=${c._id}`}>{c.studentCount}</Link>,
          },
          {
            key: 'actions',
            header: <span className="sr-only">Actions</span>,
            render: (c) => (
              <div className="flex gap-3 whitespace-nowrap">
                <Link to={`/admin/combinations?class=${c._id}`}>Subjects</Link>
                <button type="button" className="font-semibold text-brand-text underline" onClick={() => setEditing(c)}>
                  Edit
                </button>
                <button type="button" className="font-semibold text-danger underline" onClick={() => setDeleting(c)}>
                  Delete
                </button>
              </div>
            ),
          },
        ]}
      />
      {editing && (
        <ClassForm
          initial={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            refresh();
          }}
        />
      )}
      <ConfirmDialog open={Boolean(deleting)} onClose={() => setDeleting(null)} onConfirm={remove} title={`Delete ${deleting?.name}?`} confirmLabel="Delete class" danger>
        {deleting?.studentCount ? (
          <p>
            This class has {deleting.studentCount} students. Move them to another class first (edit each student, or upload the list again with the new class).
          </p>
        ) : (
          <p>The class will be removed from teachers and from exam targets. This cannot be undone.</p>
        )}
      </ConfirmDialog>
    </div>
  );
}
