// Brand days: dates are YYYY-MM-DD in the brand's IANA time zone.

const formatters = new Map();
function parts(timeZone, date) {
  if (!formatters.has(timeZone)) {
    formatters.set(timeZone, new Intl.DateTimeFormat('en-US', {
      timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
    }));
  }
  const p = Object.fromEntries(formatters.get(timeZone).formatToParts(date).map((x) => [x.type, x.value]));
  return { y: +p.year, m: +p.month, d: +p.day, h: +p.hour, min: +p.minute, s: +p.second };
}

export function localDate(timeZone, date) {
  const { y, m, d } = parts(timeZone, date);
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

// Minutes the zone is ahead of UTC at that instant.
function offsetMinutes(timeZone, date) {
  const p = parts(timeZone, date);
  return Math.round((Date.UTC(p.y, p.m - 1, p.d, p.h, p.min, p.s) - Math.floor(date.getTime() / 1000) * 1000) / 60000);
}

// The UTC instant at which a brand day starts.
export function dayStart(timeZone, ymd) {
  const guess = Date.parse(`${ymd}T00:00:00Z`);
  const first = guess - offsetMinutes(timeZone, new Date(guess)) * 60000;
  return new Date(guess - offsetMinutes(timeZone, new Date(first)) * 60000);
}

export function addDays(ymd, n) {
  return new Date(Date.parse(`${ymd}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
}

// The last n brand days, oldest first, ending today.
export function lastDays(timeZone, n, now = new Date()) {
  const today = localDate(timeZone, now);
  return Array.from({ length: n }, (_, i) => addDays(today, i - n + 1));
}
