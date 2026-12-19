import { useLocation, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { CheckCircle2 } from 'lucide-react';
import { api } from '../../lib/api';
import { ButtonLink, SkeletonLines } from '../../components/ui';
import { formatDateTime } from '../../lib/format';

export default function ExamSubmitted() {
  const { examId } = useParams();
  const { state } = useLocation();
  const q = useQuery({
    queryKey: ['student', 'exam', examId],
    queryFn: () => api.get(`/student/exams/${examId}`).then((r) => r.data),
    enabled: !state,
  });

  const title = state?.examTitle || q.data?.title;
  const release = state?.release || q.data?.result;

  if (!state && q.isLoading) return <SkeletonLines lines={4} />;

  return (
    <div className="max-w-2xl">
      <div className="bg-surface border border-line rounded p-6 sm:p-8">
        <div className="flex items-start gap-3">
          <CheckCircle2 className="h-8 w-8 text-success shrink-0" aria-hidden />
          <div>
            <h1 className="text-2xl">Your exam has been submitted</h1>
            {title && <p className="text-ink-muted mt-1">{title}</p>}
          </div>
        </div>

        <dl className="mt-6 space-y-2">
          {state?.submittedAt && (
            <div className="flex flex-wrap gap-2">
              <dt className="text-ink-muted">Submitted:</dt>
              <dd>{formatDateTime(state.submittedAt)}</dd>
            </div>
          )}
          {state?.totalQuestions !== undefined && (
            <div className="flex flex-wrap gap-2">
              <dt className="text-ink-muted">Questions answered:</dt>
              <dd>
                {state.answered} of {state.totalQuestions}
              </dd>
            </div>
          )}
        </dl>

        <div className="mt-6 border-l-4 border-brand bg-brand-soft/60 px-4 py-3 rounded-r">
          <p className="font-semibold">When will I see my result?</p>
          <p className="mt-0.5">
            {release?.released
              ? 'Your result is ready.'
              : release?.releaseAt
                ? `Results will be available on ${formatDateTime(release.releaseAt)}. You will get a notification.`
                : 'Your result is awaiting release by the school. You will get a notification when it is ready.'}
          </p>
        </div>

        <div className="mt-6 flex flex-wrap gap-2">
          <ButtonLink to="/student" size="lg">
            Back to my home page
          </ButtonLink>
          <ButtonLink to="/student/results" variant="secondary" size="lg">
            My results
          </ButtonLink>
        </div>
      </div>
    </div>
  );
}
