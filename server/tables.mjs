// Sums, counts and comparisons over a whole table. The model only picks a calculation from fixed choices;
// this program does the arithmetic over every row, because models state wrong totals with confidence (TEST_REPORT.md).
import {estimateTokens} from './local-ai.mjs';
import {createCaller} from './report.mjs';
import {hasTables, rowsOf} from './sheets.mjs';

/** Local models that picked the right calculation often enough when it was measured. Llama 3.2 3B and Gemma 3 4B did not. */
export const CALCULATORS = ['qwen3.5:4b'];

const MAX_COLUMNS = 40, MAX_PROMPT_TOKENS = 1200, MAX_FILTERS = 3;
const LISTED_VALUES = 12, LISTED_ROWS = 12, LISTED_GROUPS = 20;
export const MAX_RESULT_TOKENS = 400;
const NONE = '(none)', EMPTY = '(empty)';
const CALCULATIONS = ['none', 'count', 'sum', 'average', 'highest', 'lowest'];
const COMPARISONS = ['is', 'is not', 'contains', '>=', '<=', '>', '<'];

// A cell is a text, or [text, number] when it can be calculated with.
const textOf = cell => Array.isArray(cell) ? cell[0] : cell ?? '';
const valueOf = cell => Array.isArray(cell) ? cell[1] : null;
const isDate = text => /^\d{4}-\d\d-\d\d(?: \d\d:\d\d(?::\d\d)?)?$/.test(text), isTime = text => /^\d\d+:\d\d(?::\d\d)?$/.test(text);
const plain = value => String(Number(value.toPrecision(12)));
const same = text => text.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();

/** If the question needs a calculation over a table that was found: a passage with the exact result. Otherwise null. */
export async function calculateFor({ai, model, signal, knowledge, userId, passages, question, earlier, onStart = () => {}}) {
  for (const passage of passages.slice(0, 2)) {
    const row = passage.page && hasTables(passage.name) && rowsOf(passage.content)?.rows[0];
    const table = row && knowledge.table(userId, passage.documentId, passage.page, row);
    if (!table || table.rows.length < 2) continue;
    onStart();
    const choice = await chooseCalculation({ai, model, signal, question, earlier, table}), result = choice && calculate(table, choice);
    return result && {...passage, content: resultText(table, result), calculation: forDisplay(result), rows: table.rowsAt};
  }
  return null;
}

/** The result first. Of the same table only the best part stays, so that the model does not add up some of the rows itself. */
export function withResult(passages, result) {
  const isMore = p => p.documentId === result.documentId && p.page === result.page && p.position !== result.position &&
    rowsOf(p.content)?.rows[0] >= result.rows[0] && rowsOf(p.content).rows[0] <= result.rows[1];
  return [result, ...passages.filter(p => !isMore(p))].slice(0, passages.length + 1);
}

/** Lets the model say which calculation the question needs. Null when it needs none or the table is too wide to describe. */
export async function chooseCalculation({ai, model, signal, question, earlier = '', table}) {
  const {columns} = table, about = columns.length <= MAX_COLUMNS && describe(table);
  if (!about || estimateTokens(about) > MAX_PROMPT_TOKENS) return null;
  const pick = values => ({type: 'string', enum: values}), object = properties => ({type: 'object', additionalProperties: false, required: Object.keys(properties), properties});
  // Models write the fields in alphabetical order.
  const schema = object({calculation: pick(CALCULATIONS), column: pick([...columns, NONE]),
    filters: {type: 'array', maxItems: MAX_FILTERS, items: object({column: pick(columns), compare: pick(COMPARISONS), value: {type: ['string', 'number']}})}, forEach: pick([...columns, NONE])});
  const valid = c => CALCULATIONS.includes(c?.calculation) && [...columns, NONE].includes(c.column) && [...columns, NONE].includes(c.forEach) &&
    Array.isArray(c.filters) && c.filters.every(f => columns.includes(f?.column) && COMPARISONS.includes(f.compare) && (typeof f.value === 'string' || Number.isFinite(f.value)));
  const choice = await createCaller(ai, model, signal).json(`A program can calculate over all rows of a table. Say which calculation answers the question.\n\n` +
    `<table>\n${about}\n</table>\n\n${earlier && `<earlier-question>\n${earlier.slice(0, 500)}\n</earlier-question>\n`}<question>\n${question.slice(0, 1500)}\n</question>\n\n` +
    '- calculation: "count" for how many rows, "sum" for a total, "average", "highest" or "lowest". ' +
    '"none" if the question only looks something up in a row, or is about something else.\n' +
    `- column: the column with the numbers or dates to calculate with; "${NONE}" for count.\n` +
    '- filters: conditions that the rows must meet, with values as they are written in the table. Empty if all rows count.\n' +
    `- forEach: a column, if the question compares groups, such as which customer bought most or the total of each month; otherwise "${NONE}".`, schema, valid, 250, /"calculation"\s*:\s*"none"/); // the first field, so a look-up need not wait for the rest
  return !choice || choice.calculation === 'none' ? null : {...choice, filters: choice.filters.map(f => ({...f, value: String(f.value)}))};
}

function describe({name, title, columns, rows}) {
  const lines = columns.map((column, at) => {
    const cells = rows.map(r => r[at]).filter(c => textOf(c) !== ''), values = [...new Set(cells.map(textOf))], short = v => v.slice(0, 40);
    const numbers = cells.map(valueOf).filter(v => v !== null);
    const range = values.length > LISTED_VALUES && numbers.length === cells.length ? `numbers from ${textOf(cells[numbers.indexOf(numbers.reduce((a, b) => Math.min(a, b)))])} to ${textOf(cells[numbers.indexOf(numbers.reduce((a, b) => Math.max(a, b)))])}`
      : values.length > LISTED_VALUES && values.every(isDate) ? `dates from ${values.toSorted()[0]} to ${values.toSorted().at(-1)}`
      : values.length > LISTED_VALUES ? `${values.length} different values, such as ${values.slice(0, 4).map(short).join(', ')}` : values.map(short).join(', ') || 'empty';
    return `- ${column}: ${range}`;
  });
  return `${name}${title && `, ${title.replace(/\s+/g, ' ').slice(0, 200)}`}, ${rows.length} rows. Columns and what is in them:\n${lines.join('\n')}`;
}

/** Does the arithmetic. Null when the choice does not fit the table, so that nothing doubtful is presented as exact. */
export function calculate({columns, rows}, {calculation, column, filters, forEach}) {
  const at = columns.indexOf(column), group = columns.indexOf(forEach);
  if (calculation !== 'count' && at < 0) return null;
  let used = rows;
  const applied = [];
  for (const filter of filters) {
    if (group >= 0 && filter.column === forEach && filter.compare === 'is') continue; // one group alone cannot be compared
    const i = columns.indexOf(filter.column), kept = matching(used, i, filter);
    if (!kept?.rows.length) return null; // a misspelt value looks the same as "there are none"
    used = kept.rows;
    applied.push({column: filter.column, compare: kept.compare, value: filter.value});
  }
  if (used.length < 2 && calculation !== 'count') return null; // that is a look at one row, which the search finds
  const result = {calculation, column: calculation === 'count' ? null : column, forEach: group < 0 ? null : forEach, filters: applied, rows: used.length, all: rows.length};
  if (group < 0) {
    const one = work(calculation, used, at);
    if (!one) return null;
    return {...result, ...one, listed: (one.found ?? (applied.length ? used : [])).slice(0, LISTED_ROWS)};
  }
  const groups = new Map();
  for (const row of used) { const key = textOf(row[group]) || EMPTY; groups.set(key, [...groups.get(key) ?? [], row]); }
  if (groups.size > 1000) return null;
  const all = [];
  for (const [name, members] of groups) {
    const one = work(calculation, members, at);
    if (!one) return null;
    all.push({name, value: one.value, order: one.order, skipped: one.skipped});
  }
  if (new Set(all.map(g => typeof g.order)).size > 1) return null;
  all.sort((a, b) => a.order < b.order ? 1 : a.order > b.order ? -1 : 0);
  return {...result, skipped: all.reduce((n, g) => n + g.skipped, 0), groups: all.map(({name, value}) => ({name, value})), listed: []};
}

function matching(rows, at, {compare, value}) {
  const wanted = same(value), number = numberIn(value);
  if (/^[<>]=$/.test(compare) && !/\d/.test(value)) compare = 'is'; // words have no order
  const test = kind => row => {
    const text = same(textOf(row[at])), own = valueOf(row[at]);
    if (kind === 'contains') return wanted !== '' && text.includes(wanted);
    const isSame = own !== null && number !== null ? Math.abs(own - scaled(number, row[at], value)) < 1e-9
      : isDate(text) && /^\d{4}(?:-\d\d){0,2}$/.test(wanted) ? text.startsWith(wanted) : text === wanted;
    if (kind === 'is') return isSame;
    if (kind === 'is not') return !isSame;
    if (text === '') return false;
    const [a, b] = own !== null && number !== null ? [own, scaled(number, row[at], value)]
      : (isDate(text) || isTime(text)) && /^\d[\d:. -]*$/.test(wanted) ? [text.slice(0, wanted.length), wanted] : [null, null];
    if (a === null) return false;
    return kind === '>=' ? a >= b : kind === '<=' ? a <= b : kind === '>' ? a > b : a < b;
  };
  const kept = rows.filter(test(compare));
  // "Lan" is meant to find "Wei Lan".
  return kept.length || compare !== 'is' ? {rows: kept, compare} : {rows: rows.filter(test('contains')), compare: 'contains'};
}

function numberIn(text) {
  const found = /-?\d[\d.,\s]*/.exec(text)?.[0].trim().replace(/[.,]$/, '');
  if (!found || /\d{4}-\d\d|\d:\d\d/.test(text)) return null;
  const compact = found.replace(/\s/g, ''), decimalComma = /^-?\d{1,3}(?:\.\d{3})*,\d+$/.test(compact) && !/^-?[1-9]\d{0,2},\d{3}$/.test(compact);
  const value = Number(decimalComma ? compact.replace(/\./g, '').replace(',', '.') : compact.replace(/,/g, ''));
  return Number.isFinite(value) ? value : null;
}
/** 20% is stored as 0.2. */
const scaled = (number, cell, written) => /[%％]/.test(written) || (textOf(cell).endsWith('%') && Math.abs(number) > 1) ? number / 100 : number;

/** What stands around the number: "57.5 EUR" -> ["", " EUR"]. */
function unitOf([text, value]) {
  const percent = text === `${plain(value * 100)}%`, digits = plain(percent ? value * 100 : value);
  return text.startsWith(digits) ? ['', text.slice(digits.length)] : text.endsWith(digits) ? [text.slice(0, -digits.length), ''] : ['', ''];
}

/** {value: as text, order: to sort by, skipped: rows without a value, found: rows that hold it}, or null. */
function work(calculation, rows, at) {
  if (calculation === 'count') return {value: String(rows.length), order: rows.length, skipped: 0};
  const cells = rows.map(r => r[at]), numbers = cells.filter(Array.isArray), texts = cells.map(textOf).filter(Boolean);
  if (!numbers.length && texts.length && (texts.every(isDate) || texts.every(isTime)) && ['highest', 'lowest'].includes(calculation)) {
    const best = texts.toSorted((a, b) => (a.length === b.length || isDate(a) ? a < b : a.length < b.length) ? -1 : 1).at(calculation === 'highest' ? -1 : 0);
    return {value: best, order: best, skipped: rows.length - texts.length, found: rows.filter(r => textOf(r[at]) === best)};
  }
  // Numbers among many words are not a column to calculate with.
  if (!numbers.length || numbers.length * 2 < texts.length) return null;
  const units = [...new Set(numbers.map(c => unitOf(c).join('\0')))].filter(u => u !== '\0');
  if (units.length > 1) return null; // euros and dollars do not add up
  const [before, after] = (units[0] ?? '\0').split('\0'), scale = after.startsWith('%') ? 100 : 1, values = numbers.map(valueOf);
  const decimals = Math.max(...values.slice(0, 1000).map(v => (plain(v * scale).split('.')[1] ?? '').length));
  const sum = values.reduce((a, b) => a + b, 0);
  const value = calculation === 'sum' ? sum : calculation === 'average' ? sum / values.length : values.reduce((a, b) => calculation === 'highest' ? Math.max(a, b) : Math.min(a, b));
  const shown = Number((value * scale).toFixed(Math.min(calculation === 'average' ? decimals + 2 : decimals, 12)));
  return {value: `${before}${plain(shown)}${after}`, order: value, skipped: rows.length - numbers.length,
    ...(['highest', 'lowest'].includes(calculation) && {found: rows.filter(r => valueOf(r[at]) === value)})};
}

/** The result in words for the model that writes the answer. */
export function resultText({name, columns}, {calculation, column, forEach, filters, rows, all, value, skipped, groups, listed}) {
  const what = `${{count: 'Number of rows', sum: 'Sum', average: 'Average', highest: 'Highest', lowest: 'Lowest'}[calculation]}${column ? ` of ${column}` : ''}`;
  const where = filters.length ? `, only rows where ${filters.map(f => `${f.column} ${f.compare} ${f.value || EMPTY}`).join(' and ')}` : '';
  let text = `Calculated by a program over all ${all} rows of the table in "${name}". The result is exact; do not calculate it again.\n${what}${where}`;
  text += groups ? `, for each ${forEach}, highest first:\n` : `: ${value} (${calculation === 'count' ? `of ${all} rows` : `from ${rows - skipped} rows`})\n`;
  if (skipped) text += `${skipped} rows have no value there and were left out.\n`;
  const some = groups && (groups.length > LISTED_GROUPS ? [...groups.slice(0, LISTED_GROUPS / 2), {name: `… ${groups.length - LISTED_GROUPS} more`, value: '…'}, ...groups.slice(-LISTED_GROUPS / 2)] : groups);
  const lines = groups ? some.map(g => `${g.name}: ${g.value}`) : listed.map(r => columns.map((c, i) => `${c}: ${textOf(r[i])}`).join('; '));
  if (lines.length && !groups) text += `${rows > listed.length && !['highest', 'lowest'].includes(calculation) ? 'Some of the rows' : 'The rows'}:\n`;
  for (const line of lines) { if (estimateTokens(text + line) > MAX_RESULT_TOKENS) { text += '…\n'; break; } text += `${line}\n`; }
  return text;
}

/** What the person sees and what is saved: how the result came about, without the rows. */
const forDisplay = ({calculation, column, forEach, filters, rows, all, skipped, value, groups}) => ({calculation, column, forEach, filters, rows, all, skipped,
  ...(groups ? {groups: groups.slice(0, 5), more: Math.max(0, groups.length - 5)} : {value})});
