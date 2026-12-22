import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api, errorCode, errorMessage } from '../../lib/api';
import { PageHeader, Button, Field, Select, Checkbox, Alert, ErrorState, SkeletonLines, Panel, EmptyState } from '../../components/ui';
import { formatDuration } from '../../lib/format';
import { PaperYears, yearsPayload } from '../../components/PaperYears';

// JAMB length: 60 Use of English questions, 40 for every other subject
const jambCount = (s) => (s.isCompulsory || s.code === 'ENG' ? 60 : 40);

export default function Practice() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const meta = useQuery({ queryKey: ['practice', 'meta'], queryFn: () => api.get('/practice/meta').then((r) => r.data) });
  const [selected, setSelected] = useState(params.get('subject') ? [params.get('subject')] : []);
  const [form, setForm] = useState({ topicId: params.get('topic') || '', year: '', count: 'jamb', timed: false });
  // Past-paper year of each subject when several are practised together ('' = mixed years)
  const [years, setYears] = useState({});
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const first = meta.data?.subjects.find((s) => s.hasQuestions);
    if (first && !selected.length) setSelected([first._id]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [meta.data]);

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

  const chosen = subjects.filter((s) => selected.includes(s._id));
  // Topic and year filters only make sense for one subject
  const single = chosen.length === 1 ? chosen[0] : null;
  const total = chosen.reduce((n, s) => n + (form.count === 'jamb' ? jambCount(s) : Number(form.count)), 0);
  const toggle = (id, on) => {
    setSelected((list) => (on ? [...list, id] : list.filter((x) => x !== id)));
    setForm((f) => ({ ...f, topicId: '', year: '' }));
  };

  const start = async (e) => {
    e.preventDefault();
    if (!chosen.length) {
      setError({ message: 'Choose at least one subject.' });
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const { data } = await api.post('/practice', {
        mode: 'practice',
        subjectIds: chosen.map((s) => s._id),
        topicId: (single && form.topicId) || undefined,
        year: (single && form.year) || undefined,
        years: single ? undefined : yearsPayload(chosen, years),
        ...(form.count === 'jamb' ? { jamb: true } : { count: Number(form.count) }),
        timed: form.timed,
      });
      navigate(`/practice/${data._id}`, { state: data });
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
        description="Practise on the same screen as the real JAMB CBT exam. When you finish, you see your score and the correction of every question."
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
        <Panel title="1. Choose your subjects" description="Pick one subject, or several to practise them together." className="mb-5">
          <div className="grid gap-3 sm:grid-cols-2">
            {subjects.map((s) => (
              <Checkbox
                key={s._id}
                checked={selected.includes(s._id)}
                onChange={(e) => toggle(s._id, e.target.checked)}
                label={s.name}
                description={s.hasQuestions ? undefined : 'No practice questions yet'}
                disabled={!s.hasQuestions}
              />
            ))}
          </div>
        </Panel>
        <Panel title="2. Choose what to practise" className="mb-5">
          <div className="grid gap-4 sm:grid-cols-3">
            {single && (
              <>
                <Field label="Topic" required>
                  <Select value={form.topicId} onChange={(e) => setForm({ ...form, topicId: e.target.value })}>
                    <option value="">All topics</option>
                    {single.topics.map((t) => (
                      <option key={t._id} value={t._id}>
                        {t.name}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="Year" required>
                  <Select value={form.year} onChange={(e) => setForm({ ...form, year: e.target.value })}>
                    <option value="">Any year</option>
                    {single.years.map((y) => (
                      <option key={y.year} value={y.year}>
                        {y.year}
                      </option>
                    ))}
                  </Select>
                </Field>
              </>
            )}
            {chosen.length > 1 && (
              <div className="sm:col-span-3">
                <PaperYears subjects={chosen} years={years} onChange={setYears} />
              </div>
            )}
            <Field label={chosen.length > 1 ? 'Questions per subject' : 'Number of questions'} required>
              <Select value={form.count} onChange={(e) => setForm({ ...form, count: e.target.value })}>
                <option value="jamb">JAMB standard (English 60, others 40)</option>
                {['10', '20', '30', '40'].map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Timer" required>
              <Select value={form.timed ? 'timed' : 'free'} onChange={(e) => setForm({ ...form, timed: e.target.value === 'timed' })}>
                <option value="free">No time limit</option>
                <option value="timed">JAMB time ({formatDuration(Math.max(5, Math.ceil((total * 40) / 60)))})</option>
              </Select>
            </Field>
          </div>
          <p className="mt-3 text-[0.9375rem] text-ink-muted">
            {chosen.length > 1
              ? `${chosen.length} subjects, up to ${total} questions in all. To practise one topic, choose a single subject.`
              : `Up to ${total} questions.`}
          </p>
          <p className="mt-2 text-[0.9375rem] text-ink-muted">
            Practice uses the same screen as the real exam: subject tabs, the question grid, the calculator and the keyboard keys. You can change your answers
            until you finish; then your practice is marked and you see your score, the correct answers and their explanations.
            {form.timed ? ' With JAMB time, it is submitted and marked automatically when the time runs out.' : ''}
          </p>
        </Panel>
        <Button type="submit" size="lg" loading={busy} disabled={!chosen.length}>
          Start practice
        </Button>
      </form>
    </div>
  );
}
