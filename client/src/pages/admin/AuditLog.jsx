import { useQuery, keepPreviousData } from '@tanstack/react-query';
import { api, qs } from '../../lib/api';
import { PageHeader, DataTable, Pagination, Toolbar, SearchInput, Field, Select, Input, Button, EmptyState } from '../../components/ui';
import { useTableState, useSearchBox } from '../../hooks/useCommon';
import { formatDateTime, ROLE_LABELS } from '../../lib/format';

/** "exam.release" -> "Exam: release" for the filter list */
const actionLabel = (a) => {
  const [area, ...rest] = a.split('.');
  return `${area.charAt(0).toUpperCase()}${area.slice(1)}: ${rest.join(' ').replace(/_/g, ' ')}`;
};

export default function AuditLog() {
  const [state, update] = useTableState({ action: '', from: '', to: '' });
  const [search, setSearch] = useSearchBox(state.q, update);
  const q = useQuery({
    queryKey: ['audit', state],
    queryFn: () => api.get(`/audit-logs${qs({ page: state.page, q: state.q, action: state.action, from: state.from, to: state.to })}`).then((r) => r.data),
    placeholderData: keepPreviousData,
  });
  const areas = [...new Set((q.data?.actions || []).map((a) => a.split('.')[0]))];
  const filtered = state.q || state.action || state.from || state.to;

  return (
    <div>
      <PageHeader
        title="Audit log"
        breadcrumbs={[{ label: 'Overview', to: '/admin' }, { label: 'Audit log' }]}
        description="A record of important changes: accounts, subjects, exams, results, questions and settings. Entries cannot be edited or deleted."
      />
      <Toolbar>
        <SearchInput value={search} onChange={setSearch} placeholder="Search names or descriptions" className="sm:w-72" />
        <Field label="Type of change" filter className="sm:w-60">
          <Select value={state.action} onChange={(e) => update({ action: e.target.value })}>
            <option value="">Everything</option>
            {areas.map((area) => (
              <optgroup key={area} label={area.charAt(0).toUpperCase() + area.slice(1)}>
                <option value={`${area}.`}>All {area} changes</option>
                {q.data.actions
                  .filter((a) => a.startsWith(`${area}.`))
                  .map((a) => (
                    <option key={a} value={a}>
                      {actionLabel(a)}
                    </option>
                  ))}
              </optgroup>
            ))}
          </Select>
        </Field>
        <Field label="From" filter className="sm:w-44">
          <Input type="date" value={state.from} onChange={(e) => update({ from: e.target.value })} />
        </Field>
        <Field label="To" filter className="sm:w-44">
          <Input type="date" value={state.to} onChange={(e) => update({ to: e.target.value })} />
        </Field>
        {filtered && (
          <Button
            variant="ghost"
            onClick={() => {
              setSearch('');
              update({ q: '', action: '', from: '', to: '' });
            }}
          >
            Clear filters
          </Button>
        )}
      </Toolbar>
      <DataTable
        query={q}
        rows={q.data?.items}
        caption="Audit log"
        empty={<EmptyState title={filtered ? 'Nothing matches these filters.' : 'Nothing recorded yet.'} />}
        columns={[
          { key: 'when', header: 'When', className: 'whitespace-nowrap', render: (a) => formatDateTime(a.createdAt) },
          {
            key: 'who',
            header: 'Who',
            render: (a) => (
              <>
                {a.actorName || 'System'}
                {a.actorRole && <span className="block text-[0.875rem] text-ink-muted">{ROLE_LABELS[a.actorRole] || a.actorRole}</span>}
              </>
            ),
          },
          { key: 'summary', header: 'What happened', render: (a) => a.summary },
          { key: 'action', header: 'Type', className: 'text-[0.875rem] text-ink-muted whitespace-nowrap', render: (a) => actionLabel(a.action) },
        ]}
      />
      {q.data && <Pagination {...q.data} onChange={(page) => update({ page })} />}
    </div>
  );
}
