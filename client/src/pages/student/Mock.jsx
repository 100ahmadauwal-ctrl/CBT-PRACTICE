import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api, errorCode, errorMessage } from '../../lib/api';
import { PageHeader, Button, Field, Select, Checkbox, Alert, ErrorState, SkeletonLines, Panel } from '../../components/ui';
import { formatDuration } from '../../lib/format';

// JAMB allows 2 hours for 180 questions: 40 seconds per question
const SECONDS_PER_QUESTION = 40;

export default function Mock() {
  const navigate = useNavigate();
  const meta = useQuery({ queryKey: ['practice', 'meta'], queryFn: () => api.get('/practice/meta').then((r) => r.data) });
  const [selected, setSelected] = useState([]);
  const [count, setCount] = useState('20');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (meta.data) setSelected(meta.data.subjects.map((s) => s._id));
  }, [meta.data]);

  if (meta.isLoading) return <SkeletonLines lines={6} />;
  if (meta.isError) return <ErrorState message={errorMessage(meta.error)} onRetry={meta.refetch} />;
  const subjects = meta.data.subjects;
  const total = selected.length * Number(count);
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
      const { data } = await api.post('/practice', { mode: 'mock', subjectIds: selected, count: Number(count), durationMinutes: minutes });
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
                label={s.name}
                description={`${s.questionCount} questions in the bank`}
              />
            ))}
          </div>
        </Panel>
        <Panel title="Length">
          <Field label="Questions per subject" required className="max-w-xs">
            <Select value={count} onChange={(e) => setCount(e.target.value)}>
              <option value="10">10 (short practice)</option>
              <option value="20">20</option>
              <option value="40">40 (JAMB length for most subjects)</option>
              <option value="60">60 (JAMB length for Use of English)</option>
            </Select>
          </Field>
          <p className="mt-4">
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
