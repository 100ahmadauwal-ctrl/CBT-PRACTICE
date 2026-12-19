import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Bookmark, BookmarkCheck } from 'lucide-react';
import { api, errorCode, errorMessage } from '../../lib/api';
import { useAuth } from '../../store/auth';
import { toast } from '../../store/ui';
import { useSchool } from '../../hooks/useCommon';
import { CbtInterface } from '../../components/CbtInterface';
import { Alert, ButtonLink } from '../../components/ui';
import { FullPageLoader } from '../../routes/guards';
import { useToggleBookmark } from './useBookmarks';

const flagKey = (id) => `cbt:practice-flags:${id}`;

/**
 * Practice on the same screen as a live exam (subject tabs, question grid, timer, calculator,
 * flags, keyboard shortcuts), except that every answer is marked at once with its explanation.
 */
export default function PracticeRoom() {
  const { id } = useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const user = useAuth((s) => s.user);
  const { data: school } = useSchool();
  const toggleBookmark = useToggleBookmark();
  const q = useQuery({
    queryKey: ['practice', id],
    queryFn: () => api.get(`/practice/${id}`).then((r) => r.data),
    // Always load the saved session: after a refresh the page must show the answers already given
    staleTime: Infinity,
    refetchOnMount: 'always',
  });

  const [answers, setAnswers] = useState({});
  const [feedback, setFeedback] = useState({});
  const [flagged, setFlagged] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem(flagKey(id)) || '[]');
    } catch (e) {
      return [];
    }
  });
  const [checking, setChecking] = useState(null);
  const [bookmarked, setBookmarked] = useState({});
  const [submitting, setSubmitting] = useState(false);
  const [lastSavedAt, setLastSavedAt] = useState(null);
  const loaded = useRef(false);
  const offset = useRef(0);
  const feedbackRef = useRef({});
  const finished = useRef(false);

  useEffect(() => {
    if (q.data && !loaded.current) {
      loaded.current = true;
      offset.current = new Date(q.data.serverNow).getTime() - Date.now();
      setAnswers(q.data.answers || {});
      feedbackRef.current = q.data.feedback || {};
      setFeedback(feedbackRef.current);
    }
  }, [q.data]);

  // Resume at the first question not yet answered
  const initialIndex = useMemo(() => {
    if (!q.data) return 0;
    const i = q.data.questions.findIndex((x) => !q.data.answers?.[x._id]);
    return i === -1 ? 0 : i;
  }, [q.data]);

  const goSummary = useCallback(() => {
    finished.current = true;
    localStorage.removeItem(flagKey(id));
    qc.invalidateQueries({ queryKey: ['practice', id] });
    qc.invalidateQueries({ queryKey: ['student'] });
    navigate(`/student/practice/${id}`, { replace: true });
  }, [id, navigate, qc]);

  const onAnswer = useCallback(
    async (qid, key) => {
      // Answers are final once marked; there is nothing to clear
      if (!key || feedbackRef.current[qid] || checking || finished.current) return;
      setChecking(qid);
      setAnswers((a) => ({ ...a, [qid]: key }));
      try {
        const { data } = await api.post(`/practice/${id}/answer`, { questionId: qid, answer: key });
        feedbackRef.current = { ...feedbackRef.current, [qid]: { correct: data.correct, correctAnswer: data.correctAnswer, explanation: data.explanation } };
        setFeedback(feedbackRef.current);
        setAnswers((a) => ({ ...a, [qid]: data.answer }));
        setLastSavedAt(new Date());
      } catch (err) {
        setAnswers((a) => {
          const next = { ...a };
          delete next[qid];
          return next;
        });
        const code = errorCode(err);
        if (code === 'TIME_UP' || code === 'ALREADY_SUBMITTED') {
          toast.info('Time is up. Here is how you did.');
          goSummary();
        } else {
          toast.error(errorMessage(err));
        }
      } finally {
        setChecking(null);
      }
    },
    [id, checking, goSummary]
  );

  const onToggleFlag = useCallback(
    (qid) =>
      setFlagged((f) => {
        const next = f.includes(qid) ? f.filter((x) => x !== qid) : [...f, qid];
        try {
          localStorage.setItem(flagKey(id), JSON.stringify(next));
        } catch (e) {
          /* flags are a convenience only */
        }
        return next;
      }),
    [id]
  );

  const finish = useCallback(
    async ({ auto = false } = {}) => {
      if (finished.current) return;
      setSubmitting(true);
      try {
        await api.post(`/practice/${id}/submit`);
        goSummary();
      } catch (err) {
        toast.error(errorMessage(err));
        if (auto) setTimeout(() => finish({ auto: true }), 5000);
      } finally {
        setSubmitting(false);
      }
    },
    [id, goSummary]
  );

  const onTimeUp = useCallback(() => {
    toast.info('Time is up. Marking your practice…');
    finish({ auto: true });
  }, [finish]);

  const questionTools = useCallback(
    (question) => {
      const saved = Boolean(bookmarked[question._id]);
      return (
        <button
          type="button"
          onClick={async () => {
            const now = await toggleBookmark(question._id, saved);
            setBookmarked((b) => ({ ...b, [question._id]: now }));
          }}
          aria-pressed={saved}
          className="inline-flex items-center gap-1 font-semibold text-brand-text px-2 py-1 min-h-[36px] rounded hover:bg-subtle text-[0.9375rem]"
        >
          {saved ? <BookmarkCheck className="h-4 w-4" aria-hidden /> : <Bookmark className="h-4 w-4" aria-hidden />}
          {saved ? 'Saved' : 'Bookmark'}
        </button>
      );
    },
    [bookmarked, toggleBookmark]
  );

  if (q.isLoading) return <FullPageLoader label="Opening your practice…" />;
  if (q.isError) {
    return (
      <div className="max-w-xl mx-auto px-4 py-16">
        <Alert tone="danger" title="The practice could not be opened" action={<Link to="/student/practice">Back to practice</Link>}>
          {errorMessage(q.error)}
        </Alert>
      </div>
    );
  }
  if (q.data.mode === 'mock') return <Navigate to={`/mock/${id}`} replace />;
  if (q.data.status === 'submitted') return <Navigate to={`/student/practice/${id}`} replace />;

  return (
    <CbtInterface
      mode="practice"
      schoolName={school?.schoolName}
      title={`Practice: ${q.data.subjects.map((s) => s.name).join(', ')}`}
      candidate={user}
      subjects={q.data.subjects}
      questions={q.data.questions}
      answers={answers}
      flagged={flagged}
      feedback={feedback}
      checking={checking}
      expiresAt={q.data.expiresAt}
      startedAt={q.data.startedAt}
      offsetMs={offset.current}
      initialIndex={initialIndex}
      onAnswer={onAnswer}
      onToggleFlag={onToggleFlag}
      onSubmit={() => finish()}
      onTimeUp={onTimeUp}
      submitting={submitting}
      saveStatus={checking ? 'saving' : 'idle'}
      lastSavedAt={lastSavedAt}
      questionTools={questionTools}
      asideExtra={
        <ButtonLink to="/student/practice" variant="ghost" block>
          Leave and continue later
        </ButtonLink>
      }
    />
  );
}
