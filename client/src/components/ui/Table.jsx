import { cn } from '../../lib/format';
import { Skeleton, EmptyState, ErrorState } from './Feedback';
import { errorMessage } from '../../lib/api';

export function Table({ children, className, caption }) {
  return (
    <div className={cn('relative overflow-x-auto border border-line rounded bg-surface', className)}>
      <table className="w-full text-left text-[0.9375rem]">
        {caption && <caption className="sr-only">{caption}</caption>}
        {children}
      </table>
    </div>
  );
}

export const TH = ({ children, className, ...props }) => (
  <th scope="col" className={cn('px-3 py-2.5 font-semibold text-[0.875rem] text-ink-muted bg-subtle border-b border-line whitespace-nowrap', className)} {...props}>
    {children}
  </th>
);

export const TD = ({ children, className, ...props }) => (
  <td className={cn('px-3 py-3 border-b border-line align-top', className)} {...props}>
    {children}
  </td>
);

/**
 * Data table with loading, error and empty states built in.
 * columns: [{ key, header, render?: (row) => node, className?, headerClassName? }]
 */
export function DataTable({ columns, rows, rowKey = (r) => r._id, query, empty, caption, onRowClick, rowClassName }) {
  const loading = query?.isLoading;
  const error = query?.isError;

  if (error) return <ErrorState message={errorMessage(query.error)} onRetry={() => query.refetch()} />;
  if (!loading && rows && rows.length === 0) return empty || <EmptyState title="Nothing to show yet." />;

  return (
    <Table caption={caption}>
      <thead>
        <tr>
          {columns.map((c) => (
            <TH key={c.key} className={c.headerClassName}>
              {c.header}
            </TH>
          ))}
        </tr>
      </thead>
      <tbody className={cn(query?.isFetching && !loading && 'opacity-70')}>
        {loading
          ? Array.from({ length: 6 }).map((_, i) => (
              <tr key={i}>
                {columns.map((c) => (
                  <TD key={c.key}>
                    <Skeleton className="w-3/4" />
                  </TD>
                ))}
              </tr>
            ))
          : rows.map((row) => (
              <tr
                key={rowKey(row)}
                onClick={onRowClick ? () => onRowClick(row) : undefined}
                className={cn('[&:last-child>td]:border-b-0', onRowClick && 'cursor-pointer hover:bg-subtle', rowClassName?.(row))}
              >
                {columns.map((c) => (
                  <TD key={c.key} className={c.className}>
                    {c.render ? c.render(row) : row[c.key]}
                  </TD>
                ))}
              </tr>
            ))}
      </tbody>
    </Table>
  );
}

export function Pagination({ page, pages, total, limit, onChange, className }) {
  if (!total) return null;
  const from = (page - 1) * limit + 1;
  const to = Math.min(total, page * limit);
  return (
    <nav aria-label="Pagination" className={cn('flex flex-wrap items-center justify-between gap-3 pt-3', className)}>
      <p className="text-[0.9375rem] text-ink-muted">
        Showing {from}–{to} of {total}
      </p>
      {pages > 1 && (
        <div className="flex items-center gap-2">
          <button
            type="button"
            className="min-h-[40px] px-3 rounded border border-line-strong bg-surface font-semibold disabled:opacity-50"
            disabled={page <= 1}
            onClick={() => onChange(page - 1)}
          >
            Previous
          </button>
          <span className="px-2 text-[0.9375rem]">
            Page {page} of {pages}
          </span>
          <button
            type="button"
            className="min-h-[40px] px-3 rounded border border-line-strong bg-surface font-semibold disabled:opacity-50"
            disabled={page >= pages}
            onClick={() => onChange(page + 1)}
          >
            Next
          </button>
        </div>
      )}
    </nav>
  );
}
