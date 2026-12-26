import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {readSheets} from '../server/sheets.mjs';
import {calculate, chooseCalculation, resultText} from '../server/tables.mjs';
import {zip} from './fixtures/zip.mjs';

const [orders] = readSheets(readFileSync(new URL('./fixtures/sheets/workshop.xlsx', import.meta.url))).tables;
const NONE = '(none)';
const run = (table, calculation, column = NONE, filters = [], forEach = NONE) =>
  calculate(table, {calculation, column, forEach, filters: filters.map(([column, compare, value]) => ({column, compare, value}))});
const value = (...args) => run(...args)?.value ?? null;
/** Expected results come from this list, not from the code under test. */
const NAMES = ['Ada Brook', 'Nils Holm', 'Wei Lan', 'Rosa Pinto', 'Omar Said', 'Ivy Chen', 'Tom Reed'];
const list = Array.from({length: 60}, (_, i) => ({price: 18.5 + i, day: 1 + (i >> 1), name: NAMES[i % 7], paid: i % 4 !== 0}));
const sum = rows => rows.reduce((n, r) => n + r.price, 0);

test('sums, counts, averages and extremes over every row', () => {
  assert.equal(value(orders, 'sum', 'Price'), `${sum(list)} EUR`);
  assert.equal(value(orders, 'sum', 'Price', [['Customer', 'is', 'wei  LAN']]), `${sum(list.filter(r => r.name === 'Wei Lan'))} EUR`);
  assert.equal(value(orders, 'count', NONE, [['Paid', 'is', 'FALSE']]), '15');
  assert.equal(value(orders, 'count', NONE, [['Customer', '>=', 'Wei Lan']]), String(list.filter(r => r.name === 'Wei Lan').length)); // words have no order
  assert.equal(value(orders, 'average', 'Price', [['Repair', 'contains', 'chain']]), '46 EUR');
  assert.equal(value(orders, 'sum', 'Price', [['Day', '>=', '2026-03-16'], ['Price', '<', '70 EUR']]), `${sum(list.filter(r => r.day >= 16 && r.price < 70))} EUR`);
  assert.equal(value(orders, 'count', NONE, [['Day', 'is', '2026-03']]), '60'); // a month
  assert.deepEqual([value(orders, 'highest', 'Day'), value(orders, 'lowest', 'Day')], ['2026-03-30', '2026-03-01']);
  const highest = run(orders, 'highest', 'Price');
  assert.match(resultText(orders, highest), /Highest of Price: 77\.5 EUR \(from 60 rows\)\nThe rows:\nOrder: 1060; .*Rosa Pinto/);
  const {groups} = run(orders, 'sum', 'Price', [['Customer', 'is', 'Ada Brook']], 'Customer'); // compares all of them
  assert.deepEqual(groups, NAMES.map(name => ({name, value: sum(list.filter(r => r.name === name))})).sort((a, b) => b.value - a.value).map(g => ({...g, value: `${g.value} EUR`})));
});

test('nothing doubtful is presented as a result', () => {
  assert.equal(run(orders, 'count', NONE, [['Customer', 'is', 'Bob']]), null); // perhaps misspelt
  assert.equal(run(orders, 'sum', 'Price', [['Order', 'is', '1047']]), null); // one row is looked up, not added up
  assert.equal(run(orders, 'sum', 'Customer'), null);
  assert.equal(run(orders, 'sum', 'Day'), null);
  assert.equal(run(orders, 'sum', 'Price', [['Price', '>', '}']]), null);
  const money = {name: 'M', title: '', columns: ['Item', 'Cost', 'Done'], rows: [['a', ['5 EUR', 5], '2026-01-02'], ['b', ['$ 7', 7], ''], ['c', ['0.1 EUR', 0.1], '2026-01-03'], ['d', '', '2026-02-01'], ['e', ['0.2 EUR', 0.2], '']]};
  assert.equal(run(money, 'sum', 'Cost'), null); // euros and dollars
  const euros = {...money, rows: money.rows.filter(r => r[0] !== 'b')};
  assert.deepEqual([value(euros, 'sum', 'Cost'), run(euros, 'sum', 'Cost').skipped], ['5.3 EUR', 1]);
  assert.match(resultText(euros, run(euros, 'sum', 'Cost')), /1 rows have no value there/);
  assert.equal(value(money, 'count', NONE, [['Done', 'is', '']]), '2');
  const shares = {name: 'S', title: '', columns: ['Share'], rows: [[['12.5%', 0.125]], [['30%', 0.3]], [['50%', 0.5]]]};
  assert.deepEqual([value(shares, 'highest', 'Share'), value(shares, 'average', 'Share'), value(shares, 'count', NONE, [['Share', '>', '20']]), value(shares, 'count', NONE, [['Share', '>=', '30%']])], ['50%', '30.833%', '2', '2']);
});

test('rows with totals are left out, and rows after an empty line are kept', () => {
  const text = (ref, value) => `<c r="${ref}" t="inlineStr"><is><t>${value}</t></is></c>`, number = (ref, value, f = '') => `<c r="${ref}">${f && `<f>${f}</f>`}<v>${value}</v></c>`;
  const rows = ['<row r="1">' + text('A1', 'Name') + text('B1', 'Hours') + '</row>',
    ...[2, 3, 5, 6].map(r => `<row r="${r}">${text(`A${r}`, `P${r}`)}${number(`B${r}`, r)}</row>`),
    `<row r="7">${text('A7', 'All together')}${number('B7', 16, 'SUM(B2:B6)')}</row><row r="8">${text('A8', 'Total:')}${number('B8', 16)}</row>`];
  const {tables} = readSheets(zip({'xl/workbook.xml': '<workbook><sheets><sheet name="S" sheetId="1" r:id="r1"/></sheets></workbook>',
    'xl/_rels/workbook.xml.rels': '<Relationships><Relationship Id="r1" Type="x/worksheet" Target="worksheets/a.xml"/></Relationships>',
    'xl/worksheets/a.xml': `<worksheet><sheetData>${rows.join('')}</sheetData></worksheet>`}));
  assert.equal(tables.length, 1);
  assert.deepEqual([tables[0].first, tables[0].last, value(tables[0], 'sum', 'Hours'), value(tables[0], 'count')], [2, 8, '16', '4']);
});

test('a question without a calculation does not wait for the rest of the choice', async () => {
  let written = 0, stopped = false;
  const ai = {async *chat() { try { for (const text of ['{"calculation"', ': "none"', ',"column":', '"Price"']) { written++; yield {text}; } yield {done: true, finishReason: 'stop'}; } finally { stopped = written < 4; } }};
  assert.equal(await chooseCalculation({ai, model: 'm', question: 'Which repair was order 1047?', table: orders}), null);
  assert.deepEqual([written, stopped], [2, true]);
});

test('a model can only choose from what is there', async () => {
  const seen = [], ai = {async *chat({messages, schema}) { seen.push({prompt: messages[0].content, schema}); yield {text: '{"calculation":"sum","column":"password_hash","filters":[],"forEach":"(none)"}'}; yield {done: true, finishReason: 'stop'}; }};
  await assert.rejects(chooseCalculation({ai, model: 'm', question: 'Total?', table: orders}));
  assert.deepEqual(seen[0].schema.properties.column.enum, [...orders.columns, NONE]);
  assert.match(seen[0].prompt, /- Order: numbers from 1001 to 1060\n- Day: dates from 2026-03-01 to 2026-03-30\n- Customer: Ada Brook, Nils Holm/);
  assert.equal(await chooseCalculation({ai, model: 'm', question: 'Total?', table: {...orders, columns: Array.from({length: 60}, (_, i) => `c${i}`)}}), null);
});
