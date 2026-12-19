import { useState, useEffect } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api, errorMessage } from '../../lib/api';
import { PageHeader, Button, ButtonLink, Checkbox, Alert, ErrorState, SkeletonLines, Panel, Field, Input } from '../../components/ui';
import { formatDateTime, formatDuration, formatClock } from '../../lib/format';
import { useNow } from '../../hooks/useCommon';
import { ExamStateBadge } from './examHelpers';

const RULES = [
  'Each subject has its own tab at the top of the screen. You can move between subjects at any time.',
  'Click an option, or press A, B, C or D on the keyboard. Press N for the next question and P for the previous one.',
  'Use "Flag for review" for questions you want to come back to. Flagged numbers turn amber in the question grid.',
  'Your answers are saved automatically every few seconds. If the computer goes off or the network fails, log in again and continue. The timer keeps running.',
  'When the time is up, your answers are submitted automatically.',
  'Use of English has 60 questions and every other subject has 40. Each subject is marked out of 100, so four subjects give a total out of 400.',
  'You can write this exam only once.',
];

/** Malpractice rules for this exam, in plain words. */
function malpracticeRules(rules = {}) {
  const list = [
    rules.requireFullscreen !== false
      ? 'The exam runs in full screen. The questions are hidden whenever you leave full screen.'
      : null,
    'Do not leave the exam screen, switch to other apps, tabs or windows, or use split screen. The questions are hidden while you are away.',
    'Copying, pasting, printing, screenshots and developer tools are blocked. Each attempt is recorded.',
    rules.maxViolations > 0
      ? `Each of these counts as a warning. After ${rules.maxViolations} warnings your exam is submitted automatically with the answers you have given.`
      : 'Each of these counts as a warning, and the exam officer can see every warning.',
    'Your name and registration number appear faintly on the question screen. If you open the exam on another device, it is recorded.',
  ];
  return list.filter(Boolean);
}

export default function ExamInstructions() {
  const { examId } = useParams();
  const navigate = useNavigate();
  const [agreed, setAgreed] = useState(false);
  const location = useLocation();
  const [code, setCode] = useState('');
  const [codeError, setCodeError] = useState(location.state?.codeError || '');
  const q = useQuery({ queryKey: ['student', 'exam', examId], queryFn: () => api.get(`/student/exams/${examId}`).then((r) => r.data) });
  const now = useNow(1000);

  const opensIn = q.data && q.data.phase === 'upcoming' ? (new Date(q.data.startAt) - now) / 1000 : null;
  useEffect(() => {
    if (opensIn !== null && opensIn <= 0) q.refetch();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [opensIn !== null && opensIn <= 0]);

  if (q.isLoading) return <SkeletonLines lines={8} />;
  if (q.isError) return <ErrorState message={errorMessage(q.error)} onRetry={q.refetch} />;
  const exam = q.data;

  const start = async () => {
    if (exam.rules?.needsAccessCode) {
      if (!code.trim()) {
        setCodeError('Enter the access code given by the invigilator.');
        return;
      }
      sessionStorage.setItem(`cbt:code:${exam._id}`, code.trim().toUpperCase());
    }
    // Full screen must be requested from a click
    try {
      if (document.documentElement.requestFullscreen && !document.fullscreenElement) await document.documentElement.requestFullscreen();
    } catch (e) {
      /* Some phones do not allow full screen; the exam still works */
    }
    navigate(`/exam/${exam._id}`);
  };

  return (
    <div className="max-w-3xl">
      <PageHeader
        breadcrumbs={[{ label: 'Exams', to: '/student/exams' }, { label: exam.title }]}
        title={exam.title}
        description={<ExamStateBadge exam={exam} />}
      />

      <Panel title="About this exam" className="mb-5">
        <table className="w-full text-left">
          <thead>
            <tr className="text-[0.875rem] text-ink-muted">
              <th className="pb-2 font-semibold">Your subjects</th>
              <th className="pb-2 font-semibold text-right">Questions</th>
            </tr>
          </thead>
          <tbody>
            {exam.subjects.map((s) => (
              <tr key={s._id} className="border-t border-line">
                <td className="py-2">{s.name}</td>
                <td className="py-2 text-right tabular-nums">{s.questionCount}</td>
              </tr>
            ))}
            <tr className="border-t-2 border-line-strong font-semibold">
              <td className="py-2">Total</td>
              <td className="py-2 text-right tabular-nums">{exam.totalQuestions}</td>
            </tr>
          </tbody>
        </table>
        <dl className="mt-4 space-y-1">
          <div className="flex flex-wrap gap-2">
            <dt className="text-ink-muted">Time allowed:</dt>
            <dd className="font-semibold">{formatDuration(exam.durationMinutes)}</dd>
          </div>
          <div className="flex flex-wrap gap-2">
            <dt className="text-ink-muted">Opens:</dt>
            <dd>{formatDateTime(exam.startAt)}</dd>
          </div>
          <div className="flex flex-wrap gap-2">
            <dt className="text-ink-muted">Closes:</dt>
            <dd>{formatDateTime(exam.endAt)}</dd>
          </div>
        </dl>
        <p className="mt-3 text-[0.9375rem] text-ink-muted">
          If you start late, you only have until the closing time, even if your full time has not run out.
        </p>
      </Panel>

      <Panel title="Instructions" className="mb-5">
        {exam.instructions && <p className="mb-4 whitespace-pre-line">{exam.instructions}</p>}
        <ol className="list-decimal pl-5 space-y-2">
          {RULES.map((r) => (
            <li key={r}>{r}</li>
          ))}
        </ol>
        <h3 className="text-base mt-5 mb-2">Malpractice</h3>
        <ul className="list-disc pl-5 space-y-2">
          {malpracticeRules(exam.rules).map((r) => (
            <li key={r}>{r}</li>
          ))}
        </ul>
      </Panel>

      {exam.state === 'submitted' ? (
        <Alert tone="success" title="You have submitted this exam." action={<Link to="/student/results">Go to your results</Link>}>
          {exam.result?.message}
        </Alert>
      ) : exam.state === 'missed' || exam.phase === 'ended' ? (
        <Alert tone="warning" title="This exam has ended.">
          It can no longer be started. If you think this is a mistake, speak to the exam officer.
        </Alert>
      ) : exam.phase === 'upcoming' ? (
        <Alert tone="info" title={`This exam opens on ${formatDateTime(exam.startAt)}.`}>
          {opensIn !== null && opensIn < 24 * 3600 && (
            <p>
              Time until it opens: <strong className="tabular-nums">{formatClock(opensIn)}</strong>. This page will update by itself.
            </p>
          )}
        </Alert>
      ) : exam.subjects.length === 0 ? (
        <Alert tone="danger" title="None of your subjects are in this exam.">
          Please speak to the exam officer.
        </Alert>
      ) : (
        <div className="bg-surface border border-line rounded p-5 space-y-4">
          {exam.state === 'in_progress' ? (
            <p>You have already started this exam. Your answers are saved. Continue where you stopped; your time is still running.</p>
          ) : (
            <Checkbox checked={agreed} onChange={(e) => setAgreed(e.target.checked)} label="I have read the instructions and I am ready to start." />
          )}
          {exam.rules?.needsAccessCode && (
            <Field label="Access code" hint="The invigilator will give you this code at the exam venue." error={codeError} required className="max-w-xs">
              <Input
                value={code}
                onChange={(e) => {
                  setCode(e.target.value.toUpperCase());
                  setCodeError('');
                }}
                autoComplete="off"
                autoCapitalize="characters"
                spellCheck={false}
                maxLength={20}
              />
            </Field>
          )}
          <div className="flex flex-wrap gap-2">
            <Button size="lg" onClick={start} disabled={exam.state !== 'in_progress' && !agreed}>
              {exam.state === 'in_progress' ? 'Continue exam' : 'Start exam'}
            </Button>
            <ButtonLink to="/student" variant="ghost" size="lg">
              Not now
            </ButtonLink>
          </div>
        </div>
      )}
    </div>
  );
}
