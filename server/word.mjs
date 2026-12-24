// Text from Word files (.docx): a ZIP archive with XML parts. Only the parts with text are unpacked,
// with a size limit, and nothing in the file is executed or fetched.
import {inflateRawSync} from 'node:zlib';

export const MAX_WORD_BYTES = 20 * 1024 * 1024;
const MAX_PART_BYTES = 40 * 1024 * 1024; // unpacked; stops files made to fill the memory
const MAX_DEPTH = 200;
const OLE = Buffer.from('d0cf11e0a1b11ae1', 'hex'); // old .doc files, and .docx files with a password

export const isWord = (name, bytes) => /\.(?:docx|docm|dotx|dotm|doc)$/i.test(name ?? '') &&
  (bytes.subarray(0, 4).toString('latin1') === 'PK\x03\x04' || bytes.subarray(0, 8).equals(OLE));

/** {text} or {error: reason}. Never throws for a bad file. */
export function readWord(bytes) {
  if (bytes.subarray(0, 8).equals(OLE))
    return {error: bytes.includes(Buffer.from('EncryptedPackage', 'utf16le')) ? 'word_password' : 'word_old_format'};
  try {
    const part = openZip(bytes);
    const main = targetOf(part('_rels/.rels'), 'officeDocument') ?? 'word/document.xml';
    const folder = main.slice(0, main.lastIndexOf('/') + 1), links = part(`${folder}_rels/${main.slice(folder.length)}.rels`);
    const linked = type => {
      const target = targetOf(links, type);
      return target ? part(target.startsWith('word/') ? target : folder + target) ?? part(target) : null;
    };
    const document = part(main);
    if (!document) return {error: 'word_unreadable'};
    const styles = readStyles(linked('styles')), numbering = readNumbering(linked('numbering'));
    const notes = new Map();
    for (const kind of ['footnotes', 'endnotes']) {
      const xml = linked(kind);
      if (xml) bodyText(xml, {styles, numbering: () => '', notes: new Map(), found: (key, note) => notes.set(key, note)});
    }
    const text = bodyText(document, {styles, numbering, notes}).replace(/\n{3,}/g, '\n\n').trim();
    return text ? {text: `${text}\n`} : {error: 'word_without_text'};
  } catch (error) {
    return {error: error.code === 'ERR_BUFFER_TOO_LARGE' ? 'word_too_large' : 'word_unreadable'};
  }
}

// ---------- ZIP ----------

function openZip(bytes) {
  let end = bytes.length - 22;
  const lowest = Math.max(0, end - 65_535);
  while (end >= lowest && bytes.readUInt32LE(end) !== 0x06054b50) end--;
  if (end < lowest) throw new Error('No ZIP directory');
  const entries = new Map();
  let at = bytes.readUInt32LE(end + 16);
  for (let i = bytes.readUInt16LE(end + 10); i > 0; i--) {
    if (bytes.readUInt32LE(at) !== 0x02014b50) throw new Error('Damaged ZIP directory');
    const nameLength = bytes.readUInt16LE(at + 28);
    entries.set(bytes.toString('utf8', at + 46, at + 46 + nameLength).replace(/\\/g, '/'),
      {method: bytes.readUInt16LE(at + 10), size: bytes.readUInt32LE(at + 20), offset: bytes.readUInt32LE(at + 42)});
    at += 46 + nameLength + bytes.readUInt16LE(at + 30) + bytes.readUInt16LE(at + 32);
  }
  return name => {
    const entry = entries.get(name.replace(/^\//, ''));
    if (!entry) return null;
    const start = entry.offset + 30 + bytes.readUInt16LE(entry.offset + 26) + bytes.readUInt16LE(entry.offset + 28);
    const packed = bytes.subarray(start, start + entry.size);
    if (entry.method !== 0 && entry.method !== 8) throw new Error('Unknown ZIP method');
    const raw = entry.method ? inflateRawSync(packed, {maxOutputLength: MAX_PART_BYTES}) : packed;
    const encoding = raw[0] === 0xff && raw[1] === 0xfe ? 'utf-16le' : raw[0] === 0xfe && raw[1] === 0xff ? 'utf-16be' : 'utf-8';
    return new TextDecoder(encoding, {fatal: true}).decode(raw);
  };
}

// ---------- XML ----------

const ENTITIES = {lt: '<', gt: '>', amp: '&', quot: '"', apos: "'"};
const unescape = text => text.replace(/&(?:#(\d{1,7})|#x([0-9a-f]{1,6})|(\w{1,8}));/gi, (whole, decimal, hex, name) => {
  if (name) return ENTITIES[name] ?? whole;
  const code = decimal ? Number(decimal) : parseInt(hex, 16);
  return code <= 0x10ffff && (code < 0xd800 || code > 0xdfff) ? String.fromCodePoint(code) : '\ufffd';
});

/** Calls on.open(name, attribute), on.close(name) and on.text(text). Names come without their prefix. */
function readXml(xml, on) {
  let at = 0;
  const open = [];
  while (at < xml.length) {
    const tag = xml.indexOf('<', at);
    if (tag !== at && open.length) on.text?.(unescape(xml.slice(at, tag < 0 ? undefined : tag)));
    if (tag < 0) break;
    const skip = [['<!--', '-->'], ['<?', '?>'], ['<![CDATA[', ']]>']].find(([start]) => xml.startsWith(start, tag));
    if (skip) {
      const end = xml.indexOf(skip[1], tag);
      if (end < 0) throw new Error('Unfinished XML');
      if (skip[0] === '<![CDATA[') on.text?.(xml.slice(tag + 9, end));
      at = end + skip[1].length;
      continue;
    }
    if (xml.startsWith('<!', tag)) throw new Error('Document types are not allowed');
    let end = tag + 1;
    for (; xml[end] !== '>'; end++) { // a quoted value may contain ">"
      if (xml[end] === '"' || xml[end] === "'") end = xml.indexOf(xml[end], end + 1);
      if (end < tag || end >= xml.length) throw new Error('Unfinished XML');
    }
    const body = xml.slice(tag + 1, end), name = /^\/?(?:[^\s:/>]*:)?([^\s/>]*)/.exec(body)[1];
    if (body[0] === '/') {
      if (open.pop() !== name) throw new Error('Tags do not match');
      on.close?.(name);
    } else {
      // Attribute names in these files are simple, so they can be put into an expression.
      const attribute = key => {
        const found = new RegExp(`\\s(?:[\\w.-]+:)?${key}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`).exec(body);
        return found ? unescape(found[1] ?? found[2]) : null;
      };
      on.open?.(name, attribute);
      if (body.at(-1) === '/') on.close?.(name);
      else if (open.push(name) > MAX_DEPTH) throw new Error('Nested too deeply');
    }
    at = end + 1;
  }
  if (open.length) throw new Error('Unfinished XML');
}

const isOn = value => !['0', 'false', 'off', 'none'].includes(value ?? '');

function targetOf(xml, type) {
  let target = null;
  if (xml) readXml(xml, {open(name, attribute) {
    if (name === 'Relationship' && attribute('Type')?.endsWith(`/${type}`) && attribute('TargetMode') !== 'External')
      target ??= attribute('Target').replace(/^\//, '');
  }});
  return target;
}

// ---------- Styles and numbering ----------

/** Style id -> {heading, numId, level}; a style takes over what it does not set from its parent. */
function readStyles(xml) {
  const own = new Map();
  let style = null;
  if (xml) readXml(xml, {open(name, attribute) {
    if (name === 'style') own.set(attribute('styleId'), style = {});
    else if (!style) return;
    else if (name === 'name') {
      const heading = /^heading (\d)$/i.exec(attribute('val') ?? '');
      if (heading) style.heading = Number(heading[1]);
      else if (/^title$/i.test(attribute('val'))) style.heading = 1;
    } else if (name === 'basedOn') style.parent = attribute('val');
    else if (name === 'outlineLvl') style.heading ??= headingOf(attribute('val'));
    else if (name === 'numId') style.numId = attribute('val');
    else if (name === 'ilvl') style.level = Number(attribute('val'));
  }, close(name) { if (name === 'style') style = null; }});
  return id => {
    const found = {};
    for (let i = 0; id && i < 20; i++) {
      const {parent, ...values} = own.get(id) ?? {};
      for (const [key, value] of Object.entries(values)) found[key] ??= value;
      id = parent;
    }
    return found;
  };
}

const headingOf = level => Number(level) < 9 ? Number(level) + 1 : undefined; // 9 means body text

function readNumbering(xml) {
  const lists = new Map(), nums = new Map();
  let list = null, level = null, num = null, replaced = null;
  if (xml) readXml(xml, {open(name, attribute) {
    const value = attribute('val');
    if (name === 'abstractNum') lists.set(attribute('abstractNumId'), list = {levels: []});
    else if (name === 'num') nums.set(attribute('numId'), num = {starts: new Map()});
    else if (name === 'abstractNumId' && num) num.list = value;
    else if (name === 'lvlOverride') replaced = Number(attribute('ilvl'));
    else if (name === 'startOverride' && num) num.starts.set(replaced, Number(value));
    else if (name === 'lvl' && list) list.levels[Number(attribute('ilvl')) % 9] = level = {start: 1, format: 'decimal', text: ''};
    else if (!level) return;
    else if (name === 'start') level.start = Number(value);
    else if (name === 'numFmt') level.format = value;
    else if (name === 'lvlText') level.text = value ?? '';
    else if (name === 'isLgl') level.digits = isOn(value);
  }, close(name) {
    if (name === 'abstractNum') list = null;
    if (name === 'num') num = null;
    if (name === 'lvl') level = null;
  }});
  const counters = new Map(), started = new Set();
  /** The label of the next paragraph in a list, such as "4.2" or "-". */
  return (numId, depth = 0) => {
    const {list: listId, starts} = nums.get(numId) ?? {}, levels = lists.get(listId)?.levels, own = levels?.[depth];
    if (!own || own.format === 'none') return '';
    if (own.format === 'bullet') return '-';
    if (!counters.has(listId)) counters.set(listId, []);
    const counts = counters.get(listId), key = `${numId}/${depth}`;
    if (starts.has(depth) && !started.has(key)) counts[depth] = undefined;
    counts[depth] = counts[depth] === undefined ? starts.get(depth) ?? own.start : counts[depth] + 1;
    started.add(key);
    counts.length = depth + 1; // deeper levels begin again
    return own.text.replace(/%([1-9])/g, (_, n) => {
      const used = levels[n - 1];
      return used ? numberText(counts[n - 1] ?? used.start, own.digits ? 'decimal' : used.format) : '';
    }).trim();
  };
}

function numberText(n, format) {
  if (/^(?:lower|upper)Letter$/.test(format) && n > 0) {
    const text = String.fromCharCode(97 + (n - 1) % 26).repeat(Math.min(10, Math.ceil(n / 26)));
    return format[0] === 'u' ? text.toUpperCase() : text;
  }
  if (/^(?:lower|upper)Roman$/.test(format) && n > 0 && n < 4000) {
    let text = '';
    for (const [value, sign] of [[1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'],
      [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']]) while (n >= value) { text += sign; n -= value; }
    return format[0] === 'u' ? text.toUpperCase() : text;
  }
  if (/^(?:japaneseCounting|chineseCounting|ideographDigital|japaneseDigitalTenThousand|chineseCountingThousand|taiwaneseCountingThousand)$/.test(format) && n > 0 && n < 100) {
    const digits = ' 一二三四五六七八九', tens = Math.floor(n / 10);
    return (tens ? (tens > 1 ? digits[tens] : '') + '十' : '') + digits[n % 10].trim();
  }
  if (format === 'decimalEnclosedCircle' && n > 0 && n <= 20) return String.fromCodePoint(0x2460 + n - 1);
  if (/^aiueo/.test(format) && n > 0 && n <= 46) return [...'アイウエオカキクケコサシスセソタチツテトナニヌネノハヒフヘホマミムメモヤユヨラリルレロワヲン'][n - 1];
  if (/^iroha/.test(format) && n > 0 && n <= 47) return [...'イロハニホヘトチリヌルヲワカヨタレソツネナラムウヰノオクヤマケフコエテアサキユメミシヱヒモセス'][n - 1];
  return format === 'decimalZero' ? String(n).padStart(2, '0') : String(n);
}

// ---------- Text ----------

// Deleted or moved text, earlier formatting, the copy of a drawing for old versions, and small readings above Japanese characters.
const SKIPPED = new Set(['del', 'moveFrom', 'Fallback', 'rt', 'instrText', 'delText', 'pPrChange', 'rPrChange']);

function bodyText(xml, {styles, numbering, notes, found = null}) {
  let noteId = null;
  const out = ['']; // the last item collects the current table cell or the page
  const paragraphs = [], rows = [];
  let skip = 0, inText = false, inRun = null;
  const write = text => { if (!skip && !inRun?.hidden && paragraphs.length) paragraphs.at(-1).text += text; };
  readXml(xml, {
    open(name, attribute) {
      if (skip || SKIPPED.has(name)) { skip++; return; }
      const paragraph = paragraphs.at(-1);
      switch (name) {
        case 'p': paragraphs.push({text: '', notes: [], run: inRun}); inRun = null; break;
        case 'r': inRun = {hidden: false, outer: inRun}; break;
        case 'vanish': if (inRun) inRun.hidden = isOn(attribute('val')); break;
        case 't': inText = true; break;
        case 'tab': if (inRun) write('\t'); break; // outside a run it only defines a tab stop
        case 'br': case 'cr': write('\n'); break;
        case 'noBreakHyphen': write('-'); break;
        case 'pStyle': if (paragraph) paragraph.style = attribute('val'); break;
        case 'outlineLvl': if (paragraph) paragraph.heading = headingOf(attribute('val')); break;
        case 'numId': if (paragraph) paragraph.numId = attribute('val'); break;
        case 'ilvl': if (paragraph) paragraph.level = Number(attribute('val')); break;
        case 'footnoteReference': case 'endnoteReference': paragraph?.notes.push(notes.get(name.replace('Reference', '') + attribute('id'))); break;
        case 'tr': rows.push([]); break;
        case 'tc': out.push(''); break;
        case 'footnote': case 'endnote': // separator lines have a type
          noteId = attribute('type') && attribute('type') !== 'normal' ? null : name + attribute('id');
          out.push(''); break;
      }
    },
    text(text) { if (inText) write(text); },
    close(name) {
      if (skip) { skip--; return; }
      if (name === 't') inText = false;
      else if (name === 'r') inRun = inRun?.outer ?? null;
      else if (name === 'p') {
        const p = paragraphs.pop(), style = styles(p.style);
        inRun = p.run;
        const heading = p.heading ?? style.heading, numId = p.numId ?? style.numId;
        let text = p.text.trim();
        if (text) {
          const label = numId && numId !== '0' ? numbering(numId, p.level ?? style.level ?? 0) : '';
          if (label) text = `${label} ${text}`;
          if (heading && out.length === 1) text = `\n${'#'.repeat(Math.min(6, heading + 1))} ${text.replace(/\s+/g, ' ')}\n`;
          for (const note of p.notes) if (note) text += `\n(${note})`;
          out[out.length - 1] += `${text}\n`;
        } else out[out.length - 1] += '\n';
      } else if (name === 'tc') {
        const cell = out.pop().replace(/\s+/g, ' ').trim();
        (rows.at(-1) ?? []).push(cell);
      } else if (name === 'tr') {
        const cells = rows.pop() ?? [];
        if (cells.some(Boolean)) out[out.length - 1] += `${cells.join('\t')}\n`;
      } else if (name === 'footnote' || name === 'endnote') {
        const note = out.pop().replace(/\s+/g, ' ').trim();
        if (noteId) found?.(noteId, note);
      } else if (name === 'tbl') out[out.length - 1] += '\n';
    },
  });
  return out.join('');
}
