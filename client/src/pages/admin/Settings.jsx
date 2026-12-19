import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Trash2, Plus, ImagePlus } from 'lucide-react';
import { api, errorMessage, fieldErrors } from '../../lib/api';
import { PageHeader, Panel, Field, Input, Checkbox, Button, Alert, SkeletonLines, ErrorState, Badge } from '../../components/ui';
import { toast } from '../../store/ui';

function toForm(s) {
  return {
    schoolName: s.schoolName || '',
    schoolShortName: s.schoolShortName || '',
    motto: s.motto || '',
    address: s.address || '',
    emailNotifications: Boolean(s.emailNotifications),
    requireSubscription: Boolean(s.requireSubscription),
    plans: (s.plans || []).map((p) => ({ ...p, naira: String(p.amountKobo / 100) })),
    examDefaults: { ...s.examDefaults },
  };
}

function Logo({ settings, onChanged }) {
  const input = useRef(null);
  const [busy, setBusy] = useState(false);
  const upload = async (file) => {
    if (!file) return;
    if (!/^image\/(png|jpe?g|webp)$/.test(file.type)) return toast.error('Choose a PNG, JPG or WebP image.');
    if (file.size > 2 * 1024 * 1024) return toast.error('Choose an image smaller than 2 MB.');
    setBusy(true);
    try {
      const body = new FormData();
      body.append('file', file);
      await api.post('/settings/logo', body);
      toast.success('The logo has been updated.');
      onChanged();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
      if (input.current) input.current.value = '';
    }
  };
  return (
    <div className="flex items-center gap-4">
      {settings.logo?.url ? (
        <img src={settings.logo.url} alt="School logo" className="h-20 w-20 object-contain border border-line rounded bg-white" />
      ) : (
        <span className="h-20 w-20 border border-dashed border-line-strong rounded inline-flex items-center justify-center text-ink-muted text-[0.875rem] text-center">No logo</span>
      )}
      <div>
        <input ref={input} type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={(e) => upload(e.target.files?.[0])} />
        <Button variant="secondary" icon={ImagePlus} loading={busy} onClick={() => input.current?.click()}>
          {settings.logo?.url ? 'Change logo' : 'Upload logo'}
        </Button>
        <p className="text-[0.875rem] text-ink-muted mt-1">A square image works best. Shown on the login page, the sidebar and result slips.</p>
      </div>
    </div>
  );
}

export default function Settings() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['settings', 'admin'], queryFn: () => api.get('/settings').then((r) => r.data) });
  const [form, setForm] = useState(null);
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (q.data && !form) setForm(toForm(q.data));
  }, [q.data, form]);

  if (q.isLoading || (q.data && !form)) return <SkeletonLines lines={10} />;
  if (q.isError) return <ErrorState message={errorMessage(q.error)} onRetry={q.refetch} />;
  const s = q.data;
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));
  const setDefault = (k, v) => setForm((f) => ({ ...f, examDefaults: { ...f.examDefaults, [k]: v } }));
  const setPlan = (i, k, v) => setForm((f) => ({ ...f, plans: f.plans.map((p, j) => (j === i ? { ...p, [k]: v } : p)) }));

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['settings'] });
  };

  const save = async (e) => {
    e.preventDefault();
    const local = {};
    if (form.schoolName.trim().length < 2) local.schoolName = 'Enter the school name.';
    form.plans.forEach((p, i) => {
      if (!/^[a-z0-9-]{2,20}$/.test(p.code)) local[`plans.${i}.code`] = '2-20 lowercase letters, numbers or dashes.';
      if (p.name.trim().length < 2) local[`plans.${i}.name`] = 'Enter a name.';
      if (!(Number(p.naira) >= 0)) local[`plans.${i}.amountKobo`] = 'Enter an amount in naira.';
      if (!(Number(p.days) >= 1 && Number(p.days) <= 730)) local[`plans.${i}.days`] = '1 to 730 days.';
    });
    const d = form.examDefaults;
    if (!(d.englishQuestions >= 1 && d.englishQuestions <= 100)) local['examDefaults.englishQuestions'] = '1 to 100.';
    if (!(d.otherQuestions >= 1 && d.otherQuestions <= 100)) local['examDefaults.otherQuestions'] = '1 to 100.';
    if (!(d.durationMinutes >= 5 && d.durationMinutes <= 360)) local['examDefaults.durationMinutes'] = '5 to 360 minutes.';
    if (!(d.releaseDelayMinutes >= 0)) local['examDefaults.releaseDelayMinutes'] = 'Enter 0 or more minutes.';
    setErrors(local);
    if (Object.keys(local).length) {
      toast.error('Please fix the highlighted fields.');
      return;
    }
    setBusy(true);
    try {
      await api.patch('/settings', {
        schoolName: form.schoolName.trim(),
        schoolShortName: form.schoolShortName.trim(),
        motto: form.motto.trim(),
        address: form.address.trim(),
        emailNotifications: form.emailNotifications,
        requireSubscription: form.requireSubscription,
        plans: form.plans.map((p) => ({ code: p.code, name: p.name.trim(), amountKobo: Math.round(Number(p.naira) * 100), days: Number(p.days) })),
        examDefaults: {
          englishQuestions: Number(d.englishQuestions),
          otherQuestions: Number(d.otherQuestions),
          durationMinutes: Number(d.durationMinutes),
          releaseDelayMinutes: Number(d.releaseDelayMinutes),
        },
      });
      toast.success('Settings saved.');
      setForm(null);
      refresh();
    } catch (err) {
      setErrors(fieldErrors(err));
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const integration = (on) => (on ? <Badge tone="success">Connected</Badge> : <Badge>Not set up</Badge>);

  return (
    <form onSubmit={save} noValidate className="max-w-4xl space-y-5">
      <PageHeader title="Settings" breadcrumbs={[{ label: 'Overview', to: '/admin' }, { label: 'Settings' }]} />

      <Panel title="School" description="Shown on the login page, at the top of every page and on result slips.">
        <Logo settings={s} onChanged={refresh} />
        <div className="grid sm:grid-cols-2 gap-4 mt-5">
          <Field label="School name" error={errors.schoolName} required>
            <Input value={form.schoolName} onChange={(e) => set('schoolName', e.target.value)} maxLength={120} />
          </Field>
          <Field label="Short name" hint="Used where space is tight, e.g. CBT." error={errors.schoolShortName}>
            <Input value={form.schoolShortName} onChange={(e) => set('schoolShortName', e.target.value)} maxLength={20} />
          </Field>
          <Field label="Motto" error={errors.motto}>
            <Input value={form.motto} onChange={(e) => set('motto', e.target.value)} maxLength={120} />
          </Field>
          <Field label="Address" error={errors.address}>
            <Input value={form.address} onChange={(e) => set('address', e.target.value)} maxLength={300} />
          </Field>
        </div>
      </Panel>

      <Panel title="Exam defaults" description="Starting values when you create a new exam. You can change them for each exam.">
        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <Field label="Use of English questions" error={errors['examDefaults.englishQuestions']} required>
            <Input type="number" min={1} max={100} value={form.examDefaults.englishQuestions} onChange={(e) => setDefault('englishQuestions', Number(e.target.value))} />
          </Field>
          <Field label="Questions per other subject" error={errors['examDefaults.otherQuestions']} required>
            <Input type="number" min={1} max={100} value={form.examDefaults.otherQuestions} onChange={(e) => setDefault('otherQuestions', Number(e.target.value))} />
          </Field>
          <Field label="Length (minutes)" error={errors['examDefaults.durationMinutes']} required>
            <Input type="number" min={5} max={360} value={form.examDefaults.durationMinutes} onChange={(e) => setDefault('durationMinutes', Number(e.target.value))} />
          </Field>
          <Field label="Release results after (minutes)" error={errors['examDefaults.releaseDelayMinutes']} required>
            <Input type="number" min={0} value={form.examDefaults.releaseDelayMinutes} onChange={(e) => setDefault('releaseDelayMinutes', Number(e.target.value))} />
          </Field>
        </div>
      </Panel>

      <Panel title="Practice subscriptions" description="School exams are always free. You can charge for practice questions and mock exams.">
        <Checkbox
          label="Students need a subscription to use practice and mock exams"
          description="When this is off, every student can practise for free."
          checked={form.requireSubscription}
          onChange={(e) => set('requireSubscription', e.target.checked)}
        />
        <h3 className="font-semibold mt-5 mb-2">Plans</h3>
        <div className="space-y-3">
          {form.plans.map((p, i) => (
            <div key={i} className="grid sm:grid-cols-[120px_1fr_130px_110px_auto] gap-3 items-start border border-line rounded p-3">
              <Field label="Code" error={errors[`plans.${i}.code`]} required>
                <Input value={p.code} onChange={(e) => setPlan(i, 'code', e.target.value.toLowerCase())} maxLength={20} />
              </Field>
              <Field label="Name" error={errors[`plans.${i}.name`]} required>
                <Input value={p.name} onChange={(e) => setPlan(i, 'name', e.target.value)} maxLength={60} />
              </Field>
              <Field label="Price (₦)" error={errors[`plans.${i}.amountKobo`]} required>
                <Input inputMode="decimal" value={p.naira} onChange={(e) => setPlan(i, 'naira', e.target.value.replace(/[^\d.]/g, ''))} />
              </Field>
              <Field label="Days" error={errors[`plans.${i}.days`]} required>
                <Input type="number" min={1} max={730} value={p.days} onChange={(e) => setPlan(i, 'days', e.target.value)} />
              </Field>
              <Button
                variant="ghost"
                icon={Trash2}
                className="sm:mt-[30px]"
                aria-label={`Remove plan ${p.name || i + 1}`}
                onClick={() => set('plans', form.plans.filter((_, j) => j !== i))}
              >
                <span className="sm:sr-only">Remove</span>
              </Button>
            </div>
          ))}
        </div>
        {form.plans.length < 10 && (
          <Button variant="secondary" icon={Plus} className="mt-3" onClick={() => set('plans', [...form.plans, { code: '', name: '', naira: '0', days: 30 }])}>
            Add a plan
          </Button>
        )}
      </Panel>

      <Panel title="Notifications and services">
        <Checkbox
          label="Also send important notices by email"
          description="Result releases and new exams are emailed to students who have an email address. Needs email to be set up on the server."
          checked={form.emailNotifications}
          onChange={(e) => set('emailNotifications', e.target.checked)}
        />
        {form.emailNotifications && !s.integrations.email && (
          <Alert tone="warning" className="mt-3">
            Email is not set up on the server yet, so notices will only appear inside the app. Ask your technical support to fill in the SMTP settings.
          </Alert>
        )}
        <dl className="divide-y divide-line mt-4 border-t border-line">
          <div className="py-2.5 flex justify-between gap-3">
            <dt>Email (SMTP)</dt>
            <dd>{integration(s.integrations.email)}</dd>
          </div>
          <div className="py-2.5 flex justify-between gap-3">
            <dt>Online payments (Paystack)</dt>
            <dd>{integration(s.integrations.paystack)}</dd>
          </div>
          <div className="py-2.5 flex justify-between gap-3">
            <dt>Image storage (Cloudinary)</dt>
            <dd>{s.integrations.cloudinary ? <Badge tone="success">Connected</Badge> : <Badge>Saved on this server</Badge>}</dd>
          </div>
        </dl>
      </Panel>

      <div className="flex gap-2 pb-6">
        <Button type="submit" size="lg" loading={busy}>
          Save settings
        </Button>
        <Button variant="ghost" size="lg" onClick={() => setForm(toForm(s))}>
          Undo changes
        </Button>
      </div>
    </form>
  );
}
