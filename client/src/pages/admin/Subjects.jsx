import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { api, errorMessage, fieldErrors } from '../../lib/api';
import { PageHeader, Button, DataTable, Modal, ConfirmDialog, Field, Input, Checkbox, Badge, Panel, EmptyState, SkeletonLines } from '../../components/ui';
import { toast } from '../../store/ui';

function SubjectForm({ initial, onClose, onSaved }) {
  const [form, setForm] = useState({
    name: initial?.name || '',
    code: initial?.code || '',
    isCompulsory: Boolean(initial?.isCompulsory),
    active: initial ? initial.active !== false : true,
    description: initial?.description || '',
  });
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));

  const save = async (e) => {
    e.preventDefault();
    const local = {};
    if (form.name.trim().length < 2) local.name = 'Enter the subject name.';
    if (!/^[A-Za-z]{2,10}$/.test(form.code.trim())) local.code = 'Use 2 to 10 letters, e.g. MTH.';
    setErrors(local);
    if (Object.keys(local).length) return;
    setBusy(true);
    try {
      const body = { ...form, name: form.name.trim(), code: form.code.trim().toUpperCase(), description: form.description.trim() };
      if (initial) await api.patch(`/subjects/${initial._id}`, body);
      else await api.post('/subjects', body);
      toast.success(initial ? 'The subject has been updated.' : `${body.name} has been added.`);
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
      title={initial ? `Edit ${initial.name}` : 'Add a subject'}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="subject-form" loading={busy}>
            {initial ? 'Save changes' : 'Add subject'}
          </Button>
        </>
      }
    >
      <form id="subject-form" onSubmit={save} noValidate className="space-y-4">
        <div className="grid sm:grid-cols-[1fr_140px] gap-4">
          <Field label="Subject name" error={errors.name} required>
            <Input value={form.name} onChange={(e) => set('name', e.target.value)} placeholder="e.g. Literature in English" data-autofocus />
          </Field>
          <Field label="Short code" error={errors.code} required>
            <Input value={form.code} onChange={(e) => set('code', e.target.value.toUpperCase())} placeholder="LIT" maxLength={10} />
          </Field>
        </div>
        <Field label="Description" error={errors.description}>
          <Input value={form.description} onChange={(e) => set('description', e.target.value)} maxLength={300} />
        </Field>
        <Checkbox
          label="Compulsory for every student"
          description="JAMB makes Use of English compulsory. Only one subject can be compulsory; choosing this one removes it from any other."
          checked={form.isCompulsory}
          onChange={(e) => set('isCompulsory', e.target.checked)}
        />
        <Checkbox
          label="Active"
          description="Inactive subjects cannot be given to students or used in new exams. Existing results are kept."
          checked={form.active}
          onChange={(e) => set('active', e.target.checked)}
        />
      </form>
    </Modal>
  );
}

function Topics({ subject }) {
  const qc = useQueryClient();
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [renaming, setRenaming] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const q = useQuery({ queryKey: ['topics', subject._id], queryFn: () => api.get(`/topics?subject=${subject._id}`).then((r) => r.data.items) });
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['topics', subject._id] });
    qc.invalidateQueries({ queryKey: ['subjects'] });
  };

  const add = async (e) => {
    e.preventDefault();
    if (name.trim().length < 2) return setError('Enter the topic name.');
    setBusy(true);
    try {
      await api.post('/topics', { subject: subject._id, name: name.trim() });
      setName('');
      setError('');
      refresh();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const rename = async () => {
    try {
      await api.patch(`/topics/${renaming._id}`, { name: renaming.name.trim() });
      toast.success('Topic renamed.');
      refresh();
    } catch (err) {
      toast.error(errorMessage(err));
      throw err;
    }
  };

  const remove = async () => {
    try {
      await api.delete(`/topics/${deleting._id}`);
      toast.success('Topic deleted.');
      refresh();
    } catch (err) {
      toast.error(errorMessage(err));
      throw err;
    }
  };

  return (
    <Panel title={`Topics in ${subject.name}`} description="Students can practise by topic, and their progress page shows weak topics.">
      <form onSubmit={add} noValidate className="flex flex-col sm:flex-row gap-2 sm:items-start mb-4">
        <Field label="New topic" error={error} className="flex-1" required>
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Simultaneous equations" />
        </Field>
        <Button type="submit" variant="secondary" loading={busy} className="sm:mt-[30px]">
          Add topic
        </Button>
      </form>
      {q.isLoading && <SkeletonLines lines={4} />}
      {q.data?.length === 0 && <p className="text-ink-muted">No topics yet.</p>}
      <ul className="divide-y divide-line">
        {q.data?.map((t) => (
          <li key={t._id} className="py-2.5 flex flex-wrap items-center justify-between gap-2">
            <span>
              <span className="font-medium">{t.name}</span>
              <span className="text-ink-muted"> · {t.questionCount} approved questions</span>
            </span>
            <span className="flex gap-3">
              <button type="button" className="font-semibold text-brand-text underline" onClick={() => setRenaming({ ...t })}>
                Rename
              </button>
              <button type="button" className="font-semibold text-danger underline" onClick={() => setDeleting(t)}>
                Delete
              </button>
            </span>
          </li>
        ))}
      </ul>
      <ConfirmDialog open={Boolean(renaming)} onClose={() => setRenaming(null)} onConfirm={rename} title="Rename topic" confirmLabel="Save">
        <Field label="Topic name" required>
          <Input value={renaming?.name || ''} onChange={(e) => setRenaming((r) => ({ ...r, name: e.target.value }))} data-autofocus />
        </Field>
      </ConfirmDialog>
      <ConfirmDialog open={Boolean(deleting)} onClose={() => setDeleting(null)} onConfirm={remove} title={`Delete "${deleting?.name}"?`} confirmLabel="Delete topic" danger>
        <p>Its questions stay in the question bank but will no longer have a topic.</p>
      </ConfirmDialog>
    </Panel>
  );
}

export default function Subjects() {
  const qc = useQueryClient();
  const [editing, setEditing] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const [topicsFor, setTopicsFor] = useState(null);
  const q = useQuery({ queryKey: ['subjects', 'all'], queryFn: () => api.get('/subjects').then((r) => r.data.items) });
  const refresh = () => qc.invalidateQueries({ queryKey: ['subjects'] });
  const selected = q.data?.find((s) => s._id === topicsFor);

  const remove = async () => {
    try {
      await api.delete(`/subjects/${deleting._id}`);
      toast.success(`${deleting.name} has been deleted.`);
      if (topicsFor === deleting._id) setTopicsFor(null);
      refresh();
    } catch (err) {
      toast.error(errorMessage(err));
      throw err;
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Subjects and topics"
        breadcrumbs={[{ label: 'Overview', to: '/admin' }, { label: 'Subjects and topics' }]}
        description="Every student takes the compulsory subject plus three others, as in JAMB UTME."
        actions={
          <Button icon={Plus} onClick={() => setEditing('new')}>
            Add subject
          </Button>
        }
      />
      <DataTable
        query={q}
        rows={q.data}
        caption="Subjects"
        rowClassName={(s) => (s._id === topicsFor ? 'bg-brand-soft' : s.active === false ? 'text-ink-muted' : '')}
        empty={<EmptyState title="No subjects yet." action={<Button onClick={() => setEditing('new')}>Add a subject</Button>} />}
        columns={[
          {
            key: 'name',
            header: 'Subject',
            render: (s) => (
              <span className="flex flex-wrap items-center gap-2">
                <span className="font-semibold">{s.name}</span>
                <span className="text-ink-muted">{s.code}</span>
                {s.isCompulsory && <Badge tone="brand">Compulsory</Badge>}
                {s.active === false && <Badge>Inactive</Badge>}
              </span>
            ),
          },
          {
            key: 'questions',
            header: 'Approved questions',
            className: 'tabular-nums',
            render: (s) => (
              <>
                <Link to={`/admin/questions?subject=${s._id}&status=approved`}>{s.questions.approved}</Link>
                {s.questions.pending > 0 && <span className="text-ink-muted"> + {s.questions.pending} waiting</span>}
              </>
            ),
          },
          { key: 'topicCount', header: 'Topics', className: 'tabular-nums' },
          { key: 'studentCount', header: 'Students', className: 'tabular-nums' },
          {
            key: 'actions',
            header: <span className="sr-only">Actions</span>,
            render: (s) => (
              <div className="flex gap-3 whitespace-nowrap">
                <button type="button" className="font-semibold text-brand-text underline" onClick={() => setTopicsFor(s._id === topicsFor ? null : s._id)} aria-expanded={s._id === topicsFor}>
                  Topics
                </button>
                <button type="button" className="font-semibold text-brand-text underline" onClick={() => setEditing(s)}>
                  Edit
                </button>
                <button type="button" className="font-semibold text-danger underline" onClick={() => setDeleting(s)}>
                  Delete
                </button>
              </div>
            ),
          },
        ]}
      />
      {selected && <Topics key={selected._id} subject={selected} />}

      {editing && (
        <SubjectForm
          initial={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            refresh();
          }}
        />
      )}
      <ConfirmDialog open={Boolean(deleting)} onClose={() => setDeleting(null)} onConfirm={remove} title={`Delete ${deleting?.name}?`} confirmLabel="Delete subject" danger>
        <p>
          A subject that has questions or students cannot be deleted. Edit it and untick <strong>Active</strong> instead, so it is kept for old results.
        </p>
      </ConfirmDialog>
    </div>
  );
}
