// Timezone helpers built on Intl, so daylight-saving changes are handled by the platform's tz database.

/** Wall-clock parts of an instant in a timezone. */
export function zonedParts(date, timeZone) {
  const f = new Intl.DateTimeFormat('en-US', {
    timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', weekday: 'short'
  });
  const p = Object.fromEntries(f.formatToParts(date).map((x) => [x.type, x.value]));
  const wd = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(p.weekday);
  return { year: +p.year, month: +p.month, day: +p.day, hour: +p.hour, minute: +p.minute, second: +p.second, weekday: wd };
}

/** YYYY-MM-DD of an instant in a timezone. */
export function zonedDate(date, timeZone) {
  const p = zonedParts(date, timeZone);
  return `${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`;
}

function offsetMs(date, timeZone) {
  const p = zonedParts(date, timeZone);
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(date.getTime() / 1000) * 1000;
}

/**
 * The UTC instant for a wall-clock time in a timezone. A time that does not exist
 * (spring-forward gap) moves forward by the gap; an ambiguous time (fall-back) uses the first occurrence.
 */
export function zonedTimeToUtc(dateStr, hhmm, timeZone) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const [hh, mm] = hhmm.split(':').map(Number);
  const guess = Date.UTC(y, m - 1, d, hh, mm);
  const first = guess - offsetMs(new Date(guess), timeZone);
  const second = guess - offsetMs(new Date(first), timeZone);
  const candidates = [first, second].sort((a, b) => a - b);
  for (const c of candidates) {
    const p = zonedParts(new Date(c), timeZone);
    if (p.hour === hh && p.minute === mm && p.day === d) return new Date(c);
  }
  return new Date(Math.max(first, second)); // in a DST gap
}

export function addDays(dateStr, n) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return t.toISOString().slice(0, 10);
}

/** Next instant at or after `from` when the wall clock reads hh:mm (optionally only on a weekday 0-6). */
export function nextRunAt(from, hhmm, timeZone, weekday = null) {
  let day = zonedDate(from, timeZone);
  for (let i = 0; i < 8; i++) {
    const at = zonedTimeToUtc(day, hhmm, timeZone);
    const wd = zonedParts(at, timeZone).weekday;
    if (at.getTime() >= from.getTime() && (weekday === null || wd === weekday)) return at;
    day = addDays(day, 1);
  }
  throw new Error('nextRunAt: no slot found');
}
