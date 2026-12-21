import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api, errorMessage } from '../../lib/api';
import { PageHeader, Figures, ErrorState, SkeletonLines, EmptyState, ButtonLink, Panel, Table, TH, TD } from '../../components/ui';
import { ChartFrame, TrendLine, Bars, SimpleTable } from '../../components/Charts';
import { formatDate } from '../../lib/format';

export default function Analytics() {
  const q = useQuery({ queryKey: ['analytics', 'me'], queryFn: () => api.get('/analytics/me').then((r) => r.data) });

  if (q.isLoading) return <SkeletonLines lines={8} />;
  if (q.isError) return <ErrorState message={errorMessage(q.error)} onRetry={q.refetch} />;
  const { totals, progress, subjects, weakTopics, strongTopics } = q.data;

  if (!totals.questionsAnswered && !progress.length) {
    return (
      <div>
        <PageHeader title="My progress" />
        <EmptyState title="Nothing to show yet." action={<ButtonLink to="/student/practice">Start practising</ButtonLink>}>
          Answer some practice questions or take a mock exam. Your progress, strong topics and weak topics will appear here.
        </EmptyState>
      </div>
    );
  }

  const progressData = progress.map((p, i) => ({ ...p, n: i + 1, label: formatDate(p.date) }));
  const subjectData = subjects.filter((s) => s.accuracy !== null).map((s) => ({ name: s.name, accuracy: s.accuracy, answered: s.answered }));

  return (
    <div className="space-y-6">
      <PageHeader title="My progress" description="Based on your practice questions, mock exams and released school exams." />

      <Figures
        items={[
          { label: 'Questions answered', value: totals.questionsAnswered },
          { label: 'Overall accuracy', value: totals.accuracy === null ? '—' : `${totals.accuracy}%` },
          { label: 'Practice sessions', value: totals.practiceSessions },
          { label: 'Mock exams', value: totals.mockExams },
        ]}
      />

      <div className="grid gap-6 xl:grid-cols-2">
        <ChartFrame
          title="Scores over time"
          description="Each point is one practice session, mock exam or school exam, as a percentage."
          table={
            <SimpleTable
              columns={[
                { key: 'label', header: 'Date' },
                { key: 'type', header: 'Type', render: (r) => r.title || r.type },
                { key: 'percent', header: 'Score', render: (r) => `${r.percent}%` },
              ]}
              rows={progressData}
            />
          }
        >
          <TrendLine
            data={progressData}
            xKey="label"
            yKey="percent"
            yFormat={(v) => `${v}%`}
            // The axis shows day and month; the tooltip gives the full date
            xFormat={(v) => String(v).replace(/\s\d{4}$/, '')}
            tooltipLabel={(label) => label}
            tooltipFormat={(v, p) => `${p.title || p.type}: ${v}%`}
          />
        </ChartFrame>

        <ChartFrame
          title="Accuracy by subject"
          description="Share of practice and mock questions you got right."
          empty={subjectData.length ? null : 'Answer some practice questions to see your accuracy in each subject.'}
          table={
            <SimpleTable
              columns={[
                { key: 'name', header: 'Subject' },
                { key: 'answered', header: 'Answered' },
                { key: 'accuracy', header: 'Accuracy', render: (r) => `${r.accuracy}%` },
              ]}
              rows={subjectData}
            />
          }
        >
          <Bars data={subjectData} xKey="name" yKey="accuracy" horizontal domain={[0, 100]} valueFormat={(v) => `${v}%`} tooltipFormat={(v, p) => `${v}% of ${p.answered} questions`} />
        </ChartFrame>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Panel title="Topics to work on" description="Topics where you score below 60% (at least 3 questions answered).">
          {weakTopics.length === 0 ? (
            <p className="text-ink-muted">No weak topics found yet. Keep practising across all your topics.</p>
          ) : (
            <Table caption="Weak topics" className="border-0">
              <thead>
                <tr>
                  <TH>Topic</TH>
                  <TH>Accuracy</TH>
                  <TH>
                    <span className="sr-only">Action</span>
                  </TH>
                </tr>
              </thead>
              <tbody>
                {weakTopics.map((t) => (
                  <tr key={t._id}>
                    <TD>
                      <span className="font-semibold">{t.name}</span>
                      <span className="block text-[0.875rem] text-ink-muted">{t.subject}</span>
                    </TD>
                    <TD className="tabular-nums text-danger font-semibold">{t.accuracy}%</TD>
                    <TD>
                      <Link to={`/student/practice?subject=${t.subjectId}&topic=${t._id}`}>Practise</Link>
                    </TD>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
        </Panel>
        <Panel title="Your strongest topics" description="Topics where you score 75% or more.">
          {strongTopics.length === 0 ? (
            <p className="text-ink-muted">None yet.</p>
          ) : (
            <ul className="divide-y divide-line -my-2">
              {strongTopics.map((t) => (
                <li key={t._id} className="py-2.5 flex justify-between gap-3">
                  <span>
                    <span className="font-semibold">{t.name}</span>
                    <span className="block text-[0.875rem] text-ink-muted">{t.subject}</span>
                  </span>
                  <span className="tabular-nums font-semibold text-success">{t.accuracy}%</span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
    </div>
  );
}
