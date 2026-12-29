// Writes a ZIP file piece by piece, for contents that are compressed already, such as pictures. Only one of them is in memory at a time.
import {crc32} from 'node:zlib';

const HEAD = 30, ENTRY = 46, END = 22, UTF8 = 0x0800;
const idOf = name => Buffer.from(name);

/** entries: [{name, size, at}], at in ms. The exact number of bytes, so that a download that breaks off is noticed. */
export const zipSize = entries => entries.reduce((n, {name, size}) => n + HEAD + ENTRY + 2 * idOf(name).length + size, END);

/** read(entry) gives its bytes, at the moment they are needed. Throws if they are gone or have changed, because the size was promised. */
export function* storedZip(entries, read) {
  const central = [];
  let offset = 0;
  for (const entry of entries) {
    const data = read(entry), id = idOf(entry.name), at = new Date(entry.at);
    if (data?.length !== entry.size) throw new Error('A part of the ZIP file is gone');
    // From "version needed" to "length of the extra field": the same in both places.
    const common = Buffer.alloc(26);
    common.writeUInt16LE(20, 0); common.writeUInt16LE(UTF8, 2);
    common.writeUInt16LE(at.getUTCHours() << 11 | at.getUTCMinutes() << 5 | at.getUTCSeconds() >> 1, 6);
    common.writeUInt16LE(at.getUTCFullYear() - 1980 << 9 | at.getUTCMonth() + 1 << 5 | at.getUTCDate(), 8);
    common.writeUInt32LE(crc32(data), 10); common.writeUInt32LE(data.length, 14); common.writeUInt32LE(data.length, 18);
    common.writeUInt16LE(id.length, 22);
    const rest = Buffer.alloc(ENTRY - 6 - common.length);
    rest.writeUInt32LE(offset, rest.length - 4);
    central.push(Buffer.from('PK\x01\x02\x14\x00', 'latin1'), common, rest, id);
    yield Buffer.concat([Buffer.from('PK\x03\x04', 'latin1'), common, id]);
    yield data;
    offset += HEAD + id.length + data.length;
  }
  const list = Buffer.concat(central), end = Buffer.alloc(END);
  end.write('PK\x05\x06', 'latin1');
  end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(list.length, 12); end.writeUInt32LE(offset, 16);
  yield Buffer.concat([list, end]);
}
