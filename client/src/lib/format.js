const dateTime = new Intl.DateTimeFormat('en-NG', {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
});
const dateOnly = new Intl.DateTimeFormat('en-NG', { day: 'numeric', month: 'short', year: 'numeric' });
const timeOnly = new Intl.DateTimeFormat('en-NG', { hour: 'numeric', minute: '2-digit' });

export const formatDateTime = (d) => (d ? dateTime.format(new Date(d)) : '');
export const formatDate = (d) => (d ? dateOnly.format(new Date(d)) : '');
export const formatTime = (d) => (d ? timeOnly.format(new Date(d)) : '');

/** 5400 -> "1:30:00", 125 -> "02:05" */
export function formatClock(totalSeconds) {
  const s = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const pad = (n) => String(n).padStart(2, '0');
  return h ? `${h}:${pad(m)}:${pad(sec)}` : `${pad(m)}:${pad(sec)}`;
}

/** 90 -> "1 hour 30 minutes" */
export function formatDuration(minutes) {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  const parts = [];
  if (h) parts.push(`${h} hour${h > 1 ? 's' : ''}`);
  if (m) parts.push(`${m} minute${m > 1 ? 's' : ''}`);
  return parts.join(' ') || '0 minutes';
}

export function timeAgo(d) {
  if (!d) return '';
  const diff = (Date.now() - new Date(d).getTime()) / 1000;
  if (diff < 60) return 'just now';
  if (diff < 3600) return `${Math.floor(diff / 60)} min ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)} hr ago`;
  if (diff < 7 * 86400) return `${Math.floor(diff / 86400)} day${diff >= 172800 ? 's' : ''} ago`;
  return formatDate(d);
}

/** For <input type="datetime-local"> */
export function toLocalInput(d) {
  if (!d) return '';
  const date = new Date(d);
  const off = date.getTimezoneOffset();
  return new Date(date.getTime() - off * 60000).toISOString().slice(0, 16);
}

export const naira = (kobo) => `₦${(kobo / 100).toLocaleString('en-NG', { minimumFractionDigits: 0 })}`;

export const plural = (n, word, many = `${word}s`) => `${n} ${n === 1 ? word : many}`;

export const ROLE_LABELS = { student: 'Student', staff: 'Teacher', admin: 'Administrator' };

export const cn = (...classes) => classes.filter(Boolean).join(' ');
