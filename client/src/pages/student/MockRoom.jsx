import { useCallback, useEffect, useRef, useState } from 'react';
import { Navigate, useLocation, useNavigate, useParams, Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api, errorCode, errorMessage } from '../../lib/api';
import { useAuth } from '../../store/auth';
import { toast } from '../../store/ui';
import { useSchool } from '../../hooks/useCommon';
import { CbtInterface } from '../../components/CbtInterface';
import { Alert } from '../../components/ui';
import { FullPageLoader } from '../../routes/guards';

export default function MockRoom() {
  const { id } = useParams();
  const { state } = useLocation();
  const navigate = useNavigate();
  const user = useAuth((s) => s.user);
  const { data: school } = useSchool();
  const q = useQuery({
    queryKey: ['practice', id],
    queryFn: () => api.get(`/practice/${id}`).then((r) => r.data),
    initialData: state && state._id === id ? state : undefined,
    staleTime: Infinity,
    refetchOnMount: 'always',
  });
  const [answers, setAnswers] = useState({});
  const [flagged, setFlagged] = useState([]);
  const [submitting, setSubmitting] = useState(false);
  const [saveStatus, setSaveStatus] = useState('idle');
  const [lastSavedAt, setLastSavedAt] = useState(null);
  const answersRef = useRef({});
  const dirty = useRef(new Set());
  const loaded = useRef(false);
  const offset = useRef(0);

  useEffect(() => {
    if (q.data && !loaded.current) {
      loaded.current = true;
      offset.current = new Date(q.data.serverNow).getTime() - Date.now();
      answersRef.current = q.data.answers || {};
      setAnswers(answersRef.current);
    }
  }, [q.data]);

  const finish = useCallback(
    async (auto = false) => {
      setSubmitting(true);
      try {
        const nulls = Object.fromEntries([...dirty.current].filter((k) => !answersRef.current[k]).map((k) => [k, null]));
        await api.post(`/practice/${id}/submit`, { answers: { ...answersRef.current, ...nulls } });
        try {
          if (document.fullscreenElement) await document.exitFullscreen();
        } catch (e) {
          /* ignore */
        }
        navigate(`/student/mock/${id}/result`, { replace: true });
      } catch (err) {
        toast.error(errorMessage(err));
        if (auto) setTimeout(() => finish(true), 5000);
      } finally {
        setSubmitting(false);
      }
    },
    [id, navigate]
  );

  // Save mock answers every 15 seconds so a refresh does not lose them
  useEffect(() => {
    const t = setInterval(async () => {
      if (!dirty.current.size) return;
      const keys = [...dirty.current];
      setSaveStatus('saving');
      try {
        await api.put(`/practice/${id}/answers`, { answers: Object.fromEntries(keys.map((k) => [k, answersRef.current[k] || null])) });
        keys.forEach((k) => dirty.current.delete(k));
        setSaveStatus('saved');
        setLastSavedAt(new Date());
      } catch (err) {
        if (errorCode(err) === 'TIME_UP' || errorCode(err) === 'ALREADY_SUBMITTED') navigate(`/student/mock/${id}/result`, { replace: true });
        else setSaveStatus(err.response ? 'error' : 'offline');
      }
    }, 15000);
    return () => clearInterval(t);
  }, [id, navigate]);

  const onAnswer = useCallback((qid, key) => {
    const next = { ...answersRef.current };
    if (key) next[qid] = key;
    else delete next[qid];
    answersRef.current = next;
    dirty.current.add(qid);
    setAnswers(next);
  }, []);

  const onToggleFlag = useCallback((qid) => setFlagged((f) => (f.includes(qid) ? f.filter((x) => x !== qid) : [...f, qid])), []);

  if (q.isLoading) return <FullPageLoader label="Opening your mock exam…" />;
  if (q.isError) {
    return (
      <div className="max-w-xl mx-auto px-4 py-16">
        <Alert tone="danger" title="The mock exam could not be opened" action={<Link to="/student/mock">Back</Link>}>
          {errorMessage(q.error)}
        </Alert>
      </div>
    );
  }
  if (q.data.status === 'submitted') return <Navigate to={`/student/mock/${id}/result`} replace />;

  return (
    <CbtInterface
      schoolName={school?.schoolName}
      title="Mock exam"
      candidate={user}
      subjects={q.data.subjects}
      questions={q.data.questions}
      answers={answers}
      flagged={flagged}
      expiresAt={q.data.expiresAt}
      offsetMs={offset.current}
      onAnswer={onAnswer}
      onToggleFlag={onToggleFlag}
      onSubmit={() => finish(false)}
      onTimeUp={() => {
        toast.info('Time is up. Marking your mock exam…');
        finish(true);
      }}
      submitting={submitting}
      saveStatus={saveStatus}
      lastSavedAt={lastSavedAt}
    />
  );
}
