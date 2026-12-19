import { Link } from 'react-router-dom';
import { useQuery, keepPreviousData } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { api, qs } from '../../lib/api';
import { PageHeader, ButtonLink, DataTable, Pagination, Tabs, Toolbar, SearchInput, EmptyState } from '../../components/ui';
import { useTableState, useSearchBox } from '../../hooks/useCommon';
import { formatDuration } from '../../lib/format';
import { PhaseBadge, ResultBadge, windowText } from './examMeta';

export default function AdminExams() {
  const [state, update] = useTableState({ phase: '' });
  const [search, setSearch] = useSearchBox(state.q, update);
  const q = useQuery({
    queryKey: ['exams', 'admin', state],
    queryFn: () => api.get(`/exams${qs({ page: state.page, q: state.q, phase: state.phase })}`).then((r) => r.data),
    placeholderData: keepPreviousData,
    refetchInterval: state.phase === 'live' ? 30000 : false,
  });

  return (
    <div>
      <PageHeader
        title="Exams and results"
        breadcrumbs={[{ label: 'Overview', to: '/admin' }, { label: 'Exams and results' }]}
        actions={
          <ButtonLink to="/admin/exams/new" icon={Plus}>
            Create exam
          </ButtonLink>
        }
      />
      <Tabs
        className="mb-4"
        label="Exam status"
        value={state.phase}
        onChange={(phase) => update({ phase })}
        tabs={[
          { value: '', label: 'All' },
          { value: 'live', label: 'Live now' },
          { value: 'upcoming', label: 'Upcoming' },
          { value: 'ended', label: 'Ended' },
          { value: 'draft', label: 'Drafts' },
        ]}
      />
      <Toolbar>
        <SearchInput value={search} onChange={setSearch} placeholder="Search exam titles" className="sm:w-80" />
      </Toolbar>
      <DataTable
        query={q}
        rows={q.data?.items}
        caption="Exams"
        empty={
          <EmptyState
            title={state.q ? 'No exams match your search.' : state.phase ? 'No exams here.' : 'No exams yet.'}
            action={!state.q && <ButtonLink to="/admin/exams/new">Create an exam</ButtonLink>}
          >
            {!state.q && !state.phase && 'Create your first exam: choose subjects, set the time and pick the classes.'}
          </EmptyState>
        }
        columns={[
          {
            key: 'title',
            header: 'Exam',
            render: (e) => (
              <>
                <Link to={`/admin/exams/${e._id}`} className="font-semibold">
                  {e.title}
                </Link>
                <span className="block text-[0.875rem] text-ink-muted">
                  {e.targets.classes.map((c) => c.name).join(', ')}
                  {e.targets.students?.length ? `${e.targets.classes.length ? ' + ' : ''}${e.targets.students.length} named students` : ''}
                </span>
              </>
            ),
          },
          { key: 'when', header: 'When', render: (e) => windowText(e.startAt, e.endAt) },
          {
            key: 'length',
            header: 'Length',
            render: (e) => (
              <>
                {formatDuration(e.durationMinutes)}
                <span className="block text-[0.875rem] text-ink-muted">
                  {e.subjects.length} subjects, {e.totalQuestions} questions
                </span>
              </>
            ),
          },
          { key: 'phase', header: 'Status', render: (e) => <PhaseBadge phase={e.phase} /> },
          {
            key: 'attempts',
            header: 'Submitted',
            className: 'tabular-nums',
            render: (e) => (
              <>
                {e.attempts.submitted}
                {e.attempts.in_progress > 0 && <span className="block text-[0.875rem] text-ink-muted">{e.attempts.in_progress} writing</span>}
              </>
            ),
          },
          {
            key: 'results',
            header: 'Results',
            render: (e) =>
              e.status === 'published' && e.phase === 'ended' ? (
                <Link to={`/admin/exams/${e._id}/results`} className="no-underline">
                  <ResultBadge status={e.resultStatus} />
                </Link>
              ) : (
                e.status === 'draft' ? <ResultBadge status={e.resultStatus} /> : <span className="text-ink-muted">After it ends</span>
              ),
          },
        ]}
      />
      {q.data && <Pagination {...q.data} onChange={(page) => update({ page })} />}
    </div>
  );
}
