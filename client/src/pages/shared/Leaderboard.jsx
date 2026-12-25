import { useQuery, keepPreviousData } from '@tanstack/react-query';
import { api } from '../../lib/api';
import { useAuth } from '../../store/auth';
import { PageHeader, DataTable, Tabs, EmptyState, Alert, Field, Select, Toolbar, Figures, Pagination } from '../../components/ui';
import { useTableState } from '../../hooks/useCommon';
import { cn, formatDate } from '../../lib/format';
import { Position } from '../../components/LeaderboardCard';

const get = (url, params) => api.get(url, { params }).then((r) => r.data);

/** Student name; staff and the administrator also see the registration number. */
const studentColumn = (staffView) => ({
  key: 'name',
  header: 'Student',
  render: (r) => (
    <span>
      <span className="font-semibold">{r.isMe ? `${r.name} (you)` : r.name}</span>
      <span className="block text-[0.8125rem] text-ink-muted">
        {staffView && r.regNumber}
        {r.className && <span className="sm:hidden">{staffView && r.regNumber ? ' · ' : ''}{r.className}</span>}
      </span>
    </span>
  ),
});

// On phones the class shows under the name instead
const classColumn = { key: 'className', header: 'Class', className: 'hidden sm:table-cell', headerClassName: 'hidden sm:table-cell' };

const positionColumn = { key: 'position', header: 'Position', render: (r) => <Position value={r.position} /> };

function ClassFilter({ classes, value, onChange }) {
  if (!classes?.length) return null;
  return (
    <Field label="Class" filter className="sm:w-56">
      <Select value={value || ''} onChange={(e) => onChange(e.target.value)}>
        <option value="">All classes</option>
        {classes.map((c) => (
          <option key={c._id} value={c._id}>
            {c.name}
          </option>
        ))}
      </Select>
    </Field>
  );
}

/* ----------------------------- One live exam ----------------------------- */

function ExamBoard({ state, update, staffView }) {
  const exams = useQuery({ queryKey: ['leaderboard', 'exams'], queryFn: () => get('/leaderboard/exams') });
  const list = exams.data?.items || [];
  const examId = state.exam || list[0]?._id;
  const q = useQuery({
    queryKey: ['leaderboard', 'exam', examId, state.class, state.page],
    queryFn: () => get(`/leaderboard/exams/${examId}`, { class: state.class || undefined, page: state.page }),
    enabled: Boolean(examId),
    placeholderData: keepPreviousData,
  });

  if (exams.isSuccess && !list.length) {
    return (
      <EmptyState title="No exam results to rank yet.">
        {staffView ? 'Positions show here once a live exam has ended and its results are released.' : 'Positions show here once your exam results are released.'}
      </EmptyState>
    );
  }
  const d = q.data;
  return (
    <>
      <Toolbar>
        <Field label="Exam" filter className="sm:w-80">
          <Select value={examId || ''} onChange={(e) => update({ exam: e.target.value, class: '', page: 1 })} disabled={!list.length}>
            {list.map((e) => (
              <option key={e._id} value={e._id}>
                {e.title} · {formatDate(e.endAt)}
              </option>
            ))}
          </Select>
        </Field>
        <ClassFilter classes={d?.classes} value={state.class} onChange={(c) => update({ class: c, page: 1 })} />
      </Toolbar>

      {d && (
        <Figures
          className="mb-4"
          items={[
            { label: 'Students ranked', value: d.summary.candidates },
            { label: 'Highest score', value: d.summary.highest },
            { label: 'Average score', value: d.summary.average },
            { label: 'Classes', value: d.summary.classes },
          ]}
        />
      )}
      {d?.me && (
        <Alert tone="success" className="mb-4">
          You are number <strong>{d.me.position}</strong> of {d.summary.candidates} in the whole exam and number{' '}
          <strong>{d.me.classPosition}</strong> of {d.me.classSize} in {d.me.className}, with {d.me.score} out of {d.me.maxScore}.
        </Alert>
      )}
      {d && !d.me && !staffView && (
        <Alert tone="info" className="mb-4">
          You are not on this list. Either you did not write this exam, or your class's results have not been released yet.
        </Alert>
      )}

      <DataTable
        query={examId ? q : exams}
        rows={d?.items}
        rowKey={(r) => r.attemptId}
        caption={d ? `Positions in ${d.exam.title}` : 'Exam positions'}
        rowClassName={(r) => cn(r.isMe && 'bg-brand-soft')}
        empty={<EmptyState title="No students in this class wrote the exam." />}
        columns={[
          positionColumn,
          studentColumn(staffView),
          classColumn,
          { key: 'classPosition', header: 'In class', className: 'tabular-nums hidden md:table-cell whitespace-nowrap', headerClassName: 'hidden md:table-cell', render: (r) => `${r.classPosition} of ${r.classSize}` },
          {
            key: 'score',
            header: 'Score',
            className: 'tabular-nums whitespace-nowrap',
            render: (r) => (
              <span>
                <span className="font-bold">{r.score}</span>
                <span className="text-ink-muted"> / {r.maxScore}</span>
              </span>
            ),
          },
          { key: 'percent', header: '%', className: 'tabular-nums', render: (r) => `${r.percent}%` },
        ]}
      />
      {d && <Pagination {...d} onChange={(page) => update({ page })} />}
    </>
  );
}

/* ----------------------------- All live exams ----------------------------- */

function OverallBoard({ state, update, staffView }) {
  const q = useQuery({
    queryKey: ['leaderboard', 'overall', state.class, state.page],
    queryFn: () => get('/leaderboard/overall', { class: state.class || undefined, page: state.page }),
    placeholderData: keepPreviousData,
  });
  const d = q.data;
  return (
    <>
      <p className="mb-4 text-ink-muted">
        Every live exam combined{d ? ` (${d.examCount} exam${d.examCount === 1 ? '' : 's'})` : ''}. Students are ranked by their total
        score over all the exams, from the highest to the lowest. Equal totals share a position.
      </p>
      <Toolbar>
        <ClassFilter classes={d?.classes} value={state.class} onChange={(c) => update({ class: c, page: 1 })} />
      </Toolbar>
      {d?.me && (
        <Alert tone="success" className="mb-4">
          You are number <strong>{d.me.position}</strong> overall, with a total score of {d.me.totalScore} over {d.me.exams} exam
          {d.me.exams === 1 ? '' : 's'}.
        </Alert>
      )}
      <DataTable
        query={q}
        rows={d?.items}
        rowKey={(r) => r.studentId}
        caption="Overall positions in live exams"
        rowClassName={(r) => cn(r.isMe && 'bg-brand-soft')}
        empty={<EmptyState title="No exam results to rank yet.">Positions show here once live exam results are released.</EmptyState>}
        columns={[
          positionColumn,
          studentColumn(staffView),
          classColumn,
          { key: 'exams', header: 'Exams', className: 'tabular-nums' },
          { key: 'best', header: 'Best score', className: 'tabular-nums hidden md:table-cell', headerClassName: 'hidden md:table-cell' },
          { key: 'percent', header: 'Average %', className: 'tabular-nums hidden sm:table-cell', headerClassName: 'hidden sm:table-cell', render: (r) => `${r.percent}%` },
          { key: 'totalScore', header: 'Total score', className: 'tabular-nums font-semibold' },
        ]}
      />
      {d && <Pagination {...d} onChange={(page) => update({ page })} />}
    </>
  );
}

/* ----------------------------- Practice ----------------------------- */

function PracticeBoard({ state, update, staffView }) {
  const scope = state.scope || 'class';
  const q = useQuery({
    queryKey: ['leaderboard', 'practice', staffView ? state.class : scope, state.page],
    queryFn: () => get('/leaderboard/practice', staffView ? { class: state.class || undefined, page: state.page } : { scope, page: state.page }),
    placeholderData: keepPreviousData,
  });
  const d = q.data;
  return (
    <>
      <p className="mb-4 text-ink-muted">
        Practice and mock exams over the last 30 days, ranked by accuracy (the share of answered questions that were correct), from the
        highest to the lowest. When accuracy is equal, more correct answers comes first. A student needs at least {d?.minAnswered ?? 10}{' '}
        answered questions to appear.
      </p>
      {staffView ? (
        <Toolbar>
          <ClassFilter classes={d?.classes} value={state.class} onChange={(c) => update({ class: c, page: 1 })} />
        </Toolbar>
      ) : (
        <Tabs
          className="mb-4"
          label="Who to compare with"
          value={scope}
          onChange={(s) => update({ scope: s, page: 1 })}
          tabs={[
            { value: 'class', label: 'My class' },
            { value: 'school', label: 'Whole school' },
          ]}
        />
      )}
      {!staffView &&
        d &&
        (d.me ? (
          <Alert tone="success" className="mb-4">
            You are number <strong>{d.me.position}</strong> of {d.total} with {d.me.accuracy}% accuracy ({d.me.correct} of {d.me.answered} correct).
          </Alert>
        ) : (
          <Alert tone="info" className="mb-4">
            You are not on this list yet. Answer at least {d.minAnswered} practice questions this month to appear.
          </Alert>
        ))}
      <DataTable
        query={q}
        rows={d?.items}
        rowKey={(r) => r.studentId}
        caption="Practice positions"
        rowClassName={(r) => cn(r.isMe && 'bg-brand-soft')}
        empty={<EmptyState title="No one is on this list yet.">{staffView ? 'Students appear once they practise.' : 'Be the first: start a practice session.'}</EmptyState>}
        columns={[
          positionColumn,
          studentColumn(staffView),
          classColumn,
          { key: 'correct', header: 'Correct', className: 'tabular-nums', render: (r) => `${r.correct} of ${r.answered}` },
          { key: 'accuracy', header: 'Accuracy', className: 'tabular-nums font-semibold', render: (r) => `${r.accuracy}%` },
        ]}
      />
      {d && <Pagination {...d} onChange={(page) => update({ page })} />}
    </>
  );
}

const TABS = [
  { value: 'exam', label: 'Live exam' },
  { value: 'overall', label: 'Overall' },
  { value: 'practice', label: 'Practice' },
];

export default function Leaderboard() {
  const role = useAuth((s) => s.user?.role);
  const staffView = role !== 'student';
  const [state, update] = useTableState({ tab: 'exam' });
  const tab = TABS.some((t) => t.value === state.tab) ? state.tab : 'exam';

  const props = { state, update, staffView };
  return (
    <div className="max-w-5xl">
      <PageHeader
        title="Leaderboard"
        description={
          staffView
            ? 'Positions in each live exam across all classes, overall positions in every live exam, and practice positions.'
            : 'See where you stand in each live exam among all students, overall, and in practice.'
        }
      />
      <Tabs className="mb-5" label="Leaderboards" value={tab} onChange={(t) => update({ tab: t, class: '', exam: '', scope: '', page: 1 })} tabs={TABS} />
      {tab === 'exam' && <ExamBoard {...props} />}
      {tab === 'overall' && <OverallBoard {...props} />}
      {tab === 'practice' && <PracticeBoard {...props} />}
    </div>
  );
}
