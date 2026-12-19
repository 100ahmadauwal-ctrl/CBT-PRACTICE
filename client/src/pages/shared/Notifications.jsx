import { Link } from 'react-router-dom';
import { useQuery, useQueryClient, keepPreviousData } from '@tanstack/react-query';
import { api, qs, errorMessage } from '../../lib/api';
import { PageHeader, Tabs, Pagination, Button, EmptyState, ErrorState, SkeletonLines } from '../../components/ui';
import { useTableState } from '../../hooks/useCommon';
import { formatDateTime, timeAgo, cn } from '../../lib/format';
import { toast } from '../../store/ui';

const TYPE_LABELS = {
  result: 'Results',
  exam: 'Exam',
  announcement: 'Announcement',
  question: 'Question bank',
  account: 'Account',
  subscription: 'Subscription',
};

export default function Notifications() {
  const qc = useQueryClient();
  const [state, update] = useTableState({ show: '' });
  const q = useQuery({
    queryKey: ['notifications', 'list', state],
    queryFn: () => api.get(`/notifications${qs({ page: state.page, unread: state.show === 'unread' ? 'true' : '' })}`).then((r) => r.data),
    placeholderData: keepPreviousData,
  });

  const refresh = () => qc.invalidateQueries({ queryKey: ['notifications'] });

  const markRead = async (n) => {
    if (n.read) return;
    try {
      await api.post(`/notifications/${n._id}/read`);
      refresh();
    } catch {
      /* the link still works; the badge will catch up next time */
    }
  };

  const markAll = async () => {
    try {
      const { data } = await api.post('/notifications/read-all');
      toast.success(data.updated ? `Marked ${data.updated} as read.` : 'Everything is already read.');
      refresh();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  return (
    <div className="max-w-3xl">
      <PageHeader
        title="Notifications"
        actions={
          q.data?.unread > 0 && (
            <Button variant="secondary" onClick={markAll}>
              Mark all as read
            </Button>
          )
        }
      />
      <Tabs
        className="mb-4"
        value={state.show}
        onChange={(show) => update({ show })}
        tabs={[
          { value: '', label: 'All' },
          { value: 'unread', label: q.data?.unread ? `Unread (${q.data.unread})` : 'Unread' },
        ]}
      />
      {q.isLoading && <SkeletonLines lines={6} />}
      {q.isError && <ErrorState message={errorMessage(q.error)} onRetry={q.refetch} />}
      {q.data && q.data.items.length === 0 && (
        <EmptyState title={state.show === 'unread' ? 'No unread notifications.' : 'No notifications yet.'}>
          You will be told here when results are released, new exams are set and announcements are posted.
        </EmptyState>
      )}
      {q.data && q.data.items.length > 0 && (
        <ul className="bg-surface border border-line rounded divide-y divide-line">
          {q.data.items.map((n) => {
            const body = (
              <>
                <p className="flex flex-wrap items-baseline gap-x-2">
                  {!n.read && <span className="sr-only">Unread:</span>}
                  <span className={cn(!n.read && 'font-semibold')}>{n.title}</span>
                  <span className="text-[0.875rem] text-ink-muted">{TYPE_LABELS[n.type]}</span>
                </p>
                {n.message && <p className="text-ink-muted mt-0.5">{n.message}</p>}
                <p className="text-[0.875rem] text-ink-muted mt-1" title={formatDateTime(n.createdAt)}>
                  {timeAgo(n.createdAt)}
                </p>
              </>
            );
            return (
              <li key={n._id} className={cn('relative', !n.read && 'bg-brand-soft/40')}>
                {!n.read && <span aria-hidden className="absolute left-0 top-0 bottom-0 w-1 bg-brand" />}
                {n.link ? (
                  <Link to={n.link} onClick={() => markRead(n)} className="block px-4 sm:px-5 py-3.5 no-underline text-ink hover:bg-subtle">
                    {body}
                  </Link>
                ) : (
                  <div className="flex items-start justify-between gap-3 px-4 sm:px-5 py-3.5">
                    <div>{body}</div>
                    {!n.read && (
                      <Button size="sm" variant="ghost" onClick={() => markRead(n)}>
                        Mark as read
                      </Button>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {q.data && <Pagination {...q.data} onChange={(page) => update({ page })} />}
    </div>
  );
}
