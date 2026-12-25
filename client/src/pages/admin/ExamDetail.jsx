import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useQuery, useQueryClient, keepPreviousData } from '@tanstack/react-query';
import { Pencil, BarChart3 } from 'lucide-react';
import { api, qs, errorMessage } from '../../lib/api';
import {
  PageHeader, Button, ButtonLink, Panel, Figures, DataTable, Pagination, Tabs, Toolbar, SearchInput, Badge, Alert,
  ConfirmDialog, ErrorState, SkeletonLines, EmptyState, Modal, Checkbox,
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
  camera_off: 'Turned the camera off',
  microphone_off: 'Turned the microphone off',
  noise: 'Talking or noise heard (flag)',
  camera_covered: 'Camera covered or too dark (flag)',
  supervision: 'Camera or recording changed by the administrator',
};

const CAPTURE_REASONS = {
  start: 'Camera turned on',
  random: 'Random check',
  warning: 'After a warning',
  noise: 'When noise was heard',
  covered: 'Camera covered or dark',
};
// A candidate who is writing should send a photo every few minutes
const PHOTO_STALE_MS = 5 * 60 * 1000;

/** Loads a photo or recording with the officer's login and gives a local URL for it. */
function useCaptureUrl(examId, captureId, enabled = true) {
  const q = useQuery({
    queryKey: ['exam-capture', examId, captureId],
    queryFn: () => api.get(`/exams/${examId}/captures/${captureId}`, { responseType: 'blob' }).then((r) => r.data),
    enabled: Boolean(captureId) && enabled,
    staleTime: Infinity,
    gcTime: 10 * 60 * 1000,
  });
  const [url, setUrl] = useState(null);
  useEffect(() => {
    if (!q.data) return undefined;
    const u = URL.createObjectURL(q.data);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [q.data]);
  return { url, isError: q.isError, isLoading: q.isLoading && Boolean(captureId) && enabled };
}

function CapturePhoto({ examId, id, className, alt }) {
  const { url, isError } = useCaptureUrl(examId, id);
  if (isError) return <div className={`${className} bg-line grid place-items-center text-[0.75rem] text-ink-muted`}>Not available</div>;
  return url ? <img src={url} alt={alt} className={`${className} object-cover bg-ink`} /> : <div className={`${className} bg-line animate-pulse`} />;
}

function CaptureAudio({ examId, id }) {
  const [load, setLoad] = useState(false);
  const { url, isError, isLoading } = useCaptureUrl(examId, id, load);
  if (isError) return <span className="text-ink-muted">Recording not available</span>;
  if (url) return <audio src={url} controls autoPlay className="w-full max-w-xs" />;
  return (
    <Button size="sm" variant="secondary" loading={isLoading} onClick={() => setLoad(true)}>
      Play recording
    </Button>
  );
}

/** Full malpractice log of one candidate. */
function EventLog({ examId, row, onClose }) {
  const q = useQuery({
    queryKey: ['exam-events', examId, row.attemptId],
    queryFn: () => api.get(`/exams/${examId}/attempts/${row.attemptId}/events`).then((r) => r.data),
  });
  const caps = useQuery({
    queryKey: ['exam-captures', examId, row.attemptId],
    queryFn: () => api.get(`/exams/${examId}/attempts/${row.attemptId}/captures`).then((r) => r.data.items),
  });
  const photos = (caps.data || []).filter((c) => c.kind === 'photo').reverse();
  const sounds = (caps.data || []).filter((c) => c.kind === 'audio').reverse();
  return (
    <Modal open size="lg" onClose={onClose} title={`Warnings and evidence: ${row.name}`} description={`${row.regNumber} · ${plural(row.violations, 'warning')}${row.deviceChanges ? ` · ${plural(row.deviceChanges, 'device change')}` : ''}`}>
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
      {caps.data && (
        <div className="mt-5 space-y-4">
          {sounds.length > 0 && (
            <div>
              <h3 className="text-base mb-2">Noise recordings ({sounds.length})</h3>
              <ul className="divide-y divide-line border border-line rounded">
                {sounds.map((c) => (
                  <li key={c._id} className="px-3 py-2 flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[0.875rem] text-ink-muted">{formatDateTime(c.at)}</span>
                    <CaptureAudio examId={examId} id={c._id} />
                  </li>
                ))}
              </ul>
            </div>
          )}
          <div>
            <h3 className="text-base mb-2">Camera photos ({photos.length})</h3>
            {photos.length === 0 ? (
              <p className="text-ink-muted">No photos were received.</p>
            ) : (
              <ul className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                {photos.map((c) => (
                  <li key={c._id}>
                    <CapturePhoto examId={examId} id={c._id} alt={`${row.name}, ${formatDateTime(c.at)}`} className="w-full aspect-[4/3] rounded border border-line" />
                    <span className="block text-[0.8125rem] text-ink-muted mt-1">
                      {formatDateTime(c.at)} · {CAPTURE_REASONS[c.reason] || c.reason}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </Modal>
  );
}

/**
 * Camera and noise recording for the whole exam. They can be turned on or off at any time:
 * students already writing follow the change within about 15 seconds.
 */
function Supervision({ exam }) {
  const qc = useQueryClient();
  const [busy, setBusy] = useState(null);
  const camera = exam.requireCamera ?? true;
  const noise = exam.monitorNoise ?? true;
  const change = async (key, value) => {
    setBusy(key);
    try {
      await api.patch(`/exams/${exam._id}/supervision`, { [key]: value });
      const what = key === 'requireCamera' ? 'Camera' : 'Noise recording';
      toast.success(`${what} turned ${value ? 'on' : 'off'} for this exam${exam.phase === 'live' ? '. Students writing now follow within a few seconds.' : '.'}`);
      await qc.invalidateQueries({ queryKey: ['exam', String(exam._id)] });
      qc.invalidateQueries({ queryKey: ['exam-monitor', String(exam._id)] });
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(null);
    }
  };
  return (
    <Panel
      title="Camera and recording"
      description="Turn the camera or the noise recording on or off for every student in this exam, at any time, including while students are writing. To change one student only, use the list of students below."
    >
      <div className="space-y-4">
        <Checkbox
          label="Camera"
          description={camera ? 'On: photos are taken at random times and after warnings.' : 'Off: students write without a camera and no photos are taken.'}
          checked={camera}
          disabled={Boolean(busy)}
          onChange={(e) => change('requireCamera', e.target.checked)}
        />
        <Checkbox
          label="Noise recording (microphone)"
          description={noise ? 'On: talking and noise are flagged with a short recording.' : 'Off: the microphone is not used and nothing is recorded.'}
          checked={noise}
          disabled={Boolean(busy)}
          onChange={(e) => change('monitorNoise', e.target.checked)}
        />
      </div>
    </Panel>
  );
}

function Monitor({ examId, live, camera, noise }) {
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

  // The camera or the noise recording on or off for one student (e.g. a broken webcam)
  const toggleFor = async (r, key, on) => {
    try {
      await api.patch(`/exams/${examId}/attempts/${r.attemptId}/supervision`, { [key]: on });
      toast.success(`${key === 'camera' ? 'Camera' : 'Noise recording'} turned ${on ? 'back on' : 'off'} for ${r.name}.`);
      qc.invalidateQueries({ queryKey: ['exam-monitor', examId] });
    } catch (err) {
      toast.error(errorMessage(err));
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
          ...(camera
            ? [
                {
                  key: 'camera',
                  header: 'Camera',
                  render: (r) => {
                    if (r.status === 'not_started') return '—';
                    const stale = r.status === 'writing' && (!r.lastPhotoAt || Date.now() - new Date(r.lastPhotoAt).getTime() > PHOTO_STALE_MS);
                    return (
                      <button type="button" className="text-left" onClick={() => setViewing(r)} aria-label={`Photos of ${r.name}`}>
                        {r.lastPhotoId ? (
                          <CapturePhoto key={r.lastPhotoId} examId={examId} id={r.lastPhotoId} alt={`Latest photo of ${r.name}`} className="w-20 h-[3.75rem] rounded border border-line" />
                        ) : null}
                        {r.lastPhotoAt && <span className="block text-[0.8125rem] text-ink-muted">{timeAgo(r.lastPhotoAt)}</span>}
                        {stale && <span className="block text-[0.8125rem] text-danger font-semibold">{r.lastPhotoAt ? 'No new photo' : 'No photo yet'}</span>}
                      </button>
                    );
                  },
                },
              ]
            : []),
          {
            key: 'violations',
            header: 'Warnings',
            render: (r) =>
              r.violations || r.deviceChanges || r.flags ? (
                <button type="button" className="text-left" onClick={() => setViewing(r)}>
                  <Badge tone={r.violations ? 'warning' : 'info'}>{r.violations}</Badge>
                  {r.flags > 0 && <span className="block text-[0.875rem] text-warning font-semibold">{plural(r.flags, 'noise or camera flag')}</span>}
                  {r.deviceChanges > 0 && <span className="block text-[0.875rem] text-danger font-semibold">Changed device {r.deviceChanges}×</span>}
                  <span className="block text-[0.875rem] text-brand-text underline">See all</span>
                </button>
              ) : r.attemptId ? (
                <button type="button" className="text-left text-ink-muted underline" onClick={() => setViewing(r)}>
                  None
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
                  {r.status === 'writing' && camera && (
                    <button type="button" className="font-semibold text-brand-text underline whitespace-nowrap" onClick={() => toggleFor(r, 'camera', r.cameraOff)}>
                      {r.cameraOff ? 'Camera back on' : 'Camera off for student'}
                    </button>
                  )}
                  {r.status === 'writing' && noise && (
                    <button type="button" className="font-semibold text-brand-text underline whitespace-nowrap" onClick={() => toggleFor(r, 'microphone', r.microphoneOff)}>
                      {r.microphoneOff ? 'Recording back on' : 'Recording off for student'}
                    </button>
                  )}
                  {(r.cameraOff || r.microphoneOff) && (
                    <span className="text-[0.8125rem] text-ink-muted">
                      {[r.cameraOff && camera && 'No camera', r.microphoneOff && noise && 'no recording'].filter(Boolean).join(', ')} for this student
                    </span>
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
    ['Questions', exam.questionSource === 'random' ? 'Picked at random, spread evenly over the chosen topics' : 'Chosen by hand'],
    [
      'Drawn from',
      exam.subjects
        .map((s) => {
          const parts = [s.bank?.name ? `bank "${s.bank.name}"` : 'all exam questions'];
          if (s.topics?.length) parts.push(`topics: ${s.topics.map((t) => t.name).join(', ')}`);
          return `${s.subject?.name}: ${parts.join('; ')}`;
        })
        .join(' · '),
    ],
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
        exam.requireCamera ?? true ? 'camera on' : 'no camera',
        exam.monitorNoise ?? true ? 'noise monitored' : 'noise not monitored',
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

      {exam.phase !== 'ended' && <Supervision exam={exam} />}

      {!isDraft && <Monitor examId={id} live={exam.phase === 'live'} camera={exam.requireCamera ?? true} noise={exam.monitorNoise ?? true} />}

      <ConfirmDialog open={Boolean(confirm)} onClose={() => setConfirm(null)} onConfirm={run} title={c?.title} confirmLabel={c?.label} danger={c?.danger}>
        <p>{c?.body}</p>
      </ConfirmDialog>
    </div>
  );
}
