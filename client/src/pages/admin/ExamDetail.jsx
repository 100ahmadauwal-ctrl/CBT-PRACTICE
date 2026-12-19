import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useQuery, useQueryClient, keepPreviousData } from '@tanstack/react-query';
import { Pencil, BarChart3 } from 'lucide-react';
import { api, qs, errorMessage } from '../../lib/api';
import {
  PageHeader, Button, ButtonLink, Panel, Figures, DataTable, Pagination, Tabs, Toolbar, SearchInput, Badge, Alert,
  ConfirmDialog, ErrorState, SkeletonLines, EmptyState, Modal,
} from '../../components/ui';
import { useTableState, useSearchBox } from '../../hooks/useCommon';
import { formatDateTime, formatDuration, formatClock, timeAgo, plural } from '../../lib/format';
import { toast } from '../../store/ui';
import { PhaseBadge, ResultBadge, windowText } from './examMeta';

const STATUS = {
  writing: { tone: 'warning', label: 'Writing' },
  submitted: { tone: 'success', label: 'Submitted' },
  not_started: { tone: 'neutral', label: 'Not started' },
};

const EVENT_LABELS = {
  tab_hidden: 'Left the exam tab',
  window_blur: 'Switched to another window or app',
  fullscreen_exit: 'Left full screen',
  copy_attempt: 'Tried to copy',
  paste_attempt: 'Tried to paste',
  print_attempt: 'Tried to print',
  screenshot_key: 'Pressed the screenshot key',
  devtools: 'Tried to open developer tools',
  device_change: 'Continued on another device or browser',
  network_change: 'Continued from another network',
  submitted_for_malpractice: 'Submitted automatically for malpractice',
  submitted_by_officer: 'Submitted by the exam officer',
};

/** Full malpractice log of one candidate. */
function EventLog({ examId, row, onClose }) {
  const q = useQuery({
    queryKey: ['exam-events', examId, row.attemptId],
    queryFn: () => api.get(`/exams/${examId}/attempts/${row.attemptId}/events`).then((r) => r.data),
  });
  return (
    <Modal open onClose={onClose} title={`Warnings: ${row.name}`} description={`${row.regNumber} · ${plural(row.violations, 'warning')}${row.deviceChanges ? ` · ${plural(row.deviceChanges, 'device change')}` : ''}`}>
      {q.isLoading && <SkeletonLines lines={4} />}
      {q.data && (
        <>
          {q.data.events.length === 0 ? (
            <p className="text-ink-muted">Nothing recorded.</p>
          ) : (
            <ol className="divide-y divide-line border border-line rounded">
              {[...q.data.events].reverse().map((e, i) => (
                <li key={i} className="px-3 py-2">
                  <span className="font-semibold">{EVENT_LABELS[e.type] || e.type}</span>
                  <span className="block text-[0.875rem] text-ink-muted">
                    {formatDateTime(e.at)}
                    {e.detail ? ` · ${e.detail}` : ''}
                  </span>
                </li>
              ))}
            </ol>
          )}
          <p className="mt-3 text-[0.875rem] text-ink-muted break-all">
            Last device: {q.data.userAgent || 'unknown'} · IP {q.data.ip || 'unknown'}
          </p>
        </>
      )}
    </Modal>
  );
}

function Monitor({ examId, live }) {
  const qc = useQueryClient();
  const [state, update] = useTableState({ status: '' });
  const [search, setSearch] = useSearchBox(state.q, update);
  const [retake, setRetake] = useState(null);
  const [forcing, setForcing] = useState(null);
  const [viewing, setViewing] = useState(null);
  const q = useQuery({
    queryKey: ['exam-monitor', examId, state],
    queryFn: () => api.get(`/exams/${examId}/monitor${qs({ page: state.page, q: state.q, status: state.status })}`).then((r) => r.data),
    placeholderData: keepPreviousData,
    refetchInterval: live ? 15000 : false,
  });

  const runRetake = async () => {
    try {
      await api.delete(`/exams/${examId}/attempts/${retake.attemptId}`);
      toast.success(`${retake.name} can start the exam again.`);
      qc.invalidateQueries({ queryKey: ['exam-monitor', examId] });
      qc.invalidateQueries({ queryKey: ['exam', examId] });
    } catch (err) {
      toast.error(errorMessage(err));
      throw err;
    }
  };

  const runForce = async () => {
    try {
      await api.post(`/exams/${examId}/attempts/${forcing.attemptId}/submit`);
      toast.success(`${forcing.name}'s exam has been submitted.`);
      qc.invalidateQueries({ queryKey: ['exam-monitor', examId] });
    } catch (err) {
      toast.error(errorMessage(err));
      throw err;
    }
  };

  const s = q.data?.summary;
  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-lg">Candidates</h2>
        {live && q.data && <p className="text-[0.875rem] text-ink-muted">Updates every 15 seconds · last checked {formatDateTime(q.data.serverNow)}</p>}
      </div>
      {s && (
        <Figures
          items={[
            { label: 'Can write', value: s.eligible },
            { label: 'Writing now', value: s.writing },
            { label: 'Submitted', value: s.submitted },
            { label: 'Not started', value: s.notStarted },
            { label: 'With warnings', value: s.flaggedForViolations },
          ]}
        />
      )}
      <Tabs
        value={state.status}
        onChange={(status) => update({ status })}
        label="Candidate status"
        tabs={[
          { value: '', label: 'Everyone' },
          { value: 'writing', label: 'Writing', count: s?.writing },
          { value: 'not_started', label: 'Not started', count: s?.notStarted },
          { value: 'submitted', label: 'Submitted', count: s?.submitted },
        ]}
      />
      <Toolbar className="mb-0">
        <SearchInput value={search} onChange={setSearch} placeholder="Search name or reg. number" className="sm:w-80" />
      </Toolbar>
      <DataTable
        query={q}
        rows={q.data?.items}
        rowKey={(r) => r.studentId}
        caption="Candidates"
        empty={<EmptyState title="No candidates match." />}
        columns={[
          {
            key: 'name',
            header: 'Student',
            render: (r) => (
              <>
                <span className="font-semibold">{r.name}</span>
                <span className="block text-[0.875rem] text-ink-muted">
                  {r.regNumber} · {r.className}
                </span>
              </>
            ),
          },
          {
            key: 'status',
            header: 'Status',
            render: (r) => (
              <>
                <Badge tone={STATUS[r.status].tone}>{STATUS[r.status].label}</Badge>
                {r.submitType === 'auto' && <span className="block text-[0.875rem] text-ink-muted">Time ran out</span>}
                {r.submitType === 'admin' && <span className="block text-[0.875rem] text-ink-muted">Submitted by the exam officer</span>}
                {r.submitType === 'malpractice' && <span className="block text-[0.875rem] text-danger font-semibold">Submitted for malpractice</span>}
              </>
            ),
          },
          {
            key: 'progress',
            header: 'Answered',
            className: 'tabular-nums',
            render: (r) => (r.status === 'not_started' ? '—' : `${r.answered} of ${r.totalQuestions}`),
          },
          {
            key: 'time',
            header: 'Time left',
            className: 'tabular-nums',
            render: (r) =>
              r.timeLeftSeconds !== null ? (
                <>
                  {formatClock(r.timeLeftSeconds)}
                  {r.lastSavedAt && <span className="block text-[0.875rem] text-ink-muted">saved {timeAgo(r.lastSavedAt)}</span>}
                </>
              ) : r.submittedAt ? (
                <span className="text-ink-muted">{formatDateTime(r.submittedAt)}</span>
              ) : (
                '—'
              ),
          },
          {
            key: 'violations',
            header: 'Warnings',
            render: (r) =>
              r.violations || r.deviceChanges ? (
                <button type="button" className="text-left" onClick={() => setViewing(r)}>
                  <Badge tone={r.violations ? 'warning' : 'info'}>{r.violations}</Badge>
                  {r.deviceChanges > 0 && <span className="block text-[0.875rem] text-danger font-semibold">Changed device {r.deviceChanges}×</span>}
                  <span className="block text-[0.875rem] text-brand-text underline">See all</span>
                </button>
              ) : (
                <span className="text-ink-muted">None</span>
              ),
          },
          {
            key: 'actions',
            header: <span className="sr-only">Actions</span>,
            render: (r) =>
              r.attemptId ? (
                <span className="flex flex-col items-start gap-1">
                  {r.status === 'writing' && (
                    <button type="button" className="font-semibold text-danger underline whitespace-nowrap" onClick={() => setForcing(r)}>
                      Submit now
                    </button>
                  )}
                  <button type="button" className="font-semibold text-ink-muted underline whitespace-nowrap" onClick={() => setRetake(r)}>
                    Allow retake
                  </button>
                </span>
              ) : null,
          },
        ]}
      />
      {q.data && <Pagination {...q.data} onChange={(page) => update({ page })} />}
      {viewing && <EventLog examId={examId} row={viewing} onClose={() => setViewing(null)} />}
      <ConfirmDialog
        open={Boolean(forcing)}
        onClose={() => setForcing(null)}
        onConfirm={runForce}
        title={`Submit ${forcing?.name}'s exam now?`}
        confirmLabel="Submit now"
        danger
      >
        <p>Use this when a candidate is caught in malpractice. Their exam ends at once and is marked with the answers saved so far. This is recorded in the audit log.</p>
      </ConfirmDialog>
      <ConfirmDialog
        open={Boolean(retake)}
        onClose={() => setRetake(null)}
        onConfirm={runRetake}
        title={`Let ${retake?.name} start again?`}
        confirmLabel="Delete attempt"
        danger
        typeToConfirm="RETAKE"
      >
        <p>
          Their current attempt{retake?.status === 'submitted' ? ' and score' : ' and saved answers'} will be deleted. Use this if a student's computer failed or they were
          given the wrong subjects. They can start again only while the exam is open.
        </p>
      </ConfirmDialog>
    </section>
  );
}

export default function ExamDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [confirm, setConfirm] = useState(null); // publish | unpublish | close | delete
  const q = useQuery({
    queryKey: ['exam', id],
    queryFn: () => api.get(`/exams/${id}`).then((r) => r.data),
    refetchInterval: (query) => (query.state.data?.phase === 'live' ? 30000 : false),
  });

  if (q.isLoading) return <SkeletonLines lines={10} />;
  if (q.isError) return <ErrorState message={errorMessage(q.error)} onRetry={q.refetch} />;
  const exam = q.data;
  const isDraft = exam.status === 'draft';
  const hasAttempts = exam.attemptCount > 0;

  const run = async () => {
    try {
      if (confirm === 'delete') {
        await api.delete(`/exams/${id}`);
        toast.success('The exam has been deleted.');
        qc.invalidateQueries({ queryKey: ['exams'] });
        navigate('/admin/exams');
        return;
      }
      const { data } = await api.post(`/exams/${id}/${confirm}`);
      const messages = {
        publish: 'The exam is published. Students have been told about it.',
        unpublish: 'The exam is back to draft and hidden from students.',
        close: `The exam is closed. ${plural(data.autoSubmitted || 0, 'script')} submitted automatically.`,
      };
      toast.success(messages[confirm]);
      qc.invalidateQueries({ queryKey: ['exam', id] });
      qc.invalidateQueries({ queryKey: ['exams'] });
      qc.invalidateQueries({ queryKey: ['exam-monitor', id] });
    } catch (err) {
      toast.error(errorMessage(err));
      throw err;
    }
  };

  const details = [
    ['When', windowText(exam.startAt, exam.endAt)],
    ['Length', formatDuration(exam.durationMinutes)],
    ['Subjects', exam.subjects.map((s) => `${s.subject?.name} (${s.questionCount})`).join(', ')],
    ['Questions', exam.questionSource === 'random' ? 'Picked at random from the bank' : 'Chosen by hand'],
    ['Classes', exam.targets.classes.map((c) => c.name).join(', ') || 'None'],
    ...(exam.targets.students.length ? [['Individual students', exam.targets.students.map((s) => s.name).join(', ')]] : []),
    ['Shuffling', [exam.shuffleQuestions && 'questions', exam.shuffleOptions && 'options'].filter(Boolean).join(' and ') || 'Off'],
    [
      'Results',
      exam.releaseMode === 'auto'
        ? `Released automatically ${exam.releaseAt ? formatDateTime(exam.releaseAt) : `${formatDuration(exam.releaseDelayMinutes)} after closing`}`
        : 'Released by an administrator',
    ],
    ['Answer review', exam.allowReview ? 'Allowed after release' : 'Not allowed'],
    [
      'Malpractice',
      [
        (exam.maxViolations ?? 5) > 0 ? `Submitted automatically after ${exam.maxViolations ?? 5} warnings` : 'Warnings recorded only',
        exam.requireFullscreen ?? true ? 'full screen required' : 'full screen not required',
      ].join('; '),
    ],
    ['Access code', exam.accessCode ? <span className="font-mono text-lg tracking-widest">{exam.accessCode}</span> : 'None. Students can start from anywhere.'],
    ['Created by', `${exam.createdBy?.name || '—'} on ${formatDateTime(exam.createdAt)}`],
  ];

  const CONFIRM = {
    publish: { title: 'Publish this exam?', label: 'Publish', body: 'Students will see it straight away and get a notification. Questions are drawn now if you chose random questions.' },
    unpublish: { title: 'Move back to draft?', label: 'Move to draft', body: 'Students will no longer see this exam until you publish it again.' },
    close: {
      title: 'Close this exam now?',
      label: 'Close exam',
      body: `Everyone still writing (${exam.attemptCount ? 'see the list below' : 'nobody yet'}) will be submitted with the answers saved so far. Nobody else will be able to start.`,
      danger: true,
    },
    delete: { title: 'Delete this exam?', label: 'Delete exam', body: 'The exam will be removed. This cannot be undone.', danger: true },
  };
  const c = confirm && CONFIRM[confirm];

  return (
    <div className="space-y-6">
      <PageHeader
        title={exam.title}
        breadcrumbs={[{ label: 'Exams', to: '/admin/exams' }, { label: exam.title }]}
        description={
          <span className="inline-flex flex-wrap items-center gap-2">
            <PhaseBadge phase={exam.phase} />
            {!isDraft && <ResultBadge status={exam.resultStatus} />}
            <span>{plural(exam.eligibleCount, 'student')} can write it</span>
          </span>
        }
        actions={
          <>
            {!isDraft && (
              <ButtonLink to={`/admin/exams/${id}/results`} variant={exam.phase === 'ended' ? 'primary' : 'secondary'} icon={BarChart3}>
                {exam.phase === 'ended' && !exam.released ? 'Results and release' : 'Results'}
              </ButtonLink>
            )}
            {exam.phase !== 'ended' && (
              <ButtonLink to={`/admin/exams/${id}/edit`} variant="secondary" icon={Pencil}>
                Edit
              </ButtonLink>
            )}
            {isDraft && <Button onClick={() => setConfirm('publish')}>Publish</Button>}
            {exam.phase === 'live' && (
              <Button variant="danger-outline" onClick={() => setConfirm('close')}>
                Close now
              </Button>
            )}
          </>
        }
      />

      {isDraft && <Alert tone="info">This exam is a draft. Students cannot see it until you publish it.</Alert>}

      <Panel title="Details">
        <dl className="divide-y divide-line -my-2">
          {details.map(([k, v]) => (
            <div key={k} className="py-2.5 grid sm:grid-cols-[200px_1fr] gap-1">
              <dt className="text-ink-muted">{k}</dt>
              <dd className="font-medium">{v}</dd>
            </div>
          ))}
        </dl>
        {(!hasAttempts || isDraft) && (
          <div className="flex flex-wrap gap-2 mt-5 pt-4 border-t border-line">
            {!isDraft && !hasAttempts && (
              <Button variant="secondary" onClick={() => setConfirm('unpublish')}>
                Move back to draft
              </Button>
            )}
            {!hasAttempts && (
              <Button variant="danger-outline" onClick={() => setConfirm('delete')}>
                Delete exam
              </Button>
            )}
          </div>
        )}
      </Panel>

      {!isDraft && <Monitor examId={id} live={exam.phase === 'live'} />}

      <ConfirmDialog open={Boolean(confirm)} onClose={() => setConfirm(null)} onConfirm={run} title={c?.title} confirmLabel={c?.label} danger={c?.danger}>
        <p>{c?.body}</p>
      </ConfirmDialog>
    </div>
  );
}
