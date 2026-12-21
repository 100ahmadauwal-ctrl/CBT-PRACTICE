import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { api, errorMessage, fieldErrors } from '../../lib/api';
import { PageHeader, Button, ButtonLink, Modal, ConfirmDialog, Field, Input, EmptyState, SkeletonLines, ErrorState, Panel } from '../../components/ui';
import { plural } from '../../lib/format';
import { toast } from '../../store/ui';

function BankForm({ initial, onClose, onSaved }) {
  const [form, setForm] = useState({ name: initial?.name || '', description: initial?.description || '' });
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);

  const save = async (e) => {
    e.preventDefault();
    if (form.name.trim().length < 2) return setErrors({ name: 'Enter a name, e.g. "SS3 First Term 2026".' });
    setBusy(true);
    try {
      const body = { name: form.name.trim(), description: form.description.trim() };
      if (initial) await api.put(`/question-banks/${initial._id}`, body);
      else await api.post('/question-banks', body);
      toast.success(initial ? 'The bank has been updated.' : `The bank "${body.name}" has been created.`);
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
      title={initial ? `Edit ${initial.name}` : 'New exam bank'}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="bank-form" loading={busy}>
            {initial ? 'Save changes' : 'Create bank'}
          </Button>
        </>
      }
    >
      <form id="bank-form" onSubmit={save} noValidate className="space-y-4">
        <Field label="Bank name" error={errors.name} required>
          <Input value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} placeholder="e.g. SS3 First Term 2026" maxLength={80} data-autofocus />
        </Field>
        <Field label="Note" hint="What the bank is for, e.g. the term or the classes it serves." error={errors.description}>
          <Input value={form.description} onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))} maxLength={300} />
        </Field>
      </form>
    </Modal>
  );
}

function SubjectCounts({ subjects }) {
  if (!subjects.length) return <p className="text-ink-muted">No approved questions yet.</p>;
  return (
    <ul className="flex flex-wrap gap-2">
      {subjects.map((s) => (
        <li key={s._id} className="border border-line rounded px-2.5 py-1 bg-subtle text-[0.9375rem]">
          {s.name} <span className="font-semibold tabular-nums">{s.count}</span>
        </li>
      ))}
    </ul>
  );
}

export default function ExamBanks() {
  const qc = useQueryClient();
  const [editing, setEditing] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const q = useQuery({ queryKey: ['question-banks'], queryFn: () => api.get('/question-banks').then((r) => r.data) });
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['question-banks'] });
    qc.invalidateQueries({ queryKey: ['questions'] });
    qc.invalidateQueries({ queryKey: ['exam-pool'] });
  };

  const remove = async () => {
    try {
      await api.delete(`/question-banks/${deleting._id}`);
      toast.success(`${deleting.name} has been deleted. Its questions are now in the general exam pool.`);
      refresh();
    } catch (err) {
      toast.error(errorMessage(err));
      throw err;
    }
  };

  const view = (bank) => `/admin/questions?pool=exam&bank=${bank}`;

  return (
    <div className="max-w-5xl">
      <PageHeader
        title="Exam banks"
        breadcrumbs={[{ label: 'Overview', to: '/admin' }, { label: 'Exam banks' }]}
        description="Keep live-exam questions in separate banks, e.g. one per term or per mock. When you set an exam, choose for each subject which bank and which topics its questions come from."
        actions={
          <Button icon={Plus} onClick={() => setEditing('new')}>
            New bank
          </Button>
        }
      />
      {q.isLoading && <SkeletonLines lines={6} />}
      {q.isError && <ErrorState message={errorMessage(q.error)} onRetry={q.refetch} />}
      {q.data && (
        <div className="space-y-4">
          {q.data.items.length === 0 && (
            <EmptyState title="No exam banks yet." action={<Button onClick={() => setEditing('new')}>Create the first bank</Button>}>
              Until you create banks, every exam draws from all the exam questions of each subject.
            </EmptyState>
          )}
          {q.data.items.map((b) => (
            <Panel
              key={b._id}
              title={b.name}
              description={[b.description, `${plural(b.approved, 'approved question')}${b.total > b.approved ? `, ${b.total - b.approved} waiting or sent back` : ''}`].filter(Boolean).join(' · ')}
              actions={
                <div className="flex flex-wrap gap-x-4 gap-y-1 whitespace-nowrap">
                  <Link to={view(b._id)}>View questions</Link>
                  <button type="button" className="font-semibold text-brand-text underline" onClick={() => setEditing(b)}>
                    Edit
                  </button>
                  <button type="button" className="font-semibold text-danger underline" onClick={() => setDeleting(b)}>
                    Delete
                  </button>
                </div>
              }
            >
              <SubjectCounts subjects={b.subjects} />
            </Panel>
          ))}
          <Panel
            title="General exam pool"
            description={`Exam questions not in any bank: ${plural(q.data.general.approved, 'approved question')}.`}
            actions={<Link to={view('none')}>View questions</Link>}
          >
            <SubjectCounts subjects={q.data.general.subjects} />
          </Panel>
          <p className="text-[0.9375rem] text-ink-muted">
            To fill a bank, choose it when you add or upload exam questions, or select questions in the question bank and move them.
          </p>
          <div className="flex flex-wrap gap-3">
            <ButtonLink to="/admin/questions/new" variant="secondary">
              Add a question
            </ButtonLink>
            <ButtonLink to="/admin/questions?pool=exam" variant="secondary">
              Move questions into a bank
            </ButtonLink>
          </div>
        </div>
      )}
      {editing && (
        <BankForm
          initial={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            refresh();
          }}
        />
      )}
      <ConfirmDialog open={Boolean(deleting)} onClose={() => setDeleting(null)} onConfirm={remove} title={`Delete ${deleting?.name}?`} confirmLabel="Delete bank" danger>
        <p>
          The bank is removed, but its {plural(deleting?.total || 0, 'question')} {deleting?.total === 1 ? 'is' : 'are'} kept and moved to the general exam pool.
        </p>
        <p className="text-ink-muted">A bank chosen for an exam that has not started yet cannot be deleted.</p>
      </ConfirmDialog>
    </div>
  );
}
