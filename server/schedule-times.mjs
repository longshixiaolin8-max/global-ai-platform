// When a task runs next: a time of day in the person's own time zone, on some days of the week.
const DAY_MS = 86_400_000;

/** days: the digits of the days, 0 for Sunday, in order: '0123456' is every day. minutes: since midnight. */
export function valid({days, minutes, timeZone}) {
  if (typeof days !== 'string' || !/^[0-6]{1,7}$/.test(days) || [...new Set(days)].sort().join('') !== days) return false;
  if (!Number.isInteger(minutes) || minutes < 0 || minutes >= 1440 || typeof timeZone !== 'string' || !timeZone || timeZone.length > 100) return false;
  try { new Intl.DateTimeFormat('en', {timeZone}); return true; } catch { return false; }
}

/** What the clock on the wall shows, written as if it were UTC. */
function wallClock(format, at) {
  const part = Object.fromEntries(format.formatToParts(at).map(p => [p.type, Number(p.value)]));
  return Date.UTC(part.year, part.month - 1, part.day, part.hour, part.minute, part.second);
}

/** The first set time after `after`, in milliseconds. Each date has one: a time the clocks skip comes later by what they
 *  skip, and of a time that comes twice the first counts. */
export function nextRun({days, minutes, timeZone}, after) {
  const format = new Intl.DateTimeFormat('en-u-ca-gregory-nu-latn-hc-h23', {timeZone, year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric'});
  const offset = at => wallClock(format, at) - Math.floor(at / 1000) * 1000;
  const today = Math.floor(wallClock(format, after) / DAY_MS) * DAY_MS;
  for (let day = 0; day <= 8; day++) {
    const wall = today + day * DAY_MS + minutes * 60_000;
    if (!days.includes(String(new Date(wall).getUTCDay()))) continue;
    const before = wall - offset(wall - DAY_MS), later = wall - offset(wall + DAY_MS);
    const at = wallClock(format, before) === wall || wallClock(format, later) !== wall ? before : later;
    if (at > after) return at;
  }
  throw new Error('No next time');
}
