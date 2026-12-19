import { useQuery } from '@tanstack/react-query';
import { api } from '../../lib/api';
import { PageHeader, DataTable, Tabs, EmptyState, Alert } from '../../components/ui';
import { useTableState } from '../../hooks/useCommon';
import { cn } from '../../lib/format';

export default function Leaderboard() {
  const [state, update] = useTableState({ scope: 'class' });
  const q = useQuery({
    queryKey: ['leaderboard', state.scope],
    queryFn: () => api.get(`/analytics/leaderboard?scope=${state.scope}`).then((r) => r.data),
  });

  return (
    <div className="max-w-4xl">
      <PageHeader
        title="Leaderboard"
        description="Ranked by correct answers in practice and mock exams over the last 30 days. You need at least 10 answered questions to appear."
      />
      <Tabs
        className="mb-4"
        value={state.scope}
        onChange={(scope) => update({ scope })}
        tabs={[
          { value: 'class', label: 'My class' },
          { value: 'school', label: 'Whole school' },
        ]}
      />
      {q.data?.me ? (
        <Alert tone="success" className="mb-4">
          You are number <strong>{q.data.me.rank}</strong> of {q.data.total} with {q.data.me.correct} correct answers ({q.data.me.accuracy}% accuracy).
        </Alert>
      ) : (
        q.data && (
          <Alert tone="info" className="mb-4">
            You are not on the leaderboard yet. Answer at least 10 practice questions this month to appear.
          </Alert>
        )
      )}
      <DataTable
        query={q}
        rows={q.data?.items}
        rowKey={(r) => r.studentId}
        caption="Leaderboard"
        rowClassName={(r) => cn(r.isMe && 'bg-brand-soft')}
        empty={<EmptyState title="No one is on the leaderboard yet.">Be the first: start a practice session.</EmptyState>}
        columns={[
          { key: 'rank', header: 'Position', className: 'tabular-nums font-semibold' },
          { key: 'name', header: 'Student', render: (r) => (r.isMe ? `${r.name} (you)` : r.name) },
          { key: 'className', header: 'Class' },
          { key: 'correct', header: 'Correct answers', className: 'tabular-nums' },
          { key: 'accuracy', header: 'Accuracy', className: 'tabular-nums', render: (r) => `${r.accuracy}%` },
        ]}
      />
    </div>
  );
}
