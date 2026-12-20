import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Plus, Megaphone } from 'lucide-react';
import { api, errorMessage } from '../../lib/api';
import { useAuth } from '../../store/auth';
import { PageHeader, Panel, Figures, ButtonLink, ErrorState, SkeletonLines, Table, TH, TD, Alert } from '../../components/ui';
import { plainText } from '../../components/MathText';
import { formatDate, timeAgo } from '../../lib/format';
import LeaderboardCard from '../../components/LeaderboardCard';

export default function StaffDashboard() {
  const user = useAuth((s) => s.user);
  const q = useQuery({ queryKey: ['analytics', 'staff'], queryFn: () => api.get('/analytics/staff').then((r) => r.data) });

  if (q.isLoading) return <SkeletonLines lines={10} />;
  if (q.isError) return <ErrorState message={errorMessage(q.error)} onRetry={q.refetch} />;
  const { questions, rejected, classes, subjects, performance, releasedOnly } = q.data;
  const latest = performance.find((p) => p.rows.length);

  return (
    <div className="space-y-6">
      <PageHeader
        title={user.name}
        description={
          [classes.map((c) => c.name).join(', '), subjects.map((s) => s.name).join(', ')].filter(Boolean).join(' · ') ||
          'No classes or subjects have been assigned to you yet. Please see the administrator.'
        }
        actions={
          <>
            <ButtonLink to="/staff/announcements" variant="secondary" icon={Megaphone}>
              Post to my classes
            </ButtonLink>
            <ButtonLink to="/staff/questions/new" icon={Plus}>
              Add a question
            </ButtonLink>
          </>
        }
      />

      {rejected.length > 0 && (
        <Panel title="Questions sent back to you" description="The administrator asked for changes before these can be used.">
          <ul className="divide-y divide-line -my-2">
            {rejected.map((r) => (
              <li key={r._id} className="py-3 flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-semibold">{plainText(r.text, 100)}</p>
                  <p className="text-[0.9375rem] text-ink-muted">
                    {r.subject?.name} · {timeAgo(r.updatedAt)}
                    {r.rejectionReason && <> · “{r.rejectionReason}”</>}
                  </p>
                </div>
                <Link to={`/staff/questions/${r._id}/edit`} className="font-semibold whitespace-nowrap">
                  Fix this question
                </Link>
              </li>
            ))}
          </ul>
        </Panel>
      )}

      <section>
        <h2 className="text-lg mb-3">My questions</h2>
        <Figures
          items={[
            { label: 'Approved', value: questions.approved, to: '/staff/questions?status=approved' },
            { label: 'Waiting for approval', value: questions.pending, to: '/staff/questions?status=pending' },
            { label: 'Need changes', value: questions.rejected, to: '/staff/questions?status=rejected' },
          ]}
        />
      </section>

      <Panel
        title="Recent exam results"
        description={
          releasedOnly
            ? 'Average scores for your classes and subjects. Results show here once the administrator releases them.'
            : 'Average scores for your classes and subjects.'
        }
        actions={<Link to="/staff/results">All results</Link>}
      >
        {performance.length === 0 && <p className="text-ink-muted">No exams have ended for your classes yet.</p>}
        {performance.length > 0 && !latest && <Alert tone="info">Results for your classes have not been released yet.</Alert>}
        {latest && (
          <>
            <p className="mb-3">
              <Link to={`/staff/results/${latest.examId}`} className="font-semibold">
                {latest.title}
              </Link>
              <span className="text-ink-muted"> · ended {formatDate(latest.endAt)}</span>
            </p>
            <Table caption={`Averages for ${latest.title}`}>
              <thead>
                <tr>
                  <TH>Class</TH>
                  <TH>Subject</TH>
                  <TH>Students</TH>
                  <TH>Average (/100)</TH>
                </tr>
              </thead>
              <tbody>
                {latest.rows.map((r) => (
                  <tr key={`${r.className}-${r.subject}`}>
                    <TD>{r.className}</TD>
                    <TD>{r.subject}</TD>
                    <TD className="tabular-nums">{r.candidates}</TD>
                    <TD className={`tabular-nums font-semibold ${r.average < 50 ? 'text-danger' : ''}`}>{r.average}</TD>
                  </tr>
                ))}
              </tbody>
            </Table>
          </>
        )}
        {performance.filter((p) => p !== latest).length > 0 && (
          <ul className="mt-4 space-y-1">
            {performance
              .filter((p) => p !== latest)
              .slice(0, 5)
              .map((p) => (
                <li key={p.examId}>
                  <Link to={`/staff/results/${p.examId}`}>{p.title}</Link>
                  <span className="text-ink-muted"> · {p.rows.length ? `ended ${formatDate(p.endAt)}` : 'not released yet'}</span>
                </li>
              ))}
          </ul>
        )}
      </Panel>

      <LeaderboardCard />

      {classes.length > 0 && (
        <Panel title="My classes">
          <ul className="divide-y divide-line -my-2">
            {classes.map((c) => (
              <li key={c._id} className="py-2.5 flex justify-between">
                <span className="font-semibold">{c.name}</span>
                <span className="text-ink-muted tabular-nums">{c.studentCount} students</span>
              </li>
            ))}
          </ul>
        </Panel>
      )}
    </div>
  );
}
