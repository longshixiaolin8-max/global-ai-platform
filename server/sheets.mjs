// Text from Excel files (.xlsx), one page for each sheet. A long table is written in parts of one passage each.
// Every part repeats the names of the columns and says which rows of how many it holds, because an answer sees only some parts.
import {estimateTokens} from './local-ai.mjs';
import {isOle, isZip, linksOf, needsPassword, openZip, readXml, targetOf} from './office.mjs';

const MAX_CELLS = 300_000, MAX_SHEETS = 200;
const MAX_WIDTHS = 3_000_000; // of all rows, counted up to their last cell
const PART_TOKENS = 270; // a passage holds 300 (knowledge.mjs)
const LONG_TITLE = 60;
const WIDE_HEADER = 90; // from this size on, a row is written as a list of "column: value"

export const isSheets = (name, bytes) => /\.(?:xls|xlsx|xlsm|xlsb|xltx|xltm)$/i.test(name ?? '') && (isZip(bytes) || isOle(bytes));
/** Files whose text is kept in parts of tables; .csv and .tsv come from csv.mjs. */
export const hasTables = name => /\.(?:xl[st][xmb]?|csv|tsv)$/i.test(name ?? '');

/** {pages: [parts of each sheet], tables: [{page, first, last, name, title, columns, rows}]} or {error: reason}. Never throws for a bad file. */
export function readSheets(bytes) {
  if (isOle(bytes)) return {error: needsPassword(bytes) ? 'sheets_password' : 'sheets_old_format'};
  try {
    const part = openZip(bytes);
    const main = targetOf(part('_rels/.rels'), 'officeDocument') ?? 'xl/workbook.xml';
    if (main.endsWith('.bin')) return {error: 'sheets_old_format'}; // .xlsb
    const workbook = part(main);
    if (!workbook) return {error: 'sheets_unreadable'};
    const links = linksOf(part, main), linked = type => part([...links.values()].find(l => l.type === type)?.path ?? '') ?? '';
    const sheets = [], budget = {cells: MAX_CELLS, widths: MAX_WIDTHS};
    let from1904 = false;
    readXml(workbook, {open(name, attribute) {
      if (name === 'workbookPr') from1904 = ['1', 'true'].includes(attribute('date1904'));
      // Sheets that Excel itself does not offer to show hold data of add-ins.
      else if (name === 'sheet' && attribute('state') !== 'veryHidden') sheets.push({name: attribute('name') ?? '', link: links.get(attribute('\\w+:id'))});
    }});
    if (sheets.length > MAX_SHEETS) return {error: 'sheets_too_large'};
    const strings = readStrings(linked('sharedStrings')), formats = readFormats(linked('styles'), from1904);
    const tables = [], pages = sheets.map(({name, link}, i) => link?.type === 'worksheet'
      ? sheetText(name.replace(/\s+/g, ' ').trim(), readRows(part(link.path) ?? '', {strings, formats, budget}), table => tables.push({page: i + 1, ...table})) : []);
    return pages.some(p => p.length) ? {pages, tables} : {error: 'sheets_without_text'};
  } catch (error) {
    return {error: error.code === 'ERR_BUFFER_TOO_LARGE' ? 'sheets_too_large' : 'sheets_unreadable'};
  }
}

/** Which rows a stored part holds, as [first, last], and which its table has, if the part does not hold all of them. */
export function rowsOf(content) {
  const found = /^## .*, rows? (\d+)(?:–(\d+))?(?: of a table with rows (\d+)–(\d+))?/.exec(content);
  return found && {rows: [Number(found[1]), Number(found[2] ?? found[1])], ...(found[3] && {table: [Number(found[3]), Number(found[4])]})};
}

// ---------- Cells ----------

function readStrings(xml) {
  const strings = [];
  let text = null, inText = false, reading = false; // "rPh" is the reading above Japanese characters
  readXml(xml, {
    open(name) { if (name === 'si') text = ''; else if (name === 't') inText = !reading; else if (name === 'rPh') reading = true; },
    text(part) { if (inText && text !== null) text += part; },
    close(name) { if (name === 't') inText = false; else if (name === 'rPh') reading = false; else if (name === 'si') { strings.push(text); text = null; } },
  });
  return strings;
}

/** Style number of a cell -> function that writes its number. */
function readFormats(xml, from1904) {
  const codes = new Map([[9, '0%'], [10, '0.00%'], [45, 'mm:ss'], [46, '[h]:mm:ss'], [47, 'mm:ss.0']]), styles = [];
  for (const id of [14, 15, 16, 17, 27, 28, 29, 30, 31, 34, 35, 36, 50, 51, 52, 53, 54, 55, 56, 57, 58]) codes.set(id, 'yyyy-mm-dd');
  for (const id of [18, 19, 20, 21, 32, 33]) codes.set(id, 'h:mm');
  codes.set(22, 'yyyy-mm-dd h:mm');
  let inStyles = false;
  readXml(xml, {open(name, attribute) {
    if (name === 'numFmt') codes.set(Number(attribute('numFmtId')), attribute('formatCode') ?? '');
    else if (name === 'cellXfs') inStyles = true;
    else if (name === 'xf' && inStyles) styles.push(Number(attribute('numFmtId')) || 0);
  }, close(name) { if (name === 'cellXfs') inStyles = false; }});
  const writers = new Map();
  return style => {
    const id = styles[style] ?? 0;
    if (!writers.has(id)) writers.set(id, numberWriter(codes.get(id) ?? '', from1904));
    return writers.get(id);
  };
}

export const plainNumber = value => String(Number(value.toPrecision(15))); // 0.1 + 0.2 is 0.3

export function numberWriter(code, from1904 = false) {
  const [first] = code.slice(0, 255).match(/^(?:"[^"]*"|\\.|[^;"\\])*/) ?? [''];
  const bare = first.replace(/"[^"]*"|\\.|[_*]./g, ''), letters = bare.replace(/\[(?!h+\]|m+\]|s+\])[^\]]*\]/gi, '').replace(/General|E[+-]/gi, '');
  if (/[ymdhs]/i.test(letters)) {
    const elapsed = /\[(?:h+|m+|s+)\]/i.test(letters), day = /[yd]/i.test(letters) || (/m/i.test(letters) && !/[hs]/i.test(letters)), time = /[hs]/i.test(letters);
    return value => {
      const seconds = Math.round(value * 86_400), clock = s => [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60].map(n => String(n).padStart(2, '0'));
      if (value < 0 || value > 2_958_466) return plainNumber(value);
      if (elapsed || !day) return clock(elapsed ? seconds : seconds % 86_400).slice(0, seconds % 60 ? 3 : 2).join(':');
      // Excel counts a 29 February 1900 that never was.
      const date = new Date(((from1904 ? 1462 : value < 60 ? 1 : 0) - 25_569) * 86_400_000 + seconds * 1000).toISOString();
      return time ? `${date.slice(0, 10)} ${date.slice(11, seconds % 60 ? 19 : 16)}` : date.slice(0, 10);
    };
  }
  if (bare.includes('%')) return value => `${plainNumber(value * 100)}%`;
  // Units and currencies. Not when the format shows thousands or millions, because the full number is written here.
  const shown = first.replace(/[_*]./g, '').replace(/\[\$([^\]-]*)[^\]]*\]/g, '"$1"').replace(/\\(.)/g, '"$1"');
  const [, before = '', after = ''] = /^((?:"[^"]*"|[^"0#?])*)[0#?](?:[^"]*[0#?])?((?:"[^"]*"|[^"])*)$/.exec(shown) ?? [];
  if (/^,/.test(after) || /\[[<>=]/.test(shown)) return plainNumber;
  const unit = text => [...text.matchAll(/"([^"]*)"|([$€£¥₩₹])/g)].map(m => m[1] ?? m[2]).join('').trim();
  const left = unit(before).replace(/^[-+(]+$/, ''), right = unit(after).replace(/^[-+)]+$/, '');
  return value => `${left && `${left} `}${plainNumber(value)}${right && ` ${right}`}`;
}

/** [{row, cells: [{text, number, value}], adds}] without empty rows. adds: a formula there works on rows above it. */
function readRows(xml, {strings, formats, budget}) {
  const rows = new Map(), merged = [], adding = new Set();
  let row = 0, column = -1, cell = null, field = null, reading = false;
  readXml(xml, {
    open(name, attribute) {
      if (name === 'row') { row = Number(attribute('r')) || row + 1; column = -1; }
      else if (name === 'c') {
        const letters = /^[A-Z]{1,3}/.exec(attribute('r') ?? '')?.[0];
        column = letters ? [...letters].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1 : column + 1;
        cell = {type: attribute('t') ?? 'n', style: Number(attribute('s')) || 0, v: '', f: '', t: ''};
      } else if (name === 'rPh') reading = true;
      else if (cell && (name === 'v' || name === 'f' || name === 't')) field = reading ? null : name;
      else if (name === 'mergeCell') merged.push(/^([A-Z]+)(\d+):([A-Z]+)(\d+)$/.exec(attribute('ref') ?? ''));
    },
    text(text) { if (cell && field) cell[field] += text; },
    close(name) {
      if (name === 'v' || name === 'f' || name === 't') field = null;
      else if (name === 'rPh') reading = false;
      else if (name === 'c' && cell) {
        const value = cellValue(cell, strings, formats), range = /\b(?:SUM|SUBTOTAL|AGGREGATE|AVERAGE|COUNTA?|MAX|MIN)\((?:\d+,){0,2}\$?[A-Z]+\$?(\d+):\$?[A-Z]+\$?(\d+)/.exec(cell.f);
        if (range && Number(range[1]) < Number(range[2]) && Number(range[2]) < row) adding.add(row);
        cell = null;
        if (!value.text) return;
        if (!rows.has(row)) rows.set(row, []);
        const cells = rows.get(row);
        budget.widths -= Math.max(0, column + 1 - cells.length);
        if (--budget.cells < 0 || budget.widths < 0) throw Object.assign(new Error('Too many cells'), {code: 'ERR_BUFFER_TOO_LARGE'});
        cells[column] = value;
      }
    },
  });
  // A name that spans several rows belongs to each of them.
  for (const range of merged.slice(0, 20_000)) if (range && range[1] === range[3]) {
    const at = [...range[1]].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1, top = Number(range[2]), value = rows.get(top)?.[at];
    if (value) for (let r = top + 1; r <= Math.min(Number(range[4]), top + 1000); r++) if (rows.has(r) && !rows.get(r)[at]) rows.get(r)[at] = value;
  }
  return [...rows].sort(([a], [b]) => a - b).map(([row, cells]) => ({row, cells, adds: adding.has(row)}));
}

function cellValue({type, style, v, f, t}, strings, formats) {
  const clean = text => ({text: text.replace(/\s+/g, ' ').trim(), number: false});
  if (type === 's') return clean(strings[Number(v)] ?? '');
  if (type === 'inlineStr') return clean(t);
  if (type === 'b') return clean(v === '' ? '' : v === '1' ? 'TRUE' : 'FALSE');
  if (v === '') return clean(f && `=${f}`); // a program wrote the formula without working it out
  const value = Number(v);
  return type !== 'n' || !Number.isFinite(value) ? clean(v) : {text: formats(style)(value), number: true, value};
}

// ---------- Text ----------

/** Parts of the text of one sheet. rows: [{row, cells: [{text, number, value}], adds}]; onTable gets every whole table. */
export function sheetText(name, rows, onTable) {
  const out = [], words = rows => rows.map(r => line(r.cells)).join('\n');
  let header = null, block = [], last = null, table = null;
  const endTable = () => { if (table) onTable(wholeTable(name, table)); table = null; };
  let title = []; // a line or two in front of a table say what it is about
  const finish = () => {
    if (!block.length) return;
    const at = headerIn(block, !out.length), rows = block.slice(at + 1);
    if (at >= 0) header = block[at];
    else if (header && width(rows) > header.cells.length) header = null;
    const names = at >= 0 || width(rows) > 1 ? header : null; // a remark under a table has no columns
    if (!names && estimateTokens(words(rows)) <= LONG_TITLE) title.push(...rows);
    else {
      title.push(...block.slice(0, Math.max(0, at)));
      const isShort = estimateTokens(words(title)) <= LONG_TITLE;
      if (!isShort) out.push(...parts(name, '', null, title));
      out.push(...parts(name, isShort ? words(title) : '', names, rows));
      if (at >= 0) { endTable(); table = {title: words(title), header, rows: [...rows]}; }
      // Rows after an empty line belong to the same table if they are about as full.
      else if (names && table && rows.every(r => r.adds || filled(r).length * 2 > filled(header).length)) table.rows.push(...rows);
      else if (names) endTable();
      title = [];
    }
    block = [];
  };
  for (const row of rows) { // an empty row ends a table
    if (last !== null && row.row > last + 1) finish();
    block.push(row);
    last = row.row;
  }
  finish();
  endTable();
  out.push(...parts(name, '', null, title));
  return out;
}

const TOTAL = /^(?:(?:grand |sub[- ]?)?totals?|sum|total general|gesamt|summe|somme|totale|итого|всего|toplam|jumlah|المجموع|합계|총계|総?合?計|小計|总计|合计|小计)\s*[:：]?$/i;

/** Every row with its values, to calculate with. Rows that add up others are left out, or everything would count twice. */
function wholeTable(name, {title, header, rows}) {
  const columns = [], times = new Map();
  for (let i = 0; i < Math.max(header.cells.length, width(rows)); i++) {
    const text = header.cells[i]?.text || `column ${i + 1}`;
    times.set(text, (times.get(text) ?? 0) + 1);
    columns.push(times.get(text) > 1 ? `${text} (${times.get(text)})` : text);
  }
  const isTotal = r => r.adds || TOTAL.test(filled(r)[0].text), data = rows.filter(r => !isTotal(r));
  const isPoint = text => /^\d{4}-\d\d-\d\d|^\d+:\d\d/.test(text); // days and times are compared as text, not added
  return {first: rows[0].row, last: rows.at(-1).row, name, title, columns,
    rows: data.map(({cells}) => Array.from(cells, c => !c ? '' : c.number && !isPoint(c.text) ? [c.text, c.value] : c.text))};
}

const filled = row => row.cells.filter(Boolean);
const width = rows => rows.reduce((n, r) => Math.max(n, r.cells.length), 0);

/** Position of the row that names the columns, or -1. Lines such as a title may stand above it. */
function headerIn(rows, first) {
  for (let i = 0; i < Math.min(rows.length - 1, 5); i++) {
    const cells = filled(rows[i]);
    if (cells.length < 2 || cells.some(c => c.number) || cells.length * 2 < filled(rows[i + 1]).length) continue;
    // A later table of words only may as well be more rows of the one before.
    return first || rows[i + 1].cells.some((c, at) => c?.number && rows[i].cells[at]) ? i : -1;
  }
  return -1;
}

const line = cells => Array.from(cells, c => c?.text ?? '').join('\t').trimEnd();

function parts(name, title, header, rows) {
  if (!rows.length) return [];
  const names = [title, header && line(header.cells)].filter(Boolean).join('\n'), all = rows.length > 1 ? `rows ${rows[0].row}–${rows.at(-1).row}` : `row ${rows[0].row}`;
  if (header && estimateTokens(line(header.cells)) > WIDE_HEADER)
    return rows.flatMap(({row, cells}) => {
      const heading = `## ${name}, row ${row}${rows.length > 1 ? ` of a table with ${all}` : ''}: ${filled({cells})[0].text.slice(0, 80)}\n`, out = [heading];
      let tokens = estimateTokens(heading);
      cells.forEach((cell, i) => {
        const text = `${header.cells[i]?.text ?? '?'}: ${cell.text}\n`, cost = estimateTokens(text);
        if (tokens + cost > PART_TOKENS && out.at(-1) !== heading) { out.push(heading); tokens = estimateTokens(heading); }
        out[out.length - 1] += text; tokens += cost;
      });
      return out;
    });
  const out = [], base = estimateTokens(`## ${name}, rows 100000–100000 of a table with ${all}\n${names}\n`);
  let part = [], tokens = base;
  const flush = () => {
    if (!part.length) return;
    const place = part.length > 1 ? `rows ${part[0].row}–${part.at(-1).row}` : `row ${part[0].row}`;
    out.push(`## ${name}, ${place}${part.length < rows.length ? ` of a table with ${all}` : ''}\n${names && `${names}\n`}${part.map(r => line(r.cells)).join('\n')}\n`);
    part = []; tokens = base;
  };
  for (const row of rows) {
    const cost = estimateTokens(`${line(row.cells)}\n`);
    if (tokens + cost > PART_TOKENS) flush();
    part.push(row); tokens += cost;
  }
  flush();
  return out;
}
