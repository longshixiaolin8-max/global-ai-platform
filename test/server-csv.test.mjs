import test from 'node:test';
import assert from 'node:assert/strict';
import {readCsv} from '../server/csv.mjs';
import {openDatabase} from '../server/db.mjs';
import {Knowledge} from '../server/knowledge.mjs';
import {calculate} from '../server/tables.mjs';

const rowsIn = text => readCsv('a.csv', text)?.tables[0].rows ?? null;
const total = (text, column) => calculate(readCsv('a.csv', text).tables[0], {calculation: 'sum', column, filters: [], forEach: '(none)'})?.value ?? null;

test('files from different countries give the right values', () => {
  const german = 'Datum;Kunde;Betrag;Anteil\n16.03.2026;"Müller; Söhne";1.234,50 €;12,5%\n4.3.2026;Lang;900 €;7%\nGesamt;;2.134,50 €;\n';
  assert.deepEqual(rowsIn(german), [['2026-03-16', 'Müller; Söhne', ['1234.5 €', 1234.5], ['12.5%', 0.125]], ['2026-03-04', 'Lang', ['900 €', 900], ['7%', 0.07]]]);
  assert.equal(total(german, 'Betrag'), '2134.5 €'); // the line with the total is not counted again
  assert.deepEqual(rowsIn('date,name,"amount, USD"\n3/16/2026 9:05,"Ann ""A"" Bo","$1,234.50"\n3/4/2026,"Bob\nLee",($20.00)\n'),
    [['2026-03-16 09:05', 'Ann "A" Bo', ['$ 1234.5', 1234.5]], ['2026-03-04', 'Bob Lee', ['$ -20', -20]]]);
  assert.deepEqual(rowsIn('日付\t金額\t数量\n2026/4/1\t¥2,040\t3 個\n2026/4/2\t¥980\t12個\n'), [['2026-04-01', ['¥ 2040', 2040], ['3 個', 3]], ['2026-04-02', ['¥ 980', 980], ['12 個', 12]]]);
  assert.deepEqual(rowsIn("sep=,\nCanton,CHF\nZH,1'250.50\nBE,-3\n"), [['ZH', ['1250.5', 1250.5]], ['BE', ['-3', -3]]]);
});

test('1,234 is read the way the rest of the file writes numbers', () => {
  assert.equal(total('a,b\nx,"1,234"\ny,"2,000"\n', 'b'), '3234');
  assert.equal(total('a;b\nx;1,234\ny;2,000\n', 'b'), '3.234');
  assert.equal(total('a;b;c\nx;1,234;5.50\ny;2,000;7.25\n', 'b'), '3234');
});

test('what is unclear stays text and is not added up', () => {
  const unclear = 'id,day,zip\n1,03/04/2026,10001\n2,05/04/2026,00501\n';
  assert.deepEqual(rowsIn(unclear), [[['1', 1], '03/04/2026', '10001'], [['2', 2], '05/04/2026', '00501']]);
  assert.equal(total(unclear, 'zip'), null);
  assert.deepEqual(rowsIn('a,day\n1,13/04/2026\n2,04/13/2026\n').map(r => r[1]), ['13/04/2026', '04/13/2026']);
  assert.deepEqual(rowsIn('a,day\n1,31/02/2026\n2,30/03/2026\n').map(r => r[1]), ['31/02/2026', '2026-03-30']);
});

test('text that is not a table is kept as it is', () => {
  for (const text of ['Hello, this is prose.\nIt has a comma, or two, here.\nNot here.\nNor here\n', 'a,b\n1,"never closed\n2,3\n', 'one line, only\n', 'word\nword\n', `${','.repeat(5000)}\n`.repeat(3)])
    assert.equal(readCsv('a.csv', text), null, text.slice(0, 20));
  assert.equal(readCsv('a.csv', ''), null);
});

test('a long file is stored in parts that repeat the columns, also from Shift_JIS', () => {
  const db = openDatabase(), knowledge = new Knowledge(db);
  db.exec("INSERT INTO users (id,email,password_hash,plan,created_at) VALUES ('u','u@example.com','x','free',0), ('v','v@example.com','x','free',0)");
  const added = knowledge.add('u', 'prices.csv', Buffer.from(`Item,Price\n${Array.from({length: 200}, (_, i) => `Screw M${i},${i}.5`).join('\n')}\n`));
  assert.equal(added.ok, true);
  const [found] = knowledge.search('u', 'What does Screw M150 cost?');
  assert.match(found.content, /^## prices\.csv, rows \d+–\d+ of a table with rows 2–201\nItem\tPrice\nScrew M/);
  assert.match(found.content, /^Screw M150\t150\.5$/m);
  assert.equal(knowledge.table('u', added.id, 1, 100).rows.length, 200);
  assert.equal(knowledge.table('v', added.id, 1, 100), null); // another user
  assert.equal(knowledge.add('u', 'sjis.csv', Buffer.from('9569967b2c89bf8a690a82e882f182b22c3132300a', 'hex')).ok, true);
  assert.equal(knowledge.add('u', 'note.csv', Buffer.from('Just a note, nothing more.')).ok, true);
  const [note] = knowledge.search('u', 'a note, nothing more');
  assert.deepEqual([note.page, note.startLine, note.content], [null, 1, 'Just a note, nothing more.']);
});
