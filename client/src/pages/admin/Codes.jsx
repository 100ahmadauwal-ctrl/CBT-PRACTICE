import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient, keepPreviousData } from '@tanstack/react-query';
import { Plus, Download } from 'lucide-react';
import { api, qs, errorMessage, fieldErrors } from '../../lib/api';
import {
  PageHeader, Button, DataTable, Pagination, Tabs, Toolbar, SearchInput, Field, Input, Select, Modal, Badge, Alert, EmptyState,
} from '../../components/ui';
import { useTableState, useSearchBox } from '../../hooks/useCommon';
import { formatDate, formatDateTime, naira, plural } from '../../lib/format';
import { toast } from '../../store/ui';

function saveCsv(codes, plan, days, batch) {
  const lines = ['code,plan,days,batch', ...codes.map((c) => [c, plan, days, batch || ''].map((v) => `"${String(v).replace(/"/g, '""')}"`).join(','))];
  const blob = new Blob([lines.join('\n')], { type: 'text/csv' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `activation-codes-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(a.href);
}

function GenerateCodes({ plans, onClose, onDone }) {
  const [form, setForm] = useState({ planCode: plans[0]?.code || '', plan: plans[0]?.name || '', days: plans[0]?.days || 120, count: 20, batch: '' });
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));
  const choosePlan = (code) => {
    const p = plans.find((x) => x.code === code);
    setForm((f) => ({ ...f, planCode: code, plan: p ? p.name : f.plan, days: p ? p.days : f.days }));
  };

  const generate = async () => {
    const local = {};
    if (form.plan.trim().length < 2) local.plan = 'Enter a plan name.';
    if (!(form.days >= 1 && form.days <= 730)) local.days = 'Enter 1 to 730 days.';
    if (!(form.count >= 1 && form.count <= 500)) local.count = 'Enter 1 to 500 codes.';
    setErrors(local);
    if (Object.keys(local).length) return;
    setBusy(true);
    try {
      const { data } = await api.post('/subscriptions/codes', { count: form.count, plan: form.plan.trim(), days: form.days, batch: form.batch.trim() || undefined });
      setResult(data);
      onDone();
    } catch (err) {
      setErrors(fieldErrors(err));
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={result ? 'Codes ready' : 'Generate activation codes'}
      footer={
        result ? (
          <>
            <Button variant="secondary" icon={Download} onClick={() => saveCsv(result.codes, form.plan, form.days, form.batch)}>
              Download as CSV
            </Button>
            <Button onClick={onClose}>Done</Button>
          </>
        ) : (
          <>
            <Button variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button loading={busy} onClick={generate}>
              Generate
            </Button>
          </>
        )
      }
    >
      {result ? (
        <div className="space-y-3">
          <Alert tone="success">{plural(result.created, 'code')} created. Download the list to print or share them. Each code can be used once.</Alert>
          <ul className="grid grid-cols-2 sm:grid-cols-3 gap-1 font-mono text-[0.9375rem] max-h-72 overflow-y-auto border border-line rounded p-3">
            {result.codes.map((c) => (
              <li key={c}>{c}</li>
            ))}
          </ul>
        </div>
      ) : (
        <div className="space-y-4">
          {plans.length > 0 && (
            <Field label="Plan" required>
              <Select value={form.planCode} onChange={(e) => choosePlan(e.target.value)}>
                {plans.map((p) => (
                  <option key={p.code} value={p.code}>
                    {p.name} · {naira(p.amountKobo)}
                  </option>
                ))}
                <option value="">Other</option>
              </Select>
            </Field>
          )}
          <div className="grid sm:grid-cols-2 gap-4">
            <Field label="Plan name shown to students" error={errors.plan} required>
              <Input value={form.plan} onChange={(e) => set('plan', e.target.value)} maxLength={60} />
            </Field>
            <Field label="Days of access" error={errors.days} required>
              <Input type="number" min={1} max={730} value={form.days} onChange={(e) => set('days', Number(e.target.value))} />
            </Field>
            <Field label="How many codes" error={errors.count} required>
              <Input type="number" min={1} max={500} value={form.count} onChange={(e) => set('count', Number(e.target.value))} />
            </Field>
            <Field label="Batch name" hint="Helps you find them later, e.g. SS3 first term." error={errors.batch}>
              <Input value={form.batch} onChange={(e) => set('batch', e.target.value)} maxLength={60} />
            </Field>
          </div>
        </div>
      )}
    </Modal>
  );
}

function CodesTable({ state, update }) {
  const [search, setSearch] = useSearchBox(state.q, update);
  const q = useQuery({
    queryKey: ['codes', state],
    queryFn: () => api.get(`/subscriptions/codes${qs({ page: state.page, q: state.q, status: state.status })}`).then((r) => r.data),
    placeholderData: keepPreviousData,
  });
  return (
    <>
      <Toolbar>
        <SearchInput value={search} onChange={setSearch} placeholder="Search code or batch" className="sm:w-72" />
        <Field label="Show" filter className="sm:w-44">
          <Select value={state.status} onChange={(e) => update({ status: e.target.value })}>
            <option value="">All codes</option>
            <option value="unused">Not used yet</option>
            <option value="used">Used</option>
          </Select>
        </Field>
      </Toolbar>
      <DataTable
        query={q}
        rows={q.data?.items}
        caption="Activation codes"
        empty={<EmptyState title="No codes found.">Generate codes to sell or give to students who cannot pay online.</EmptyState>}
        columns={[
          { key: 'code', header: 'Code', className: 'font-mono text-[0.9375rem] whitespace-nowrap' },
          { key: 'plan', header: 'Plan', render: (c) => `${c.plan} (${c.days} days)` },
          { key: 'batch', header: 'Batch', render: (c) => c.batch || '—' },
          {
            key: 'used',
            header: 'Used by',
            render: (c) =>
              c.usedBy ? (
                <>
                  {c.usedBy.name}
                  <span className="block text-[0.875rem] text-ink-muted">{formatDateTime(c.usedAt)}</span>
                </>
              ) : (
                <Badge tone="success">Available</Badge>
              ),
          },
          { key: 'created', header: 'Created', render: (c) => formatDate(c.createdAt) },
        ]}
      />
      {q.data && <Pagination {...q.data} onChange={(page) => update({ page })} />}
    </>
  );
}

function SubscriptionsTable({ state, update }) {
  const q = useQuery({
    queryKey: ['subscriptions', state.page],
    queryFn: () => api.get(`/subscriptions${qs({ page: state.page })}`).then((r) => r.data),
    placeholderData: keepPreviousData,
  });
  return (
    <>
      <DataTable
        query={q}
        rows={q.data?.items}
        caption="Subscriptions"
        empty={<EmptyState title="No subscriptions yet." />}
        columns={[
          { key: 'user', header: 'Student', render: (s) => (s.user ? `${s.user.name} (${s.user.regNumber})` : 'Deleted account') },
          { key: 'plan', header: 'Plan' },
          { key: 'source', header: 'Paid with', render: (s) => ({ code: 'Activation code', paystack: 'Online payment', admin: 'Given by school' }[s.source]) },
          { key: 'amount', header: 'Amount', render: (s) => (s.amountKobo ? naira(s.amountKobo) : '—') },
          { key: 'period', header: 'Period', render: (s) => (s.status === 'active' ? `${formatDate(s.startsAt)} to ${formatDate(s.endsAt)}` : '—') },
          {
            key: 'status',
            header: 'Status',
            render: (s) => <Badge tone={s.status === 'active' ? 'success' : s.status === 'pending' ? 'warning' : 'danger'}>{{ active: 'Paid', pending: 'Not completed', failed: 'Failed' }[s.status]}</Badge>,
          },
        ]}
      />
      {q.data && <Pagination {...q.data} onChange={(page) => update({ page })} />}
    </>
  );
}

export default function Codes() {
  const qc = useQueryClient();
  const [state, update] = useTableState({ view: 'codes', status: '' });
  const [generating, setGenerating] = useState(false);
  const settings = useQuery({ queryKey: ['settings', 'admin'], queryFn: () => api.get('/settings').then((r) => r.data) });
  const s = settings.data;

  return (
    <div>
      <PageHeader
        title="Activation codes and subscriptions"
        breadcrumbs={[{ label: 'Overview', to: '/admin' }, { label: 'Activation codes' }]}
        description="Codes give students access to practice questions and mock exams. School exams are always free."
        actions={
          <Button icon={Plus} onClick={() => setGenerating(true)} disabled={!s}>
            Generate codes
          </Button>
        }
      />
      {s && !s.requireSubscription && (
        <Alert tone="info" className="mb-4">
          Subscriptions are switched off, so every student can practise for free. You can switch them on in <Link to="/admin/settings">Settings</Link>.
        </Alert>
      )}
      <Tabs
        className="mb-4"
        value={state.view}
        onChange={(view) => update({ view, status: '', q: '' })}
        tabs={[
          { value: 'codes', label: 'Codes' },
          { value: 'subscriptions', label: 'Subscriptions' },
        ]}
      />
      {state.view === 'subscriptions' ? <SubscriptionsTable state={state} update={update} /> : <CodesTable state={state} update={update} />}
      {generating && <GenerateCodes plans={s?.plans || []} onClose={() => setGenerating(false)} onDone={() => qc.invalidateQueries({ queryKey: ['codes'] })} />}
    </div>
  );
}
