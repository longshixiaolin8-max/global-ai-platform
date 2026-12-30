import test from 'node:test';
import assert from 'node:assert/strict';
import {buildContext} from '../server/chat-memory.mjs';
import {wrongSums} from '../server/web/arithmetic.js';
import {chatMarkdown} from '../server/web/markdown.js';

test('a wrong total is found, with the right one', () => {
  for (const [text, right] of [
    ['**50,000 + 53,000 + 52,000 + 70,000 + 45,000 = 340,000 円**', '270,000'],
    ['札幌: 68,000 円 → (68,000 円 - 20,000 円) + 20,000 円 = 70,000 円', '68,000'],
    ['- Total: $412 + $386 + $145 = $953', '943'],
    ['The total is 50 + 30 = 90.', '80'],
    ['1.250 € + 184 € + 59 € = 1.593 €', '1.493'],
    ['7,5 × 48 = 370', '360'],
    ['12.5 * 4 = 60', '50'],
    ['\\[ 23 \\times 47 = 1{,}181 \\]', '1,081'],
    ['5 hours × 20 dollars/hour = 120 dollars', '100'],
    ['3 x 24.99 = 84.97', '74.97'],
    ['12 345 + 1 000 = 13 445', '13 345'],
    ['1130円 × 86時間 = 98,180円', '97,180'],
    ['100 × (1 − 20%) = 85', '80'],
    ['30 / 200 = 25%', '15%'],
    ['売上：384,000＋412,500＝786,500円', '796,500'],
    ['100 − 130 = 30', '−30'],
    ['10 + 5 = 15 + 3 = 19', '18'],
    ['| Total | 10 + 20 = 40 |', '30'],
    ['5万円 + 3万円 = 9万円', '8'],
    ['*   **Summe:** 1.250 + 184 + 59 + 437 = **2.060 €**', '1.930'],
    ['時給 1,130 円 × 月間 86 時間 = 9,718 円', '97,180'],
    ['Cost = Cups x Price\n= 340 cups/week x $1.15/cup\n= $391.80/week', '391'],
    ['1.480 euros x 0,21 = 309,60 euros', '310,80'],
    ['7.125 + 1.5 = 10', '8.625'],
    ['1.480 € × 0.21 = 390.80 €', '310.80'],
    ['(So 50 + 30 = 90) and more', '80'],
    ['468,000円+601,000円 = 1068,000円', '1,069,000'],
    ['36.25 hours * $48/hour = $1735', '1,740'],
    ['1,537,800 / 4 = 385,450円です。', '384,450'],
    ['(97,380円 = 1,130円/時間 * 86時間)', '97,180'],
  ]) assert.deepEqual(wrongSums(text).map(w => w.right), [right], text);
  assert.deepEqual(wrongSums('2 + 2 = 5\n2 + 2 = 5'), [{sum: '2 + 2', right: '4', wrong: '5'}]);
});

test('right, rounded or unclear calculations are left alone', () => {
  for (const text of [
    '50,000 + 53,000 = 103,000', '1.250 € + 184 € = 1.434 €', '100 / 3 = 33.33', '100 ÷ 3 = 33', '33.33 + 33.33 + 33.33 = 100', '10 ÷ 3 ≈ 3.3', '10 ÷ 3 = 3 remainder 1', '10÷3＝3あまり1',
    '5 × 3 = 15 + 2 = 17', '2x + 3 = 7', '2x + 3x = 10', 'x − 5 + 3 = 8', '1 hour + 30 minutes = 90 minutes', '1.5 km - 200 m = 1300 m', '3 m × 50 cm = 1.5 m²', '2 weeks × 7 = 14 days',
    '200 + 10% = 220', '899 − 15% = 764.15', '200 × 15% = 30', '15% × 200 = 30', '30 / 200 × 100 = 15%', '30 / 200 = 15%', '(120 − 100) / 100 = 20%', '1 + 2 + ... + 10 = 55', '1 + 2 + … + 10 = 55',
    '3万 + 5千 = 3万5千', '5万円 × 3 = 150,000円', '5,000円 × 30 = 15万円', '500 thousand × 4 = 2 million', '2^3 + 1 = 9', '√16 + 2 = 6', '5! + 2 = 122', '10 + 5 = 3 (mod 12)', 'log 10 + 5 = 6',
    '3–4 cups = 1 quart', '12:30 + 1:15 = 13:45', '2H2 + O2 = 2H2O', 'if (a + 1 == 3)', '```\n1 + 1 = 3\n```', 'a = b + 1 = 3', '3 1/2 + 1 = 4 1/2', '1/2 + 1/4 = 3/4', '$10 + €5 = $15.40', '-5 + 3 = -2', '- 5 + 3 = 8',
    '6.8 l/100 km × 450 km = 30.6 l', '2 dollars + 50 cents = 2.50 dollars', '1.500 + 2.500 = 4', '1.500 + 2.500 = 4.000', '2026-12-30 = 水曜日', '1,00,000 + 50,000 = 1,50,000', 'Room 5 + 3 chairs = 40 dollars', '= 5', '3 +', '5 = 6', '',
    '1.480 euros * 0.21 = 310.80 euros', 'Step 2 = 5 + 3', 'Q1 = 5 + 3', 'Day 100 = 5 + 3', '5 × 1.61 = 8.047', '0.33 × 300 = 100', '12.99 × 3 = 39', '7.125 + 1.5 = 9', '1,234 × 1.08 = 1,333', '5 + half 3 = 7', '3 × 半分 4 = 6', 'x + 1\n= 3 + 1\n= 4', '10:30 + 15 = 10:45',
    '3 + 4 = 5 + x', '48 × 36.25 hours = $1,740', '20 × 5 = 100 = 10²',
  ]) assert.deepEqual(wrongSums(text), [], text);
});

test('long or strange text does not block the page', () => {
  const started = Date.now();
  for (const piece of ['1 + ', '(', '1,', '= ', '1 = ', '1 + 1 = ', '\\text{', '$', '9'.repeat(50) + ' + 1 = 2 ', '１＋']) wrongSums((piece.repeat(1990 / piece.length) + '\n').repeat(100));
  assert.ok(Date.now() - started < 4000, `${Date.now() - started} ms`);
});

test('the correction goes with the chat into the next question and into the saved file', () => {
  const history = [{role: 'user', content: 'Is 2 + 2 = 5?'}, {role: 'assistant', content: 'The total is 50 + 30 = 90.', model: 'm', sources: null}];
  const sent = buildContext({system: 's', history, question: 'Thanks', maxTokens: 1000});
  assert.equal(sent[1].content, 'Is 2 + 2 = 5?');
  assert.equal(sent[2].content, 'The total is 50 + 30 = 90.\n\n(Correction: 50 + 30 = 80, not 90.)');
  assert.equal(history[1].content, 'The total is 50 + 30 = 90.');
  const file = chatMarkdown({title: 'x', messages: history}, {t: (key, ...values) => key.replace(/\{(\d)\}/g, (_, i) => values[i]), placeOf: () => '', fullDay: date => date});
  assert.match(file, /wrong calculation\. Checked by the app: 50 \\?\+ 30 = 80, not 90/);
});

test('wrong weekdays go the same way, seen from the day of the answer', () => {
  const createdAt = Date.UTC(2026, 11, 27, 12), text = 'We meet on Tuesday, 28 December.';
  const send = m => buildContext({system: 's', history: [{role: 'user', content: 'When?'}, m], question: 'Thanks', maxTokens: 1000})[2].content;
  assert.equal(send({role: 'assistant', content: text, createdAt}), `${text}\n\n(Correction: Tuesday, 28 December: this date is a Monday 28 December 2026.)`);
  assert.equal(send({role: 'assistant', content: 'We meet on Monday, 28 December.', createdAt}), 'We meet on Monday, 28 December.');
  const file = chatMarkdown({title: 'x', messages: [{role: 'assistant', content: text, model: 'm', sources: null, weekdays: [{written: 'Tuesday, 28 December', date: '2026-12-28'}]}]},
    {t: key => key, placeOf: () => '', fullDay: date => `<${date}>`});
  assert.match(file, /do not fit their dates[^]*\n- Tuesday, 28 December → .*2026-12-28/);
});
