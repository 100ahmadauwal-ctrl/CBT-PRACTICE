import { useQuery, keepPreviousData } from '@tanstack/react-query';
import { api, qs, errorMessage } from '../../lib/api';
import { PageHeader, Pagination, Select, Field, EmptyState, ErrorState, SkeletonLines, ButtonLink, Toolbar } from '../../components/ui';
import { ReviewItem } from '../../components/QuestionReview';
import { useTableState } from '../../hooks/useCommon';
import { useToggleBookmark } from './useBookmarks';

export default function Bookmarks() {
  const [state, update] = useTableState({ subject: '' });
  const toggle = useToggleBookmark();
  const subjects = useQuery({ queryKey: ['subjects', 'mine'], queryFn: () => api.get('/subjects').then((r) => r.data.items) });
  const q = useQuery({
    queryKey: ['bookmarks', state],
    queryFn: () => api.get(`/bookmarks${qs({ page: state.page, subject: state.subject, limit: 10 })}`).then((r) => r.data),
    placeholderData: keepPreviousData,
  });

  return (
    <div className="max-w-4xl">
      <PageHeader title="Bookmarks" description="Questions you saved during practice, with their answers, so you can revise them." />
      <Toolbar>
        <Field label="Subject" filter className="sm:w-64">
          <Select value={state.subject} onChange={(e) => update({ subject: e.target.value })}>
            <option value="">All subjects</option>
            {subjects.data?.map((s) => (
              <option key={s._id} value={s._id}>
                {s.name}
              </option>
            ))}
          </Select>
        </Field>
      </Toolbar>
      {q.isLoading && <SkeletonLines lines={6} />}
      {q.isError && <ErrorState message={errorMessage(q.error)} onRetry={q.refetch} />}
      {q.data && q.data.items.length === 0 && (
        <EmptyState title="No bookmarks yet." action={<ButtonLink to="/student/practice" variant="secondary">Go to practice</ButtonLink>}>
          While practising, click "Save" on a question you want to come back to.
        </EmptyState>
      )}
      <div className="space-y-4">
        {q.data?.items
          .filter((b) => b.question)
          .map((b) => (
            <ReviewItem
              key={b._id}
              label={b.subject?.name || 'Question'}
              revision
              q={{
                ...b.question,
                options: ['A', 'B', 'C', 'D'].map((k) => ({ key: k, text: b.question.options[k] })),
                bookmarked: true,
              }}
              onBookmark={() => toggle(b.question._id, true)}
            />
          ))}
      </div>
      {q.data && <Pagination {...q.data} onChange={(page) => update({ page })} />}
    </div>
  );
}
