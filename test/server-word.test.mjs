import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {deflateRawSync} from 'node:zlib';
import {isWord, readWord} from '../server/word.mjs';
import {Knowledge} from '../server/knowledge.mjs';
import {openDatabase} from '../server/db.mjs';

const file = name => readFileSync(new URL(`./fixtures/word/${encodeURIComponent(name)}`, import.meta.url));

/** A small .docx made of the given parts. */
function docx(parts) {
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
const word = (body, extra = {}) => readWord(docx({'word/document.xml': `<?xml version="1.0"?><w:document xmlns:w="w"><w:body>${body}</w:body></w:document>`, ...extra}));
const p = (text, properties = '') => `<w:p><w:pPr>${properties}</w:pPr><w:r><w:t>${text}</w:t></w:r></w:p>`;

test('clause numbers, tables and headings are kept, deleted and hidden text is not', () => {
  const {text} = readWord(file('rental-agreement.docx'));
  assert.match(text, /^## Rental agreement \(fictional\)$/m);
  assert.match(text, /^1\. Rooms\n1\.1 The studio .*\n1\.2 Two keys .*\n\(a\) one for the street door,\n\(b\) one for the studio\.\n2\. Payment\n2\.1 The rent is 780 euros a month\.$/m);
  assert.match(text, /^Projector\t1\t640 EUR$/m);
  assert.match(text, /^Notice must be given three months before moving out\.$/m);
  assert.doesNotMatch(text, /one month|hidden|Page header/);
});

test('Japanese clause numbers and text with readings above it', () => {
  const {text} = readWord(file('貸出規程.docx'));
  assert.match(text, /第2条 貸出の期間は次のとおりとする。\n一 一般の本は三週間\n二 雑誌は五日間\n第3条 /);
  assert.match(text, /受付は白樺館の一階にある。/);
});

test('footnotes, links, entities, line breaks and drawings with an old copy', () => {
  const relationships = '<Relationships><Relationship Id="r1" Type="http://x/footnotes" Target="footnotes.xml"/></Relationships>';
  const result = word(`<w:p><w:r><w:t>A &lt;b&gt; &amp; &#x3042;</w:t><w:br/><w:t>next</w:t><w:footnoteReference w:id="2"/></w:r><w:hyperlink><w:r><w:t> link</w:t></w:r></w:hyperlink></w:p>
    <mc:AlternateContent><mc:Choice><w:p><w:r><w:t>box</w:t></w:r></w:p></mc:Choice><mc:Fallback><w:p><w:r><w:t>box</w:t></w:r></w:p></mc:Fallback></mc:AlternateContent>`,
  {'word/_rels/document.xml.rels': relationships, 'word/footnotes.xml':
    `<w:footnotes><w:footnote w:type="separator" w:id="-1">${p('line')}</w:footnote><w:footnote w:id="2">${p('The note.')}</w:footnote></w:footnotes>`});
  assert.equal(result.text, 'A <b> & あ\nnext link\n(The note.)\nbox\n');
});

test('numbers continue, begin again and follow the style', () => {
  const extra = {'word/_rels/document.xml.rels': '<R><Relationship Type="x/numbering" Target="numbering.xml"/><Relationship Type="x/styles" Target="/word/styles.xml"/></R>',
    'word/styles.xml': '<w:styles><w:style w:styleId="Base"><w:pPr><w:numPr><w:numId w:val="1"/></w:numPr></w:pPr></w:style><w:style w:styleId="berschrift1"><w:name w:val="heading 1"/><w:basedOn w:val="Base"/></w:style></w:styles>',
    'word/numbering.xml': `<w:numbering><w:abstractNum w:abstractNumId="7"><w:lvl w:ilvl="0"><w:start w:val="3"/><w:numFmt w:val="upperRoman"/><w:lvlText w:val="%1."/></w:lvl>
      <w:lvl w:ilvl="1"><w:numFmt w:val="decimal"/><w:lvlText w:val="%1.%2"/><w:isLgl/></w:lvl></w:abstractNum>
      <w:num w:numId="1"><w:abstractNumId w:val="7"/></w:num><w:num w:numId="2"><w:abstractNumId w:val="7"/><w:lvlOverride w:ilvl="0"><w:startOverride w:val="1"/></w:lvlOverride></w:num></w:numbering>`};
  const item = (text, num, level) => p(text, `<w:numPr><w:ilvl w:val="${level}"/><w:numId w:val="${num}"/></w:numPr>`);
  const {text} = word(p('Kopf', '<w:pStyle w:val="berschrift1"/>') + item('a', 1, 1) + item('b', 1, 1) + item('c', 1, 0) + item('d', 1, 1) + item('e', 2, 0) + item('f', 0, 0), extra);
  assert.deepEqual(text.split('\n').filter(Boolean), ['## III. Kopf', '3.1 a', '3.2 b', 'IV. c', '4.1 d', 'I. e', 'f']);
});

test('unusable files give a reason', () => {
  const ole = Buffer.concat([Buffer.from('d0cf11e0a1b11ae1', 'hex'), Buffer.alloc(100)]);
  assert.deepEqual(readWord(ole), {error: 'word_old_format'});
  assert.deepEqual(readWord(Buffer.concat([ole, Buffer.from('EncryptedPackage', 'utf16le')])), {error: 'word_password'});
  assert.deepEqual(word(p(' ')), {error: 'word_without_text'});
  assert.deepEqual(readWord(docx({'other.xml': '<a/>'})), {error: 'word_unreadable'});
  assert.deepEqual(readWord(file('rental-agreement.docx').subarray(0, 5000)), {error: 'word_unreadable'});
  assert.deepEqual(word('<w:p>'), {error: 'word_unreadable'});
  assert.deepEqual(readWord(docx({'word/document.xml': '<!DOCTYPE a [<!ENTITY b "bb">]><a>&b;</a>'})), {error: 'word_unreadable'});
  assert.equal(isWord('a.docx', Buffer.from('plain text')), false);
  assert.equal(isWord('a.zip', file('rental-agreement.docx')), false);
  assert.equal(isWord('a.DOCX', file('rental-agreement.docx')), true);
});

test('files made to use up memory or time are stopped quickly', () => {
  const started = performance.now();
  assert.deepEqual(word(p('0'.repeat(41 * 1024 * 1024))), {error: 'word_too_large'});
  assert.deepEqual(word('<w:p>'.repeat(100_000)), {error: 'word_unreadable'});
  assert.deepEqual(word('<a "'.repeat(500_001)), {error: 'word_unreadable'});
  assert.deepEqual(word(`<w:p ${' '.repeat(2_000_000)}`), {error: 'word_unreadable'});
  assert.ok(performance.now() - started < 5000);
});

test('a question finds the clause of a Word file', () => {
  const db = openDatabase(), knowledge = new Knowledge(db);
  db.exec("INSERT INTO users (id,email,password_hash,plan,created_at) VALUES ('u','u@example.com','x','free',0)");
  assert.equal(knowledge.addText('u', 'rental-agreement.docx', readWord(file('rental-agreement.docx')).text).ok, true);
  assert.match(knowledge.search('u', 'How much does a late payment cost?')[0].content, /2\.2 A late payment costs 15 euros/);
});
