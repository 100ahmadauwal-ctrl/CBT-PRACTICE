import { Link } from 'react-router-dom';
import { useQuery, keepPreviousData } from '@tanstack/react-query';
import { api, qs } from '../../lib/api';
import { PageHeader, DataTable, Pagination, Tabs, EmptyState } from '../../components/ui';
import { useTableState } from '../../hooks/useCommon';
import { formatDuration } from '../../lib/format';
import { ExamStateBadge, examWindowText, examActionLabel } from './examHelpers';

export default function StudentExams() {
  const [state, update] = useTableState({ phase: '' });
  const q = useQuery({
    queryKey: ['student', 'exams', state],
    queryFn: () => api.get(`/student/exams${qs({ page: state.page, phase: state.phase })}`).then((r) => r.data),
    placeholderData: keepPreviousData,
  });

  return (
    <div>
      <PageHeader title="Exams" description="Exams set by the school for you. Each exam can be written once, only while it is open." />
      <Tabs
        className="mb-4"
        value={state.phase}
        onChange={(phase) => update({ phase })}
        tabs={[
          { value: '', label: 'All' },
          { value: 'live', label: 'Open now' },
          { value: 'upcoming', label: 'Upcoming' },
          { value: 'ended', label: 'Ended' },
        ]}
      />
      <DataTable
        query={q}
        rows={q.data?.items}
        caption="Your exams"
        empty={<EmptyState title="No exams here yet.">When the school sets an exam for your class, it will appear on this page.</EmptyState>}
        columns={[
          {
            key: 'title',
            header: 'Exam',
            render: (e) => (
              <Link to={`/student/exams/${e._id}`} className="font-semibold">
                {e.title}
              </Link>
            ),
          },
          { key: 'when', header: 'When', render: (e) => examWindowText(e) },
          { key: 'duration', header: 'Time allowed', render: (e) => formatDuration(e.durationMinutes) },
          { key: 'subjects', header: 'Subjects', render: (e) => e.subjects.map((s) => s.code).join(', ') },
          { key: 'status', header: 'Status', render: (e) => <ExamStateBadge exam={e} /> },
          {
            key: 'action',
            header: <span className="sr-only">Action</span>,
            render: (e) => <Link to={`/student/exams/${e._id}`}>{examActionLabel(e)}</Link>,
          },
        ]}
      />
      {q.data && <Pagination {...q.data} onChange={(page) => update({ page })} />}
    </div>
  );
}
