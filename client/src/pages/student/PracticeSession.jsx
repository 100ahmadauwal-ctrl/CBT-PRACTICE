import { useEffect, useState } from 'react';
import { useLocation, useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Bookmark, BookmarkCheck } from 'lucide-react';
import { api, errorMessage } from '../../lib/api';
import { MathText } from '../../components/MathText';
import { QuestionReview } from '../../components/QuestionReview';
import { PageHeader, Button, ButtonLink, ErrorState, SkeletonLines, ConfirmDialog, Figures } from '../../components/ui';
import { cn } from '../../lib/format';
import { toast } from '../../store/ui';
import { useToggleBookmark } from './useBookmarks';

const LETTERS = ['A', 'B', 'C', 'D'];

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

export default function PracticeSession() {
  const { id } = useParams();
  const { state } = useLocation();
  const qc = useQueryClient();
  const toggleBookmark = useToggleBookmark();
  const q = useQuery({
    queryKey: ['practice', id],
    queryFn: () => api.get(`/practice/${id}`).then((r) => r.data),
    initialData: state && state._id === id ? state : undefined,
    staleTime: Infinity,
  });
  const [index, setIndex] = useState(0);
  const [answers, setAnswers] = useState({});
  const [feedback, setFeedback] = useState({});
  const [checking, setChecking] = useState(false);
  const [finishOpen, setFinishOpen] = useState(false);
  const [done, setDone] = useState(false);
  const [bookmarked, setBookmarked] = useState({});

  useEffect(() => {
    if (!q.data) return;
    setAnswers(q.data.answers || {});
    setFeedback(q.data.feedback || {});
    if (q.data.status === 'submitted') setDone(true);
    else {
      // Resume at the first unanswered question
      const first = q.data.questions.findIndex((x) => !q.data.answers?.[x._id]);
      setIndex(first === -1 ? q.data.questions.length - 1 : first);
    }
  }, [q.data]);

  if (q.isLoading) return <SkeletonLines lines={6} />;
  if (q.isError) return <ErrorState message={errorMessage(q.error)} onRetry={q.refetch} />;
  if (done) return <Summary id={id} />;

  const { questions, subjects } = q.data;
  const current = questions[index];
  const fb = feedback[current._id];
  const chosen = answers[current._id];
  const answeredCount = Object.keys(feedback).length;
  const correctCount = Object.values(feedback).filter((f) => f.correct).length;

  const choose = async (key) => {
    if (fb || checking) return;
    setChecking(true);
    setAnswers((a) => ({ ...a, [current._id]: key }));
    try {
      const { data } = await api.post(`/practice/${id}/answer`, { questionId: current._id, answer: key });
      setFeedback((f) => ({ ...f, [current._id]: { correct: data.correct, correctAnswer: data.correctAnswer, explanation: data.explanation } }));
      setAnswers((a) => ({ ...a, [current._id]: data.answer }));
    } catch (err) {
      setAnswers((a) => {
        const next = { ...a };
        delete next[current._id];
        return next;
      });
      toast.error(errorMessage(err));
    } finally {
      setChecking(false);
    }
  };

  const finish = async () => {
    await api.post(`/practice/${id}/submit`);
    qc.invalidateQueries({ queryKey: ['practice', id] });
    setDone(true);
  };

  const onBookmark = async () => {
    const now = await toggleBookmark(current._id, Boolean(bookmarked[current._id]));
    setBookmarked((b) => ({ ...b, [current._id]: now }));
  };

  return (
    <div className="max-w-3xl">
      <PageHeader
        breadcrumbs={[{ label: 'Practice', to: '/student/practice' }, { label: subjects[0]?.name || 'Session' }]}
        title={`Practice: ${subjects.map((s) => s.name).join(', ')}`}
        description={`${answeredCount} answered · ${correctCount} correct`}
        actions={
          <Button variant="secondary" onClick={() => setFinishOpen(true)}>
            Finish practice
          </Button>
        }
      />

      <div className="h-2 bg-subtle rounded mb-4" aria-hidden>
        <div className="h-2 bg-brand rounded" style={{ width: `${(answeredCount / questions.length) * 100}%` }} />
      </div>

      <article className="bg-surface border border-line rounded">
        <header className="flex items-center justify-between gap-2 px-4 sm:px-6 py-3 border-b border-line">
          <h2 className="text-base">
            {subjects.length > 1 && <span className="text-brand-text">{subjects.find((x) => x._id === current.subject)?.name}: </span>}
            Question {index + 1} of {questions.length}
          </h2>
          <button type="button" onClick={onBookmark} aria-pressed={Boolean(bookmarked[current._id])} className="inline-flex items-center gap-1 font-semibold text-brand-text px-2 py-1 rounded hover:bg-subtle">
            {bookmarked[current._id] ? <BookmarkCheck className="h-4 w-4" aria-hidden /> : <Bookmark className="h-4 w-4" aria-hidden />}
            {bookmarked[current._id] ? 'Saved' : 'Bookmark'}
          </button>
        </header>
        <div className="px-4 sm:px-6 py-5">
          <MathText html={current.text} className="text-[1.125rem] leading-relaxed" />
          {current.image && <img src={current.image} alt="Diagram for this question" className="mt-4 max-h-80 border border-line rounded" />}
          <div className="mt-6 space-y-2.5" role="radiogroup" aria-label="Options">
            {current.options.map((opt, i) => {
              const isChosen = chosen === opt.key;
              const isRight = fb && opt.key === fb.correctAnswer;
              const isWrongPick = fb && isChosen && !fb.correct;
              return (
                <button
                  key={opt.key}
                  type="button"
                  role="radio"
                  aria-checked={isChosen}
                  disabled={Boolean(fb) || checking}
                  onClick={() => choose(opt.key)}
                  className={cn(
                    'w-full text-left flex items-start gap-3 rounded border-2 px-3 py-3 disabled:cursor-default',
                    isRight ? 'border-success bg-success-soft' : isWrongPick ? 'border-danger bg-danger-soft' : isChosen ? 'border-brand bg-brand-soft' : 'border-line hover:bg-subtle/60'
                  )}
                >
                  <span className="shrink-0 inline-flex items-center justify-center h-8 w-8 rounded border border-line-strong bg-surface font-bold">{LETTERS[i]}</span>
                  <MathText html={opt.text} as="span" className="pt-0.5 text-[1.0625rem] flex-1" />
                  {isRight && <span className="text-success font-semibold text-[0.875rem]">Correct answer</span>}
                  {isWrongPick && <span className="text-danger font-semibold text-[0.875rem]">Your answer</span>}
                </button>
              );
            })}
          </div>

          {fb && (
            <div role="status" className={cn('mt-5 rounded border px-4 py-3', fb.correct ? 'border-success/40 bg-success-soft' : 'border-danger/40 bg-danger-soft')}>
              <p className={cn('font-semibold', fb.correct ? 'text-success' : 'text-danger')}>
                {fb.correct ? 'Correct. Well done.' : `Not quite. The correct answer is ${LETTERS[current.options.findIndex((o) => o.key === fb.correctAnswer)]}.`}
              </p>
              {fb.explanation && <MathText html={fb.explanation} className="mt-1" />}
            </div>
          )}
        </div>
        <footer className="flex flex-wrap items-center gap-2 px-4 sm:px-6 py-3 border-t border-line bg-subtle/40">
          <Button variant="secondary" onClick={() => setIndex((i) => i - 1)} disabled={index === 0}>
            Previous
          </Button>
          <div className="flex-1" />
          {index < questions.length - 1 ? (
            <Button onClick={() => setIndex((i) => i + 1)}>{fb ? 'Next question' : 'Skip'}</Button>
          ) : (
            <Button onClick={() => setFinishOpen(true)}>See my summary</Button>
          )}
        </footer>
      </article>

      <ConfirmDialog
        open={finishOpen}
        onClose={() => setFinishOpen(false)}
        onConfirm={finish}
        title="Finish this practice?"
        confirmLabel="Finish and see summary"
      >
        <p>
          You have answered {answeredCount} of {questions.length} questions. Questions you skipped will be shown as not answered.
        </p>
      </ConfirmDialog>
    </div>
  );
}
