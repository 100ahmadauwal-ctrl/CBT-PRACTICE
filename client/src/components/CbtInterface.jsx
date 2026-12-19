import { useEffect, useMemo, useRef, useState, useCallback } from 'react';
import { Flag, Calculator as CalcIcon, ChevronLeft, ChevronRight, WifiOff, Check } from 'lucide-react';
import { MathText } from './MathText';
import { Calculator } from './Calculator';
import { Button, Modal } from './ui';
import { cn, formatClock, formatTime } from '../lib/format';

const LETTERS = ['A', 'B', 'C', 'D'];

/** Remaining seconds according to the server clock. */
export function useCountdown(expiresAt, offsetMs, onTimeUp) {
  const [left, setLeft] = useState(() => (expiresAt ? Math.max(0, (new Date(expiresAt) - (Date.now() + offsetMs)) / 1000) : 0));
  const fired = useRef(false);
  useEffect(() => {
    fired.current = false;
    if (!expiresAt) return undefined;
    const tick = () => {
      const s = Math.max(0, (new Date(expiresAt) - (Date.now() + offsetMs)) / 1000);
      setLeft(s);
      if (s <= 0 && !fired.current) {
        fired.current = true;
        onTimeUp?.();
      }
    };
    tick();
    const t = setInterval(tick, 500);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [expiresAt, offsetMs]);
  return left;
}

/** Seconds since a start time, on the server clock. */
function useElapsed(startedAt, offsetMs, enabled) {
  const calc = () => Math.max(0, (Date.now() + offsetMs - new Date(startedAt).getTime()) / 1000);
  const [used, setUsed] = useState(() => (enabled && startedAt ? calc() : 0));
  useEffect(() => {
    if (!enabled || !startedAt) return undefined;
    const t = setInterval(() => setUsed(calc()), 1000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [startedAt, offsetMs, enabled]);
  return used;
}

function Timer({ seconds, countUp = false }) {
  const warn = !countUp && seconds <= 300;
  const critical = !countUp && seconds <= 60;
  const label = countUp ? 'Time used' : 'Time left';
  return (
    <div
      role="timer"
      aria-live={critical ? 'assertive' : 'off'}
      aria-label={`${label} ${formatClock(seconds)}`}
      className={cn(
        'rounded border-2 px-2.5 py-1 sm:px-3 sm:py-1.5 text-center min-w-[96px] sm:min-w-[120px]',
        critical ? 'border-danger bg-danger-soft text-danger' : warn ? 'border-warning bg-warning-soft text-warning' : 'border-line-strong bg-surface'
      )}
    >
      <span className="block text-[0.75rem] font-semibold uppercase tracking-wide opacity-80">{label}</span>
      <span className="block text-xl sm:text-2xl font-bold tabular-nums leading-tight">{formatClock(seconds)}</span>
    </div>
  );
}

function SaveStatus({ status, lastSavedAt }) {
  if (status === 'offline')
    return (
      <span className="inline-flex items-center gap-1.5 text-warning font-semibold">
        <WifiOff className="h-4 w-4" aria-hidden /> No connection. Your answers are kept on this computer.
      </span>
    );
  if (status === 'saving') return <span className="text-ink-muted">Saving…</span>;
  if (status === 'error') return <span className="text-danger font-semibold">Could not save. Trying again…</span>;
  if (lastSavedAt)
    return (
      <span className="inline-flex items-center gap-1 text-ink-muted">
        <Check className="h-4 w-4 text-success" aria-hidden /> Saved at {formatTime(lastSavedAt)}
      </span>
    );
  return null;
}

/**
 * The exam screen, modelled on the JAMB CBT software: subject tabs, one question at a time,
 * numbered grid, timer always visible, calculator, flag for review and keyboard shortcuts.
 * State (answers, flags) lives in the parent so it can be saved to the server.
 */
/** A faint, tiled name + registration number over the question, so photos of the screen identify the candidate. */
function watermarkStyle(text) {
  const safe = String(text).replace(/[<>&"]/g, '');
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='320' height='160'><text x='10' y='90' transform='rotate(-20 160 80)' font-family='sans-serif' font-size='16' fill='rgba(128,128,128,0.16)'>${safe}</text></svg>`;
  return { backgroundImage: `url("data:image/svg+xml,${encodeURIComponent(svg)}")` };
}

export function CbtInterface({
  schoolName,
  title,
  candidate,
  subjects,
  questions,
  answers,
  flagged,
  expiresAt,
  offsetMs = 0,
  onAnswer,
  onToggleFlag,
  onSubmit,
  onTimeUp,
  submitting,
  saveStatus,
  lastSavedAt,
  banner,
  watermark,
  headerExtra,
  // Practice: each answer is marked at once. feedback = { [questionId]: { correct, correctAnswer, explanation } }
  mode = 'exam',
  feedback,
  checking,
  startedAt,
  initialIndex = 0,
  questionTools,
  asideExtra,
}) {
  const practice = mode === 'practice';
  const [index, setIndex] = useState(initialIndex);
  const [showCalc, setShowCalc] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const questionRef = useRef(null);
  const secondsLeft = useCountdown(expiresAt, offsetMs, onTimeUp);
  const secondsUsed = useElapsed(startedAt, offsetMs, !expiresAt);

  const bySubject = useMemo(() => {
    const map = {};
    subjects.forEach((s) => { map[s._id] = []; });
    questions.forEach((q, i) => {
      (map[q.subject] = map[q.subject] || []).push(i);
    });
    return map;
  }, [subjects, questions]);

  const current = questions[index];
  const subjectId = current?.subject;
  const subjectIndexes = bySubject[subjectId] || [];
  const numberInSubject = subjectIndexes.indexOf(index) + 1;
  const subject = subjects.find((s) => s._id === subjectId);
  const flaggedSet = useMemo(() => new Set(flagged), [flagged]);

  const go = useCallback((i) => {
    if (i >= 0 && i < questions.length) setIndex(i);
  }, [questions.length]);

  // Move focus to the question for screen readers and keyboard users
  useEffect(() => {
    questionRef.current?.focus({ preventScroll: true });
    window.scrollTo({ top: 0 });
  }, [index]);

  const stats = useMemo(
    () =>
      subjects.map((s) => {
        const idx = bySubject[s._id] || [];
        const answered = idx.filter((i) => answers[questions[i]._id]).length;
        return { ...s, total: idx.length, answered, unanswered: idx.length - answered, flagged: idx.filter((i) => flaggedSet.has(questions[i]._id)).length };
      }),
    [subjects, bySubject, answers, questions, flaggedSet]
  );
  const totalAnswered = stats.reduce((a, s) => a + s.answered, 0);
  const totalCorrect = practice ? Object.values(feedback || {}).filter((f) => f.correct).length : 0;
  const isLocked = (qid) => practice && (Boolean(feedback?.[qid]) || checking === qid);

  useEffect(() => {
    const onKey = (e) => {
      if (confirmOpen || e.ctrlKey || e.metaKey || e.altKey) return;
      const tag = e.target.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || e.target.isContentEditable) return;
      const key = e.key.toUpperCase();
      if (LETTERS.includes(key) && current) {
        if (isLocked(current._id)) return;
        const opt = current.options[LETTERS.indexOf(key)];
        if (opt) {
          e.preventDefault();
          onAnswer(current._id, opt.key);
        }
      } else if (key === 'N' || e.key === 'ArrowRight') {
        e.preventDefault();
        go(index + 1);
      } else if (key === 'P' || e.key === 'ArrowLeft') {
        e.preventDefault();
        go(index - 1);
      } else if (key === 'F' && onToggleFlag) {
        e.preventDefault();
        onToggleFlag(current._id);
      } else if (key === 'S') {
        e.preventDefault();
        setConfirmOpen(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [confirmOpen, current, index, go, onAnswer, onToggleFlag, feedback, checking]);

  if (!current) return null;
  const chosen = answers[current._id];
  const fb = practice ? feedback?.[current._id] : null;
  const locked = isLocked(current._id);
  const finishWord = practice ? 'Finish' : 'Submit';
  const isFlagged = flaggedSet.has(current._id);

  return (
    <div className="min-h-screen bg-page flex flex-col">
      {/* Header: school, exam, candidate, timer */}
      <header className="bg-surface border-b border-line sticky top-0 z-30">
        <div className="max-w-content mx-auto px-3 sm:px-5 py-2.5 flex items-center gap-3 flex-wrap">
          <div className="min-w-0 flex-1">
            <p className="text-[0.875rem] text-ink-muted truncate">{schoolName}</p>
            <h1 className="text-lg sm:text-xl truncate">{title}</h1>
          </div>
          <div className="hidden md:block text-right text-[0.9375rem] leading-tight">
            <p className="font-semibold">{candidate?.name}</p>
            <p className="text-ink-muted">{candidate?.regNumber}</p>
          </div>
          {headerExtra}
          {expiresAt ? <Timer seconds={secondsLeft} /> : <Timer seconds={secondsUsed} countUp />}
        </div>
        {/* Subject tabs */}
        <div className="max-w-content mx-auto px-3 sm:px-5">
          <div role="tablist" aria-label="Subjects" className="relative flex gap-1 overflow-x-auto">
            {stats.map((s) => {
              const active = s._id === subjectId;
              return (
                <button
                  key={s._id}
                  role="tab"
                  type="button"
                  aria-selected={active}
                  onClick={() => go(bySubject[s._id][0])}
                  className={cn(
                    'px-3 sm:px-4 py-2 min-h-[44px] border-b-[3px] font-semibold whitespace-nowrap',
                    active ? 'border-brand text-ink' : 'border-transparent text-ink-muted hover:text-ink'
                  )}
                >
                  {s.name}
                  <span className="ml-1.5 font-normal text-[0.875rem] text-ink-muted">
                    {s.answered}/{s.total}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </header>

      {banner}

      <main className="flex-1 max-w-content w-full mx-auto px-3 sm:px-5 py-4 grid gap-4 lg:grid-cols-[1fr_320px]">
        {/* Question */}
        <section aria-labelledby="question-heading" className="relative bg-surface border border-line rounded">
          {watermark && <div aria-hidden className="pointer-events-none absolute inset-0 z-10" style={watermarkStyle(watermark)} />}
          <div className="flex items-center justify-between gap-2 px-4 sm:px-6 py-3 border-b border-line">
            <h2 id="question-heading" className="text-base">
              {subject?.name}: Question {numberInSubject} of {subjectIndexes.length}
            </h2>
            <div className="flex items-center gap-2">
              {isFlagged && (
                <span className="inline-flex items-center gap-1 text-warning font-semibold text-[0.9375rem]">
                  <Flag className="h-4 w-4" aria-hidden /> Flagged
                </span>
              )}
              {questionTools?.(current)}
            </div>
          </div>
          <div ref={questionRef} tabIndex={-1} className="px-4 sm:px-6 py-5 focus:outline-none select-none" onCopy={(e) => e.preventDefault()}>
            <MathText html={current.text} className="text-[1.125rem] leading-relaxed" />
            {current.image && (
              <img src={current.image} alt="Diagram for this question" loading="lazy" className="mt-4 max-h-80 max-w-full border border-line rounded" />
            )}
            <fieldset className="mt-6">
              <legend className="sr-only">Choose one answer</legend>
              <div className="space-y-2.5">
                {current.options.map((opt, i) => {
                  const selected = chosen === opt.key;
                  const isRight = fb && opt.key === fb.correctAnswer;
                  const isWrongPick = fb && selected && !fb.correct;
                  return (
                    <label
                      key={opt.key}
                      className={cn(
                        'flex items-start gap-3 rounded border-2 px-3 py-3',
                        locked ? 'cursor-default' : 'cursor-pointer',
                        isRight
                          ? 'border-success bg-success-soft'
                          : isWrongPick
                            ? 'border-danger bg-danger-soft'
                            : selected
                              ? 'border-brand bg-brand-soft'
                              : cn('border-line', !locked && 'hover:border-line-strong hover:bg-subtle/60')
                      )}
                    >
                      <input
                        type="radio"
                        name={`q-${current._id}`}
                        value={opt.key}
                        checked={selected}
                        disabled={locked}
                        onChange={() => onAnswer(current._id, opt.key)}
                        className="sr-only"
                      />
                      <span
                        aria-hidden
                        className={cn(
                          'shrink-0 inline-flex items-center justify-center h-8 w-8 rounded border font-bold',
                          isRight
                            ? 'bg-success text-white border-success'
                            : isWrongPick
                              ? 'bg-danger text-white border-danger'
                              : selected
                                ? 'bg-brand text-white border-brand'
                                : 'bg-surface border-line-strong'
                        )}
                      >
                        {LETTERS[i]}
                      </span>
                      <span className="sr-only">Option {LETTERS[i]}: </span>
                      <MathText html={opt.text} className="pt-0.5 text-[1.0625rem] flex-1" as="span" />
                      {isRight && <span className="shrink-0 text-success font-semibold text-[0.875rem]">Correct answer</span>}
                      {isWrongPick && <span className="shrink-0 text-danger font-semibold text-[0.875rem]">Your answer</span>}
                    </label>
                  );
                })}
              </div>
            </fieldset>
            {practice && checking === current._id && <p className="mt-4 text-ink-muted" role="status">Checking your answer…</p>}
            {fb && (
              <div role="status" className={cn('mt-5 rounded border px-4 py-3', fb.correct ? 'border-success/40 bg-success-soft' : 'border-danger/40 bg-danger-soft')}>
                <p className={cn('font-semibold', fb.correct ? 'text-success' : 'text-danger')}>
                  {fb.correct
                    ? 'Correct. Well done.'
                    : `Not quite. The correct answer is ${LETTERS[current.options.findIndex((o) => o.key === fb.correctAnswer)] || fb.correctAnswer}.`}
                </p>
                {fb.explanation && <MathText html={fb.explanation} className="mt-1" />}
              </div>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 px-3 sm:px-6 py-3 border-t border-line bg-subtle/40">
            <Button variant="secondary" icon={ChevronLeft} onClick={() => go(index - 1)} disabled={index === 0}>
              <span className="sm:hidden">Back</span>
              <span className="hidden sm:inline">Previous</span>
            </Button>
            {onToggleFlag && (
              <Button variant={isFlagged ? 'secondary' : 'ghost'} icon={Flag} onClick={() => onToggleFlag(current._id)} aria-pressed={isFlagged}>
                <span className="sm:hidden">{isFlagged ? 'Unflag' : 'Flag'}</span>
                <span className="hidden sm:inline">{isFlagged ? 'Remove flag' : 'Flag for review'}</span>
              </Button>
            )}
            {chosen && !locked && !practice && (
              <button type="button" className="text-[0.9375rem] text-ink-muted underline px-1.5 sm:px-2 min-h-[44px]" onClick={() => onAnswer(current._id, null)}>
                Clear<span className="hidden sm:inline"> answer</span>
              </button>
            )}
            <div className="flex-1" />
            {index < questions.length - 1 ? (
              <Button onClick={() => go(index + 1)}>
                Next <ChevronRight className="h-[18px] w-[18px]" aria-hidden />
              </Button>
            ) : (
              <Button onClick={() => setConfirmOpen(true)}>
                <span className="sm:hidden">{finishWord}</span>
                <span className="hidden sm:inline">{practice ? 'Finish practice' : 'Finish and submit'}</span>
              </Button>
            )}
          </div>
        </section>

        {/* Navigator */}
        <aside className="space-y-4">
          <section aria-labelledby="grid-heading" className="bg-surface border border-line rounded p-4">
            <h2 id="grid-heading" className="text-base mb-3">
              {subject?.name} questions
            </h2>
            <div className="grid grid-cols-8 sm:grid-cols-10 lg:grid-cols-6 gap-1.5">
              {subjectIndexes.map((qi, n) => {
                const q = questions[qi];
                const answered = Boolean(answers[q._id]);
                const flag = flaggedSet.has(q._id);
                const isCurrent = qi === index;
                const mark = practice ? feedback?.[q._id] : null;
                return (
                  <button
                    key={q._id}
                    type="button"
                    onClick={() => go(qi)}
                    aria-label={`Question ${n + 1}${mark ? (mark.correct ? ', correct' : ', wrong') : answered ? ', answered' : ', not answered'}${flag ? ', flagged' : ''}`}
                    aria-current={isCurrent ? 'true' : undefined}
                    className={cn(
                      'h-10 rounded border text-[0.9375rem] font-semibold tabular-nums',
                      mark
                        ? mark.correct
                          ? 'bg-success text-white border-success'
                          : 'bg-danger text-white border-danger'
                        : flag
                          ? 'bg-warning-soft border-warning text-warning'
                          : answered
                            ? 'bg-brand text-white border-brand'
                            : 'bg-surface border-line-strong',
                      isCurrent && 'ring-2 ring-offset-2 ring-ink ring-offset-surface'
                    )}
                  >
                    {n + 1}
                  </button>
                );
              })}
            </div>
            <ul className="mt-4 space-y-1.5 text-[0.875rem] text-ink-muted">
              {practice ? (
                <>
                  <li className="flex items-center gap-2"><span className="h-4 w-4 rounded bg-success inline-block" /> Correct</li>
                  <li className="flex items-center gap-2"><span className="h-4 w-4 rounded bg-danger inline-block" /> Wrong</li>
                </>
              ) : (
                <li className="flex items-center gap-2"><span className="h-4 w-4 rounded bg-brand inline-block" /> Answered</li>
              )}
              <li className="flex items-center gap-2"><span className="h-4 w-4 rounded border border-line-strong bg-surface inline-block" /> Not answered</li>
              <li className="flex items-center gap-2"><span className="h-4 w-4 rounded border border-warning bg-warning-soft inline-block" /> Flagged for review</li>
            </ul>
          </section>

          <section className="bg-surface border border-line rounded p-4 space-y-3">
            <p className="text-[0.9375rem]">
              You have answered <strong>{totalAnswered}</strong> of <strong>{questions.length}</strong> questions.
              {practice && totalAnswered > 0 && (
                <>
                  {' '}
                  <strong className="text-success">{totalCorrect}</strong> correct ({Math.round((totalCorrect / totalAnswered) * 100)}%).
                </>
              )}
            </p>
            <div className="text-[0.875rem]">
              <SaveStatus status={saveStatus} lastSavedAt={lastSavedAt} />
            </div>
            <Button variant="secondary" block icon={CalcIcon} onClick={() => setShowCalc((v) => !v)} aria-expanded={showCalc}>
              {showCalc ? 'Hide calculator' : 'Calculator'}
            </Button>
            <Button block size="lg" onClick={() => setConfirmOpen(true)} loading={submitting}>
              {practice ? 'Finish practice' : 'Submit exam'}
            </Button>
            {asideExtra}
            <p className="hidden sm:block text-[0.8125rem] text-ink-muted leading-snug">
              Keys: A–D choose an answer · N next · P previous · F flag · S {practice ? 'finish' : 'submit'}
            </p>
          </section>
        </aside>
      </main>

      {showCalc && (
        <div className="fixed z-40 bottom-4 right-4 left-4 sm:left-auto flex justify-center sm:block">
          <Calculator onClose={() => setShowCalc(false)} />
        </div>
      )}

      <Modal
        open={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        title={practice ? 'Finish this practice?' : 'Submit your exam?'}
        description={
          practice
            ? 'You will see your score and every question with its correct answer and explanation.'
            : 'You cannot change your answers after you submit.'
        }
        footer={
          <>
            <Button variant="secondary" onClick={() => setConfirmOpen(false)} data-autofocus>
              Go back to questions
            </Button>
            <Button
              loading={submitting}
              onClick={async () => {
                await onSubmit();
                setConfirmOpen(false);
              }}
            >
              {practice ? 'Yes, finish now' : 'Yes, submit now'}
            </Button>
          </>
        }
      >
        <table className="w-full text-[0.9375rem]">
          <thead>
            <tr className="text-left text-ink-muted">
              <th className="py-1.5 font-semibold">Subject</th>
              <th className="py-1.5 font-semibold">Answered</th>
              <th className="py-1.5 font-semibold">Not answered</th>
              <th className="py-1.5 font-semibold">Flagged</th>
            </tr>
          </thead>
          <tbody>
            {stats.map((s) => (
              <tr key={s._id} className="border-t border-line">
                <td className="py-2">{s.name}</td>
                <td className="py-2 tabular-nums">{s.answered}</td>
                <td className={cn('py-2 tabular-nums', s.unanswered && 'text-danger font-semibold')}>{s.unanswered}</td>
                <td className={cn('py-2 tabular-nums', s.flagged && 'text-warning font-semibold')}>{s.flagged}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {totalAnswered < questions.length && (
          <p className="mt-3 text-[0.9375rem]">
            You still have <strong>{questions.length - totalAnswered}</strong> unanswered question(s)
            {expiresAt ? (
              <>
                {' '}
                and <strong>{formatClock(secondsLeft)}</strong> left
              </>
            ) : null}
            .
          </p>
        )}
      </Modal>
    </div>
  );
}
