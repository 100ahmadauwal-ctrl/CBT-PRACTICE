import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Plus, UserPlus } from 'lucide-react';
import { api, errorMessage } from '../../lib/api';
import { PageHeader, Panel, Figures, ButtonLink, ErrorState, SkeletonLines, Table, TH, TD, Tabs } from '../../components/ui';
import LeaderboardCard from '../../components/LeaderboardCard';
import { ChartFrame, Bars, SimpleTable } from '../../components/Charts';
import { formatDateTime, timeAgo, plural } from '../../lib/format';
import { windowText } from './examMeta';

const shortDay = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });

function Attention({ data }) {
  const items = [];
  data.awaitingRelease.forEach((e) =>
    items.push({
      key: `r-${e._id}`,
      text: (
        <>
          Results for <strong>{e.title}</strong> are waiting to be released
          {e.releasedClasses?.length ? ` (released for ${plural(e.releasedClasses.length, 'class', 'classes')} so far)` : ''}.
        </>
      ),
      to: `/admin/exams/${e._id}/results`,
      action: 'Release results',
    })
  );
  if (data.counts.questions.pending) {
    items.push({
      key: 'q',
      text: (
        <>
          <strong>{plural(data.counts.questions.pending, 'question')}</strong> from teachers waiting for approval.
        </>
      ),
      to: '/admin/questions?status=pending',
      action: 'Review questions',
    });
  }
  if (data.counts.studentsWithoutSubjects) {
    items.push({
      key: 's',
      text: (
        <>
          <strong>{plural(data.counts.studentsWithoutSubjects, 'student')}</strong> {data.counts.studentsWithoutSubjects === 1 ? 'has' : 'have'} no subject combination, so they cannot take exams.
        </>
      ),
      to: '/admin/combinations?missing=true',
      action: 'Assign subjects',
    });
  }
  if (!items.length) return null;
  return (
    <Panel title="Needs your attention">
      <ul className="divide-y divide-line -my-2">
        {items.map((i) => (
          <li key={i.key} className="py-3 flex flex-wrap items-center justify-between gap-3">
            <span>{i.text}</span>
            <Link to={i.to} className="font-semibold whitespace-nowrap">
              {i.action}
            </Link>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

export default function AdminDashboard() {
  const [series, setSeries] = useState('practice');
  const q = useQuery({ queryKey: ['analytics', 'admin'], queryFn: () => api.get('/analytics/admin').then((r) => r.data), refetchInterval: 60000 });

  if (q.isLoading) return <SkeletonLines lines={12} />;
  if (q.isError) return <ErrorState message={errorMessage(q.error)} onRetry={q.refetch} />;
  const d = q.data;
  const activity = d.activity.map((a) => ({ ...a, day: shortDay(a.date) }));
  const seriesLabel = series === 'practice' ? 'Practice sessions started' : 'School exams submitted';

  return (
    <div className="space-y-6">
      <PageHeader
        title="Overview"
        actions={
          <>
            <ButtonLink to="/admin/students?add=1" variant="secondary" icon={UserPlus}>
              Add student
            </ButtonLink>
            <ButtonLink to="/admin/exams/new" icon={Plus}>
              Create exam
            </ButtonLink>
          </>
        }
      />

      <Attention data={d} />

      <Figures
        items={[
          { label: 'Active students', value: d.counts.students, to: '/admin/students', note: d.counts.suspended ? `${d.counts.suspended} suspended` : undefined },
          { label: 'Logged in this week', value: d.counts.activeStudentsThisWeek },
          { label: 'Staff', value: d.counts.staff, to: '/admin/staff' },
          { label: 'Classes', value: d.counts.classes, to: '/admin/classes' },
          { label: 'Approved questions', value: d.counts.questions.approved, to: '/admin/questions?status=approved' },
        ]}
      />

      {d.liveExams.length > 0 && (
        <Panel title="Exams running now">
          <Table caption="Live exams" className="border-0">
            <thead>
              <tr>
                <TH>Exam</TH>
                <TH>Closes</TH>
                <TH>Writing now</TH>
                <TH>Submitted</TH>
                <TH>
                  <span className="sr-only">Action</span>
                </TH>
              </tr>
            </thead>
            <tbody>
              {d.liveExams.map((e) => (
                <tr key={e._id}>
                  <TD className="font-semibold">{e.title}</TD>
                  <TD>{formatDateTime(e.endAt)}</TD>
                  <TD className="tabular-nums">{e.writing}</TD>
                  <TD className="tabular-nums">{e.submitted}</TD>
                  <TD>
                    <Link to={`/admin/exams/${e._id}`}>Monitor</Link>
                  </TD>
                </tr>
              ))}
            </tbody>
          </Table>
        </Panel>
      )}

      <div className="grid gap-6 xl:grid-cols-2">
        <ChartFrame
            title={`${seriesLabel}, last 14 days`}
            controls={
              <Tabs
                label="Activity to show"
                value={series}
                onChange={setSeries}
                tabs={[
                  { value: 'practice', label: 'Practice' },
                  { value: 'exams', label: 'School exams' },
                ]}
              />
            }
            table={
              <SimpleTable
                columns={[
                  { key: 'day', header: 'Day' },
                  { key: 'practice', header: 'Practice sessions' },
                  { key: 'exams', header: 'Exams submitted' },
                ]}
                rows={activity}
              />
            }
          >
            <Bars data={activity} xKey="day" yKey={series} tooltipFormat={(v) => `${v} ${series === 'practice' ? 'sessions' : 'submitted'}`} />
          </ChartFrame>

        <ChartFrame
          title="Average score by subject"
          description="School exams in the last four months, out of 100."
          height={Math.max(200, d.subjectAverages.length * 40)}
          table={
            <SimpleTable
              columns={[
                { key: 'subject', header: 'Subject' },
                { key: 'candidates', header: 'Scripts' },
                { key: 'average', header: 'Average' },
              ]}
              rows={d.subjectAverages}
            />
          }
        >
          {d.subjectAverages.length ? (
            <Bars data={d.subjectAverages} xKey="subject" yKey="average" horizontal domain={[0, 100]} tooltipFormat={(v, p) => `Average ${v} from ${p.candidates} scripts`} />
          ) : (
            <p className="px-3 text-ink-muted">No exam results in the last four months.</p>
          )}
        </ChartFrame>
      </div>

      <LeaderboardCard />

      <div className="grid gap-6 lg:grid-cols-2">
        <Panel title="Coming up" actions={<Link to="/admin/exams?phase=upcoming">All upcoming</Link>}>
          {d.upcomingExams.length === 0 ? (
            <p className="text-ink-muted">
              No exams scheduled. <Link to="/admin/exams/new">Create an exam</Link>.
            </p>
          ) : (
            <ul className="divide-y divide-line -my-2">
              {d.upcomingExams.map((e) => (
                <li key={e._id} className="py-2.5">
                  <Link to={`/admin/exams/${e._id}`} className="font-semibold">
                    {e.title}
                  </Link>
                  <span className="block text-[0.9375rem] text-ink-muted">{windowText(e.startAt, e.endAt)}</span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
        <Panel title="Recent activity" actions={<Link to="/admin/audit-log">Audit log</Link>}>
          {d.recentActivity.length === 0 ? (
            <p className="text-ink-muted">Nothing yet.</p>
          ) : (
            <ul className="divide-y divide-line -my-2">
              {d.recentActivity.map((a) => (
                <li key={a._id} className="py-2.5">
                  <span>{a.summary}</span>
                  <span className="block text-[0.875rem] text-ink-muted" title={formatDateTime(a.createdAt)}>
                    {a.actorName || 'System'} · {timeAgo(a.createdAt)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
    </div>
  );
}
