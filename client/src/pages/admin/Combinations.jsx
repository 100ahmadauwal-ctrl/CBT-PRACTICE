import { useState } from 'react';
import { useQuery, useQueryClient, keepPreviousData } from '@tanstack/react-query';
import { Layers } from 'lucide-react';
import { api, qs, errorMessage, fieldErrors } from '../../lib/api';
import {
  PageHeader, Button, DataTable, Pagination, Toolbar, SearchInput, Field, Select, Tabs, Badge, Modal, Checkbox, Alert,
  EmptyState, SkeletonLines,
} from '../../components/ui';
import { SubjectPicker, EXTRA_SUBJECTS } from '../../components/SubjectPicker';
import { useTableState, useSearchBox } from '../../hooks/useCommon';
import { formatDateTime, timeAgo, plural } from '../../lib/format';
import { toast } from '../../store/ui';

function useLookups() {
  const classes = useQuery({ queryKey: ['classes', 'all'], queryFn: () => api.get('/classes?limit=200').then((r) => r.data.items) });
  const subjects = useQuery({ queryKey: ['subjects', 'all'], queryFn: () => api.get('/subjects').then((r) => r.data.items) });
  return { classes: classes.data || [], subjects: subjects.data || [] };
}

function StudentCombination({ student, subjects, onClose, onSaved }) {
  const [extras, setExtras] = useState(student.subjects.filter((s) => !s.isCompulsory).map((s) => s._id));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const history = useQuery({
    queryKey: ['combinations', 'history', student._id],
    queryFn: () => api.get(`/combinations/${student._id}/history`).then((r) => r.data.items),
  });

  const save = async () => {
    if (extras.length !== EXTRA_SUBJECTS) return setError(`Choose exactly ${EXTRA_SUBJECTS} subjects besides Use of English.`);
    setBusy(true);
    try {
      await api.put(`/combinations/${student._id}`, { subjects: extras });
      toast.success(`${student.name}'s subjects have been saved.`);
      onSaved();
    } catch (err) {
      setError(fieldErrors(err).subjects || errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title={`Subjects for ${student.name}`}
      description={`${student.regNumber}${student.class?.name ? ` · ${student.class.name}` : ''}`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button loading={busy} onClick={save}>
            Save subjects
          </Button>
        </>
      }
    >
      <SubjectPicker subjects={subjects} value={extras} onChange={setExtras} error={error} />
      <Alert tone="info" className="mt-4">
        The student will only see these subjects in exams, practice and results. Exams already submitted keep the subjects the student wrote.
      </Alert>
      <h3 className="font-semibold mt-5 mb-2">Changes to this student's subjects</h3>
      {history.isLoading && <SkeletonLines lines={2} />}
      {history.data?.length === 0 && <p className="text-ink-muted">No changes recorded yet.</p>}
      <ul className="divide-y divide-line">
        {history.data?.map((h) => (
          <li key={h._id} className="py-2">
            <span>{h.summary}</span>
            <span className="block text-[0.875rem] text-ink-muted" title={formatDateTime(h.createdAt)}>
              {h.actorName || 'System'} · {timeAgo(h.createdAt)}
            </span>
          </li>
        ))}
      </ul>
    </Modal>
  );
}

function BulkCombination({ classes, subjects, defaultClass, onClose, onSaved }) {
  const [classId, setClassId] = useState(defaultClass || '');
  const [extras, setExtras] = useState([]);
  const [onlyMissing, setOnlyMissing] = useState(true);
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const cls = classes.find((c) => c._id === classId);

  const save = async () => {
    const local = {};
    if (!classId) local.classId = 'Choose a class.';
    if (extras.length !== EXTRA_SUBJECTS) local.subjects = `Choose exactly ${EXTRA_SUBJECTS} subjects besides Use of English.`;
    setErrors(local);
    if (Object.keys(local).length) return;
    setBusy(true);
    try {
      const { data } = await api.post('/combinations/bulk', { classId, subjects: extras, onlyMissing });
      toast.success(data.matched ? `Subjects set for ${plural(data.changed, 'student')} in ${cls.name}.` : `No students in ${cls.name} needed changing.`);
      onSaved();
    } catch (err) {
      setErrors({ subjects: errorMessage(err) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title="Set subjects for a whole class"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button loading={busy} onClick={save}>
            Apply to class
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="Class" error={errors.classId} required>
          <Select value={classId} onChange={(e) => setClassId(e.target.value)} placeholder="Choose a class">
            {classes.map((c) => (
              <option key={c._id} value={c._id}>
                {c.name} ({c.studentCount} students)
              </option>
            ))}
          </Select>
        </Field>
        <SubjectPicker subjects={subjects} value={extras} onChange={setExtras} error={errors.subjects} />
        <Checkbox
          label="Only students who have no subjects yet"
          description="Untick this to replace the subjects of every student in the class. Every change is recorded in the audit log."
          checked={onlyMissing}
          onChange={(e) => setOnlyMissing(e.target.checked)}
        />
        {!onlyMissing && cls && (
          <Alert tone="warning">This will change the subjects of all {cls.studentCount} students in {cls.name}, including those who already have different subjects.</Alert>
        )}
      </div>
    </Modal>
  );
}

export default function Combinations() {
  const qc = useQueryClient();
  const { classes, subjects } = useLookups();
  const [state, update] = useTableState({ class: '', missing: '' });
  const [search, setSearch] = useSearchBox(state.q, update);
  const [editing, setEditing] = useState(null);
  const [bulk, setBulk] = useState(false);

  const q = useQuery({
    queryKey: ['combinations', state],
    queryFn: () => api.get(`/combinations${qs({ page: state.page, q: state.q, class: state.class, missing: state.missing })}`).then((r) => r.data),
    placeholderData: keepPreviousData,
  });
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['combinations'] });
    qc.invalidateQueries({ queryKey: ['users'] });
    qc.invalidateQueries({ queryKey: ['subjects'] });
    qc.invalidateQueries({ queryKey: ['analytics', 'admin'] });
  };

  return (
    <div>
      <PageHeader
        title="Subject combinations"
        breadcrumbs={[{ label: 'Overview', to: '/admin' }, { label: 'Subject combinations' }]}
        description="Each student has exactly four subjects: Use of English and three others. Only administrators can change them."
        actions={
          <Button icon={Layers} onClick={() => setBulk(true)}>
            Set subjects for a class
          </Button>
        }
      />
      <Tabs
        className="mb-4"
        value={state.missing}
        onChange={(missing) => update({ missing })}
        tabs={[
          { value: '', label: 'All students' },
          { value: 'true', label: 'Without subjects' },
        ]}
      />
      <Toolbar>
        <SearchInput value={search} onChange={setSearch} placeholder="Search name or reg. number" className="sm:w-80" />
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
      </Toolbar>
      <DataTable
        query={q}
        rows={q.data?.items}
        caption="Student subject combinations"
        empty={
          <EmptyState title={state.missing ? 'Every student has subjects.' : 'No students found.'}>
            {state.missing ? 'Nothing to do here.' : 'Try a different class or search.'}
          </EmptyState>
        }
        columns={[
          {
            key: 'name',
            header: 'Student',
            render: (s) => (
              <>
                <span className="font-semibold">{s.name}</span>
                <span className="block text-[0.875rem] text-ink-muted font-mono">{s.regNumber}</span>
              </>
            ),
          },
          { key: 'class', header: 'Class', render: (s) => s.class?.name || '—' },
          {
            key: 'subjects',
            header: 'Subjects',
            render: (s) => (s.subjects.length ? s.subjects.map((x) => x.name).join(', ') : <Badge tone="warning">Not assigned</Badge>),
          },
          { key: 'updated', header: 'Last changed', render: (s) => (s.updatedAt ? <span title={formatDateTime(s.updatedAt)}>{timeAgo(s.updatedAt)}</span> : '—') },
          {
            key: 'actions',
            header: <span className="sr-only">Actions</span>,
            render: (s) => (
              <button type="button" className="font-semibold text-brand-text underline whitespace-nowrap" onClick={() => setEditing(s)}>
                {s.subjects.length ? 'Change' : 'Assign'}
              </button>
            ),
          },
        ]}
      />
      {q.data && <Pagination {...q.data} onChange={(page) => update({ page })} />}

      {editing && (
        <StudentCombination
          student={editing}
          subjects={subjects}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            refresh();
          }}
        />
      )}
      {bulk && (
        <BulkCombination
          classes={classes}
          subjects={subjects}
          defaultClass={state.class}
          onClose={() => setBulk(false)}
          onSaved={() => {
            setBulk(false);
            refresh();
          }}
        />
      )}
    </div>
  );
}
