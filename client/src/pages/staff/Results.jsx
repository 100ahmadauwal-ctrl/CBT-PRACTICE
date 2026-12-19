import { Link } from 'react-router-dom';
import { useQuery, keepPreviousData } from '@tanstack/react-query';
import { api, qs } from '../../lib/api';
import { PageHeader, DataTable, Pagination, Tabs, Toolbar, SearchInput, EmptyState } from '../../components/ui';
import { useTableState, useSearchBox } from '../../hooks/useCommon';
import { PhaseBadge, ResultBadge, windowText } from '../admin/examMeta';

export default function StaffResults() {
  const [state, update] = useTableState({ phase: 'ended' });
  const [search, setSearch] = useSearchBox(state.q, update);
  const q = useQuery({
    queryKey: ['exams', 'staff', state],
    queryFn: () => api.get(`/exams${qs({ page: state.page, q: state.q, phase: state.phase })}`).then((r) => r.data),
    placeholderData: keepPreviousData,
  });

  return (
    <div>
      <PageHeader title="Class results" description="Exams written by your classes. Open an exam to see scores, positions and result slips." />
      <Tabs
        className="mb-4"
        value={state.phase}
        onChange={(phase) => update({ phase })}
        tabs={[
          { value: 'ended', label: 'Ended' },
          { value: 'live', label: 'Live now' },
          { value: 'upcoming', label: 'Upcoming' },
          { value: '', label: 'All' },
        ]}
      />
      <Toolbar>
        <SearchInput value={search} onChange={setSearch} placeholder="Search exams" className="sm:w-80" />
      </Toolbar>
      <DataTable
        query={q}
        rows={q.data?.items}
        caption="Exams"
        empty={<EmptyState title="No exams here.">Exams set for your classes will appear here.</EmptyState>}
        columns={[
          {
            key: 'title',
            header: 'Exam',
            render: (e) => (
              <>
                <Link to={`/staff/results/${e._id}`} className="font-semibold">
                  {e.title}
                </Link>
                <span className="block text-[0.875rem] text-ink-muted">{e.targets.classes.map((c) => c.name).join(', ')}</span>
              </>
            ),
          },
          { key: 'when', header: 'When', render: (e) => windowText(e.startAt, e.endAt) },
          { key: 'phase', header: 'Exam', render: (e) => <PhaseBadge phase={e.phase} /> },
          { key: 'submitted', header: 'Submitted', className: 'tabular-nums', render: (e) => e.attempts.submitted },
          { key: 'results', header: 'Results', render: (e) => (e.phase === 'ended' ? <ResultBadge status={e.resultStatus} /> : <span className="text-ink-muted">After it ends</span>) },
        ]}
      />
      {q.data && <Pagination {...q.data} onChange={(page) => update({ page })} />}
    </div>
  );
}
