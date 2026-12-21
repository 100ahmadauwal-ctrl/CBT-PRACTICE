import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api, errorCode, errorMessage } from '../../lib/api';
import { PageHeader, Button, Checkbox, Alert, ErrorState, SkeletonLines, Panel } from '../../components/ui';
import { formatDuration } from '../../lib/format';
import { PaperYears, yearsPayload } from '../../components/PaperYears';

// JAMB format: 60 Use of English questions, 40 for each other subject; 2 hours for 180 questions (40 seconds each)
const SECONDS_PER_QUESTION = 40;
const jambCount = (s) => (s.isCompulsory || s.code === 'ENG' ? 60 : 40);

export default function Mock() {
  const navigate = useNavigate();
  const meta = useQuery({ queryKey: ['practice', 'meta'], queryFn: () => api.get('/practice/meta').then((r) => r.data) });
  const [selected, setSelected] = useState([]);
  // Past-paper year of each subject ('' = mixed years)
  const [years, setYears] = useState({});
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (meta.data) setSelected(meta.data.subjects.filter((s) => s.hasQuestions).map((s) => s._id));
  }, [meta.data]);

  if (meta.isLoading) return <SkeletonLines lines={6} />;
  if (meta.isError) return <ErrorState message={errorMessage(meta.error)} onRetry={meta.refetch} />;
  const subjects = meta.data.subjects;
  const total = subjects.filter((s) => selected.includes(s._id)).reduce((n, s) => n + jambCount(s), 0);
  const minutes = Math.max(5, Math.ceil((total * SECONDS_PER_QUESTION) / 60));

  const start = async (e) => {
    e.preventDefault();
    if (!selected.length) {
      setError({ message: 'Choose at least one subject.' });
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const chosen = subjects.filter((s) => selected.includes(s._id));
      const { data } = await api.post('/practice', { mode: 'mock', subjectIds: selected, years: yearsPayload(chosen, years) });
      try {
        await document.documentElement.requestFullscreen?.();
      } catch (err) {
        /* optional */
      }
      navigate(`/mock/${data._id}`, { state: data });
    } catch (err) {
      setError({ message: errorMessage(err), code: errorCode(err) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="max-w-3xl">
      <PageHeader
        title="Mock exam"
        description="Practise under exam conditions with a timer, just like the real JAMB CBT. You get your score and the answers as soon as you finish."
      />
      {error && (
        <Alert tone="warning" className="mb-5" action={error.code === 'SUBSCRIPTION_REQUIRED' && <Link to="/student/subscription">Go to Subscription</Link>}>
          {error.message}
        </Alert>
      )}
      <form onSubmit={start} className="space-y-5">
        <Panel title="Subjects">
          <div className="space-y-3">
            {subjects.map((s) => (
              <Checkbox
                key={s._id}
                checked={selected.includes(s._id)}
                onChange={(e) => setSelected((list) => (e.target.checked ? [...list, s._id] : list.filter((x) => x !== s._id)))}
                label={`${s.name}: ${jambCount(s)} questions`}
                description={s.hasQuestions ? undefined : 'No practice questions yet'}
                disabled={!s.hasQuestions}
              />
            ))}
          </div>
        </Panel>
        {selected.length > 0 && (
          <Panel title="Past paper" description="Write the questions of one JAMB year, or mix questions from every year.">
            <PaperYears
              subjects={subjects.filter((s) => selected.includes(s._id))}
              years={years}
              onChange={setYears}
              lengthOf={jambCount}
            />
          </Panel>
        )}
        <Panel title="Length">
          <p>
            Like the real exam: 60 Use of English questions and 40 for each other subject. Each subject is scored out of 100, so four subjects give a
            score out of 400.
          </p>
          <p className="mt-3">
            <strong>{total}</strong> questions in total. Time allowed: <strong>{formatDuration(minutes)}</strong>.
          </p>
        </Panel>
        <Button type="submit" size="lg" loading={busy}>
          Start mock exam
        </Button>
      </form>
    </div>
  );
}
