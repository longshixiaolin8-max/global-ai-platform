import {deflateRawSync} from 'node:zlib';

/** A small .docx or .pptx made of the given parts. */
export function zip(parts) {
  const local = [], central = [];
  let offset = 0;
  for (const [name, content] of Object.entries(parts)) {
    const data = deflateRawSync(Buffer.from(content)), id = Buffer.from(name), head = Buffer.alloc(30), entry = Buffer.alloc(46);
    head.writeUInt32LE(0x04034b50, 0); head.writeUInt16LE(8, 8); head.writeUInt16LE(id.length, 26);
    entry.writeUInt32LE(0x02014b50, 0); entry.writeUInt16LE(8, 10); entry.writeUInt32LE(data.length, 20);
    entry.writeUInt16LE(id.length, 28); entry.writeUInt32LE(offset, 42);
    local.push(head, id, data); central.push(entry, id);
    offset += 30 + id.length + data.length;
  }
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(central.length / 2, 10); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...local, ...central, end]);
}
