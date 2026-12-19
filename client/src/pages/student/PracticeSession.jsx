import { Navigate, useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, errorMessage } from '../../lib/api';
import { QuestionReview } from '../../components/QuestionReview';
import { PageHeader, ButtonLink, ErrorState, SkeletonLines, Figures } from '../../components/ui';
import { useToggleBookmark } from './useBookmarks';

function Summary({ id }) {
  const toggle = useToggleBookmark();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['practice', id, 'review'], queryFn: () => api.get(`/practice/${id}/review`).then((r) => r.data) });
  if (q.isLoading) return <SkeletonLines lines={6} />;
  if (q.isError) return <ErrorState message={errorMessage(q.error)} onRetry={q.refetch} />;
  const r = q.data;
  const onBookmark = async (question) => {
    const now = await toggle(question._id, question.bookmarked);
    qc.setQueryData(['practice', id, 'review'], (old) => ({ ...old, questions: old.questions.map((x) => (x._id === question._id ? { ...x, bookmarked: now } : x)) }));
  };
  return (
    <div>
      <PageHeader
        breadcrumbs={[{ label: 'Practice', to: '/student/practice' }, { label: 'Summary' }]}
        title="Practice summary"
        description={r.subjects.map((s) => s.name).join(', ')}
        actions={<ButtonLink to="/student/practice">Practise again</ButtonLink>}
      />
      <Figures
        className="mb-6"
        items={[
          { label: 'Score', value: `${r.score}%` },
          { label: 'Correct', value: r.correctCount },
          { label: 'Answered', value: `${r.answeredCount} of ${r.total}` },
        ]}
      />
      <QuestionReview questions={r.questions} subjects={[]} onBookmark={onBookmark} />
    </div>
  );
}

/** A finished practice shows its summary; one still in progress opens in the exam screen. */
export default function PracticeSession() {
  const { id } = useParams();
  const q = useQuery({ queryKey: ['practice', id], queryFn: () => api.get(`/practice/${id}`).then((r) => r.data) });
  if (q.isLoading) return <SkeletonLines lines={6} />;
  if (q.isError) return <ErrorState message={errorMessage(q.error)} onRetry={q.refetch} />;
  if (q.data.mode === 'mock') return <Navigate to={q.data.status === 'submitted' ? `/student/mock/${id}/result` : `/mock/${id}`} replace />;
  if (q.data.status !== 'submitted') return <Navigate to={`/practice/${id}`} replace />;
  return <Summary id={id} />;
}
