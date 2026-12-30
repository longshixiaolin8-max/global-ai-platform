// "Last month" as exact days, and which sentences of a file belong to another time. No model is asked:
// told today's date, small models still put last year into a report about this year (docs/EXPERIMENTS.md).
import {setImmediate} from 'node:timers/promises';
import {anyOf, dayOf, DATES, lower, MONTHS} from './dates.mjs';

const escape = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const day = (year, month, date) => new Date(Date.UTC(year, month, date)); // months from 0, and beyond the year

/** First and last day of a unit, counted from the one that today is in. Weeks start on Monday. */
function range(today, unit, step) {
  const [y, m, d] = [today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()], monday = d - (today.getUTCDay() + 6) % 7, quarter = m - m % 3;
  return {day: () => [day(y, m, d + step), day(y, m, d + step)], week: () => [day(y, m, monday + 7 * step), day(y, m, monday + 7 * step + 6)],
    month: () => [day(y, m + step, 1), day(y, m + step + 1, 0)], quarter: () => [day(y, quarter + 3 * step, 1), day(y, quarter + 3 * step + 3, 0)],
    year: () => [day(y + step, 0, 1), day(y + step, 11, 31)]}[unit]();
}

// What each language calls the unit before, this one and the next: "last month", "el mes pasado", 先月.
// Only languages whose words for "since" and "until" stand in OPEN. "Today" is left out: "what must I do today" is about more than one day.
const LANGUAGES = ['en', 'de', 'fr', 'es', 'pt', 'it', 'nl', 'ja', 'zh', 'zh-Hant', 'ko'];
const PHRASES = LANGUAGES.flatMap(language => ['day', 'week', 'month', 'quarter', 'year'].flatMap(unit => [-1, 0, 1].filter(step => step || unit !== 'day').flatMap(step => {
  const words = lower(new Intl.RelativeTimeFormat(language, {numeric: 'auto'}).format(step, unit)).replace(/^(?:(?:el|la|le|il|o|a) |l['’])/u, '');
  return /\d/.test(words) ? [] : [{unit, step, words, cjk: /^(?:ja|zh)/.test(language), german: language === 'de'}];
}))).concat({unit: 'year', step: -1, words: '去年', cjk: true})
  .sort((a, b) => b.words.length - a.words.length)
  .map(({unit, step, words, cjk, german}) => {
    // "letzten Monat", "letztes Jahr" and "im letzten Jahr" are one phrase.
    const source = german ? escape(words).replace(/^(\p{L}{4,}?)(?:en|er|es|em|e)(?= )/u, '$1\\p{L}{1,2}') : escape(words);
    // 今年度 is a business year, 一昨年 the year before last, 上上个月 the month before last.
    return {unit, step, pattern: new RegExp(cjk ? `(?<![一上下])${source}(?!度)` : `(?<![\\p{L}\\p{N}])${source}(?![\\p{L}\\p{N}])`, 'gu')};
  });

// "Since 2024" and "until May" reach into other times, so such a sentence is never dropped, and such a request drops nothing.
const OPEN = new RegExp(`(?<!\\p{L})(?:${['since|until|till|before|after|from|between|through|onwards?|valid', 'seit|bis|vor|nach|ab|zwischen|gültig',
  'depuis|jusqu\\p{L}*|avant|après|dès|partir|entre', 'desde|hasta|antes|después|entre|partir', 'até|depois', 'dal|dalla|dall|fino|prima|dopo|tra|fra', 'sinds|tot|voor|na|vanaf|tussen'].join('|')})(?!\\p{L})`
  + '|から|まで|以降|以来|以前|以後|[从從自到至]|之前|之后|之後|以后|以後|截止|부터|까지|이후|이전', 'iu');
// "Compared to last month" needs this month too.
const COMPARED = new RegExp('(?<!\\p{L})(?:than|versus|vs|against|trends?|growth|als|gegenüber|trend|évolution|(?:más|menos|mais|plus|moins|mayor|mejor|maior|melhor)(?!\\p{L}).*(?<!\\p{L})que|frente|respecto|rispetto|dan)(?!\\p{L})|compar|confront|vergl|vergel|relação'
  + '|より|比べ|比較|推移|対比|前年|比较|比較|相比|对比|對比|보다|비교|대비', 'iu');

const MONTH_YEAR = [
  [/(\d{4})\s*[年년]\s*(\d{1,2})\s*[月월](?!\s*\d)/gu, m => [m[1], m[2]]],
  [new RegExp(`(?<![\\p{L}\\p{N}])(${anyOf(MONTHS)})\\.?,?\\s+(?:of |de |del )?(\\d{4})(?![\\p{L}\\p{N}])`, 'gu'), m => [m[2], MONTHS.get(m[1])]],
  [/(?<![\p{L}\p{N}./-])((?:19|20)\d\d)[-/](0[1-9]|1[0-2])(?![\p{N}/-])/gu, m => [m[1], m[2]]],
];
// A bare number is only a year after a short word ("in 2025") or in a heading: 2025 can also be an amount.
const YEAR = [[/(?<!\d)((?:19|20)\d\d)\s*[年년]/gu, m => m[1]], [/(?<![\p{L}\p{N}])\p{L}{1,3}\s((?:19|20)\d\d)(?![\p{N}\p{L}]|[.,]\d|\s?[€$£¥%])/gu, m => m[1]]];
const HEADING_YEAR = [[/(?<![\d.,/-])((?:19|20)\d\d)(?![\d€$£¥%]|[.,/-]\d)/gu, m => m[1]]];

/** The times a text names, as [first day, last day]. Dates without a year are unclear and left out. */
export function timesIn(text, isHeading = false) {
  const times = [];
  if (!/\d/.test(text)) return times;
  let rest = lower(text);
  const take = (patterns, read) => { for (const [pattern, parts] of patterns) rest = rest.replace(pattern, (...found) => {
    const time = parts(found) && read(parts(found));
    if (time?.every(Boolean)) times.push(time);
    return ' ; ';
  }); };
  take(DATES, ([y, m, d]) => { const date = y && dayOf(y, m, d); return date && [date, date]; });
  take(MONTH_YEAR, ([y, m]) => m >= 1 && m <= 12 && [day(+y, m - 1, 1), day(+y, +m, 0)]);
  take(isHeading ? [...YEAR, ...HEADING_YEAR] : YEAR, y => [day(+y, 0, 1), day(+y, 11, 31)]);
  return times;
}

/** Sentences, without ending one at the point of "3. Februar". */
export function sentencesIn(text) {
  const sentences = [];
  for (const {segment} of segmenter.segment(text)) {
    if (ENDS_IN_DAY.test(sentences.at(-1) ?? '') && STARTS_WITH_MONTH.test(lower(segment))) sentences.push(sentences.pop() + segment);
    else sentences.push(segment);
  }
  return sentences;
}
const segmenter = new Intl.Segmenter('en', {granularity: 'sentence'}); // making one takes longer than reading a line
const ENDS_IN_DAY = /(?<!\d)\d{1,2}\.\s+$/, STARTS_WITH_MONTH = new RegExp(`^(?:${anyOf(MONTHS)})(?!\\p{L})`, 'u');

/** The time a request is about: [{words, from, to}]. Empty when it names none in words like "last month", or when other times matter too. */
export function periodsIn(request, today) {
  let rest = lower(request);
  if (OPEN.test(rest) || COMPARED.test(rest)) return [];
  const found = [];
  for (const {unit, step, pattern} of PHRASES) rest = rest.replace(pattern, words => {
    const [from, to] = range(today, unit, step);
    found.push({words, from, to});
    return ' ; ';
  });
  // "This year and 2024". Dates alone set no limit: "the contract of 3 May 2026" asks for all that stands in it.
  return found.length ? [...found, ...timesIn(rest, true).map(([from, to]) => ({words: null, from, to}))] : [];
}

// The date of a heading counts for the lines below it, also under a smaller heading without a date.
const headingTimes = line => OPEN.test(line) ? null : timesIn(line, true); // null: open to all times
const levelOf = line => /^#*/.exec(line.trim())[0].length;
function under(headings, line) {
  const level = levelOf(line);
  return [...headings.filter(h => h.level < level), {level, times: headingTimes(line)}];
}
const inForce = headings => headings.findLast(h => !h.times || h.times.length)?.times ?? [];
const isHeading = line => /^\s*#{1,6}\s/.test(line);

/** The headings of a file with their lines (from 1): [[line, heading]]. */
export const headingLines = text => text.split('\n').flatMap((line, i) => isHeading(line) ? [[i + 1, line]] : []);
/** Those that stand above a line. A passage does not show them all. */
export function headingsAbove(lines, line) {
  const found = [];
  for (const [, heading] of lines.slice(0, lines.findLastIndex(([at]) => at < line) + 1).reverse())
    if (!found.length || levelOf(heading) < levelOf(found[0])) found.unshift(heading);
  return found.reduce(under, []);
}

/** The text without the sentences that belong only to other times, on the same lines as before. */
export function within(text, periods, headings = []) {
  if (!periods.length) return {text, dropped: [], headings};
  const fits = times => !times?.length || times.some(([from, to]) => periods.some(p => from <= p.to && to >= p.from));
  const dropped = [];
  const lines = text.split('\n').map(line => {
    if (isHeading(line)) return fits(inForce(headings = under(headings, line))) ? line : '';
    let times = inForce(headings);
    if (!/\d/.test(line) && fits(times)) return line; // nothing in it can name another time
    return (line.includes('\t') ? [line] : sentencesIn(line)).filter(sentence => {
      if (!sentence.trim()) return true;
      if (OPEN.test(sentence)) return true;
      const own = timesIn(sentence);
      if (own.length) times = own; // and for what follows: "In May 2025 we bought a fridge. It cost 900 dollars."
      if (!fits(times)) dropped.push(sentence.trim());
      return fits(times);
    }).join('');
  });
  return {text: lines.join('\n'), dropped, headings};
}

const AT_ONCE = 100_000; // characters; the strangest lines take 0.15 seconds
/** What within() leaves of a whole file. Others are served in between. */
export async function fileWithin(text, periods) {
  if (!periods.length) return text;
  const parts = [];
  for (let at = 0, headings = []; at <= text.length;) {
    const next = text.indexOf('\n', at + AT_ONCE), end = next < 0 ? text.length : next;
    const part = within(text.slice(at, end), periods, headings);
    parts.push(part.text);
    headings = part.headings;
    at = end + 1;
    await setImmediate();
  }
  return parts.join('\n');
}
