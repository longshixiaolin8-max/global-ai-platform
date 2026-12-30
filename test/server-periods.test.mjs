import test from 'node:test';
import assert from 'node:assert/strict';
import {fileWithin, headingLines, headingsAbove, periodsIn, sentencesIn, within} from '../server/periods.mjs';

const today = new Date(Date.UTC(2026, 11, 27)); // a Sunday
const iso = date => date.toISOString().slice(0, 10);
const periods = request => periodsIn(request, today).map(p => `${iso(p.from)} ${iso(p.to)}`);

test('words for the time before, now and next become exact days', () => {
  for (const [request, ...expected] of [
    ['What happened last month and this year?', '2026-11-01 2026-11-30', '2026-01-01 2026-12-31'],
    ['Was steht nächste Woche an?', '2026-12-28 2027-01-03'],
    ['Umsatz im letzten Jahr', '2025-01-01 2025-12-31'], ['Was war letztes Jahr?', '2025-01-01 2025-12-31'],
    ['Ce qui s’est passé le mois dernier', '2026-11-01 2026-11-30'], ['¿Qué pasó el año pasado?', '2025-01-01 2025-12-31'],
    ['Quello che è successo il mese scorso', '2026-11-01 2026-11-30'], ['Vendas do mês passado', '2026-11-01 2026-11-30'],
    ['vorige week', '2026-12-14 2026-12-20'], ['来月の予定', '2027-01-01 2027-01-31'], ['去年の売上', '2025-01-01 2025-12-31'],
    ['上个月的销售', '2026-11-01 2026-11-30'], ['지난달 매출', '2026-11-01 2026-11-30'], ['yesterday', '2026-12-26 2026-12-26'],
    ['this quarter', '2026-10-01 2026-12-31'], ['Summary of this year and 2024', '2026-01-01 2026-12-31', '2024-01-01 2024-12-31'],
  ]) assert.deepEqual(periods(request), expected, request);
});

test('a request that needs other times too, or is unclear, sets no limit', () => {
  for (const request of ['Compare this year with 2025', 'Is it more than last month?', 'Sales since last year', '先月から今月まで', '売上は先月より増えた？', '今年度の売上', '一昨年の売上', '上上个月',
    'What must I do today?', 'What does the contract of 3 May 2026 say?', 'Which invoices are overdue?', 'Report on the last years', 'Ist es besser als letztes Jahr?'])
    assert.deepEqual(periods(request), [], request);
});

test('sentences about other times go, on lines that keep their numbers', () => {
  const kept = (text, request = 'last month', headings) => within(text, periodsIn(request, today), headings).text;
  assert.equal(kept('# Log\nOven broke in November 2026.\nOven broke in October 2026.\nOpen on Mondays.'), '# Log\nOven broke in November 2026.\n\nOpen on Mondays.');
  // The date of a heading counts below it, also through a smaller heading, and ends at the next one of its size.
  assert.equal(kept('# 2025\n## Sales\n400 dollars.\n# Notes\nBe kind.'), '\n\n\n# Notes\nBe kind.');
  assert.equal(kept('## 4 May 2026\nPaint.\n## 2026-11-03\nOven.'), '\n\n## 2026-11-03\nOven.');
  // What follows a sentence of another time belongs to it.
  assert.equal(kept('In May 2025 we bought a fridge. It cost 900 dollars. In November 2026 it broke. We were sad.'), 'In November 2026 it broke. We were sad.');
  // Open ends stay, and a figure is not a year.
  for (const text of ['Since 2024 the shop closes on Mondays.', '2024年から月曜は休み。', 'We sold 2025 pieces.', 'It costs 2025 euros.', 'Signed on 3/4/2025.', 'Due on 5 May.']) assert.equal(kept(text), text);
  assert.equal(kept('Date\tAmount\n2026-10-02\t5\n2026-11-02\t7'), 'Date\tAmount\n\n2026-11-02\t7');
  assert.equal(kept('Am 15. Januar 2027 beginnt der Kurs. Am 29. Dezember 2026 kommt er.', 'nächste Woche'), 'Am 29. Dezember 2026 kommt er.');
  assert.equal(kept('Old 2025 text.', 'Shop log'), 'Old 2025 text.');
});

test('a passage from the middle of a file keeps the date of the heading above it', () => {
  const file = '# 2025\n## Sales\n400 dollars.\n# 2026-11\n600 dollars.', at = line => within(file.split('\n')[line - 1], periodsIn('last month', today), headingsAbove(headingLines(file), line)).text;
  assert.deepEqual([at(3), at(5)], ['', '600 dollars.']);
});

test('a sentence does not end at the point of a day', () => {
  assert.deepEqual(sentencesIn('Am 3. Februar 2027 ist Kurs. Danach Pause.'), ['Am 3. Februar 2027 ist Kurs. ', 'Danach Pause.']);
  assert.deepEqual(sentencesIn('Es waren 3. Dann kam er.'), ['Es waren 3. ', 'Dann kam er.']);
});

test('long and hostile text is read quickly', () => {
  const started = Date.now();
  for (const text of ['2025 '.repeat(20_000), '1. '.repeat(20_000), 'more '.repeat(20_000), '# '.repeat(20_000), 'letzte '.repeat(10_000)]) { within(text, periodsIn('last month', today)); periodsIn(text.slice(0, 2000), today); }
  const long = '# 2025\nText.\n'.repeat(5000);
  headingsAbove(headingLines(long), 10_000);
  assert.ok(Date.now() - started < 3000, `${Date.now() - started} ms`);
});
