import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient, keepPreviousData } from '@tanstack/react-query';
import { Upload, Plus } from 'lucide-react';
import { api, qs, errorMessage } from '../../lib/api';
import { useAuth } from '../../store/auth';
import {
  PageHeader, Button, ButtonLink, DataTable, Pagination, Tabs, Toolbar, SearchInput, Field, Select, Input, Badge,
  Modal, ConfirmDialog, Textarea, EmptyState, Alert,
} from '../../components/ui';
import { MathText, plainText } from '../../components/MathText';
import { useTableState, useSearchBox } from '../../hooks/useCommon';
import { formatDate, plural } from '../../lib/format';
import { toast } from '../../store/ui';

export const STATUS_BADGE = {
  approved: { tone: 'success', label: 'Approved' },
  pending: { tone: 'warning', label: 'Waiting for approval' },
  rejected: { tone: 'danger', label: 'Needs changes' },
};

function QuestionPreview({ question, onClose, actions }) {
  if (!question) return null;
  return (
    <Modal open onClose={onClose} title="Question" size="lg" footer={actions}>
      <p className="text-[0.9375rem] text-ink-muted mb-3">
        {[question.subject?.name, question.topic?.name, question.year, question.difficulty].filter(Boolean).join(' · ')}
        {question.examOnly ? ` · Live exams (${question.bank?.name || 'general pool'})` : ' · Practice'}
      </p>
      <MathText html={question.text} className="text-[1.0625rem]" />
      {question.image?.url && <img src={question.image.url} alt="Diagram for this question" className="mt-3 max-h-72 border border-line rounded" />}
      <ul className="mt-4 space-y-2">
        {['A', 'B', 'C', 'D'].map((k) => (
          <li key={k} className={`flex gap-3 rounded border px-3 py-2 ${k === question.correctAnswer ? 'border-success bg-success-soft' : 'border-line'}`}>
            <span className="font-bold w-5">{k}.</span>
            <MathText html={question.options[k]} as="span" className="flex-1" />
            {k === question.correctAnswer && <span className="text-success font-semibold text-[0.875rem]">Correct answer</span>}
          </li>
        ))}
      </ul>
      {question.explanation && (
        <div className="mt-4 border-l-4 border-brand bg-brand-soft/60 px-4 py-3 rounded-r">
          <p className="font-semibold text-[0.9375rem] mb-1">Explanation</p>
          <MathText html={question.explanation} />
        </div>
      )}
      {question.status === 'rejected' && question.rejectionReason && (
        <Alert tone="danger" className="mt-4" title="Why it was not approved">
          {question.rejectionReason}
        </Alert>
      )}
      <p className="text-[0.875rem] text-ink-muted mt-4">
        Added by {question.createdBy?.name || 'unknown'} on {formatDate(question.createdAt)}
        {question.approvedBy && ` · approved by ${question.approvedBy.name}`}
      </p>
    </Modal>
  );
}

function RejectDialog({ question, onClose, onDone }) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  if (!question) return null;
  const submit = async () => {
    setBusy(true);
    try {
      await api.post(`/questions/${question._id}/reject`, { reason: reason.trim() });
      toast.success('The question has been sent back to its author.');
      onDone();
      onClose();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      open
      onClose={onClose}
      title="Send back for changes"
      size="sm"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="danger" loading={busy} onClick={submit}>
            Send back
          </Button>
        </>
      }
    >
      <p className="mb-3">The author will be notified and can edit the question and submit it again.</p>
      <Field label="What needs to change?" hint="e.g. Option C is also correct; please check the working.">
        <Textarea rows={3} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} data-autofocus />
      </Field>
    </Modal>
  );
}

export default function Questions() {
  const user = useAuth((s) => s.user);
  const isAdmin = user.role === 'admin';
  const base = isAdmin ? '/admin/questions' : '/staff/questions';
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [state, update] = useTableState({ status: isAdmin ? '' : 'mine', pool: '', bank: '', subject: '', topic: '', difficulty: '', year: '' });
  const [search, setSearch] = useSearchBox(state.q, update);
  const [selected, setSelected] = useState([]);
  const [viewing, setViewing] = useState(null);
  const [rejecting, setRejecting] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [moveTo, setMoveTo] = useState('');

  const subjects = useQuery({ queryKey: ['subjects', 'all'], queryFn: () => api.get('/subjects').then((r) => r.data.items) });
  const topics = useQuery({
    queryKey: ['topics', state.subject],
    queryFn: () => api.get(`/topics?subject=${state.subject}`).then((r) => r.data.items),
    enabled: Boolean(state.subject),
  });
  const counts = useQuery({ queryKey: ['questions', 'counts'], queryFn: () => api.get('/questions/counts').then((r) => r.data) });
  const banks = useQuery({ queryKey: ['question-banks'], queryFn: () => api.get('/question-banks').then((r) => r.data.items) });

  // Staff tabs: "mine" (all my questions), my questions by status, or the approved bank for their subjects
  const params = useMemo(() => {
    const p = { page: state.page, q: state.q, pool: state.pool, bank: state.bank, subject: state.subject, topic: state.topic, difficulty: state.difficulty, year: state.year };
    if (isAdmin) return { ...p, status: state.status };
    if (state.status === 'bank') return { ...p, status: 'approved' };
    return { ...p, mine: 'true', status: state.status === 'mine' ? '' : state.status };
  }, [state, isAdmin]);

  const q = useQuery({
    queryKey: ['questions', 'list', params],
    queryFn: () => api.get(`/questions${qs(params)}`).then((r) => r.data),
    placeholderData: keepPreviousData,
  });
  const refresh = () => {
    setSelected([]);
    qc.invalidateQueries({ queryKey: ['questions'] });
    qc.invalidateQueries({ queryKey: ['subjects'] });
  };

  const c = counts.data || {};
  const tabs = isAdmin
    ? [
        { value: '', label: 'All questions' },
        { value: 'pending', label: 'Waiting for approval', count: c.pending },
        { value: 'approved', label: 'Approved', count: c.approved },
        { value: 'rejected', label: 'Sent back', count: c.rejected },
      ]
    : [
        { value: 'mine', label: 'All my questions' },
        { value: 'pending', label: 'Waiting for approval', count: c.pending },
        { value: 'approved', label: 'Approved', count: c.approved },
        { value: 'rejected', label: 'Needs changes', count: c.rejected },
        { value: 'bank', label: 'Question bank' },
      ];

  const subjectOptions = isAdmin || !user.staffSubjects?.length
    ? subjects.data
    : subjects.data?.filter((s) => user.staffSubjects.some((m) => (m._id || m) === s._id));

  const approve = async (ids) => {
    setBulkBusy(true);
    try {
      const { data } = ids.length === 1 ? await api.post(`/questions/${ids[0]}/approve`) : await api.post('/questions/bulk-approve', { ids });
      toast.success(data.approved === 1 ? 'The question has been approved.' : `${data.approved} questions approved.`);
      refresh();
      setViewing(null);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBulkBusy(false);
    }
  };

  const move = async () => {
    setBulkBusy(true);
    try {
      const { data } = await api.post('/questions/bulk-bank', { ids: selected, bank: moveTo === 'none' ? null : moveTo });
      const where = moveTo === 'none' ? 'the general exam pool' : `"${banks.data?.find((b) => b._id === moveTo)?.name}"`;
      toast.success(`${plural(data.matched, 'question')} now in ${where}.${data.skipped ? ` ${plural(data.skipped, 'practice question')} left as ${data.skipped === 1 ? 'it was' : 'they were'}: practice questions are never in an exam bank.` : ''}`);
      setMoveTo('');
      refresh();
      qc.invalidateQueries({ queryKey: ['question-banks'] });
      qc.invalidateQueries({ queryKey: ['exam-pool'] });
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBulkBusy(false);
    }
  };

  const remove = async () => {
    try {
      await api.delete(`/questions/${deleting._id}`);
      toast.success('The question has been deleted.');
      refresh();
    } catch (err) {
      toast.error(errorMessage(err));
      throw err;
    }
  };

  const canEdit = (row) => isAdmin || String(row.createdBy?._id) === String(user._id);
  const canDelete = (row) => isAdmin || (canEdit(row) && row.status !== 'approved');
  const pageRows = q.data?.items || [];
  const allSelected = pageRows.length > 0 && pageRows.every((r) => selected.includes(r._id));
  const selectedPending = pageRows.filter((r) => selected.includes(r._id) && r.status !== 'approved').length;

  const columns = [
    ...(isAdmin
      ? [
          {
            key: 'select',
            header: (
              <input
                type="checkbox"
                className="h-5 w-5 accent-[rgb(var(--brand))]"
                aria-label="Select all questions on this page"
                checked={allSelected}
                disabled={!pageRows.length}
                onChange={() => setSelected(allSelected ? [] : pageRows.map((r) => r._id))}
              />
            ),
            render: (r) => (
              <input
                type="checkbox"
                className="h-5 w-5 accent-[rgb(var(--brand))]"
                aria-label="Select this question"
                checked={selected.includes(r._id)}
                onChange={() => setSelected((s) => (s.includes(r._id) ? s.filter((x) => x !== r._id) : [...s, r._id]))}
              />
            ),
          },
        ]
      : []),
    {
      key: 'text',
      header: 'Question',
      render: (r) => (
        <button type="button" onClick={() => setViewing(r)} className="text-left">
          <span className="block font-medium text-brand-text underline decoration-line-strong underline-offset-2">{plainText(r.text, 110) || '(image question)'}</span>
          <span className="block text-[0.875rem] text-ink-muted">
            {[r.subject?.name, r.topic?.name, r.year].filter(Boolean).join(' · ')}
          </span>
        </button>
      ),
    },
    {
      key: 'pool',
      header: 'Used for',
      render: (r) =>
        r.examOnly ? (
          <>
            <Badge tone="brand">Live exams</Badge>
            <span className="block text-[0.875rem] text-ink-muted mt-0.5">{r.bank?.name || 'General pool'}</span>
          </>
        ) : (
          <Badge>Practice</Badge>
        ),
    },
    { key: 'answer', header: 'Answer', className: 'font-semibold', render: (r) => r.correctAnswer },
    { key: 'difficulty', header: 'Level', className: 'capitalize' },
    { key: 'status', header: 'Status', render: (r) => <Badge tone={STATUS_BADGE[r.status].tone}>{STATUS_BADGE[r.status].label}</Badge> },
    ...(isAdmin ? [{ key: 'by', header: 'Added by', render: (r) => r.createdBy?.name || '—' }] : []),
    {
      key: 'actions',
      header: <span className="sr-only">Actions</span>,
      render: (r) => (
        <div className="flex flex-wrap gap-x-3 gap-y-1 whitespace-nowrap">
          {isAdmin && r.status !== 'approved' && (
            <button type="button" className="font-semibold text-success underline" onClick={() => approve([r._id])}>
              Approve
            </button>
          )}
          {canEdit(r) && <Link to={`${base}/${r._id}/edit`}>Edit</Link>}
          {canDelete(r) && (
            <button type="button" className="font-semibold text-danger underline" onClick={() => setDeleting(r)}>
              Delete
            </button>
          )}
        </div>
      ),
    },
  ];

  const hasFilters = state.q || state.pool || state.bank || state.subject || state.topic || state.difficulty || state.year;

  return (
    <div>
      <PageHeader
        title={isAdmin ? 'Question bank' : 'My questions'}
        breadcrumbs={isAdmin ? [{ label: 'Overview', to: '/admin' }, { label: 'Question bank' }] : undefined}
        description={
          isAdmin
            ? 'Questions you add are approved straight away. Questions from teachers wait here until you approve them.'
            : 'Questions you add are checked by the administrator before students see them.'
        }
        actions={
          <>
            <ButtonLink to={`${base}/import`} variant="secondary" icon={Upload}>
              Upload from a file
            </ButtonLink>
            <ButtonLink to={`${base}/new`} icon={Plus}>
              Add a question
            </ButtonLink>
          </>
        }
      />

      <Tabs className="mb-4" tabs={tabs} value={state.status} onChange={(status) => { setSelected([]); update({ status }); }} label="Question status" />

      <Toolbar>
        <SearchInput value={search} onChange={setSearch} placeholder="Search question text" className="sm:w-72" />
        <Field label="Subject" filter className="sm:w-52">
          <Select value={state.subject} onChange={(e) => update({ subject: e.target.value, topic: '' })}>
            <option value="">All subjects</option>
            {subjectOptions?.map((s) => (
              <option key={s._id} value={s._id}>
                {s.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Used for" filter className="sm:w-44">
          <Select value={state.pool} onChange={(e) => update({ pool: e.target.value, bank: e.target.value === 'practice' ? '' : state.bank })}>
            <option value="">Exams and practice</option>
            <option value="exam">Live exams</option>
            <option value="practice">Practice</option>
          </Select>
        </Field>
        {state.pool !== 'practice' && (
          <Field label="Exam bank" filter className="sm:w-52">
            <Select value={state.bank} onChange={(e) => update({ bank: e.target.value, pool: e.target.value ? 'exam' : state.pool })}>
              <option value="">All banks</option>
              <option value="none">General pool (no bank)</option>
              {banks.data?.map((b) => (
                <option key={b._id} value={b._id}>
                  {b.name}
                </option>
              ))}
            </Select>
          </Field>
        )}
        <Field label="Topic" filter className="sm:w-52">
          <Select value={state.topic} onChange={(e) => update({ topic: e.target.value })} disabled={!state.subject}>
            <option value="">{state.subject ? 'All topics' : 'Choose a subject first'}</option>
            {topics.data?.map((t) => (
              <option key={t._id} value={t._id}>
                {t.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Level" filter className="sm:w-36">
          <Select value={state.difficulty} onChange={(e) => update({ difficulty: e.target.value })}>
            <option value="">Any</option>
            <option value="easy">Easy</option>
            <option value="medium">Medium</option>
            <option value="hard">Hard</option>
          </Select>
        </Field>
        <Field label="Year" filter className="sm:w-28">
          <Input inputMode="numeric" value={state.year} onChange={(e) => update({ year: e.target.value.replace(/\D/g, '').slice(0, 4) })} placeholder="e.g. 2019" />
        </Field>
        {hasFilters && (
          <Button variant="ghost" onClick={() => { setSearch(''); update({ q: '', pool: '', bank: '', subject: '', topic: '', difficulty: '', year: '' }); }}>
            Clear filters
          </Button>
        )}
      </Toolbar>

      {isAdmin && selected.length > 0 && (
        <div className="flex flex-wrap items-center gap-3 mb-3 px-4 py-2.5 border border-brand bg-brand-soft rounded">
          <span className="font-semibold">{selected.length} selected</span>
          {selectedPending > 0 && (
            <Button size="sm" loading={bulkBusy} onClick={() => approve(selected)}>
              Approve {selectedPending === selected.length ? 'selected' : `${selectedPending} not yet approved`}
            </Button>
          )}
          <span className="inline-flex flex-wrap items-center gap-2">
            <label htmlFor="move-to-bank" className="font-medium">
              Move to
            </label>
            <Select id="move-to-bank" className="w-56" value={moveTo} onChange={(e) => setMoveTo(e.target.value)}>
              <option value="">Choose an exam bank</option>
              <option value="none">General pool (no bank)</option>
              {banks.data?.map((b) => (
                <option key={b._id} value={b._id}>
                  {b.name}
                </option>
              ))}
            </Select>
            <Button size="sm" variant="secondary" disabled={!moveTo} loading={bulkBusy} onClick={move}>
              Move
            </Button>
          </span>
          <Button size="sm" variant="ghost" onClick={() => setSelected([])}>
            Clear selection
          </Button>
        </div>
      )}

      <DataTable
        query={q}
        rows={q.data?.items}
        caption="Questions"
        columns={columns}
        empty={
          <EmptyState
            title={hasFilters ? 'No questions match these filters.' : state.status === 'pending' ? 'Nothing is waiting for approval.' : 'No questions here yet.'}
            action={!hasFilters && <ButtonLink to={`${base}/new`}>Add a question</ButtonLink>}
          >
            {hasFilters ? 'Try a different subject or clear the filters.' : null}
          </EmptyState>
        }
      />
      {q.data && <Pagination {...q.data} onChange={(page) => update({ page })} />}

      <QuestionPreview
        question={viewing}
        onClose={() => setViewing(null)}
        actions={
          viewing && (
            <>
              {canEdit(viewing) && (
                <Button variant="secondary" onClick={() => navigate(`${base}/${viewing._id}/edit`)}>
                  Edit
                </Button>
              )}
              {isAdmin && viewing.status !== 'rejected' && (
                <Button variant="danger-outline" onClick={() => { setRejecting(viewing); setViewing(null); }}>
                  Send back
                </Button>
              )}
              {isAdmin && viewing.status !== 'approved' && (
                <Button loading={bulkBusy} onClick={() => approve([viewing._id])}>
                  Approve
                </Button>
              )}
              {(!isAdmin || viewing.status === 'approved') && <Button onClick={() => setViewing(null)}>Close</Button>}
            </>
          )
        }
      />
      <RejectDialog question={rejecting} onClose={() => setRejecting(null)} onDone={refresh} />
      <ConfirmDialog open={Boolean(deleting)} onClose={() => setDeleting(null)} onConfirm={remove} title="Delete this question?" confirmLabel="Delete question" danger>
        <p>"{deleting && plainText(deleting.text, 90)}" will be removed from the question bank. This cannot be undone.</p>
        <p className="text-ink-muted">Questions already used in an exam cannot be deleted.</p>
      </ConfirmDialog>
    </div>
  );
}
