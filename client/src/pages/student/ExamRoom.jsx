import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { api, errorCode, errorMessage } from '../../lib/api';
import { useAuth } from '../../store/auth';
import { toast } from '../../store/ui';
import { useOnline, useSchool } from '../../hooks/useCommon';
import { CbtInterface } from '../../components/CbtInterface';
import { ExamProctor } from '../../components/ExamProctor';
import { currentMedia, mediaErrorMessage, mediaSupported, startMedia, stopMedia } from '../../lib/proctor';
import { Button, Alert } from '../../components/ui';
import { FullPageLoader } from '../../routes/guards';

const SAVE_EVERY_MS = 8000;
// How often the exam room checks whether the administrator turned the camera or the recording on or off
const RULES_EVERY_MS = 15000;
// The same kind of warning within this time counts once (e.g. a window switch also hides the tab)
const EVENT_GAP_MS = 2000;

const fullscreenSupported = () => Boolean(document.fullscreenEnabled && document.documentElement.requestFullscreen);
const codeKey = (examId) => `cbt:code:${examId}`;
// What this exam watches with: { video, audio }
const mediaWanted = (rules = {}) => ({ video: Boolean(rules.requireCamera), audio: Boolean(rules.monitorNoise) });
const needsMedia = (rules) => {
  const w = mediaWanted(rules);
  return w.video || w.audio;
};

const SHIELD_TEXT = {
  start: { title: 'Your exam is ready', body: 'The questions open in full screen. Stay in full screen until you submit.', button: 'Start in full screen' },
  camera: {
    title: 'Turn on your camera and microphone',
    body: 'This exam is supervised through your camera and microphone. The questions stay hidden until they are on. Keep your face clearly visible and stay quiet.',
    button: 'Turn on camera and microphone',
  },
  fullscreen: { title: 'You left full screen', body: 'The questions are hidden until you return to full screen.', button: 'Return to full screen' },
  away: { title: 'You left the exam screen', body: 'Stay on the exam screen until you submit. Switching to other apps, tabs or windows is not allowed.', button: 'Return to my exam' },
  action: { title: 'That is not allowed during the exam', body: 'Copying, pasting, printing, screenshots and developer tools are blocked during the exam.', button: 'Return to my exam' },
};

/** Covers the whole exam (so nothing can be read or captured) until the student returns. */
function Shield({ reason, violations, maxViolations, onReturn, mediaError }) {
  const t = SHIELD_TEXT[reason];
  return (
    <div role="alertdialog" aria-modal="true" aria-labelledby="shield-title" className="fixed inset-0 z-[80] bg-page flex items-center justify-center p-5">
      <div className="max-w-md w-full bg-surface border border-line rounded p-6 space-y-4 text-center">
        <h2 id="shield-title" className="text-xl">{t.title}</h2>
        <p>{t.body}</p>
        {mediaError && (reason === 'camera' || reason === 'start') && <p className="font-semibold text-danger">{mediaError}</p>}
        {reason !== 'start' && violations > 0 && (
          <p className={violations >= maxViolations - 1 && maxViolations > 0 ? 'font-semibold text-danger' : 'font-semibold text-warning'}>
            {maxViolations > 0
              ? `Warning ${violations} of ${maxViolations}. At ${maxViolations} warnings your exam is submitted automatically.`
              : `Warning ${violations}. Every warning is recorded and the exam officer can see it.`}
          </p>
        )}
        <p className="text-[0.875rem] text-ink-muted">Your answers are saved and the timer keeps running.</p>
        <Button size="lg" block data-autofocus onClick={onReturn}>
          {t.button}
        </Button>
      </div>
    </div>
  );
}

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
  const [shield, setShield] = useState(null); // null | start | camera | fullscreen | away | action
  const [media, setMedia] = useState(null); // camera/microphone stream while supervised
  const [mediaError, setMediaError] = useState('');
  const [warningTick, setWarningTick] = useState(0);
  const [violations, setViolations] = useState(0);
  const lastEvent = useRef({});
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
      stopMedia();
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
      .post(`/student/exams/${examId}/start`, { accessCode: sessionStorage.getItem(codeKey(examId)) || undefined })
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
        setViolations(data.violations || 0);
        const needStart = data.rules?.requireFullscreen && fullscreenSupported() && !document.fullscreenElement;
        if (needStart) setShield('start');
        setPhase('ready');
        if (needsMedia(data.rules)) {
          const want = mediaWanted(data.rules);
          if (!mediaSupported()) {
            setMediaError('This browser cannot use the camera or microphone. Open the exam in an up-to-date Chrome, Edge, Firefox or Safari.');
            if (!needStart) setShield('camera');
          } else {
            // Usually already allowed on the instructions page, so this does not ask again
            startMedia(want)
              .then(setMedia)
              .catch((e) => {
                setMediaError(mediaErrorMessage(e, want));
                if (!needStart) setShield('camera');
              });
          }
        }
      })
      .catch((err) => {
        const code = errorCode(err);
        if (code === 'ALREADY_SUBMITTED' || code === 'TIME_UP') {
          goSubmitted(null);
          return;
        }
        if (code === 'ACCESS_CODE') {
          sessionStorage.removeItem(codeKey(examId));
          leaveFullscreen();
          navigate(`/student/exams/${examId}`, { replace: true, state: { codeError: errorMessage(err) } });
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

  // The administrator can turn the camera or the noise recording on or off while students write:
  // follow the change, stopping (or starting) the camera and microphone to match.
  const applyRules = useCallback((next) => {
    const s = sessionRef.current;
    if (!s || finished.current) return;
    const before = mediaWanted(s.rules);
    const after = mediaWanted(next);
    sessionRef.current = { ...s, rules: { ...s.rules, ...next } };
    setSession((cur) => (cur ? { ...cur, rules: { ...cur.rules, ...next } } : cur));
    if (before.video === after.video && before.audio === after.audio) return;
    const turnedOff = [before.video && !after.video && 'camera', before.audio && !after.audio && 'noise recording'].filter(Boolean);
    if (turnedOff.length) toast.info(`The exam officer has turned off the ${turnedOff.join(' and the ')} for your exam.`);
    // A stopped stream does not count as a camera switch-off: only the student unplugging or blocking it does
    stopMedia();
    setMedia(null);
    if (!after.video && !after.audio) {
      setMediaError('');
      setShield((cur) => (cur === 'camera' ? null : cur));
      return;
    }
    if (!mediaSupported()) return;
    startMedia(after)
      .then((stream) => {
        setMedia(stream);
        setMediaError('');
      })
      .catch((e) => {
        setMediaError(mediaErrorMessage(e, after));
        setShield((cur) => (cur === 'start' ? cur : 'camera'));
      });
  }, []);

  useEffect(() => {
    if (phase !== 'ready') return undefined;
    const check = () => {
      const s = sessionRef.current;
      if (!s || finished.current || document.visibilityState !== 'visible') return;
      api
        .get(`/student/attempts/${s.attemptId}/rules`)
        .then(({ data }) => data?.rules && applyRules(data.rules))
        .catch(() => {});
    };
    const t = setInterval(check, RULES_EVERY_MS);
    return () => clearInterval(t);
  }, [phase, applyRules]);

  // Autosave on a timer and as soon as the connection returns
  useEffect(() => {
    if (phase !== 'ready') return undefined;
    const t = setInterval(() => save(), SAVE_EVERY_MS);
    return () => clearInterval(t);
  }, [phase, save]);
  useEffect(() => {
    if (online && phase === 'ready') save();
  }, [online, phase, save]);

  // Reports a malpractice event. With a reason the questions are hidden (a warning); without one it
  // is only a flag for the officer (noise, covered camera). The server submits the script at the limit.
  const logEvent = useCallback(
    (type, reason) => {
      const s = sessionRef.current;
      if (!s || finished.current) return;
      if (reason) setShield((cur) => (cur === 'start' ? cur : reason));
      const now = Date.now();
      if (now - (lastEvent.current[type] || 0) < EVENT_GAP_MS) return;
      lastEvent.current[type] = now;
      if (reason) setWarningTick((n) => n + 1);
      api
        .post(`/student/attempts/${s.attemptId}/events`, { sessionId: s.sessionId, type })
        .then(({ data }) => {
          if (data.violations) setViolations(data.violations);
          if (data.submitted && !finished.current) {
            toast.error('Your exam has been submitted because of repeated malpractice warnings.');
            goSubmitted(null);
          }
        })
        .catch(() => {});
    },
    [goSubmitted]
  );

  // Camera photos and noise recordings for the exam officer
  const uploadCapture = useCallback((blob, reason) => {
    const s = sessionRef.current;
    if (!s || finished.current) return;
    const form = new FormData();
    form.append('sessionId', s.sessionId);
    form.append('reason', reason);
    form.append('file', blob, blob.type.startsWith('image/') ? 'photo.jpg' : 'sound');
    api.post(`/student/attempts/${s.attemptId}/captures`, form).catch(() => {});
  }, []);

  // Camera or microphone switched off, unplugged or taken by another app
  const onMediaLost = useCallback(
    (kind) => {
      if (finished.current) return;
      stopMedia();
      setMedia(null);
      setMediaError(`Your ${kind} was turned off.`);
      // Leaving the page already counted as a warning; only a switch-off on the exam screen counts again
      if (document.visibilityState === 'visible') logEvent(kind === 'camera' ? 'camera_off' : 'microphone_off', 'camera');
      else setShield((cur) => (cur === 'start' ? cur : 'camera'));
    },
    [logEvent]
  );

  useEffect(() => () => stopMedia(), []);

  // Malpractice protection: hide the questions when the student leaves, block copying, printing,
  // screenshots and developer tools, and report each event.
  useEffect(() => {
    if (phase !== 'ready') return undefined;
    // Read when needed: the camera and recording rules can change during the exam
    const rulesNow = () => sessionRef.current?.rules || {};
    const needFullscreen = rulesNow().requireFullscreen && fullscreenSupported();
    document.body.classList.add('exam-protected');

    let blurTimer;
    const onVisibility = () => {
      if (document.visibilityState === 'hidden' && !finished.current) {
        clearTimeout(blurTimer);
        save({ beacon: true });
        logEvent('tab_hidden', 'away');
      } else if (document.visibilityState === 'visible' && needsMedia(rulesNow()) && !currentMedia() && mediaSupported()) {
        // Phones may stop the camera while the exam is in the background: turn it back on
        const want = mediaWanted(rulesNow());
        startMedia(want)
          .then(setMedia)
          .catch((e) => {
            setMediaError(mediaErrorMessage(e, want));
            setShield((cur) => (cur === 'start' ? cur : 'camera'));
          });
      }
    };
    // Switching to another window or app without hiding the tab (e.g. split screen, a second window)
    const onBlur = () => {
      clearTimeout(blurTimer);
      blurTimer = setTimeout(() => {
        if (document.visibilityState === 'visible' && !document.hasFocus() && !finished.current) logEvent('window_blur', 'away');
      }, 800);
    };
    const onFocus = () => clearTimeout(blurTimer);
    const onFullscreen = () => {
      if (finished.current) return;
      if (!document.fullscreenElement) {
        logEvent('fullscreen_exit', needFullscreen ? 'fullscreen' : 'away');
      } else {
        setShield((cur) => (cur === 'fullscreen' || cur === 'start' ? null : cur));
      }
    };
    const block = (e) => e.preventDefault();
    const onCopy = (e) => {
      e.preventDefault();
      logEvent('copy_attempt', 'action');
    };
    const onPaste = (e) => {
      e.preventDefault();
      logEvent('paste_attempt', 'action');
    };
    const onKeyDown = (e) => {
      const k = e.key.toLowerCase();
      const mod = e.ctrlKey || e.metaKey;
      const devtools = e.key === 'F12' || (mod && (e.shiftKey || e.altKey) && ['i', 'j', 'c'].includes(k)) || (mod && k === 'u');
      if (devtools) {
        e.preventDefault();
        logEvent('devtools', 'action');
      } else if (mod && (k === 'c' || k === 'x')) {
        e.preventDefault();
        logEvent('copy_attempt', 'action');
      } else if (mod && k === 'v') {
        e.preventDefault();
        logEvent('paste_attempt', 'action');
      } else if (mod && k === 'p') {
        e.preventDefault();
        logEvent('print_attempt', 'action');
      } else if (mod && ['a', 's', 'f', 'g'].includes(k)) {
        e.preventDefault(); // select all, save page, find: blocked without a warning
      }
    };
    const onKeyUp = (e) => {
      if (e.key === 'PrintScreen') {
        navigator.clipboard?.writeText('').catch(() => {});
        logEvent('screenshot_key', 'action');
      }
    };
    const onBeforePrint = () => logEvent('print_attempt', 'action');
    const onPageHide = () => save({ beacon: true });
    const onBeforeUnload = (e) => {
      if (!finished.current && dirty.current.size) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    const listeners = [
      [document, 'visibilitychange', onVisibility],
      [document, 'fullscreenchange', onFullscreen],
      [document, 'copy', onCopy],
      [document, 'cut', onCopy],
      [document, 'paste', onPaste],
      [document, 'contextmenu', block],
      [document, 'dragstart', block],
      [document, 'selectstart', block],
      [document, 'keydown', onKeyDown, true],
      [document, 'keyup', onKeyUp, true],
      [window, 'blur', onBlur],
      [window, 'focus', onFocus],
      [window, 'beforeprint', onBeforePrint],
      [window, 'pagehide', onPageHide],
      [window, 'beforeunload', onBeforeUnload],
    ];
    listeners.forEach(([target, type, fn, capture]) => target.addEventListener(type, fn, Boolean(capture)));
    return () => {
      clearTimeout(blurTimer);
      document.body.classList.remove('exam-protected');
      listeners.forEach(([target, type, fn, capture]) => target.removeEventListener(type, fn, Boolean(capture)));
    };
  }, [phase, save, logEvent]);

  const returnToExam = useCallback(async () => {
    const rules = sessionRef.current?.rules || {};
    if (needsMedia(rules) && !currentMedia()) {
      const want = mediaWanted(rules);
      if (!mediaSupported()) {
        toast.error('This browser cannot use the camera or microphone. Open the exam in an up-to-date Chrome, Edge, Firefox or Safari.');
        return;
      }
      try {
        setMedia(await startMedia(want));
        setMediaError('');
      } catch (e) {
        const msg = mediaErrorMessage(e, want);
        setMediaError(msg);
        toast.error(msg);
        return;
      }
    }
    if (rules.requireFullscreen && fullscreenSupported() && !document.fullscreenElement) {
      try {
        await document.documentElement.requestFullscreen();
      } catch (e) {
        toast.error('Full screen could not be opened. Press the button again.');
        return;
      }
    }
    setShield(null);
  }, []);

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
        watermark={`${user?.name || ''} · ${user?.regNumber || ''}`}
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
        headerExtra={
          media && (
            <ExamProctor
              stream={media}
              camera={mediaWanted(session.rules).video}
              microphone={mediaWanted(session.rules).audio}
              upload={uploadCapture}
              report={(type) => logEvent(type)}
              onLost={onMediaLost}
              onNotice={(m) => toast.error(m)}
              warningTick={warningTick}
            />
          )
        }
        banner={
          !online && (
            <div role="status" className="bg-warning-soft border-b border-warning/40 text-center px-4 py-2 font-semibold">
              You are offline. Keep answering: your answers are kept on this computer and will be sent when the connection returns.
            </div>
          )
        }
      />
      {shield && <Shield reason={shield} violations={violations} maxViolations={session.rules?.maxViolations ?? 0} onReturn={returnToExam} mediaError={mediaError} />}
    </>
  );
}
