import { useMemo, useState } from 'react';
import { Bookmark, BookmarkCheck } from 'lucide-react';
import { MathText } from './MathText';
import { Badge, Tabs, EmptyState } from './ui';
import { cn } from '../lib/format';

const LETTERS = ['A', 'B', 'C', 'D'];

export function questionStatus(q) {
  if (!q.chosen) return 'unanswered';
  return q.chosen === q.correctAnswer ? 'correct' : 'wrong';
}

const STATUS = {
  correct: { tone: 'success', label: 'Correct' },
  wrong: { tone: 'danger', label: 'Wrong' },
  unanswered: { tone: 'neutral', label: 'Not answered' },
};

/** One question with the student's answer, the correct answer and the explanation. */
export function ReviewItem({ q, subjectName, onBookmark, label, revision = false }) {
  const status = questionStatus(q);
  return (
    <article className="bg-surface border border-line rounded">
      <header className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 border-b border-line">
        <p className="font-semibold">
          {label || `Question ${q.number}`}
          {subjectName && <span className="font-normal text-ink-muted"> · {subjectName}</span>}
        </p>
        <div className="flex items-center gap-2">
          {!revision && <Badge tone={STATUS[status].tone}>{STATUS[status].label}</Badge>}
          {onBookmark && (
            <button
              type="button"
              onClick={() => onBookmark(q)}
              aria-pressed={Boolean(q.bookmarked)}
              className="inline-flex items-center gap-1 px-2 py-1 rounded text-[0.9375rem] font-semibold text-brand-text hover:bg-subtle"
            >
              {q.bookmarked ? <BookmarkCheck className="h-4 w-4" aria-hidden /> : <Bookmark className="h-4 w-4" aria-hidden />}
              {q.bookmarked ? 'Saved' : 'Save'}
            </button>
          )}
        </div>
      </header>
      <div className="px-4 py-4">
        <MathText html={q.text} className="text-[1.0625rem]" />
        {q.image && <img src={q.image} alt="Diagram for this question" loading="lazy" className="mt-3 max-h-72 border border-line rounded" />}
        <ul className="mt-4 space-y-2">
          {q.options.map((opt, i) => {
            const isCorrect = opt.key === q.correctAnswer;
            const isChosen = opt.key === q.chosen;
            return (
              <li
                key={opt.key}
                className={cn(
                  'flex items-start gap-3 rounded border px-3 py-2.5',
                  isCorrect ? 'border-success bg-success-soft' : isChosen ? 'border-danger bg-danger-soft' : 'border-line'
                )}
              >
                <span className="font-bold w-5 shrink-0">{LETTERS[i]}.</span>
                <MathText html={opt.text} as="span" className="flex-1" />
                {isCorrect && <span className="text-success font-semibold text-[0.875rem] whitespace-nowrap">Correct answer</span>}
                {isChosen && !isCorrect && <span className="text-danger font-semibold text-[0.875rem] whitespace-nowrap">Your answer</span>}
              </li>
            );
          })}
        </ul>
        {q.explanation && (
          <div className="mt-4 border-l-4 border-brand bg-brand-soft/60 px-4 py-3 rounded-r">
            <p className="font-semibold text-[0.9375rem] mb-1">Explanation</p>
            <MathText html={q.explanation} />
          </div>
        )}
      </div>
    </article>
  );
}

/** Full answer review with filters (wrong, not answered) and subject tabs. */
export function QuestionReview({ questions, subjects = [], onBookmark }) {
  const [filter, setFilter] = useState('all');
  const [subject, setSubject] = useState(subjects[0]?._id || 'all');
  const names = useMemo(() => Object.fromEntries(subjects.map((s) => [s._id, s.name])), [subjects]);

  const inSubject = subjects.length > 1 ? questions.filter((q) => q.subject === subject) : questions;
  const counts = {
    all: inSubject.length,
    wrong: inSubject.filter((q) => questionStatus(q) === 'wrong').length,
    unanswered: inSubject.filter((q) => questionStatus(q) === 'unanswered').length,
    correct: inSubject.filter((q) => questionStatus(q) === 'correct').length,
  };
  const shown = filter === 'all' ? inSubject : inSubject.filter((q) => questionStatus(q) === filter);
  const numbered = useMemo(() => {
    const per = {};
    return Object.fromEntries(questions.map((q) => {
      per[q.subject] = (per[q.subject] || 0) + 1;
      return [String(q._id), per[q.subject]];
    }));
  }, [questions]);

  return (
    <div>
      {subjects.length > 1 && (
        <Tabs
          label="Subjects"
          value={subject}
          onChange={setSubject}
          tabs={subjects.map((s) => ({ value: s._id, label: s.name }))}
          className="mb-3"
        />
      )}
      <div className="flex flex-wrap gap-2 mb-4" role="group" aria-label="Show questions">
        {[
          ['all', 'All'],
          ['wrong', 'Wrong'],
          ['unanswered', 'Not answered'],
          ['correct', 'Correct'],
        ].map(([v, l]) => (
          <button
            key={v}
            type="button"
            aria-pressed={filter === v}
            onClick={() => setFilter(v)}
            className={cn('px-3 min-h-[40px] rounded border font-semibold', filter === v ? 'bg-ink text-surface border-ink' : 'bg-surface border-line-strong')}
          >
            {l} ({counts[v]})
          </button>
        ))}
      </div>
      {shown.length === 0 ? (
        <EmptyState title="No questions in this group." />
      ) : (
        <div className="space-y-4">
          {shown.map((q) => (
            <ReviewItem key={q._id} q={q} subjectName={names[q.subject]} label={`Question ${numbered[String(q._id)]}`} onBookmark={onBookmark} />
          ))}
        </div>
      )}
    </div>
  );
}

/** Per-subject score table (each subject out of 100, total out of 400 for four subjects). */
export function ScoreTable({ subjectScores, score, maxScore, position }) {
  return (
    <div className="relative overflow-x-auto border border-line rounded bg-surface">
      <table className="w-full text-left">
        <thead>
          <tr className="bg-subtle text-[0.875rem] text-ink-muted">
            <th className="px-4 py-2.5 font-semibold">Subject</th>
            <th className="px-4 py-2.5 font-semibold">Correct answers</th>
            <th className="px-4 py-2.5 font-semibold text-right">Score</th>
          </tr>
        </thead>
        <tbody>
          {subjectScores.map((s) => (
            <tr key={s.subject} className="border-t border-line">
              <td className="px-4 py-3 font-medium">{s.name}</td>
              <td className="px-4 py-3 tabular-nums">
                {s.correct} of {s.total}
              </td>
              <td className="px-4 py-3 text-right tabular-nums font-semibold">{s.score} / 100</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className="border-t-2 border-line-strong">
            <th className="px-4 py-3 text-left">Total</th>
            <td className="px-4 py-3 text-ink-muted">
              {position && (
                <>
                  Position: {position.position} of {position.outOf}
                  {position.classPosition && <span className="block">In your class: {position.classPosition} of {position.classOutOf}</span>}
                </>
              )}
            </td>
            <td className="px-4 py-3 text-right text-xl font-bold tabular-nums">
              {score} / {maxScore}
            </td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}
