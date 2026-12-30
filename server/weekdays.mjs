// Finds weekdays in an answer that do not fit their date, by counting, not by asking a model. A wrong warning would be
// worse than a missing one, so everything unclear is left alone: ranges, dates of two countries, dates without a year in old times.
import {DATES, WEEKDAYS, anyOf, dayOf, lower} from './dates.mjs';

const MAX_FOUND = 5, OLDEST = 1900, MAX_TEXT = 100_000, NEAR = 40;
const JAPANESE = '日月火水木金土', KOREAN = '일월화수목금토', CHINESE = '日一二三四五六';
const NAMES = new Map([...WEEKDAYS, ...['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'].map((name, day) => [name, day]), ['tues', 2], ['thur', 4], ['thurs', 4]]);
const NUMBERS = new Map([...NAMES, ['天', 0], ...[JAPANESE, KOREAN, CHINESE].flatMap(names => [...names].map((name, day) => [name, day]))]);
const NAME = `(?<![\\p{L}\\p{N}])(${anyOf(NAMES)})(?![\\p{L}\\p{N}])(?:(?<=(?<!\\p{L})\\p{L}{3})\\.)?`; // "Mon." but not the end of a sentence
const SIGN = `([${JAPANESE}])曜日?|([${KOREAN}])요일|(?:星期|礼拜|週|周)([${CHINESE}天])`;
// "Monday, 28 December", "**Montag**, den 28. Dezember", "月曜日（12月28日"
const BEFORE = new RegExp(`(?:${NAME}|${SIGN})[ ,、*_(]{0,6}(?:(?:den|der|dem|the|le|el|il|dia|día|d\\.) )?[*_]{0,2}$`, 'u');
// "28 December (Monday)", "12月28日(月・祝)", "12月28日 月曜日", but not "12月28日、火曜日の会議"
const AFTER = new RegExp(`^[*_]{0,2}(?: ?\\( ?(?:${NAME}|${SIGN}|([${JAPANESE}${KOREAN}])(?:[・,]祝)?) ?\\)|[ ,、]?(?:${SIGN})(?!日?の))`, 'u');
// "Monday to Friday, 28 December to 1 January": the weekday beside the date is not the one of the date.
const RANGE = new RegExp(`(?:${NAME}|${SIGN}|[${JAPANESE}${KOREAN}])[^\\p{N}\\n]{0,8}$`, 'u');
const SLASHED = [/(?<![\p{N}/.-])(\d{1,2})\/(\d{1,2})(?=\s?\([日月火水木金土](?:曜日?)?\))/gu, m => [undefined, m[1], m[2]]];
const YEAR = /(?<![\p{N}.,])(?:1[89]|2[01])\d\d(?![\p{N}])/gu;

const dayNumber = found => found ? NUMBERS.get(found.slice(1).find(Boolean)) : undefined;

/** The dates in a text, in the order they were read: {start, year, month, date, day, written}. day: the weekday that stands beside it, if any. */
function datesIn(answer) {
  const plain = answer.normalize('NFKC'), text = lower(answer), shown = plain.length === text.length ? plain : text;
  const read = new Uint8Array(text.length), found = []; // which characters belong to a date already
  for (const [pattern, partsOf] of [...DATES, SLASHED]) for (const m of text.matchAll(pattern)) {
    const from = m.index, to = from + m[0].length, parts = partsOf(m);
    if (read.subarray(from, to).includes(1)) continue;
    read.fill(1, from, to);
    if (!parts) continue;
    const [year, month, date] = parts.map(part => part === undefined ? undefined : Number(part));
    const left = text.slice(Math.max(0, from - NEAR), from), before = BEFORE.exec(left), after = before ? null : AFTER.exec(text.slice(to, to + NEAR));
    if (before && RANGE.test(left.slice(0, before.index))) { found.push({start: from, year, month, date}); continue; }
    const start = before ? from - before[0].length : from, written = shown.slice(start, after ? to + after[0].length : to);
    found.push({start, year, month, date, day: dayNumber(before ?? after), written: written.replace(/[*_]+/g, '').replace(/\.$/, '').trim()});
  }
  return found;
}

/** [{written, date}], for example [{written: 'Monday, 29 December', date: '2026-12-29'}]. today: midnight UTC; without it only dates with a year count. */
export function wrongWeekdays(answer, today = null) {
  if (answer.length > MAX_TEXT) return [];
  const near = today ? [-1, 0, 1].map(n => today.getUTCFullYear() + n) : [], oldTimes = [...lower(answer).matchAll(YEAR)].some(([year]) => !near.includes(Number(year)));
  const found = new Map();
  for (const {start, year, month, date, day, written} of datesIn(answer)) {
    if (day === undefined || (year ? year < OLDEST : oldTimes)) continue;
    // Without a year it may be the last one or the next one. It is only wrong if it fits neither.
    const days = (year ? [year] : near).map(y => dayOf(y, month, date)).filter(Boolean);
    const possible = year ? days : [days.findLast(d => d < today), days.find(d => d >= today)].filter(Boolean).sort((a, b) => Math.abs(a - today) - Math.abs(b - today));
    if (!possible.length || possible.some(d => d.getUTCDay() === day)) continue;
    found.set(possible[0].getTime(), {start, written, date: possible[0].toISOString().slice(0, 10)});
  }
  return [...found.values()].sort((a, b) => a.start - b.start).slice(0, MAX_FOUND).map(({written, date}) => ({written, date}));
}

/** False when a sentence gives a date another weekday than its source, or one that the source does not give and the calendar does not know. */
export function weekdaysSupported(claim, source) {
  const said = datesIn(claim).filter(d => d.day !== undefined);
  if (!said.length || source.length > MAX_TEXT) return true;
  const known = datesIn(source);
  return said.every(({year, month, date, day}) => {
    const same = known.filter(d => d.month === month && d.date === date && (!year || !d.year || d.year === year)), given = same.filter(d => d.day !== undefined);
    if (given.length) return given.some(d => d.day === day);
    const days = (year ? [year] : same.map(d => d.year).filter(Boolean)).filter(y => y >= OLDEST).map(y => dayOf(y, month, date)).filter(Boolean);
    return !days.length || days.some(d => d.getUTCDay() === day);
  });
}
