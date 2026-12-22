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
 * flags, keyboard shortcuts). Answers are saved as they are chosen and can be changed; nothing is
 * marked until the student finishes or the time runs out. The summary then shows the score and corrections.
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
  const [flagged, setFlagged] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem(flagKey(id)) || '[]');
    } catch (e) {
      return [];
    }
  });
  const [bookmarked, setBookmarked] = useState({});
  const [submitting, setSubmitting] = useState(false);
  const [lastSavedAt, setLastSavedAt] = useState(null);
  const [saveStatus, setSaveStatus] = useState('idle');
  const loaded = useRef(false);
  const offset = useRef(0);
  const answersRef = useRef({});
  const dirty = useRef(new Set());
  const saving = useRef(false);
  const finished = useRef(false);

  useEffect(() => {
    if (q.data && !loaded.current) {
      loaded.current = true;
      offset.current = new Date(q.data.serverNow).getTime() - Date.now();
      answersRef.current = q.data.answers || {};
      setAnswers(answersRef.current);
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

  // Sends the answers changed since the last save, one request at a time
  const save = useCallback(async () => {
    if (saving.current || finished.current || !dirty.current.size) return;
    saving.current = true;
    const keys = [...dirty.current];
    setSaveStatus('saving');
    try {
      await api.put(`/practice/${id}/answers`, { answers: Object.fromEntries(keys.map((k) => [k, answersRef.current[k] || null])) });
      keys.forEach((k) => dirty.current.delete(k));
      setSaveStatus('saved');
      setLastSavedAt(new Date());
    } catch (err) {
      const code = errorCode(err);
      if (code === 'TIME_UP' || code === 'ALREADY_SUBMITTED') {
        toast.info('Time is up. Here is how you did.');
        goSummary();
      } else {
        setSaveStatus(err.response ? 'error' : 'offline');
      }
    } finally {
      saving.current = false;
    }
    // Answers chosen while this save was on its way go next
    if (dirty.current.size && !finished.current) setTimeout(save, 300);
  }, [id, goSummary]);

  // Retry unsaved answers (e.g. after a lost connection)
  useEffect(() => {
    const t = setInterval(save, 15000);
    return () => clearInterval(t);
  }, [save]);

  const onAnswer = useCallback(
    (qid, key) => {
      if (finished.current) return;
      const next = { ...answersRef.current };
      if (key) next[qid] = key;
      else delete next[qid];
      answersRef.current = next;
      dirty.current.add(qid);
      setAnswers(next);
      save();
    },
    [save]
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
        // Every answer goes with the submission, so none is lost if a save had not gone through yet
        const nulls = Object.fromEntries([...dirty.current].filter((k) => !answersRef.current[k]).map((k) => [k, null]));
        await api.post(`/practice/${id}/submit`, { answers: { ...answersRef.current, ...nulls } });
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
      expiresAt={q.data.expiresAt}
      startedAt={q.data.startedAt}
      offsetMs={offset.current}
      initialIndex={initialIndex}
      onAnswer={onAnswer}
      onToggleFlag={onToggleFlag}
      onSubmit={() => finish()}
      onTimeUp={onTimeUp}
      submitting={submitting}
      saveStatus={saveStatus}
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
