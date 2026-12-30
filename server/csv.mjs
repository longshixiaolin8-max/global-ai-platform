// Tables from .csv and .tsv files, read the same way as a sheet of Excel. The delimiter, the decimal sign and the order of
// day and month are worked out from the file. What stays unclear is kept as text, because a wrong guess gives wrong totals.
import {plainNumber, sheetText} from './sheets.mjs';

const MAX_COLUMNS = 1000;
const CURRENCY = '\\p{Sc}|EUR|USD|GBP|JPY|CHF|CNY|INR|KRW|CAD|AUD|SEK|NOK|DKK|PLN|CZK|HUF|TRY|BRL|MXN|ZAR|AED|SAR|kr|zł|Kč|Rs\\.?|R\\$';
const NUMBER = new RegExp(`^(${CURRENCY})?\\s*([+\\-−]?)\\s*(${CURRENCY})?\\s*(\\d[\\d.,'’\\s]*?)\\s*(%|％|${CURRENCY}|(?<=\\s)\\p{L}{1,4}|(?![a-zA-Z])\\p{L}{1,4})?$`, 'u');
const POINT = /^(?:\d+|\d{1,3}(?:[,'’\s]\d{3})+)(?:\.\d+)?$/, COMMA = /^(?:\d+|\d{1,3}(?:[.'’\s]\d{3})+)(?:,\d+)?$/;

export const isCsvName = name => /\.(?:csv|tsv)$/i.test(name ?? '');

/** {pages: [parts], tables} like readSheets(), or null when the text is not a table. */
export function readCsv(name, text) {
  const chosen = /^sep=(.)\n/i.exec(text), body = chosen ? text.slice(chosen[0].length) : text; // Excel writes this line
  const delimiter = chosen?.[1] ?? findDelimiter(body);
  const records = delimiter && split(body, delimiter);
  if (!records || records.some(r => r.length > MAX_COLUMNS)) return null;
  const from = chosen ? 2 : 1, columns = Math.max(...records.map(r => r.length));
  // 1,234 can mean both. The other numbers of the file tell; if they do not, semicolons between the fields do.
  const digits = records.flatMap(r => r.map(f => numberParts(f)?.digits).filter(Boolean)), lean = digits.filter(d => COMMA.test(d)).length - digits.filter(d => POINT.test(d)).length;
  const commaByDefault = lean > 0 || (lean === 0 && delimiter === ';');
  const read = Array.from({length: columns}, (_, at) => columnReader(records.map(r => r[at] ?? ''), commaByDefault));
  const rows = records.map((record, i) => ({row: from + i, cells: cellsOf(record, read)})).filter(r => r.cells.length);
  const tables = [], parts = sheetText(name, rows, table => tables.push({page: 1, ...table}));
  return tables.length ? {pages: [parts], tables} : null;
}

function cellsOf(record, read) {
  const cells = [];
  record.forEach((field, at) => { if (field) cells[at] = read[at](field); });
  return cells;
}

/** Fields of every record, or null when a quote is never closed. */
function split(text, delimiter, limit = Infinity) {
  const records = [];
  let record = [], field = '', quoted = false, i = 0;
  const endField = () => { record.push(field.replace(/\s+/g, ' ').trim()); field = ''; };
  const endRecord = () => { endField(); records.push(record); record = []; };
  while (i < text.length && records.length < limit) {
    if (quoted) {
      const end = text.indexOf('"', i);
      if (end < 0) return null;
      field += text.slice(i, end);
      if (text[end + 1] === '"') { field += '"'; i = end + 2; } else { quoted = false; i = end + 1; }
    } else if (text[i] === '"' && !field.trim()) { quoted = true; field = ''; i++; }
    else if (text[i] === delimiter) { endField(); i++; }
    else if (text[i] === '\n') { endRecord(); i++; }
    else {
      const start = i++;
      while (i < text.length && text[i] !== delimiter && text[i] !== '\n') i++;
      field += text.slice(start, i);
    }
  }
  if (field || record.length) endRecord();
  return records;
}

/** The delimiter that gives most lines the same number of fields. */
function findDelimiter(text) {
  let best = null;
  for (const delimiter of ['\t', ';', ',', '|']) {
    const sizes = split(text, delimiter, 100)?.filter(r => r.some(Boolean)).map(r => r.length) ?? [], counts = new Map();
    for (const size of sizes) if (size > 1) counts.set(size, (counts.get(size) ?? 0) + 1);
    const [size, lines] = [...counts].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0] ?? [];
    if (lines > 1 && lines * 10 >= sizes.length * 6 && (!best || lines > best.lines || (lines === best.lines && size > best.size))) best = {delimiter, lines, size};
  }
  return best?.delimiter ?? null;
}

/** Function that turns a field of this column into a cell. */
function columnReader(fields, commaByDefault) {
  const text = field => ({text: field, number: false}), filled = fields.filter(f => /\d/.test(f));
  const days = filled.map(dateParts).filter(Boolean);
  if (days.length && days.length * 2 >= filled.length) {
    const slashes = days.filter(d => d.order === 'unclear'), dayFirst = slashes.some(d => d.a > 12), monthFirst = slashes.some(d => d.b > 12);
    if (dayFirst && monthFirst) return text;
    return field => {
      const d = dateParts(field);
      if (!d || (d.order === 'unclear' && !dayFirst && !monthFirst)) return text(field);
      const [day, month] = d.order === 'unclear' && monthFirst ? [d.b, d.a] : [d.a, d.b];
      return text(isDay(d.year, month, day) ? `${d.year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}${d.time}` : field);
    };
  }
  // 00501 and 0901 234 567 name something. The column is then not one to add up.
  if (filled.some(f => /^0\d[\d\s-]*$/.test(f))) return text;
  const digits = filled.map(f => numberParts(f)?.digits).filter(Boolean), points = digits.filter(d => POINT.test(d)).length, commas = digits.filter(d => COMMA.test(d)).length;
  const isComma = commas > points || (commas === points && commaByDefault), form = isComma ? COMMA : POINT;
  return field => {
    const found = numberParts(field);
    if (!found || !form.test(found.digits)) return text(field);
    const bare = found.digits.replace(/['’\s]/g, ''), shown = Number(isComma ? bare.replace(/\./g, '').replace(',', '.') : bare.replace(/,/g, '')) * found.sign;
    if (/[%％]/.test(found.after)) return {text: `${plainNumber(shown)}%`, number: true, value: shown / 100};
    return {text: `${found.before && `${found.before} `}${plainNumber(shown)}${found.after && ` ${found.after}`}`, number: true, value: shown};
  };
}

function numberParts(field) {
  const negative = /^\((.+)\)$/.exec(field), [, before = '', minus, inner = '', digits, after = ''] = NUMBER.exec(negative?.[1] ?? field) ?? [];
  // Numbers too long to be exact are names of things as well.
  if (!digits || digits.replace(/\D/g, '').length > 15) return null;
  return {before: before || inner, digits, after, sign: negative || (minus && minus !== '+') ? -1 : 1};
}

function dateParts(field) {
  const [, date, time = ''] = /^(\S+?)(?:[ T](\d\d?:\d\d(?::\d\d)?)(?:\.\d+)?Z?)?$/.exec(field) ?? [];
  if (!date) return null;
  const clock = time && ` ${time.padStart(time.length + (time.indexOf(':') === 1), '0')}`;
  let m = /^(\d{4})([-/.])(\d\d?)\2(\d\d?)$/.exec(date);
  if (m) return {year: m[1], b: Number(m[3]), a: Number(m[4]), order: 'day', time: clock};
  m = /^(\d\d?)([-/.])(\d\d?)\2(\d{4})$/.exec(date);
  return m && {year: m[4], a: Number(m[1]), b: Number(m[3]), order: m[2] === '.' ? 'day' : 'unclear', time: clock};
}

const isDay = (year, month, day) => month >= 1 && month <= 12 && day >= 1 && day <= new Date(Date.UTC(Number(year), month, 0)).getUTCDate();
