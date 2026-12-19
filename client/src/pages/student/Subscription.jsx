import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, errorMessage } from '../../lib/api';
import { PageHeader, Panel, Field, Input, Button, Alert, ErrorState, SkeletonLines, DataTable, Badge } from '../../components/ui';
import { formatDate, naira } from '../../lib/format';
import { toast } from '../../store/ui';

export default function Subscription() {
  const qc = useQueryClient();
  const [params, setParams] = useSearchParams();
  const q = useQuery({ queryKey: ['subscription'], queryFn: () => api.get('/subscriptions/me').then((r) => r.data) });
  const [code, setCode] = useState('');
  const [codeError, setCodeError] = useState('');
  const [busy, setBusy] = useState(false);
  const [paying, setPaying] = useState('');

  // Coming back from Paystack: confirm the payment
  const reference = params.get('reference');
  useEffect(() => {
    if (!reference) return;
    api
      .get(`/subscriptions/paystack/verify?reference=${encodeURIComponent(reference)}`)
      .then(({ data }) => {
        if (data.status === 'active') toast.success('Payment received. Your subscription is active.');
        else toast.error('The payment was not completed. You have not been charged for a subscription.');
      })
      .catch((e) => toast.error(errorMessage(e)))
      .finally(() => {
        qc.invalidateQueries({ queryKey: ['subscription'] });
        setParams({}, { replace: true });
      });
  }, [reference, qc, setParams]);

  const redeem = async (e) => {
    e.preventDefault();
    if (code.trim().length < 6) {
      setCodeError('Enter the full activation code, e.g. ABCD-EFGH-JKLM.');
      return;
    }
    setBusy(true);
    setCodeError('');
    try {
      const { data } = await api.post('/subscriptions/redeem', { code: code.trim() });
      toast.success(data.message);
      setCode('');
      qc.invalidateQueries({ queryKey: ['subscription'] });
    } catch (err) {
      setCodeError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const pay = async (plan) => {
    setPaying(plan);
    try {
      const { data } = await api.post('/subscriptions/paystack/initialize', { plan });
      window.location.href = data.authorizationUrl;
    } catch (err) {
      toast.error(errorMessage(err));
      setPaying('');
    }
  };

  if (q.isLoading) return <SkeletonLines lines={6} />;
  if (q.isError) return <ErrorState message={errorMessage(q.error)} onRetry={q.refetch} />;
  const { active, history, plans, onlinePayment, required } = q.data;

  return (
    <div className="max-w-3xl space-y-5">
      <PageHeader title="Subscription" description="A subscription unlocks practice questions and mock exams. Exams set by the school are always free." />

      {active ? (
        <Alert tone="success" title="Your subscription is active">
          {active.plan}, until {formatDate(active.endsAt)}.
        </Alert>
      ) : (
        <Alert tone={required ? 'warning' : 'info'} title="You do not have an active subscription">
          {required ? 'You need one to use practice and mock exams.' : 'The school does not require one at the moment.'}
        </Alert>
      )}

      <Panel title="Use an activation code" description="Codes are sold by the school. Each code can be used once.">
        <form onSubmit={redeem} className="flex flex-col sm:flex-row gap-3 sm:items-start" noValidate>
          <Field label="Activation code" error={codeError} required className="flex-1">
            <Input value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="ABCD-EFGH-JKLM" autoComplete="off" />
          </Field>
          <Button type="submit" loading={busy} className="sm:mt-[30px]">
            Activate
          </Button>
        </form>
      </Panel>

      {onlinePayment && (
        <Panel title="Pay online" description="Pay securely with your card, bank transfer or USSD through Paystack.">
          <ul className="divide-y divide-line -my-2">
            {plans.map((p) => (
              <li key={p.code} className="py-3 flex flex-wrap items-center justify-between gap-3">
                <span>
                  <span className="font-semibold block">{p.name}</span>
                  <span className="text-ink-muted">{naira(p.amountKobo)}</span>
                </span>
                <Button variant="secondary" loading={paying === p.code} onClick={() => pay(p.code)}>
                  Pay {naira(p.amountKobo)}
                </Button>
              </li>
            ))}
          </ul>
        </Panel>
      )}

      {history.length > 0 && (
        <section>
          <h2 className="text-lg mb-3">History</h2>
          <DataTable
            rows={history}
            columns={[
              { key: 'plan', header: 'Plan' },
              { key: 'source', header: 'Paid with', render: (s) => ({ code: 'Activation code', paystack: 'Online payment', admin: 'Given by school' }[s.source]) },
              { key: 'dates', header: 'Period', render: (s) => (s.status === 'active' ? `${formatDate(s.startsAt)} to ${formatDate(s.endsAt)}` : '—') },
              {
                key: 'status',
                header: 'Status',
                render: (s) => <Badge tone={s.status === 'active' ? 'success' : s.status === 'pending' ? 'warning' : 'danger'}>{{ active: 'Paid', pending: 'Not completed', failed: 'Failed' }[s.status]}</Badge>,
              },
            ]}
          />
        </section>
      )}
    </div>
  );
}
