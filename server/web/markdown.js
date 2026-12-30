// Reads the Markdown that models write into a plain tree. It never produces HTML, and pictures are not
// supported on purpose: loading one would tell another server what is in the chat.
import {wrongSums} from './arithmetic.js';

const FENCE = /^ {0,3}(`{3,}|~{3,})\s*([^`]*)$/;
const HEADING = /^ {0,3}(#{1,6})\s+(\S.*)$/;
const RULE = /^ {0,3}(?:(?:- ?){3,}|(?:\* ?){3,}|(?:_ ?){3,})\s*$/;
const ITEM = /^(\s*)([-*+•]|\d{1,9}[.)])\s+(.*)$/;
const DIVIDER = /^\s*\|?\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)*\|?\s*$/;
const INLINE = /(?<!`)(`+)([^`\n]+)\1(?!`)|\*\*([^\n]+?)\*\*|(?<![\w*])\*([^\s*](?:[^*\n]*[^\s*])?)\*(?![\w*])|\[([^\]\n]{1,300})\]\((https?:\/\/[^\s()<>]{1,2000})\)/g;

/** [{type: 'text'|'code'|'strong'|'em'|'link', text?, children?, url?}] */
export function parseInline(text) {
  const parts = [];
  let end = 0;
  const plain = value => { if (value) parts.push({type: 'text', text: value}); };
  for (const m of text.matchAll(INLINE)) {
    plain(text.slice(end, m.index));
    end = m.index + m[0].length;
    if (m[2] !== undefined) parts.push({type: 'code', text: m[2].trim() || m[2]});
    else if (m[3] !== undefined) parts.push({type: 'strong', children: parseInline(m[3])});
    else if (m[4] !== undefined) parts.push({type: 'em', children: parseInline(m[4])});
    else parts.push(URL.canParse(m[6]) ? {type: 'link', text: m[5], url: m[6]} : {type: 'text', text: m[0]});
  }
  plain(text.slice(end));
  return parts;
}

// "## Plan ##" means "Plan", but "C#" keeps its sign. A loop, because a pattern here was very slow on long lines.
const withoutClosing = text => {
  const trimmed = text.trimEnd();
  let end = trimmed.length;
  while (end && trimmed[end - 1] === '#') end--;
  return end < trimmed.length && /\s/.test(trimmed[end - 1] ?? ' ') ? trimmed.slice(0, end).trimEnd() : trimmed;
};
const cells = line => {
  const parts = line.trim().replace(/^\|/, '').replace(/(?<!\\)\|$/, '').split(/(?<!\\)\|/);
  return parts.map(c => c.trim().replaceAll('\\|', '|'));
};
const MAX_COLUMNS = 100; // a browser takes seconds for some thousands, or gives up
const width = space => space.replaceAll('\t', '    ').length;

/** Blocks: heading {level, text}, paragraph {text}, code {text}, quote {children}, list {ordered, start, items: [{text, children}]}, table {head, rows}, rule.
 * A row may have fewer cells than the head: filled up, a table with many columns would be too much for the browser. */
export function parseMarkdown(text) {
  return blocks(text.replace(/\r\n?/g, '\n').split('\n'), 0);
}

function blocks(lines, depth) {
  const result = [];
  let paragraph = [];
  const flush = () => {
    if (paragraph.length) result.push({type: 'paragraph', text: paragraph.join('\n').trim()});
    paragraph = [];
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i], fence = FENCE.exec(line);
    if (fence) {
      flush();
      const code = [];
      const closes = l => { const t = l.trim(); return t.length >= fence[1].length && [...t].every(c => c === fence[1][0]); };
      while (++i < lines.length && !closes(lines[i])) code.push(lines[i]); // an answer may still be on its way
      result.push({type: 'code', text: code.join('\n')});
      continue;
    }
    if (!line.trim()) { flush(); continue; }
    const heading = HEADING.exec(line);
    if (heading) { flush(); result.push({type: 'heading', level: heading[1].length, text: withoutClosing(heading[2])}); continue; }
    if (RULE.test(line)) { flush(); result.push({type: 'rule'}); continue; }
    if (line.includes('|') && lines[i + 1]?.includes('-') && lines[i + 1].includes('|') && DIVIDER.test(lines[i + 1])
      && cells(line).length === cells(lines[i + 1]).length && cells(line).length <= MAX_COLUMNS) {
      flush();
      const head = cells(line), rows = [];
      for (i += 2; i < lines.length && lines[i].includes('|') && lines[i].trim(); i++) {
        rows.push(cells(lines[i]).slice(0, head.length));
      }
      i--;
      result.push({type: 'table', head, rows});
      continue;
    }
    if (depth < 6 && /^ {0,3}>/.test(line)) {
      flush();
      const inside = [];
      for (; i < lines.length && /^ {0,3}>/.test(lines[i]); i++) inside.push(lines[i].replace(/^ {0,3}> ?/, ''));
      i--;
      result.push({type: 'quote', children: blocks(inside, depth + 1)});
      continue;
    }
    // A number in the middle of a paragraph is usually a year or an amount, not a list.
    const item = depth < 6 && ITEM.exec(line);
    if (item && (!paragraph.length || !/^\d/.test(item[2]) || /^1[.)]/.test(item[2]))) {
      flush();
      const [list, next] = readList(lines, i, depth);
      result.push(list);
      i = next - 1;
      continue;
    }
    paragraph.push(line);
  }
  flush();
  return result;
}

function readList(lines, from, depth) {
  const first = ITEM.exec(lines[from]), indent = width(first[1]), ordered = /^\d/.test(first[2]);
  const list = {type: 'list', ordered, start: ordered ? parseInt(first[2], 10) : 1, items: []};
  let i = from, inside = [];
  const close = () => {
    const item = list.items.at(-1);
    if (item) item.children = blocks(dedent(inside), depth + 1);
    inside = [];
  };
  for (; i < lines.length; i++) {
    const line = lines[i], item = ITEM.exec(line);
    if (!line.trim()) {
      // A blank line ends the list unless the list goes on after it.
      const next = lines.slice(i + 1, i + 4).find(l => l.trim()), following = next && ITEM.exec(next);
      if (!next || (width(/^\s*/.exec(next)[0]) <= indent && !(following && /^\d/.test(following[2]) === ordered))) break;
      inside.push('');
      continue;
    }
    if (item && width(item[1]) <= indent + 1) {
      if (/^\d/.test(item[2]) !== ordered || width(item[1]) < indent || RULE.test(line)) break;
      close();
      list.items.push({text: item[3], children: []});
    } else if (width(/^\s*/.exec(line)[0]) > indent) inside.push(line);
    else if (HEADING.test(line) || FENCE.test(line) || lines[i - 1].trim() === '') break;
    else if (inside.some(l => l.trim())) inside.push(line);
    else list.items.at(-1).text += `\n${line.trim()}`;
  }
  close();
  return [list, i];
}

function dedent(lines) {
  const least = Math.min(...lines.filter(l => l.trim()).map(l => /^\s*/.exec(l)[0].length));
  return Number.isFinite(least) ? lines.map(l => l.slice(least)) : [];
}

/** The sources an answer names by number, each with that number. */
export function citedSources(content, sources) {
  const numbers = new Set([...content.matchAll(/\[(\d+(?:\s*,\s*\d+)*)\]/g)].flatMap(m => m[1].split(',').map(Number)));
  return sources.map((source, i) => ({...source, number: i + 1})).filter(s => numbers.has(s.number));
}

/** Did the answer see some rows of a table, but not all? */
export function sawPartOfTable(sources) {
  const seen = new Map();
  for (const {documentId, page, rows, table} of sources) if (table) {
    const key = JSON.stringify([documentId, page, table]);
    seen.set(key, (seen.get(key) ?? table[1] - table[0] + 1) - (rows[1] - rows[0] + 1)); // parts do not overlap
  }
  return [...seen.values()].some(missing => missing > 0);
}

export const literal = text => text.replace(/[\\`*_[\]<>]/g, '\\$&');

/** An answer that was cut off inside a code block would turn the rest of the file into code. */
function closeCode(text) {
  let open = null;
  for (const line of text.split('\n')) {
    const mark = FENCE.exec(line);
    if (!open) open = mark?.[1] ?? null;
    else if (mark && !mark[2].trim() && mark[1][0] === open[0] && mark[1].length >= open.length) open = null;
  }
  return open ? `${text}\n${open}` : text;
}

const COMPARED = {is: '=', 'is not': '≠', contains: '∋', '>=': '≥', '<=': '≤'};

/** A calculation in words: {what, results, place}. For the box under an answer and for the downloaded chat. */
export function calculationText(source, {t, placeOf}) {
  const {calculation, column, forEach, filters, rows, all, value, skipped, groups, more} = source.calculation;
  return {what: [column ? t(`{0}: ${calculation}`, column) : t('Number of rows'), forEach && t('for each “{0}”', forEach),
    filters.map(f => `${f.column} ${COMPARED[f.compare] ?? f.compare} “${f.value}”`).join(', ')].filter(Boolean).join(' · '),
  results: groups ? groups.map(g => `${g.name}: ${g.value}`) : [value], more: more ? t('and {0} more', more) : '',
  place: [`${source.name}, ${placeOf(source)}`, t('{0} of {1} rows', rows, all), skipped && t('{0} rows without a value', skipped)].filter(Boolean).join(' · ')};
}
export const CALCULATED = 'Calculated by the app over the whole table, not by the AI';
export const SAW_PART = 'This answer saw only some rows of a longer table. Do not rely on its sums, counts or comparisons.';

export const WRONG_DAYS = 'Weekdays in this answer do not fit their dates. Check which day is meant. The calendar says:';
export const WRONG_SUM = 'This answer contains a wrong calculation. Checked by the app: {0} = {1}, not {2}.';
export const CHECKED_BY = 'Checked by another model: {0}';
export const ONLY_AN_OPINION = 'This is the opinion of another AI. It can be wrong too.';
export const FILE_SUM = 'There seems to be a mistake in your file here. Checked by the app: {0} = {1}, not {2}.';
export const FILE_DAY = 'There seems to be a mistake in your file here. It says “{0}”, but in the calendar that day is {1}.';

/** One chat as a Markdown file: questions as quotes, answers as they were written. */
export function chatMarkdown({title, messages}, {t, placeOf, fullDay}) {
  let text = `# ${literal(title)}\n`;
  for (const [i, m] of messages.entries()) {
    if (m.role === 'user') { text += `${i ? '\n---\n' : ''}\n${m.content.trim().split('\n').map(line => `> ${line}`.trimEnd()).join('\n')}\n`; continue; }
    const cited = citedSources(m.content, m.sources ?? []).map(s => `[${s.number}] ${s.name}, ${s.web ? s.url : placeOf(s)}`).join('; ');
    const about = [m.model, m.skill && t('Skill: {0}', t(m.skill)), m.truncated && t('Incomplete answer'), cited && `${t('Sources')}: ${cited}`];
    const source = m.sources?.find(s => s.calculation), found = source && calculationText(source, {t, placeOf});
    const note = found ? [`${t(CALCULATED)}:`, literal(found.what), found.results.map(r => `- **${literal(r)}**`).join('\n'), literal(found.more), literal(found.place)]
      : sawPartOfTable(m.sources ?? []) ? [t(SAW_PART)] : [];
    if (m.weekdays?.length) note.push(t(WRONG_DAYS), m.weekdays.map(w => `- ${literal(`${w.written} → ${fullDay(w.date)}`)}`).join('\n'));
    note.push(...wrongSums(m.content).map(w => literal(t(WRONG_SUM, w.sum, w.right, w.wrong))));
    if (m.checked) note.push(`**${literal(t(CHECKED_BY, m.checked.model))}**`, closeCode(m.checked.text), literal(`${m.checked.truncated ? `${t('Incomplete answer')}. ` : ''}${t(ONLY_AN_OPINION)}`));
    text += `\n${closeCode(m.content.trim())}\n\n${note.filter(Boolean).map(part => `${part}\n\n`).join('')}*${literal(about.filter(Boolean).join(' · '))}*\n`;
  }
  return text;
}

/** A name that Windows, macOS, Linux and phones accept. */
export function fileName(title) {
  const clean = title.replace(/[\\/:*?"<>|\p{Cc}]+/gu, ' ').trim().slice(0, 80).toWellFormed().replaceAll('\uFFFD', '').replace(/[. ]+$/, '');
  return `${clean || 'chat'}.md`;
}

/** What a reader sees of a report: sections with sentences, those probably about something else, and the headings of those for which nothing was confirmed. What only repeats is in none. */
export const readable = sections => ({full: sections.filter(s => s.claims.length && !s.aside), aside: sections.filter(s => s.claims.length && s.aside),
  missing: sections.filter(s => !s.claims.length && !s.repeated).map(s => s.heading)});
