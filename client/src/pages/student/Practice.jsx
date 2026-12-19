import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api, errorCode, errorMessage } from '../../lib/api';
import { PageHeader, Button, Field, Select, RadioGroup, Alert, ErrorState, SkeletonLines, Panel, EmptyState } from '../../components/ui';

export default function Practice() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const meta = useQuery({ queryKey: ['practice', 'meta'], queryFn: () => api.get('/practice/meta').then((r) => r.data) });
  const [form, setForm] = useState({ subjectId: params.get('subject') || '', topicId: params.get('topic') || '', year: '', count: '20' });
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (meta.data && !form.subjectId && meta.data.subjects[0]) setForm((f) => ({ ...f, subjectId: meta.data.subjects[0]._id }));
  }, [meta.data, form.subjectId]);

  if (meta.isLoading) return <SkeletonLines lines={6} />;
  if (meta.isError) return <ErrorState message={errorMessage(meta.error)} onRetry={meta.refetch} />;
  const subjects = meta.data.subjects;
  if (!subjects.length) {
    return (
      <div>
        <PageHeader title="Practice questions" />
        <EmptyState title="You have no subjects yet.">The school has not given you your subject combination. Please see the exam officer.</EmptyState>
      </div>
    );
  }
  const subject = subjects.find((s) => s._id === form.subjectId) || subjects[0];

  const start = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const { data } = await api.post('/practice', {
        mode: 'practice',
        subjectId: subject._id,
        topicId: form.topicId || undefined,
        year: form.year || undefined,
        count: Number(form.count),
      });
      navigate(`/student/practice/${data._id}`, { state: data });
    } catch (err) {
      setError({ message: errorMessage(err), code: errorCode(err) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="max-w-3xl">
      <PageHeader
        title="Practice questions"
        description="Answer one question at a time. You will see straight away if you are right, with an explanation."
      />
      {error && (
        <Alert
          tone={error.code === 'SUBSCRIPTION_REQUIRED' ? 'warning' : 'danger'}
          className="mb-5"
          action={error.code === 'SUBSCRIPTION_REQUIRED' && <Link to="/student/subscription">Go to Subscription</Link>}
        >
          {error.message}
        </Alert>
      )}
      <form onSubmit={start}>
        <Panel title="1. Choose a subject" className="mb-5">
          <RadioGroup
            name="subject"
            value={subject._id}
            onChange={(v) => setForm({ ...form, subjectId: v, topicId: '', year: '' })}
            options={subjects.map((s) => ({ value: s._id, label: s.name, description: `${s.questionCount} questions available` }))}
            className="grid gap-2 sm:grid-cols-2 space-y-0"
          />
        </Panel>
        <Panel title="2. Choose what to practise" className="mb-5">
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Topic" required>
              <Select value={form.topicId} onChange={(e) => setForm({ ...form, topicId: e.target.value })}>
                <option value="">All topics</option>
                {subject.topics.map((t) => (
                  <option key={t._id} value={t._id}>
                    {t.name} ({t.questionCount})
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Year" required>
              <Select value={form.year} onChange={(e) => setForm({ ...form, year: e.target.value })}>
                <option value="">Any year</option>
                {subject.years.map((y) => (
                  <option key={y.year} value={y.year}>
                    {y.year} ({y.questionCount})
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Number of questions" required>
              <Select value={form.count} onChange={(e) => setForm({ ...form, count: e.target.value })}>
                {['10', '20', '30', '40'].map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <p className="mt-3 text-[0.9375rem] text-ink-muted">If there are fewer questions than you asked for, you will get all that are available.</p>
        </Panel>
        <Button type="submit" size="lg" loading={busy}>
          Start practice
        </Button>
      </form>
    </div>
  );
}
