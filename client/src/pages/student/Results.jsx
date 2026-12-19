import { Link } from 'react-router-dom';
import { useQuery, keepPreviousData } from '@tanstack/react-query';
import { api, qs } from '../../lib/api';
import { PageHeader, DataTable, Pagination, Badge, EmptyState, ButtonLink } from '../../components/ui';
import { useTableState } from '../../hooks/useCommon';
import { formatDate, formatDateTime } from '../../lib/format';

export default function StudentResults() {
  const [state, update] = useTableState();
  const q = useQuery({
    queryKey: ['student', 'results', state.page],
    queryFn: () => api.get(`/student/results${qs({ page: state.page })}`).then((r) => r.data),
    placeholderData: keepPreviousData,
  });

  return (
    <div>
      <PageHeader title="Results" description="Results of exams set by the school. Scores appear here once the school releases them." />
      <DataTable
        query={q}
        rows={q.data?.items}
        rowKey={(r) => r.attemptId}
        caption="Your exam results"
        empty={
          <EmptyState title="No results yet." action={<ButtonLink to="/student/exams" variant="secondary">See your exams</ButtonLink>}>
            Results appear here after you write an exam.
          </EmptyState>
        }
        columns={[
          {
            key: 'exam',
            header: 'Exam',
            render: (r) => (
              <Link to={`/student/results/${r.attemptId}`} className="font-semibold">
                {r.examTitle}
              </Link>
            ),
          },
          { key: 'date', header: 'Written on', render: (r) => formatDate(r.submittedAt) },
          {
            key: 'status',
            header: 'Status',
            render: (r) =>
              r.release.released ? (
                <Badge tone="success">Released</Badge>
              ) : (
                <span>
                  <Badge tone="warning">Awaiting release</Badge>
                  {r.release.releaseAt && <span className="block text-[0.875rem] text-ink-muted mt-1">Expected {formatDateTime(r.release.releaseAt)}</span>}
                </span>
              ),
          },
          {
            key: 'score',
            header: 'Score',
            className: 'tabular-nums',
            render: (r) => (r.score === null ? '—' : <strong>{r.score} / {r.maxScore}</strong>),
          },
          { key: 'position', header: 'Position', render: (r) => (r.position ? `${r.position.position} of ${r.position.outOf}` : '—') },
        ]}
      />
      {q.data && <Pagination {...q.data} onChange={(page) => update({ page })} />}
    </div>
  );
}
