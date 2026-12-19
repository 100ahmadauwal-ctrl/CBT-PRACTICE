import { Badge } from '../../components/ui';
import { formatDateTime, formatTime, formatDate } from '../../lib/format';

/** Phase badge for staff and admin views. */
export function PhaseBadge({ phase }) {
  const map = {
    draft: { tone: 'neutral', label: 'Draft' },
    upcoming: { tone: 'info', label: 'Upcoming' },
    live: { tone: 'brand', label: 'Live now' },
    ended: { tone: 'neutral', label: 'Ended' },
  };
  const m = map[phase] || map.draft;
  return <Badge tone={m.tone}>{m.label}</Badge>;
}

export function ResultBadge({ status }) {
  if (!status) return null;
  const tone = status === 'Released' ? 'success' : status === 'Partly released' ? 'info' : status === 'Not published' ? 'neutral' : 'warning';
  return <Badge tone={tone}>{status}</Badge>;
}

/** "Mon 12 May, 9:00 to 11:00" or two full dates when the window spans days. */
export function windowText(startAt, endAt) {
  const s = new Date(startAt);
  const e = new Date(endAt);
  if (s.toDateString() === e.toDateString()) return `${formatDate(s)}, ${formatTime(s)} to ${formatTime(e)}`;
  return `${formatDateTime(s)} to ${formatDateTime(e)}`;
}
