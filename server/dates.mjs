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
  .map(n => [new Intl.NumberFormat(language, {style: 'unit', unit, unitDisplay: 'long'}).formatToParts(n).filter(p => p.type === 'unit').map(p => p.value).join('').trim(), unit]))),
  // "in 21 Tagen", "před 5 dny": in these languages the unit has other forms in a sentence.
  ...['de', 'cs', 'fi', 'hu'].flatMap(language => ['day', 'week', 'month', 'year'].flatMap(unit => [1, -1, 5, -5].map(n =>
    [new Intl.RelativeTimeFormat(language).format(n, unit).match(/\d\s+(\p{L}+)/u)[1], unit])))]);
export const WEEKDAYS = dictionary(LANGUAGES.flatMap(language => Array.from({length: 7}, (_, day) =>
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

const WEEKDAY = [[re(`(?<![\\p{L}\\p{N}])(${anyOf(WEEKDAYS)})s?${END}`), m => WEEKDAYS.get(m[1])], [/([日月火水木金土])曜/gu, m => '日月火水木金土'.indexOf(m[1])],
  [/(?:星期|礼拜|周|週)([日天一二三四五六])/gu, m => m[1] === '天' ? 0 : '日一二三四五六'.indexOf(m[1])]];

export const dayOf = (year, month, day) => {
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  return date.getUTCMonth() === month - 1 && date.getUTCDate() === Number(day) ? date : null;
};
export const say = date => new Intl.DateTimeFormat('en-GB', {dateStyle: 'full', timeZone: 'UTC'}).format(date).replace(',', '');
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
  if (timeZone === 'UTC') return new Date(Math.floor(now / DAY_MS) * DAY_MS); // asked for every answer of a chat
  let zone = 'UTC';
  try { new Intl.DateTimeFormat('en', {timeZone}); zone = timeZone ?? 'UTC'; } catch { /* keep UTC */ }
  const part = Object.fromEntries(new Intl.DateTimeFormat('en-u-ca-gregory-nu-latn', {timeZone: zone, year: 'numeric', month: 'numeric', day: 'numeric'}).formatToParts(now).map(p => [p.type, p.value]));
  return dayOf(part.year, part.month, part.day);
}
export const todayLine = today => ` Today is ${say(today)}.`;

// "tomorrow" and "next week" in the languages above and three more, as Intl says them.
const phrases = units => [...new Set([...LANGUAGES, 'ja', 'zh', 'zh-TW', 'ko'].flatMap(language => units
  .map(([n, unit]) => lower(new Intl.RelativeTimeFormat(language, {numeric: 'auto'}).format(n, unit)))))].filter(words => !/\d/.test(words));
const HAN = /[\p{Script=Han}\p{Script=Hangul}]/u; // written without spaces between words
const anyPhrase = (units, more = []) => new RegExp(`(?<![\\p{L}\\p{N}])(?<!guten )(?:${[...more, ...phrases(units)].filter(w => !HAN.test(w)).map(escape).join('|')})${END}|${phrases(units).filter(w => HAN.test(w)).map(escape).join('|')}`, 'u');
const TOMORROW = [[2, anyPhrase([[2, 'day']], ['day after tomorrow'])], [1, anyPhrase([[1, 'day']])]], THESE_WEEKS = anyPhrase([[0, 'week'], [1, 'week']]);
// A month without a day. "May" and "March" are ordinary words too.
const MONTH_NAME = re(`(?<![\\p{L}\\p{N}])(${anyOf(new Map([...MONTHS].filter(([name]) => name.length > 3 && name !== 'march')))})(?:${END}|(?=woche))|(?<!\\p{N})(1[0-2]|[1-9])[月월]`);
const MAX_WEEKS = 6; // a whole month
const ASKS = /(?:[?？؟]|か。)[\s"'”’»」)]*$/u;
const LISTS_DAYS = /(?:,[^.,]*){3}\./; // the rows of weeks(); a sentence with facts has fewer commas

/** "Monday 28 December" or "12月28日(月)": small models mix up days when they must also translate them. With the year where it is new. */
function sayDays(days, language) {
  const parts = {weekday: language ? 'short' : 'long', day: 'numeric', month: 'long', timeZone: 'UTC'};
  return days.map((day, i) => new Intl.DateTimeFormat(language ?? 'en-GB', {...parts,
    ...(day.getUTCFullYear() !== days[language ? i - 1 : i + 1]?.getUTCFullYear() && {year: 'numeric'})}).format(day).replace(',', '')).join(', ');
}

/** The weeks a question is about, day by day, so that a plan or an invitation gets the right weekdays. `text`: without its dates. */
function weeks(text, dates, today, language) {
  const found = new Set(), monday = date => move(date, -((date.getUTCDay() + 6) % 7), 'day'), add = (date, n = 0) => found.add(move(monday(date), n, 'week').getTime());
  for (const {date} of dates) if (date >= today && between(today, date) < 400) {
    add(date, -1);
    add(date);
  }
  const weekdays = new Set(WEEKDAY.flatMap(([pattern, read]) => [...text.matchAll(pattern)].map(read))), month = [];
  const months = new Set([...text.matchAll(MONTH_NAME)].map(([, name, number]) => name ? MONTHS.get(name) : Number(number)));
  if (months.size < 3) for (const at of months) { // more are a table or a story
    const year = today.getUTCFullYear() + (at < today.getUTCMonth() + 1);
    for (let day = dayOf(year, at, 1); day.getUTCMonth() === at - 1; day = move(day, 1, 'day')) month.push(day);
  }
  // "every Tuesday in January"
  if (weekdays.size && weekdays.size < 3 && month.length)
    return [...weekdays].map(weekday => `${sayDays(month.filter(day => day.getUTCDay() === weekday), language)}.`);
  for (const day of month) add(day);
  if (!found.size && (weekdays.size || THESE_WEEKS.test(text))) for (const n of [0, 1]) add(today, n);
  const now = monday(today).getTime(), name = new Intl.RelativeTimeFormat(language ?? 'en', {numeric: 'auto'});
  return [...found].sort((a, b) => a - b).filter(week => week >= now && week + 6 * DAY_MS > today).slice(0, MAX_WEEKS).map(week => {
    const from = Math.round((week - now) / DAY_MS / 7);
    return `${from < 2 ? `${name.format(from, 'week')}: ` : ''}${sayDays(Array.from({length: 7}, (_, n) => move(new Date(week), n, 'day')), language)}.`;
  });
}

/** Exact facts about the days a question names, or '' if it names none. */
export function dateNotes(question, today) {
  if (question.length > MAX_QUESTION) return '';
  const {lines: known, dates, text} = facts(question, today), lines = [...known];
  const language = /[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(text) ? 'ja' : /\p{Script=Hangul}/u.test(text) ? 'ko' : /\p{Script=Han}/u.test(text) ? 'zh' : null;
  // "the day after tomorrow" must not be taken for "tomorrow".
  let rest = text;
  for (const [n, words] of TOMORROW) rest = rest.replace(words, found => { lines.push(`${found}: ${sayDays([move(today, n, 'day')], language)}`); return ' ; '; });
  // "How many days until 9 April?" is answered by the facts. A list of days would only distract from them.
  const answered = known.length > 0 && ASKS.test(question) && !THESE_WEEKS.test(text);
  return [...lines, ...(answered || dates.length > MAX_DATES ? [] : weeks(text, dates, today, language))].join('\n');
}

function facts(question, today) {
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
    return {text, dates, lines: days.size > 2 || text.search(MONTH_NAME) >= 0 ? [] : [...days].map(day => {
      const ahead = (day - today.getUTCDay() + 7) % 7 || 7, first = move(today, ahead, 'day');
      return `The coming ${say(first).split(' ')[0]} is ${say(first)}, ${distance(today, first)}. The one after it is ${say(move(first, 1, 'week'))}, the one before it ${say(move(first, -1, 'week'))}.`;
    })};
  }
  if (dates.length > MAX_DATES || (!dates.length && amounts.length !== 1)) return {text, dates, lines: []};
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
  return {text, dates, lines: [...new Set(lines)]};
}

const MAX_FILE_DATES = 12, MAX_PERIODS = 6;
// Which way a period counts, by the words right behind or in front of it: "30 days before", "24 months from", "within 21 days". Without such a word it is left alone.
const near = words => re(`^[^.;。、,]{0,16}?(?<![\\p{L}\\p{N}])(?:${words})(?!\\p{L})`), front = words => re(`(?<![\\p{L}\\p{N}])(?:${words})\\s*$`);
const BACK = [near('before|prior|vor|avant|antes|prima|voor|före|innan|før|ennen|przed|před|înainte|előtt|önce|πριν|до|перед|sebelum|trước|पहले'), /^\s*(?:以?前|전)/u];
const ON = [near('after|from|since|nach|ab|seit|après|depuis|à compter|después|desde|a partir|após|depois|dopo|dal|dalla|dall|vanaf|na|efter|från|fra|etter|jälkeen|po|od|după|sonra|içinde|itibaren|μετά|από|после|с|після|від|setelah|sejak|kể từ|बाद|से'),
  /^\s*(?:以内|以內|之?[後后内]|이내|후)/u];
const WITHIN = [front('within|innerhalb(?: von)?|binnen|dans|dans les|sous|en|dentro de|em|entro|inom|inden|w ciągu|în|в течение|протягом|dalam|trong|vòng'), /(?:から|自|부터)\s*$/u];
const some = (patterns, text) => patterns.some(p => text.search(p) >= 0);
const wordsOf = text => text.match(/\p{L}{4,}/gu) ?? [];
function periodNote(starts, today, amount, unit, back, japanese) {
  const day = date => japanese ? new Intl.DateTimeFormat('ja', {dateStyle: 'long', timeZone: 'UTC'}).format(date) : say(date).replace(/^\S+ /, '');
  const all = starts.map(start => ({start, date: move(start, back ? -amount : amount, unit)})), ahead = all.filter(p => p.date >= today);
  // Of two possible days, one that is over is hardly the one that was meant.
  const parts = (ahead.length ? ahead : all).map(({start, date}) => {
    const days = between(today, date);
    return japanese ? `${day(start)}の${amount}${{day: '日', week: '週間', month: 'か月', year: '年'}[unit]}${back ? '前' : '後'}は${day(date)}、${fromToday(days, japanese)}`
      : `${count(amount, unit)} ${back ? 'before' : 'after'} ${day(start)}: ${day(date)}, ${fromToday(days, japanese)}`;
  });
  return japanese ? `（${parts.join('。')}）` : ` (${parts.join('; ')})`;
}
const fromToday = (days, japanese) => japanese ? days ? `今日${days > 0 ? `から${days}日後` : `の${-days}日前`}` : '今日'
  : days ? days > 0 ? `in ${count(days, 'day')}` : `${count(-days, 'day')} ago` : 'today';
/** The dates of a text by line, and the periods that start at them: {line, dates: [{end, date}], periods: [{end, note}]}. */
function datesOf(text, today, japanese) {
  const starts = new Map(); // date -> the words in front of it, which say what day it is: "Arrival 12 February"
  const lines = text.split('\n').map(line => {
    let rest = lower(line);
    const dates = [], periods = [];
    if (rest.length !== line.length) return {line, rest: '', dates, periods}; // the places would not match
    for (const [pattern, read] of DATES) rest = rest.replace(pattern, (...match) => {
      const [year, month, day] = read(match) ?? [], date = year && dayOf(year, month, day);
      const at = match.find(m => typeof m === 'number'), end = at + match[0].length;
      if (date) starts.set(date.getTime(), [...starts.get(date.getTime()) ?? [], ...wordsOf(rest.slice(Math.max(0, at - 40), at).replace(/^.*[.,;。、]/, ''))]);
      if (date && !/^(?:[a-z\d]|[-_/.:][a-z\d])/i.test(line.slice(end))) dates.push({end, date}); // not in a time stamp or a file name
      return ';'.repeat(match[0].length);
    });
    return {line, rest, dates, periods};
  });
  // "Within 21 days of the invoice date" is counted from the date of the text, or from both if there are two and no word tells which.
  if (starts.size && starts.size < 3) for (const {rest, periods} of lines) for (const [pattern, unitOf] of AMOUNTS) for (const m of rest.matchAll(pattern)) {
    const after = m.index + m[0].length, tail = rest.slice(after, after + 60), back = some(BACK, tail);
    if (!Number(m[1]) || !back && !some(ON, tail) && !some(WITHIN, rest.slice(Math.max(0, m.index - 30), m.index))) continue;
    const end = after + rest.slice(after).search(/[.,;:!?]?\s*$|[.,;:!?]\s|[。、；]/), about = wordsOf(rest.slice(after, end));
    // Counting back from a day that is over helps nobody; the text then means another day, such as the end of a stay.
    const possible = [...starts.keys()].filter(d => !back || d >= today).sort((a, b) => a - b), named = possible.filter(d => starts.get(d).some(word => about.includes(word)));
    const from = (named.length === 1 ? named : possible).map(d => new Date(d));
    if (from.length) periods.push({end, note: periodNote(from, today, Number(m[1]), unitOf(m), back, japanese)});
  }
  return lines;
}

/** Texts of files with the weekday and the distance from today behind every date that has a year, and the day on which a period ends. For the model only. */
export function datedTexts(texts, today) {
  const all = texts.map(text => { const japanese = /[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(text); return {japanese, lines: datesOf(text, today, japanese)}; });
  const total = kind => all.reduce((sum, {lines}) => sum + lines.reduce((n, line) => n + line[kind].length, 0), 0);
  if (total('dates') > MAX_FILE_DATES) return texts; // a table of dates
  const withPeriods = total('periods') <= MAX_PERIODS;
  return all.map(({japanese, lines}) => lines.map(({line, dates, periods}) => {
    const notes = dates.map(({end, date}) => {
      const weekday = new Intl.DateTimeFormat(japanese ? 'ja' : 'en', {weekday: 'long', timeZone: 'UTC'}).format(date), far = fromToday(between(today, date), japanese);
      return {end, note: japanese ? `（${weekday}、${far}）` : ` (${weekday}, ${far})`};
    });
    return [...notes, ...withPeriods ? periods : []].sort((a, b) => b.end - a.end).reduce((out, {end, note}) => out.slice(0, end) + note + out.slice(end), line);
  }).join('\n'));
}

/** The question with the facts, for the model only. Below the question a small model uses them more often than above it. */
export const withDates = (question, notes) => notes ? `${question}\n\n<calendar>\n${notes}\n</calendar>\n${LISTS_DAYS.test(notes)
  ? 'The calendar is exact: take every date and weekday from it and do not count days yourself. It is only a help, so still write everything the message above asks for, and do not mention the calendar.'
  : 'The calendar is exact. If the answer is in it, copy it from there and do not count days yourself. Do not mention the calendar.'}` : question;
