import { Badge } from '../../components/ui';
import { formatDateTime } from '../../lib/format';

/** Status badge for an exam as the student sees it. */
export function ExamStateBadge({ exam }) {
  if (exam.state === 'submitted') return <Badge tone="success">Submitted</Badge>;
  if (exam.state === 'in_progress' && exam.phase === 'live') return <Badge tone="warning">Started, not submitted</Badge>;
  if (exam.state === 'missed') return <Badge tone="danger">Missed</Badge>;
  if (exam.phase === 'live') return <Badge tone="brand">Open now</Badge>;
  if (exam.phase === 'upcoming') return <Badge tone="info">Upcoming</Badge>;
  return <Badge>Ended</Badge>;
}

export function examWindowText(exam) {
  if (exam.phase === 'upcoming') return `Opens ${formatDateTime(exam.startAt)}`;
  if (exam.phase === 'live') return `Open until ${formatDateTime(exam.endAt)}`;
  return `Closed ${formatDateTime(exam.endAt)}`;
}

export function examActionLabel(exam) {
  if (exam.state === 'in_progress') return 'Continue exam';
  if (exam.canStart) return 'Start exam';
  if (exam.state === 'submitted') return 'View status';
  return 'View details';
}
