// What Word, PowerPoint and Excel files have in common: a ZIP archive with XML parts. Only the parts with text are
// unpacked, with a size limit, and nothing in the file is executed or fetched.
import {inflateRawSync} from 'node:zlib';

export const MAX_OFFICE_BYTES = 20 * 1024 * 1024;
const MAX_UNPACKED_BYTES = 40 * 1024 * 1024; // of all parts together; stops files made to fill the memory
const MAX_DEPTH = 200;
const OLE = Buffer.from('d0cf11e0a1b11ae1', 'hex'); // files from before 2007, and newer ones with a password

export const isZip = bytes => bytes.subarray(0, 4).toString('latin1') === 'PK\x03\x04';
export const isOle = bytes => bytes.subarray(0, 8).equals(OLE);
export const needsPassword = bytes => bytes.includes(Buffer.from('EncryptedPackage', 'utf16le'));

/** A function that gives the text of a part, or null. It throws ERR_BUFFER_TOO_LARGE when they get too large. */
export function openZip(bytes) {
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
  let left = MAX_UNPACKED_BYTES;
  return name => {
    const entry = entries.get(name.replace(/^\//, ''));
    if (!entry) return null;
    const start = entry.offset + 30 + bytes.readUInt16LE(entry.offset + 26) + bytes.readUInt16LE(entry.offset + 28);
    const packed = bytes.subarray(start, start + entry.size);
    if (entry.method !== 0 && entry.method !== 8) throw new Error('Unknown ZIP method');
    if (left < 1) throw Object.assign(new Error('Too large'), {code: 'ERR_BUFFER_TOO_LARGE'});
    const raw = entry.method ? inflateRawSync(packed, {maxOutputLength: left}) : packed;
    left -= raw.length;
    const encoding = raw[0] === 0xff && raw[1] === 0xfe ? 'utf-16le' : raw[0] === 0xfe && raw[1] === 0xff ? 'utf-16be' : 'utf-8';
    return new TextDecoder(encoding, {fatal: true}).decode(raw);
  };
}

const ENTITIES = {lt: '<', gt: '>', amp: '&', quot: '"', apos: "'"};
const unescape = text => text.replace(/&(?:#(\d{1,7})|#x([0-9a-f]{1,6})|(\w{1,8}));/gi, (whole, decimal, hex, name) => {
  if (name) return ENTITIES[name] ?? whole;
  const code = decimal ? Number(decimal) : parseInt(hex, 16);
  return code <= 0x10ffff && (code < 0xd800 || code > 0xdfff) ? String.fromCodePoint(code) : '\ufffd';
});

/** Calls on.open(name, attribute), on.close(name) and on.text(text). Names come without their prefix. */
export function readXml(xml, on) {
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

/** The first linked part of this type. */
export function targetOf(xml, type) {
  let target = null;
  if (xml) readXml(xml, {open(name, attribute) {
    if (name === 'Relationship' && attribute('Type')?.endsWith(`/${type}`) && attribute('TargetMode') !== 'External')
      target ??= attribute('Target').replace(/^\//, '');
  }});
  return target;
}

/** Id -> {type, path} of the parts that this part uses. */
export function linksOf(part, path) {
  const folder = path.slice(0, path.lastIndexOf('/') + 1), links = new Map();
  readXml(part(`${folder}_rels/${path.slice(folder.length)}.rels`) ?? '', {open(name, attribute) {
    if (name !== 'Relationship' || attribute('TargetMode') === 'External') return;
    const target = new URL(attribute('Target') ?? '', `file:///${folder}`); // "../notesSlides/notesSlide1.xml"
    links.set(attribute('Id'), {type: attribute('Type')?.split('/').at(-1), path: decodeURIComponent(target.pathname.slice(1))});
  }});
  return links;
}
