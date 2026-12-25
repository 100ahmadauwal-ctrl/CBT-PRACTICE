import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Trophy } from 'lucide-react';
import { api, errorMessage } from '../lib/api';
import { useAuth } from '../store/auth';
import { Panel, SkeletonLines, ErrorState } from './ui';
import { cn } from '../lib/format';

export const leaderboardPath = (role) => `/${role || 'student'}/leaderboard`;

const MEDALS = {
  1: 'bg-[#F5C542] text-[#4A3A05] border-[#D9A915]',
  2: 'bg-[#DADDE2] text-[#33373D] border-[#B4B9C1]',
  3: 'bg-[#E2B48A] text-[#4A2A0E] border-[#C68D5B]',
};

/** Position number; the top three get a gold, silver or bronze disc. */
export function Position({ value, className }) {
  return (
    <span
      className={cn(
        'inline-flex items-center justify-center min-w-[2rem] h-8 px-1.5 rounded-full border font-bold tabular-nums',
        MEDALS[value] || 'border-transparent text-ink',
        className
      )}
      aria-label={`Position ${value}`}
    >
      {value}
    </span>
  );
}

function TopList({ rows, render, emptyText }) {
  if (!rows?.length) return <p className="text-ink-muted">{emptyText}</p>;
  return (
    <ol className="divide-y divide-line -my-1.5">
      {rows.map((r) => (
        <li key={r.attemptId || r.studentId} className={cn('py-1.5 flex items-center gap-3', r.isMe && 'bg-brand-soft -mx-2 px-2 rounded')}>
          <Position value={r.position} />
          <span className="min-w-0 flex-1">
            <span className="block font-semibold truncate">{r.isMe ? `${r.name} (you)` : r.name}</span>
            <span className="block text-[0.8125rem] text-ink-muted truncate">{r.className}</span>
          </span>
          <span className="tabular-nums font-semibold whitespace-nowrap">{render(r)}</span>
        </li>
      ))}
    </ol>
  );
}

/** Dashboard card: top five in the latest live exam and overall, with the student's own places. */
export default function LeaderboardCard({ className }) {
  const role = useAuth((s) => s.user?.role);
  const q = useQuery({ queryKey: ['leaderboard', 'summary'], queryFn: () => api.get('/leaderboard/summary').then((r) => r.data) });
  const path = leaderboardPath(role);
  const d = q.data;
  const latest = d?.latestExam;
  const isStudent = role === 'student';

  return (
    <Panel
      className={className}
      title={
        <span className="inline-flex items-center gap-2">
          <Trophy className="h-5 w-5 text-brand" aria-hidden /> Leaderboard
        </span>
      }
      actions={<Link to={path}>Full leaderboard</Link>}
    >
      {q.isLoading && <SkeletonLines lines={5} />}
      {q.isError && <ErrorState message={errorMessage(q.error)} onRetry={q.refetch} />}
      {d && (
        <div className="grid gap-6 md:grid-cols-2">
          <section aria-label="Latest exam">
            <h3 className="text-[0.9375rem] font-semibold mb-0.5">Latest exam</h3>
            {latest ? (
              <>
                <p className="text-[0.875rem] text-ink-muted mb-2">
                  <Link to={`${path}?tab=exam&exam=${latest.exam._id}`}>{latest.exam.title}</Link> · {latest.total} students, all classes
                </p>
                <TopList rows={latest.top} render={(r) => r.score} emptyText="No results yet." />
                {isStudent && latest.me && latest.me.position > 5 && (
                  <p className="mt-2 text-[0.9375rem]">
                    You are number <strong>{latest.me.position}</strong> with {latest.me.score}.
                  </p>
                )}
              </>
            ) : (
              <p className="text-ink-muted">Positions show here once exam results are released.</p>
            )}
          </section>
          <section aria-label="Overall">
            <h3 className="text-[0.9375rem] font-semibold mb-0.5">Overall</h3>
            <p className="text-[0.875rem] text-ink-muted mb-2">
              <Link to={`${path}?tab=overall`}>All live exams</Link> · total score
            </p>
            <TopList rows={d.overall.top} render={(r) => r.totalScore} emptyText="No results yet." />
            {isStudent && d.overall.me && d.overall.me.position > 5 && (
              <p className="mt-2 text-[0.9375rem]">
                You are number <strong>{d.overall.me.position}</strong> with a total of {d.overall.me.totalScore}.
              </p>
            )}
          </section>
        </div>
      )}
    </Panel>
  );
}
