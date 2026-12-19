import { useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, errorMessage } from '../../lib/api';
import { PageHeader, ButtonLink, ErrorState, SkeletonLines } from '../../components/ui';
import { ScoreTable, QuestionReview } from '../../components/QuestionReview';
import { formatDateTime } from '../../lib/format';
import { useToggleBookmark } from './useBookmarks';

export default function MockResult() {
  const { id } = useParams();
  const qc = useQueryClient();
  const toggle = useToggleBookmark();
  const key = ['practice', id, 'review'];
  const q = useQuery({ queryKey: key, queryFn: () => api.get(`/practice/${id}/review`).then((r) => r.data) });

  if (q.isLoading) return <SkeletonLines lines={8} />;
  if (q.isError) return <ErrorState message={errorMessage(q.error)} onRetry={q.refetch} />;
  const r = q.data;
  const subjectScores = r.subjectScores.map((s) => ({ ...s, subject: String(s.subject) }));

  const onBookmark = async (question) => {
    const now = await toggle(question._id, question.bookmarked);
    qc.setQueryData(key, (old) => ({ ...old, questions: old.questions.map((x) => (x._id === question._id ? { ...x, bookmarked: now } : x)) }));
  };

  return (
    <div>
      <PageHeader
        breadcrumbs={[{ label: 'Mock exam', to: '/student/mock' }, { label: 'Result' }]}
        title="Mock exam result"
        description={`Finished ${formatDateTime(r.submittedAt)} · ${r.answeredCount} of ${r.total} questions answered`}
        actions={<ButtonLink to="/student/mock">Take another mock</ButtonLink>}
      />
      <div className="max-w-3xl mb-8">
        <ScoreTable subjectScores={subjectScores} score={r.score} maxScore={r.maxScore} />
      </div>
      <h2 className="text-xl mb-3">Answers and explanations</h2>
      <QuestionReview questions={r.questions} subjects={r.subjects} onBookmark={onBookmark} />
    </div>
  );
}
