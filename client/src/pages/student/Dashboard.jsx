import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api, errorMessage } from '../../lib/api';
import { useAuth } from '../../store/auth';
import { ButtonLink, Panel, Badge, EmptyState, ErrorState, SkeletonLines, Alert } from '../../components/ui';
import { formatDateTime, formatDuration, timeAgo, cn } from '../../lib/format';
import { useNow } from '../../hooks/useCommon';
import { ExamStateBadge, examWindowText, examActionLabel } from './examHelpers';
import LeaderboardCard from '../../components/LeaderboardCard';

const UNITS = [
  ['day', 86400],
  ['hour', 3600],
  ['minute', 60],
  ['second', 1],
];

function splitTime(totalSeconds) {
  let rest = Math.max(0, Math.floor(totalSeconds));
  return UNITS.map(([unit, size]) => {
    const value = Math.floor(rest / size);
    rest -= value * size;
    return [unit, value];
  });
}

/** "2 days 4 hours", "3 hours 12 minutes", "12 minutes" */
function shortTimeLeft(totalSeconds) {
  if (totalSeconds < 60) return 'less than a minute';
  const parts = splitTime(totalSeconds).filter(([u, v]) => u !== 'second' && v > 0).slice(0, 2);
  return parts.map(([u, v]) => `${v} ${u}${v === 1 ? '' : 's'}`).join(' ');
}

/** Seconds from now (on the server clock) to a date. */
function useSecondsTo(target, offsetMs, intervalMs = 1000) {
  const now = useNow(intervalMs) + offsetMs;
  return (new Date(target).getTime() - now) / 1000;
}

/** Big days / hours / minutes / seconds countdown. Calls onDone once it reaches zero. */
function Countdown({ target, offsetMs, label, onDone, urgentBelow = 0 }) {
  const left = useSecondsTo(target, offsetMs);
  const done = left <= 0;
  useEffect(() => {
    if (!done || !onDone) return undefined;
    const t = setTimeout(onDone, 1500);
    return () => clearTimeout(t);
  }, [done, onDone]);
  const parts = splitTime(left).filter(([u, v], i) => !(i === 0 && v === 0)); // no "0 days"
  const urgent = left > 0 && left < urgentBelow;
  return (
    <div role="timer" aria-label={`${label} ${shortTimeLeft(left)}`}>
      <p className={cn('text-[0.8125rem] font-semibold uppercase tracking-wide', urgent ? 'text-danger' : 'text-ink-muted')}>{label}</p>
      <div className="flex gap-2 mt-1.5" aria-hidden>
        {parts.map(([unit, value]) => (
          <div
            key={unit}
            className={cn(
              'min-w-[3.75rem] sm:min-w-[4.5rem] text-center rounded border px-2 py-2',
              urgent ? 'border-danger/50 bg-danger-soft' : 'border-line bg-subtle'
            )}
          >
            <span className="block text-2xl sm:text-[2rem] leading-none font-bold tabular-nums">{String(value).padStart(2, '0')}</span>
            <span className="block mt-1 text-[0.75rem] text-ink-muted">
              {unit}
              {value === 1 ? '' : 's'}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

/** One line for the "Other exams" list. */
function TimeLeftLine({ exam, offsetMs }) {
  const live = exam.phase === 'live';
  const left = useSecondsTo(live ? exam.endAt : exam.startAt, offsetMs, 30000);
  return (
    <p className="text-[0.875rem] text-ink-muted">
      {live ? `Open now · closes in ${shortTimeLeft(left)}` : `Starts in ${shortTimeLeft(left)} · ${formatDateTime(exam.startAt)}`}
    </p>
  );
}

function NextExam({ exam, offsetMs, onPhaseChange }) {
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
      {exam.state !== 'submitted' && (
        <div className="mt-4">
          {live ? (
            <Countdown key="closes" target={exam.endAt} offsetMs={offsetMs} label="Closes in" onDone={onPhaseChange} urgentBelow={15 * 60} />
          ) : (
            <Countdown key="starts" target={exam.startAt} offsetMs={offsetMs} label="Starts in" onDone={onPhaseChange} urgentBelow={10 * 60} />
          )}
        </div>
      )}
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
  const q = useQuery({
    queryKey: ['student', 'dashboard'],
    queryFn: async () => {
      const sent = Date.now();
      const { data } = await api.get('/student/dashboard');
      // Difference between the server clock and this device, allowing for half the round trip
      const offsetMs = data.serverNow ? new Date(data.serverNow).getTime() - (sent + Date.now()) / 2 : 0;
      return { ...data, offsetMs };
    },
    refetchInterval: 60000,
  });
  const offsetMs = q.data?.offsetMs || 0;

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
            <NextExam exam={q.data.nextExam} offsetMs={offsetMs} onPhaseChange={q.refetch} />
          </section>

          <LeaderboardCard />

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
                        <TimeLeftLine exam={e} offsetMs={offsetMs} />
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
