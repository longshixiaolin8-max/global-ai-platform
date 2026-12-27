// Dates, worked out by the program. Models do not know what day it is and miscount days (docs/EXPERIMENTS.md).
// The names of months and units come from Intl, so this works for the languages below without word lists.
export const LANGUAGES = ['en', 'de', 'fr', 'es', 'pt', 'it', 'nl', 'sv', 'da', 'nb', 'fi', 'pl', 'cs', 'ro', 'hu', 'tr', 'el', 'ru', 'uk', 'id', 'vi', 'hi'];
const MAX_QUESTION = 1500, MAX_DATES = 3, MAX_AMOUNTS = 2; // a long text with many dates is a document, not a question about days
const DAY_MS = 86_400_000;

export const lower = text => text.normalize('NFKC').toLowerCase();
const escape = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export const anyOf = names => [...names.keys()].sort((a, b) => b.length - a.length).map(escape).join('|');

/** word -> value; a word that means different things in two languages is left out. */
function dictionary(entries) {
  const found = new Map(), unclear = new Set();
  for (const [raw, value] of entries) {
    const word = lower(raw).replace(/[.\s]+$/, '');
    if (word.length < 2 || /\d/.test(word)) continue;
    if (found.has(word) && found.get(word) !== value) unclear.add(word);
    found.set(word, value);
  }
  for (const word of unclear) found.delete(word);
  return found;
}
export const MONTHS = dictionary(LANGUAGES.flatMap(language => Array.from({length: 12}, (_, month) => ['long', 'short'].flatMap(style => [{month: style}, {day: 'numeric', month: style}]
  .map(options => [new Intl.DateTimeFormat(language, {...options, timeZone: 'UTC'}).formatToParts(new Date(Date.UTC(2026, month, 15))).find(p => p.type === 'month').value, month + 1]))).flat()));
const UNITS = dictionary([...LANGUAGES.flatMap(language => ['day', 'week', 'month', 'year'].flatMap(unit => [1, 2, 5, 100]
  .map(n => [new Intl.NumberFormat(language, {style: 'unit', unit, unitDisplay: 'long'}).formatToParts(n).filter(p => p.type === 'unit').map(p => p.value).join('').trim(), unit])))]);
const WEEKDAYS = dictionary(LANGUAGES.flatMap(language => Array.from({length: 7}, (_, day) =>
  [new Intl.DateTimeFormat(language, {weekday: 'long', timeZone: 'UTC'}).format(new Date(Date.UTC(2026, 1, 1 + day))), day]))); // 1 February 2026 is a Sunday
const CJK_UNITS = {日: 'day', 天: 'day', 일: 'day', 週: 'week', 周: 'week', 주: 'week', 月: 'month', 개월: 'month', 年: 'year', 년: 'year'};

const START = '(?<![\\p{L}\\p{N}.,/-])', END = '(?![\\p{L}\\p{N}])';
const re = source => new RegExp(source, 'gu');
export const DATES = [
  [re(`${START}(\\d{4})([-/.])(\\d{1,2})\\2(\\d{1,2})(?![\\p{N}])`), m => [m[1], m[3], m[4]]],
  [re('(?:(\\d{4})\\s*[年년]\\s*)?(\\d{1,2})\\s*[月월]\\s*(\\d{1,2})\\s*[日号일]'), m => [m[1], m[2], m[3]]],
  [re(`${START}(\\d{1,2})\\.\\s?(\\d{1,2})\\.\\s?(\\d{4})${END}`), m => [m[3], m[2], m[1]]],
  // 3/4/2026 is March in one country and April in another; only a number above 12 tells.
  [re(`${START}(\\d{1,2})/(\\d{1,2})/(\\d{4})${END}`), m => m[1] > 12 ? [m[3], m[2], m[1]] : m[2] > 12 || m[1] === m[2] ? [m[3], m[1], m[2]] : null],
  [re(`${START}(\\d{1,2})(?:st|nd|rd|th|er|[.ºª])?\\s+(?:of |de |di )?(${anyOf(MONTHS)})\\.?${END}(?:,?\\s+(?:de |del )?(\\d{4})${END})?`), m => [m[3], MONTHS.get(m[2]), m[1]]],
  [re(`(?<![\\p{L}\\p{N}])(${anyOf(MONTHS)})\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?${END}(?:,?\\s+(\\d{4})${END})?`), m => [m[3], MONTHS.get(m[1]), m[2]]],
];
const AMOUNTS = [
  [re(`${START}(\\d{1,4})[\\s-]?(${anyOf(UNITS)})${END}`), m => UNITS.get(m[2])],
  [re('(?<![\\p{N}.,月월])(\\d{1,4})\\s*(?:(日|天|일)(?:間|间|간)?|(週|周|주)(?:間|间|간)?|(?:か|ヶ|カ|ケ|ヵ|箇|个|個)(月)|(개월)|(年|년)(?:間|间|간)?)(?![\\p{N}本曜])'), m => CJK_UNITS[m.slice(2).find(Boolean)]],
];

const WEEKDAY = [[re(`(?<![\\p{L}\\p{N}])(${anyOf(WEEKDAYS)})${END}`), m => WEEKDAYS.get(m[1])], [/([日月火水木金土])曜/gu, m => '日月火水木金土'.indexOf(m[1])],
  [/(?:星期|礼拜|周|週)([日天一二三四五六])/gu, m => m[1] === '天' ? 0 : '日一二三四五六'.indexOf(m[1])]];

export const dayOf = (year, month, day) => {
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  return date.getUTCMonth() === month - 1 && date.getUTCDate() === Number(day) ? date : null;
};
const say = date => new Intl.DateTimeFormat('en-GB', {dateStyle: 'full', timeZone: 'UTC'}).format(date).replace(',', '');
const between = (from, to) => Math.round((to - from) / DAY_MS);
const count = (n, unit) => `${n} ${unit}${n === 1 ? '' : 's'}`;

function move(date, amount, unit) {
  if (unit === 'day' || unit === 'week') return new Date(date.getTime() + amount * (unit === 'week' ? 7 : 1) * DAY_MS);
  const months = date.getUTCFullYear() * 12 + date.getUTCMonth() + amount * (unit === 'year' ? 12 : 1), year = Math.floor(months / 12), month = months - year * 12;
  // 31 January and one month is the last day of February.
  for (let day = date.getUTCDate(); ; day--) { const found = dayOf(year, month + 1, day); if (found) return found; }
}

/** " (6 years and 2 days)", for a month or more: people ask for ages and terms in years and months. */
function inYears(from, to) {
  let months = (to.getUTCFullYear() - from.getUTCFullYear()) * 12 + to.getUTCMonth() - from.getUTCMonth();
  if (move(from, months, 'month') > to) months--;
  if (months < 1) return '';
  const parts = [[Math.floor(months / 12), 'year'], [months % 12, 'month'], [between(move(from, months, 'month'), to), 'day']].filter(([n]) => n).map(([n, unit]) => count(n, unit));
  return ` (${parts.join(', ').replace(/, ([^,]*)$/, ' and $1')})`;
}
/** "78 days (2 months and 16 days) from today" */
function distance(today, date) {
  const days = between(today, date);
  return days === 0 ? 'today' : days > 0 ? `${count(days, 'day')}${inYears(today, date)} from today` : `${count(-days, 'day')}${inYears(date, today)} ago`;
}

/** The day it is for the user, as midnight UTC. An unknown time zone counts as UTC. */
export function todayIn(timeZone, now = Date.now()) {
  let zone = 'UTC';
  try { new Intl.DateTimeFormat('en', {timeZone}); zone = timeZone ?? 'UTC'; } catch { /* keep UTC */ }
  const part = Object.fromEntries(new Intl.DateTimeFormat('en-u-ca-gregory-nu-latn', {timeZone: zone, year: 'numeric', month: 'numeric', day: 'numeric'}).formatToParts(now).map(p => [p.type, p.value]));
  return dayOf(part.year, part.month, part.day);
}
export const todayLine = today => ` Today is ${say(today)}.`;

/** Exact facts about the days a question names, or '' if it names none. */
export function dateNotes(question, today) {
  if (question.length > MAX_QUESTION) return '';
  let text = lower(question);
  const dates = [], amounts = [];
  for (const [pattern, read] of DATES) text = text.replace(pattern, (...found) => {
    const parts = read(found);
    if (!parts) return ' ; '; // unclear, and no part of it may be taken for something else
    const [year, month, day] = parts, known = year && dayOf(year, month, day);
    if (known) dates.push({at: found.find(f => typeof f === 'number'), date: known});
    else if (!year) {
      const near = [-4, -3, -2, -1, 0, 1, 2, 3, 4].map(n => dayOf(today.getUTCFullYear() + n, month, day)).filter(Boolean);
      const next = near.find(d => d >= today), last = near.findLast(d => d < today);
      if (next) dates.push({at: found.find(f => typeof f === 'number'), date: next, last});
    }
    return ' ; ';
  });
  for (const [pattern, unitOf] of AMOUNTS) for (const m of text.matchAll(pattern)) if (Number(m[1])) amounts.push({amount: Number(m[1]), unit: unitOf(m)});
  if (!dates.length && !amounts.length) {
    const days = new Set(WEEKDAY.flatMap(([pattern, read]) => [...text.matchAll(pattern)].map(read)));
    return days.size > 2 ? '' : [...days].map(day => {
      const ahead = (day - today.getUTCDay() + 7) % 7 || 7, first = move(today, ahead, 'day');
      return `The coming ${say(first).split(' ')[0]} is ${say(first)}, ${distance(today, first)}. The one after it is ${say(move(first, 1, 'week'))}, the one before it ${say(move(first, -1, 'week'))}.`;
    }).join('\n');
  }
  if (dates.length > MAX_DATES || (!dates.length && amounts.length !== 1)) return '';
  const lines = dates.sort((a, b) => a.at - b.at).map(({date, last}) => last
    ? `The next ${say(date).replace(/^\S+ | \d+$/g, '')} is ${say(date)}, ${distance(today, date)}. The last one was ${say(last)}, ${distance(today, last)}.`
    : `${say(date)} is ${distance(today, date)}.`);
  if (amounts.length <= MAX_AMOUNTS) for (const {amount, unit} of amounts) for (const {date} of dates.length ? dates : [{date: today}]) {
    const [after, before] = [move(date, amount, unit), move(date, -amount, unit)], name = dates.length ? say(date) : 'today';
    if ([after, before].every(d => d.getUTCFullYear() >= 1000 && d.getUTCFullYear() <= 9999))
      lines.push(`${count(amount, unit)} after ${name}: ${say(after)}. ${count(amount, unit)} before ${name}: ${say(before)}.`);
  }
  for (const [i, a] of dates.entries()) for (const b of dates.slice(i + 1)) {
    const [from, to] = a.date <= b.date ? [a.date, b.date] : [b.date, a.date], days = between(from, to);
    lines.push(`From ${say(from)} to ${say(to)}: ${count(days, 'day')}${inYears(from, to)}, or ${count(days + 1, 'day')} if both days count.`);
  }
  return [...new Set(lines)].join('\n');
}

/** The question with the facts, for the model only. Below the question a small model uses them more often than above it. */
export const withDates = (question, notes) => notes ? `${question}\n\n<calendar>\n${notes}\n</calendar>\nThe calendar is exact. If the answer is in it, copy it from there and do not count days yourself. Do not mention the calendar.` : question;
