import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api, errorMessage } from '../../lib/api';
import { useAuth } from '../../store/auth';
import { ButtonLink, Panel, Badge, EmptyState, ErrorState, SkeletonLines, Alert } from '../../components/ui';
import { formatDateTime, formatDuration, timeAgo } from '../../lib/format';
import { ExamStateBadge, examWindowText, examActionLabel } from './examHelpers';

function NextExam({ exam }) {
  if (!exam) {
    return (
      <EmptyState title="You have no exams scheduled.">
        When the school sets an exam for you, it will appear here with the date and time. Meanwhile, you can practise past questions.
      </EmptyState>
    );
  }
  const live = exam.phase === 'live';
  return (
    <div className="bg-surface border-2 border-brand/50 rounded p-5 sm:p-6">
      <div className="flex flex-wrap items-center gap-2 mb-1">
        <ExamStateBadge exam={exam} />
        <span className="text-ink-muted text-[0.9375rem]">{examWindowText(exam)}</span>
      </div>
      <h2 className="text-xl sm:text-2xl">{exam.title}</h2>
      <dl className="mt-3 grid gap-x-8 gap-y-1 sm:grid-cols-2 text-base">
        <div className="flex gap-2">
          <dt className="text-ink-muted">Subjects:</dt>
          <dd>{exam.subjects.map((s) => s.name).join(', ')}</dd>
        </div>
        <div className="flex gap-2">
          <dt className="text-ink-muted">Questions:</dt>
          <dd>{exam.totalQuestions}</dd>
        </div>
        <div className="flex gap-2">
          <dt className="text-ink-muted">Time allowed:</dt>
          <dd>{formatDuration(exam.durationMinutes)}</dd>
        </div>
        <div className="flex gap-2">
          <dt className="text-ink-muted">Closes:</dt>
          <dd>{formatDateTime(exam.endAt)}</dd>
        </div>
      </dl>
      <div className="mt-5">
        <ButtonLink to={`/student/exams/${exam._id}`} size="lg" variant={live ? 'primary' : 'secondary'}>
          {live ? examActionLabel(exam) : 'Read the instructions'}
        </ButtonLink>
      </div>
    </div>
  );
}

export default function StudentDashboard() {
  const user = useAuth((s) => s.user);
  const q = useQuery({ queryKey: ['student', 'dashboard'], queryFn: () => api.get('/student/dashboard').then((r) => r.data), refetchInterval: 60000 });

  return (
    <div>
      <header className="mb-6">
        <h1 className="text-2xl sm:text-[1.75rem]">{user.name}</h1>
        <p className="text-ink-muted">
          {user.class?.name} · {user.regNumber}
        </p>
      </header>

      {q.isError && <ErrorState message={errorMessage(q.error)} onRetry={q.refetch} />}
      {q.isLoading && <SkeletonLines lines={6} />}

      {q.data && (
        <div className="space-y-6">
          {!user.subjects?.length && (
            <Alert tone="warning" title="No subjects yet">
              The school has not given you your four JAMB subjects yet. Please see the exam officer.
            </Alert>
          )}

          <section aria-labelledby="next-exam">
            <h2 id="next-exam" className="text-lg mb-3">
              Your next exam
            </h2>
            <NextExam exam={q.data.nextExam} />
          </section>

          <div className="grid gap-6 lg:grid-cols-2">
            <Panel title="Results" actions={<Link to="/student/results">All results</Link>}>
              {q.data.results.length === 0 ? (
                <p className="text-ink-muted">You have not written any exam yet.</p>
              ) : (
                <ul className="divide-y divide-line -my-2">
                  {q.data.results.map((r) => (
                    <li key={r.attemptId} className="py-3 flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <Link to={`/student/results/${r.attemptId}`} className="font-semibold">
                          {r.examTitle}
                        </Link>
                        <p className="text-[0.875rem] text-ink-muted">{r.released ? `Written ${timeAgo(r.submittedAt)}` : r.message}</p>
                      </div>
                      {r.released ? (
                        <span className="font-bold tabular-nums text-lg">
                          {r.score}
                          <span className="text-ink-muted text-[0.9375rem] font-normal"> / {r.maxScore}</span>
                        </span>
                      ) : (
                        <Badge tone="warning">Awaiting release</Badge>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </Panel>

            <Panel title="Other exams" actions={<Link to="/student/exams">All exams</Link>}>
              {q.data.upcoming.filter((e) => e._id !== q.data.nextExam?._id).length === 0 && q.data.live.filter((e) => e._id !== q.data.nextExam?._id).length === 0 ? (
                <p className="text-ink-muted">No other exams are scheduled.</p>
              ) : (
                <ul className="divide-y divide-line -my-2">
                  {[...q.data.live, ...q.data.upcoming]
                    .filter((e) => e._id !== q.data.nextExam?._id)
                    .map((e) => (
                      <li key={e._id} className="py-3">
                        <Link to={`/student/exams/${e._id}`} className="font-semibold">
                          {e.title}
                        </Link>
                        <p className="text-[0.875rem] text-ink-muted">{examWindowText(e)}</p>
                      </li>
                    ))}
                </ul>
              )}
            </Panel>

            <Panel title="Announcements" actions={<Link to="/announcements">See all</Link>}>
              {q.data.announcements.length === 0 ? (
                <p className="text-ink-muted">No announcements at the moment.</p>
              ) : (
                <ul className="divide-y divide-line -my-2">
                  {q.data.announcements.map((a) => (
                    <li key={a._id} className="py-3">
                      <p className="font-semibold">
                        {a.pinned && <span className="text-brand-text">Pinned: </span>}
                        {a.title}
                      </p>
                      <p className="text-[0.9375rem] line-clamp-2">{a.body}</p>
                      <p className="text-[0.8125rem] text-ink-muted mt-0.5">
                        {a.author?.name} · {timeAgo(a.createdAt)}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </Panel>

            <Panel title="Practise your subjects">
              <ul className="flex flex-wrap gap-2 mb-4">
                {q.data.subjects.map((s) => (
                  <li key={s._id}>
                    <Link to={`/student/practice?subject=${s._id}`} className="inline-block px-3 py-1.5 border border-line-strong rounded no-underline text-ink hover:bg-subtle font-medium">
                      {s.name}
                    </Link>
                  </li>
                ))}
              </ul>
              <div className="flex flex-wrap gap-2">
                <ButtonLink to="/student/practice" variant="secondary">
                  Practise by topic
                </ButtonLink>
                <ButtonLink to="/student/mock" variant="secondary">
                  Take a mock exam
                </ButtonLink>
              </div>
            </Panel>
          </div>
        </div>
      )}
    </div>
  );
}
