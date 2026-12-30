import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {isSheets, numberWriter, readSheets, rowsOf} from '../server/sheets.mjs';
import {Knowledge, splitPassages} from '../server/knowledge.mjs';
import {openDatabase} from '../server/db.mjs';
import {zip} from './fixtures/zip.mjs';

const file = name => readFileSync(new URL(`./fixtures/sheets/${encodeURIComponent(name)}`, import.meta.url));
/** A workbook with one sheet made of this XML. */
const book = (data, {after = '', ...extra} = {}) => readSheets(zip({
  'xl/workbook.xml': '<workbook><sheets><sheet name="S" sheetId="1" r:id="r1"/></sheets></workbook>',
  'xl/_rels/workbook.xml.rels': '<Relationships><Relationship Id="r1" Type="x/worksheet" Target="worksheets/a.xml"/><Relationship Id="r2" Type="x/sharedStrings" Target="sharedStrings.xml"/></Relationships>',
  'xl/worksheets/a.xml': `<worksheet><sheetData>${data}</sheetData>${after}</worksheet>`, ...extra}));
const text = (ref, value) => `<c r="${ref}" t="inlineStr"><is><t>${value}</t></is></c>`, number = (ref, value) => `<c r="${ref}"><v>${value}</v></c>`;

test('every part of a long table names its columns, its rows and the whole table', () => {
  const {pages: [orders, summary, stock, empty]} = readSheets(file('workshop.xlsx'));
  assert.ok(orders.length > 3);
  for (const part of orders) {
    assert.match(part, /^## Orders, rows \d+–\d+ of a table with rows 4–63\nBicycle workshop, orders \(fictional\)\nOrder\tDay\tCustomer\tRepair\tPrice\tPaid\n10/);
    assert.equal(splitPassages(part).length, 1); // is not cut again, away from its columns
  }
  assert.deepEqual(orders.join('').match(/^10\d\d\t/gm).map(Number), Array.from({length: 60}, (_, i) => 1001 + i));
  assert.match(orders[0], /^1003\t2026-03-02\tWei Lan\tflat tyre\t20\.5 EUR\tTRUE$/m);
  assert.deepEqual(summary, ['## Summary, rows 2–5\nFigure\tValue\nOrders\t60\nIncome\t2880 EUR\nShare of flat tyres\t20%\nCounted\t2026-04-02 09:30\n']);
  // A name that spans rows belongs to each; a second table brings its own columns.
  assert.deepEqual(stock, ['## Stock, rows 2–5\nShelf\tPart\tPieces\nA\tchain\t12\nA\tbrake pad\t40\nB\ttube\t25\nB\tsaddle\t3\n', '## Stock, row 8\nSupplier\tPhone\nHolm Parts\t5550142\n']);
  assert.deepEqual(empty, []);
  assert.deepEqual(rowsOf(orders[0]), {rows: [4, 16], table: [4, 63]});
  assert.deepEqual(rowsOf('## S, row 7 of a table with rows 2–9: Probe\nA: 1'), {rows: [7, 7], table: [2, 9]});
  assert.deepEqual(rowsOf(summary[0]), {rows: [2, 5]});
});

test('a Japanese file whose formula was never worked out', () => {
  assert.deepEqual(readSheets(file('勤務表.xlsx')).pages, [['## 勤務表, rows 2–4\n氏名\t曜日\t開始\t時間数\n佐藤（架空）\t月\t09:00\t7.5\n鈴木（架空）\t火\t13:30\t4\n合計\t\t\t=SUM(D2:D3)\n']]);
});

test('dates, percentages, currencies and units are written as people read them', () => {
  for (const [code, value, expected] of [['General', 0.1 + 0.2, '0.3'], ['0.00%', 0.075, '7.5%'], ['m/d/yy h:mm', 46093.604166667, '2026-03-12 14:30'], ['h:mm', 0.5, '12:00'],
    ['[h]:mm', 1.25, '30:00'], ['yyyy"年"m"月"d"日"', 46093, '2026-03-12'], ['mmm-yy', 46093, '2026-03-12'], ['[$€-407] #,##0.00', 12.5, '€ 12.5'], ['#,##0.00\\ "€"', -12.5, '-12.5 €'],
    ['$#,##0;($#,##0)', -4, '$ -4'], ['0 "kg"', 3, '3 kg'], ['[Red]0', 3, '3'], ['0.00E+00', 12000, '12000'], ['0.0,,"M"', 5e6, '5000000'], ['[<=999]0 "small";0', 5, '5'],
    ['d', 1, '1900-01-01'], ['d', 61, '1900-03-01'], ['d', -1, '-1'], ['d', 1e300, '1e+300'], [`${'"'.repeat(1e6)}0`, 1, '1']]) assert.equal(numberWriter(code)(value), expected, code.slice(0, 40));
  assert.equal(numberWriter('d', true)(0), '1904-01-01');
});

test('cells without an address, shared words with readings, errors, wide rows and a remark', () => {
  const row = cells => `<row>${cells}</row>`;
  assert.deepEqual(book(row('<c t="s"><v>0</v></c><c t="s"><v>1</v></c>') + row('<c t="b"><v>1</v></c><c t="e"><v>#DIV/0!</v></c>') + row('<c/><c t="str"><f>A1</f><v>a &amp; b</v></c>'), {
    'xl/sharedStrings.xml': '<sst><si><t>東京</t><rPh sb="0" eb="2"><t>トウキョウ</t></rPh></si><si><r><t>Two </t></r><r><t>parts</t></r></si></sst>'}).pages,
  [['## S, rows 2–3\n東京\tTwo parts\nTRUE\t#DIV/0!\n\ta & b\n']]);
  const letters = i => (i > 25 ? String.fromCharCode(64 + Math.floor(i / 26)) : '') + String.fromCharCode(65 + i % 26), many = Array.from({length: 60}, (_, i) => i);
  const {pages: [wide]} = book(`<row r="1">${many.map(i => text(`${letters(i)}1`, `Value ${i}`)).join('')}</row><row r="2">${text('A2', 'Probe')}${many.slice(1).map(i => number(`${letters(i)}2`, i)).join('')}</row>
    <row r="9">${text('A9', 'Remark: taken in May.')}</row>`);
  assert.equal(wide.at(-1), '## S, row 9\nRemark: taken in May.\n');
  assert.ok(wide.length > 2 && wide.slice(0, -1).every(p => /^## S, row 2: Probe\nValue \d+: /.test(p) && splitPassages(p).length === 1));
  assert.match(wide.join(''), /^Value 59: 59$/m);
});

test('unusable files give a reason, and files made to use up memory or time are stopped quickly', () => {
  const ole = Buffer.concat([Buffer.from('d0cf11e0a1b11ae1', 'hex'), Buffer.alloc(100)]), started = performance.now();
  assert.deepEqual(readSheets(ole), {error: 'sheets_old_format'});
  assert.deepEqual(readSheets(Buffer.concat([ole, Buffer.from('EncryptedPackage', 'utf16le')])), {error: 'sheets_password'});
  assert.deepEqual(readSheets(zip({'_rels/.rels': '<R><Relationship Type="x/officeDocument" Target="xl/workbook.bin"/></R>'})), {error: 'sheets_old_format'});
  assert.deepEqual(book(''), {error: 'sheets_without_text'});
  assert.deepEqual(book('<row>'), {error: 'sheets_unreadable'});
  assert.deepEqual(readSheets(file('workshop.xlsx').subarray(0, 4000)), {error: 'sheets_unreadable'});
  assert.deepEqual(book('<row><c><v>1</v></c></row>'.repeat(300_001)), {error: 'sheets_too_large'});
  assert.deepEqual(book(Array.from({length: 2000}, (_, i) => `<row r="${i + 1}">${number(`XFD${i + 1}`, 1)}</row>`).join('')), {error: 'sheets_too_large'}); // few cells, far apart
  assert.equal(book(`<row r="1">${text('A1', 'x')}</row>`, {after: `<mergeCells>${'<mergeCell ref="A1:A1048576"/>'.repeat(50_000)}</mergeCells>`}).pages.length, 1);
  assert.ok(performance.now() - started < 8000);
  assert.equal(isSheets('a.XLSX', file('workshop.xlsx')), true);
  assert.equal(isSheets('a.xlsx', Buffer.from('a,b')), false);
});

test('a question finds the row together with the names of its columns', () => {
  const db = openDatabase(), knowledge = new Knowledge(db);
  db.exec("INSERT INTO users (id,email,password_hash,plan,created_at) VALUES ('u','u@example.com','x','free',0)");
  const stored = knowledge.addPages('u', 'workshop.xlsx', readSheets(file('workshop.xlsx')).pages);
  assert.deepEqual([stored.ok, stored.pages, stored.unreadPages], [true, 4, 1]);
  const [found] = knowledge.search('u', 'Which repair was order 1047?');
  assert.equal(found.page, 1);
  assert.match(found.content, /Order\tDay\tCustomer\tRepair[\s\S]*\n1047\t2026-03-24\tOmar Said\tbrake pads\t64\.5 EUR/);
});
