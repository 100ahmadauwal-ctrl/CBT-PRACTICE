import { useSchool } from '../hooks/useCommon';
import { cn } from '../lib/format';

/** The school's logo and name (configurable in Settings). Falls back to initials. */
export function SchoolMark({ size = 'md', showMotto = false, className }) {
  const { data } = useSchool();
  const name = data?.schoolName || 'Chalkline CBT';
  const initials = (data?.schoolShortName || name.split(' ').map((w) => w[0]).join('').slice(0, 3)).toUpperCase();
  const box = size === 'lg' ? 'h-14 w-14 text-lg' : 'h-10 w-10 text-[14px]';
  return (
    <div className={cn('flex items-center gap-3 min-w-0', className)}>
      {data?.logoUrl ? (
        <img src={data.logoUrl} alt="" className={cn(box, 'object-contain rounded bg-white border border-line')} />
      ) : (
        <span aria-hidden className={cn(box, 'shrink-0 rounded bg-brand text-white font-bold inline-flex items-center justify-center tracking-wide')}>
          {initials}
        </span>
      )}
      <div className="min-w-0">
        <p className={cn('font-semibold leading-tight', size === 'lg' ? 'text-xl' : 'text-[15px]', 'truncate')}>{name}</p>
        {showMotto && data?.motto && <p className="text-[14px] text-ink-muted italic truncate">{data.motto}</p>}
        {!showMotto && <p className="text-[13px] text-ink-muted">CBT practice centre</p>}
      </div>
    </div>
  );
}
