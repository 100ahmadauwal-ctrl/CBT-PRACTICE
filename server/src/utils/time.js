const formatter = new Intl.DateTimeFormat('en-NG', {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
  timeZone: 'Africa/Lagos',
});

const formatDateTime = (d) => (d ? formatter.format(new Date(d)) : '');

const idOf = (v) => String(v && v._id ? v._id : v);

module.exports = { formatDateTime, idOf };
