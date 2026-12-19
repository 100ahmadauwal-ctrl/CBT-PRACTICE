import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { api, errorCode, errorMessage } from '../../lib/api';
import { useAuth } from '../../store/auth';
import { toast } from '../../store/ui';
import { useOnline, useSchool } from '../../hooks/useCommon';
import { CbtInterface } from '../../components/CbtInterface';
import { Button, Modal, Alert } from '../../components/ui';
import { FullPageLoader } from '../../routes/guards';

const SAVE_EVERY_MS = 8000;

async function leaveFullscreen() {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
  } catch (e) {
    /* ignore */
  }
}

/**
 * A set exam. The server owns the timer and the answers; this page keeps a copy in
 * localStorage so nothing is lost on a refresh or while the network is down.
 */
export default function ExamRoom() {
  const { examId } = useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const user = useAuth((s) => s.user);
  const { data: school } = useSchool();
  const online = useOnline();

  const [session, setSession] = useState(null);
  const [phase, setPhase] = useState('loading'); // loading | ready | error | replaced
  const [error, setError] = useState('');
  const [answers, setAnswers] = useState({});
  const [flagged, setFlagged] = useState([]);
  const [saveStatus, setSaveStatus] = useState('idle');
  const [lastSavedAt, setLastSavedAt] = useState(null);
  const [warning, setWarning] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  const started = useRef(false);
  const sessionRef = useRef(null);
  const answersRef = useRef({});
  const flaggedRef = useRef([]);
  const dirty = useRef(new Set());
  const flagsDirty = useRef(false);
  const saving = useRef(false);
  const finished = useRef(false);

  const storageKey = (attemptId) => `cbt:attempt:${attemptId}`;

  const persist = useCallback(() => {
    const s = sessionRef.current;
    if (!s) return;
    try {
      localStorage.setItem(
        storageKey(s.attemptId),
        JSON.stringify({ answers: answersRef.current, flagged: flaggedRef.current, dirty: [...dirty.current], flagsDirty: flagsDirty.current })
      );
    } catch (e) {
      /* storage full or private mode: the server copy is still there */
    }
  }, []);

  const goSubmitted = useCallback(
    (result) => {
      finished.current = true;
      if (sessionRef.current) localStorage.removeItem(storageKey(sessionRef.current.attemptId));
      leaveFullscreen();
      qc.invalidateQueries({ queryKey: ['student'] });
      navigate(`/student/exams/${examId}/submitted`, { replace: true, state: result });
    },
    [examId, navigate, qc]
  );

  // Start or resume
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    api
      .post(`/student/exams/${examId}/start`)
      .then(({ data }) => {
        const offset = new Date(data.serverNow).getTime() - Date.now();
        let merged = { ...data.answers };
        let flags = data.flagged;
        try {
          const saved = JSON.parse(localStorage.getItem(storageKey(data.attemptId)) || 'null');
          // Answers given while offline that never reached the server
          saved?.dirty?.forEach((qid) => {
            if (saved.answers[qid]) merged[qid] = saved.answers[qid];
            else delete merged[qid];
            dirty.current.add(qid);
          });
          if (saved?.flagsDirty) {
            flags = saved.flagged;
            flagsDirty.current = true;
          }
        } catch (e) {
          /* ignore broken local data */
        }
        sessionRef.current = { ...data, offset };
        answersRef.current = merged;
        flaggedRef.current = flags;
        setSession({ ...data, offset });
        setAnswers(merged);
        setFlagged(flags);
        setPhase('ready');
      })
      .catch((err) => {
        const code = errorCode(err);
        if (code === 'ALREADY_SUBMITTED' || code === 'TIME_UP') {
          goSubmitted(null);
          return;
        }
        setError(errorMessage(err, 'The exam could not be opened.'));
        setPhase('error');
      });
  }, [examId, goSubmitted]);

  const save = useCallback(
    async ({ beacon = false } = {}) => {
      const s = sessionRef.current;
      if (!s || finished.current) return;
      if (!dirty.current.size && !flagsDirty.current) return;
      const keys = [...dirty.current];
      const payload = {
        sessionId: s.sessionId,
        answers: Object.fromEntries(keys.map((k) => [k, answersRef.current[k] || null])),
        flagged: flaggedRef.current,
      };
      if (beacon) {
        if (navigator.sendBeacon) {
          navigator.sendBeacon(`/api/student/attempts/${s.attemptId}/answers`, new Blob([JSON.stringify(payload)], { type: 'application/json' }));
        }
        return;
      }
      if (saving.current) return;
      saving.current = true;
      setSaveStatus('saving');
      const sentFlags = JSON.stringify(payload.flagged);
      try {
        await api.put(`/student/attempts/${s.attemptId}/answers`, payload);
        keys.forEach((k) => {
          if ((answersRef.current[k] || null) === payload.answers[k]) dirty.current.delete(k);
        });
        if (JSON.stringify(flaggedRef.current) === sentFlags) flagsDirty.current = false;
        persist();
        setSaveStatus('saved');
        setLastSavedAt(new Date());
      } catch (err) {
        const code = errorCode(err);
        if (code === 'SESSION_REPLACED') {
          finished.current = true;
          setPhase('replaced');
        } else if (code === 'TIME_UP' || code === 'ALREADY_SUBMITTED') {
          toast.info('Time is up. Your answers have been submitted.');
          goSubmitted(null);
        } else {
          setSaveStatus(err.response ? 'error' : 'offline');
        }
      } finally {
        saving.current = false;
      }
    },
    [persist, goSubmitted]
  );

  // Autosave on a timer and as soon as the connection returns
  useEffect(() => {
    if (phase !== 'ready') return undefined;
    const t = setInterval(() => save(), SAVE_EVERY_MS);
    return () => clearInterval(t);
  }, [phase, save]);
  useEffect(() => {
    if (online && phase === 'ready') save();
  }, [online, phase, save]);

  // Anti-cheating: record leaving the tab or full screen, and warn the student
  useEffect(() => {
    if (phase !== 'ready') return undefined;
    const logEvent = (type) => {
      const s = sessionRef.current;
      if (!s || finished.current) return;
      api.post(`/student/attempts/${s.attemptId}/events`, { sessionId: s.sessionId, type }).catch(() => {});
    };
    const onVisibility = () => {
      if (document.visibilityState === 'hidden' && !finished.current) {
        save({ beacon: true });
        logEvent('tab_hidden');
        setWarning('tab');
      }
    };
    const onFullscreen = () => {
      if (!document.fullscreenElement && !finished.current) {
        logEvent('fullscreen_exit');
        setWarning('fullscreen');
      }
    };
    const onPageHide = () => save({ beacon: true });
    const onBeforeUnload = (e) => {
      if (!finished.current && dirty.current.size) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    document.addEventListener('fullscreenchange', onFullscreen);
    window.addEventListener('pagehide', onPageHide);
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      document.removeEventListener('fullscreenchange', onFullscreen);
      window.removeEventListener('pagehide', onPageHide);
      window.removeEventListener('beforeunload', onBeforeUnload);
    };
  }, [phase, save]);

  const onAnswer = useCallback(
    (qid, key) => {
      const next = { ...answersRef.current };
      if (key) next[qid] = key;
      else delete next[qid];
      answersRef.current = next;
      dirty.current.add(qid);
      setAnswers(next);
      persist();
    },
    [persist]
  );

  const onToggleFlag = useCallback(
    (qid) => {
      const set = new Set(flaggedRef.current);
      if (set.has(qid)) set.delete(qid);
      else set.add(qid);
      flaggedRef.current = [...set];
      flagsDirty.current = true;
      setFlagged(flaggedRef.current);
      persist();
    },
    [persist]
  );

  const submit = useCallback(
    async ({ auto = false } = {}) => {
      const s = sessionRef.current;
      if (!s || finished.current) return;
      setSubmitting(true);
      const nulls = Object.fromEntries([...dirty.current].filter((k) => !answersRef.current[k]).map((k) => [k, null]));
      try {
        const { data } = await api.post(`/student/attempts/${s.attemptId}/submit`, {
          sessionId: s.sessionId,
          answers: { ...answersRef.current, ...nulls },
          flagged: flaggedRef.current,
        });
        goSubmitted(data);
      } catch (err) {
        const code = errorCode(err);
        if (code === 'TIME_UP' || code === 'ALREADY_SUBMITTED') goSubmitted(null);
        else if (code === 'SESSION_REPLACED') {
          finished.current = true;
          setPhase('replaced');
        } else {
          toast.error(`${errorMessage(err)} Your answers are safe. ${auto ? 'Trying again…' : 'Please try again.'}`);
          if (auto) setTimeout(() => submit({ auto: true }), 5000);
        }
      } finally {
        setSubmitting(false);
      }
    },
    [goSubmitted]
  );

  const onTimeUp = useCallback(() => {
    toast.info('Time is up. Submitting your answers…');
    submit({ auto: true });
  }, [submit]);

  if (phase === 'loading') return <FullPageLoader label="Opening your exam…" />;

  if (phase === 'error') {
    return (
      <div className="max-w-xl mx-auto px-4 py-16">
        <Alert tone="danger" title="The exam could not be opened" action={<Link to={`/student/exams/${examId}`}>Back to the exam page</Link>}>
          {error}
        </Alert>
      </div>
    );
  }

  if (phase === 'replaced') {
    return (
      <div className="max-w-xl mx-auto px-4 py-16 space-y-4">
        <Alert tone="warning" title="This exam is open somewhere else">
          Your exam was opened on another computer or browser tab, so this screen has stopped. Your saved answers are safe and your time is still running.
        </Alert>
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => window.location.reload()}>Continue on this computer</Button>
          <Button variant="secondary" onClick={() => navigate('/student')}>
            Go to my home page
          </Button>
        </div>
      </div>
    );
  }

  return (
    <>
      <CbtInterface
        schoolName={school?.schoolName}
        title={session.title}
        candidate={user}
        subjects={session.subjects}
        questions={session.questions}
        answers={answers}
        flagged={flagged}
        expiresAt={session.expiresAt}
        offsetMs={session.offset}
        onAnswer={onAnswer}
        onToggleFlag={onToggleFlag}
        onSubmit={() => submit()}
        onTimeUp={onTimeUp}
        submitting={submitting}
        saveStatus={!online ? 'offline' : saveStatus}
        lastSavedAt={lastSavedAt}
        banner={
          !online && (
            <div role="status" className="bg-warning-soft border-b border-warning/40 text-center px-4 py-2 font-semibold">
              You are offline. Keep answering: your answers are kept on this computer and will be sent when the connection returns.
            </div>
          )
        }
      />
      <Modal
        open={Boolean(warning)}
        onClose={() => setWarning(null)}
        title={warning === 'fullscreen' ? 'You left full screen' : 'You left the exam screen'}
        footer={
          <Button
            data-autofocus
            onClick={async () => {
              if (warning === 'fullscreen') {
                try {
                  await document.documentElement.requestFullscreen?.();
                } catch (e) {
                  /* not supported */
                }
              }
              setWarning(null);
            }}
          >
            Return to my exam
          </Button>
        }
      >
        <p>
          Please stay on the exam screen until you submit. Leaving it has been recorded, and the exam officer can see how many times it happened.
        </p>
      </Modal>
    </>
  );
}
