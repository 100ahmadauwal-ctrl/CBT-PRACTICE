import { Link } from 'react-router-dom';
import { useQuery, keepPreviousData } from '@tanstack/react-query';
import { api, qs } from '../../lib/api';
import { PageHeader, DataTable, Pagination, Tabs, Badge, EmptyState, ButtonLink } from '../../components/ui';
import { paperSummary } from '../../components/PaperYears';
import { useTableState } from '../../hooks/useCommon';
import { formatDateTime } from '../../lib/format';

export default function History() {
  const [state, update] = useTableState({ mode: '' });
  const q = useQuery({
    queryKey: ['practice', 'history', state],
    queryFn: () => api.get(`/practice/history${qs({ page: state.page, mode: state.mode })}`).then((r) => r.data),
    placeholderData: keepPreviousData,
  });

  const link = (a) => {
    if (a.mode === 'mock') return a.status === 'submitted' ? `/student/mock/${a._id}/result` : `/mock/${a._id}`;
    return `/student/practice/${a._id}`;
  };

  return (
    <div>
      <PageHeader title="History" description="Every practice session and mock exam you have taken." />
      <Tabs
        className="mb-4"
        value={state.mode}
        onChange={(mode) => update({ mode })}
        tabs={[
          { value: '', label: 'All' },
          { value: 'practice', label: 'Practice' },
          { value: 'mock', label: 'Mock exams' },
        ]}
      />
      <DataTable
        query={q}
        rows={q.data?.items}
        caption="Practice history"
        empty={<EmptyState title="No practice yet." action={<ButtonLink to="/student/practice" variant="secondary">Start practising</ButtonLink>} />}
        columns={[
          { key: 'date', header: 'Date', render: (a) => formatDateTime(a.startedAt) },
          { key: 'mode', header: 'Type', render: (a) => (a.mode === 'mock' ? 'Mock exam' : 'Practice') },
          {
            key: 'what',
            header: 'Subjects',
            render: (a) => (
              <>
                {a.subjects.map((s) => s.name).join(', ')}
                {a.papers?.length > 0 ? (
                  <span className="block text-[0.875rem] text-ink-muted">{[a.topic?.name, paperSummary(a.papers, a.subjects).text].filter(Boolean).join(' · ')}</span>
                ) : (
                  (a.topic || a.year) && (
                    <span className="block text-[0.875rem] text-ink-muted">{[a.topic?.name, a.year].filter(Boolean).join(' · ')}</span>
                  )
                )}
              </>
            ),
          },
          { key: 'answered', header: 'Answered', className: 'tabular-nums', render: (a) => `${a.answeredCount} of ${a.total}` },
          {
            key: 'score',
            header: 'Score',
            className: 'tabular-nums',
            render: (a) =>
              a.status !== 'submitted' && a.mode === 'mock' ? (
                <Badge tone="warning">Not finished</Badge>
              ) : a.mode === 'mock' ? (
                `${a.score} / ${a.maxScore}`
              ) : (
                `${a.answeredCount ? Math.round((a.correctCount / a.answeredCount) * 100) : 0}% correct`
              ),
          },
          { key: 'open', header: <span className="sr-only">Open</span>, render: (a) => <Link to={link(a)}>{a.status === 'submitted' ? 'Review' : 'Continue'}</Link> },
        ]}
      />
      {q.data && <Pagination {...q.data} onChange={(page) => update({ page })} />}
    </div>
  );
}
