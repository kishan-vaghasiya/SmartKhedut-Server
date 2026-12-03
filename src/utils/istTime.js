// All schedules and "today" checks use Indian Standard Time, whatever timezone
// the hosting server runs in.
const TZ = 'Asia/Kolkata';

const formatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: TZ,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

function istParts(date = new Date()) {
  const parts = formatter.formatToParts(date);
  const get = (type) => parts.find((part) => part.type === type).value;
  let hour = Number(get('hour'));
  if (hour === 24) hour = 0;
  return {
    dateStr: `${get('year')}-${get('month')}-${get('day')}`,
    hour,
    minute: Number(get('minute')),
  };
}

module.exports = { TZ, istParts };
