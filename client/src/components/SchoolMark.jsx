import { useState } from 'react';
import { useSchool } from '../hooks/useCommon';
import { AppLogo } from './AppLogo';
import { cn } from '../lib/format';

/**
 * The school's logo and name. Shows the logo uploaded in Settings, or the app's own logo
 * when none is set or the uploaded image cannot be loaded.
 */
export function SchoolMark({ size = 'md', showMotto = false, className }) {
  const { data } = useSchool();
  const name = data?.schoolName || 'Chalkline CBT';
  const [broken, setBroken] = useState(false);
  const box = size === 'lg' ? 'h-14 w-14' : 'h-10 w-10';
  return (
    <div className={cn('flex items-center gap-3 min-w-0', className)}>
      {data?.logoUrl && !broken ? (
        <img src={data.logoUrl} alt="" onError={() => setBroken(true)} className={cn(box, 'shrink-0 object-contain rounded bg-white border border-line')} />
      ) : (
        <AppLogo className={cn(box, 'shrink-0')} />
      )}
      <div className="min-w-0">
        <p className={cn('font-semibold leading-tight', size === 'lg' ? 'text-xl' : 'text-[0.9375rem]', 'truncate')}>{name}</p>
        {showMotto && data?.motto && <p className="text-[0.875rem] text-ink-muted italic truncate">{data.motto}</p>}
        {!showMotto && <p className="text-[0.8125rem] text-ink-muted">CBT practice centre</p>}
      </div>
    </div>
  );
}
