import { useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Printer } from 'lucide-react';
import { api, errorMessage, openPdf } from '../../lib/api';
import { PageHeader, Button, Alert, ErrorState, SkeletonLines, Panel } from '../../components/ui';
import { ScoreTable, QuestionReview } from '../../components/QuestionReview';
import { formatDateTime } from '../../lib/format';
import { toast } from '../../store/ui';

export default function ResultDetail() {
  const { attemptId } = useParams();
  const q = useQuery({ queryKey: ['student', 'result', attemptId], queryFn: () => api.get(`/student/results/${attemptId}`).then((r) => r.data) });

  if (q.isLoading) return <SkeletonLines lines={8} />;
  if (q.isError) return <ErrorState message={errorMessage(q.error)} onRetry={q.refetch} />;
  const r = q.data;
  const crumbs = [{ label: 'Results', to: '/student/results' }, { label: r.examTitle }];

  if (!r.release.released) {
    return (
      <div className="max-w-2xl">
        <PageHeader breadcrumbs={crumbs} title={r.examTitle} description={`Submitted ${formatDateTime(r.submittedAt)}`} />
        <Alert tone="info" title="Your result has not been released yet">
          {r.release.message}
        </Alert>
        <p className="mt-4 text-ink-muted">
          You answered {r.answered} of {r.totalQuestions} questions.
        </p>
      </div>
    );
  }

  const subjects = r.subjectScores.map((s) => ({ _id: s.subject, name: s.name }));
  const print = () => openPdf(`/student/results/${attemptId}/slip`).catch((e) => toast.error(errorMessage(e)));

  return (
    <div>
      <PageHeader
        breadcrumbs={crumbs}
        title={r.examTitle}
        description={`Written ${formatDateTime(r.submittedAt)}`}
        actions={
          <Button variant="secondary" icon={Printer} onClick={print}>
            Print result slip
          </Button>
        }
      />
      <div className="max-w-3xl">
        <ScoreTable subjectScores={r.subjectScores} score={r.score} maxScore={r.maxScore} position={r.position} />
      </div>

      <section className="mt-8">
        <h2 className="text-xl mb-3">Your answers</h2>
        {r.reviewAllowed && r.review ? (
          <QuestionReview questions={r.review} subjects={subjects} />
        ) : (
          <Panel>
            <p className="text-ink-muted">The school has not made the answers for this exam available for review.</p>
          </Panel>
        )}
      </section>
    </div>
  );
}
