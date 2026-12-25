import { useState } from 'react';
import { useParams } from 'react-router-dom';
import { useQuery, useQueryClient, keepPreviousData } from '@tanstack/react-query';
import { FileSpreadsheet, FileText } from 'lucide-react';
import { api, qs, errorMessage, downloadFile, openPdf } from '../../lib/api';
import { useAuth } from '../../store/auth';
import {
  PageHeader, Button, DataTable, Pagination, Toolbar, SearchInput, Field, Select, Figures, Badge, Alert, ConfirmDialog,
  ErrorState, SkeletonLines, EmptyState,
} from '../../components/ui';
import { ChartFrame, Bars, SimpleTable } from '../../components/Charts';
import { useTableState, useSearchBox } from '../../hooks/useCommon';
import { formatDateTime, plural } from '../../lib/format';
import { toast } from '../../store/ui';

const ordinal = (n) => {
  if (!n) return '—';
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return `${n}${s[(v - 20) % 10] || s[v] || s[0]}`;
};

export default function ExamResults() {
  const { id } = useParams();
  const user = useAuth((s) => s.user);
  const isAdmin = user.role === 'admin';
  const qc = useQueryClient();
  const [state, update] = useTableState({ class: '' });
  const [search, setSearch] = useSearchBox(state.q, update);
  const [confirm, setConfirm] = useState(null); // { kind: 'release'|'unrelease', classId?, className? }
  const [retake, setRetake] = useState(null);
  const [exporting, setExporting] = useState('');

  const q = useQuery({
    queryKey: ['exam-results', id, state],
    queryFn: () => api.get(`/exams/${id}/results${qs({ page: state.page, q: state.q, class: state.class, limit: 50 })}`).then((r) => r.data),
    placeholderData: keepPreviousData,
  });

  if (q.isLoading) return <SkeletonLines lines={10} />;
  if (q.isError) return <ErrorState message={errorMessage(q.error)} onRetry={q.refetch} />;
  const { exam, subjects, summary, classes, canRelease } = q.data;
  const maxTotal = q.data.items[0]?.maxScore || 400;
  const selectedClass = classes.find((c) => c._id === state.class);
  const isPartly = !exam.released && exam.releasedClasses.length > 0;
  const classReleased = selectedClass && (exam.released || exam.releasedClasses.includes(selectedClass._id));
  const ended = exam.phase === 'ended';

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['exam-results', id] });
    qc.invalidateQueries({ queryKey: ['exams'] });
    qc.invalidateQueries({ queryKey: ['exam', id] });
  };

  const runRelease = async () => {
    const body = confirm.classId ? { classId: confirm.classId } : {};
    try {
      const { data } = await api.post(`/exams/${id}/${confirm.kind}`, body);
      toast.success(data.message);
      refresh();
    } catch (err) {
      toast.error(errorMessage(err));
      throw err;
    }
  };

  const runRetake = async () => {
    try {
      await api.delete(`/exams/${id}/attempts/${retake.attemptId}`);
      toast.success(`${retake.name} can now take the exam again.`);
      refresh();
    } catch (err) {
      toast.error(errorMessage(err));
      throw err;
    }
  };

  const exportAs = async (format) => {
    setExporting(format);
    try {
      await downloadFile(`/exams/${id}/results/export${qs({ format, class: state.class, q: state.q })}`, `results.${format}`);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setExporting('');
    }
  };

  const slip = (row) => openPdf(`/exams/${id}/attempts/${row.attemptId}/slip`).catch((err) => toast.error(errorMessage(err)));

  const releaseActions = canRelease && ended && (
    <>
      {selectedClass && !classReleased && (
        <Button onClick={() => setConfirm({ kind: 'release', classId: selectedClass._id, className: selectedClass.name })}>Release for {selectedClass.name}</Button>
      )}
      {!exam.released && !selectedClass && <Button onClick={() => setConfirm({ kind: 'release' })}>Release results</Button>}
      {selectedClass && classReleased && !exam.released && (
        <Button variant="danger-outline" onClick={() => setConfirm({ kind: 'unrelease', classId: selectedClass._id, className: selectedClass.name })}>
          Hide for {selectedClass.name}
        </Button>
      )}
      {(exam.released || isPartly) && !selectedClass && (
        <Button variant="danger-outline" onClick={() => setConfirm({ kind: 'unrelease' })}>
          Hide results again
        </Button>
      )}
    </>
  );

  const columns = [
    // One class shown: its own positions. Every class: positions among everyone who sat the exam, plus the class position.
    state.class
      ? { key: 'position', header: 'Class position', className: 'tabular-nums font-semibold', render: (r) => ordinal(r.classPosition) }
      : { key: 'position', header: 'Position', className: 'tabular-nums font-semibold', render: (r) => ordinal(r.position) },
    {
      key: 'name',
      header: 'Student',
      render: (r) => (
        <>
          <span className="font-semibold">{r.name}</span>
          <span className="block text-[0.875rem] text-ink-muted">
            {r.regNumber}
            {!state.class && r.className && ` · ${r.className}${r.classPosition ? ` (${ordinal(r.classPosition)} in class)` : ''}`}
          </span>
        </>
      ),
    },
    ...subjects.map((s) => ({
      key: s._id,
      header: <abbr title={s.name} className="no-underline">{s.code}</abbr>,
      className: 'tabular-nums',
      render: (r) => (typeof r.scores[s._id] === 'number' ? r.scores[s._id] : <span className="text-ink-muted">—</span>),
    })),
    { key: 'total', header: `Total (/${maxTotal})`, className: 'tabular-nums font-semibold', render: (r) => r.score },
    {
      key: 'notes',
      header: 'Notes',
      render: (r) => (
        <div className="flex flex-wrap gap-1">
          {!r.released && <Badge>Not released</Badge>}
          {r.submitType === 'auto' && <Badge tone="info">Time ran out</Badge>}
          {r.submitType === 'malpractice' && <Badge tone="danger">Submitted for malpractice</Badge>}
          {r.violations > 0 && <Badge tone="warning">{plural(r.violations, 'warning')}</Badge>}
        </div>
      ),
    },
    {
      key: 'actions',
      header: <span className="sr-only">Actions</span>,
      render: (r) => (
        <div className="flex gap-3 whitespace-nowrap">
          <button type="button" className="font-semibold text-brand-text underline" onClick={() => slip(r)}>
            Result slip
          </button>
          {isAdmin && (
            <button type="button" className="font-semibold text-danger underline" onClick={() => setRetake(r)}>
              Allow retake
            </button>
          )}
        </div>
      ),
    },
  ];

  const subjectData = summary.subjects.filter((s) => s.average !== null);
  const crumbs = isAdmin
    ? [{ label: 'Exams', to: '/admin/exams' }, { label: exam.title, to: `/admin/exams/${id}` }, { label: 'Results' }]
    : [{ label: 'Class results', to: '/staff/results' }, { label: exam.title }];

  return (
    <div>
      <PageHeader
        title={`Results: ${exam.title}`}
        breadcrumbs={crumbs}
        description={
          <>
            Status: <strong>{exam.resultStatus}</strong>
            {exam.releaseMode === 'auto' && exam.releaseAt && !exam.released && ` (automatic release ${formatDateTime(exam.releaseAt)})`}
          </>
        }
        actions={releaseActions}
      />

      {!ended && (
        <Alert tone="info" className="mb-4">
          This exam has not ended yet. Results below are for students who have already submitted. Results can be released after the exam ends.
        </Alert>
      )}
      {!isAdmin && summary.count === 0 && !state.q && (
        <Alert tone="info" className="mb-4">
          No results to show yet. You can see results for your classes once the administrator releases them.
        </Alert>
      )}

      <Figures
        className="mb-5"
        items={[
          { label: 'Students who submitted', value: summary.count },
          { label: 'Average score', value: summary.count ? `${summary.average} / ${maxTotal}` : '—' },
          { label: 'Highest', value: summary.count ? summary.highest : '—' },
          { label: 'Lowest', value: summary.count ? summary.lowest : '—' },
        ]}
      />

      {subjectData.length > 0 && (
        <ChartFrame
          className="mb-5"
          title="Average score by subject"
          description={selectedClass ? `${selectedClass.name}, out of 100 per subject.` : 'Out of 100 per subject.'}
          table={
            <SimpleTable
              columns={[
                { key: 'name', header: 'Subject' },
                { key: 'candidates', header: 'Students' },
                { key: 'average', header: 'Average' },
              ]}
              rows={subjectData}
            />
          }
        >
          <Bars data={subjectData} xKey="name" yKey="average" horizontal domain={[0, 100]} tooltipFormat={(v, p) => `Average ${v} (${plural(p.candidates, 'student')})`} />
        </ChartFrame>
      )}

      <Toolbar>
        <SearchInput value={search} onChange={setSearch} placeholder="Search name or reg. number" className="sm:w-72" />
        <Field label="Class" filter className="sm:w-56">
          <Select value={state.class} onChange={(e) => update({ class: e.target.value })}>
            <option value="">All classes</option>
            {classes.map((c) => (
              <option key={c._id} value={c._id}>
                {c.name}
                {!exam.released && exam.releasedClasses.includes(c._id) ? ' (released)' : ''}
              </option>
            ))}
          </Select>
        </Field>
        <div className="flex gap-2 sm:ml-auto">
          <Button variant="secondary" icon={FileSpreadsheet} loading={exporting === 'xlsx'} onClick={() => exportAs('xlsx')} disabled={!summary.count}>
            Excel
          </Button>
          <Button variant="secondary" icon={FileText} loading={exporting === 'pdf'} onClick={() => exportAs('pdf')} disabled={!summary.count}>
            PDF
          </Button>
        </div>
      </Toolbar>

      <DataTable
        query={q}
        rows={q.data.items}
        rowKey={(r) => r.attemptId}
        caption="Exam results"
        columns={columns}
        empty={<EmptyState title={state.q ? 'No student matches your search.' : 'No one has submitted this exam yet.'} />}
      />
      <Pagination {...q.data} onChange={(page) => update({ page })} />

      <ConfirmDialog
        open={Boolean(confirm)}
        onClose={() => setConfirm(null)}
        onConfirm={runRelease}
        title={confirm?.kind === 'release' ? 'Release these results?' : 'Hide these results from students?'}
        confirmLabel={confirm?.kind === 'release' ? 'Release results' : 'Hide results'}
        danger={confirm?.kind === 'unrelease'}
      >
        {confirm?.kind === 'release' ? (
          <p>
            Students {confirm.className ? `in ${confirm.className}` : 'in every class'} will see their scores and class positions, and will get a notification.
            {exam.allowReview && ' They will also be able to review their answers.'}
          </p>
        ) : (
          <p>
            Students {confirm?.className ? `in ${confirm.className}` : ''} will no longer see their results until you release them again.
            {exam.releaseMode === 'auto' && ' Automatic release will not run again for this exam.'}
          </p>
        )}
      </ConfirmDialog>

      <ConfirmDialog open={Boolean(retake)} onClose={() => setRetake(null)} onConfirm={runRetake} title="Allow this student to retake the exam?" confirmLabel="Delete result and allow retake" danger typeToConfirm="RETAKE">
        <p>
          {retake?.name}'s result ({retake?.score} / {retake?.maxScore}) will be deleted permanently. They can then start the exam again while it is still open.
        </p>
      </ConfirmDialog>
    </div>
  );
}
