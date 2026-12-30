import test from 'node:test';
import assert from 'node:assert/strict';
import {chatWithResults} from '../server/calculator.mjs';
import {resultFor} from '../server/web/arithmetic.js';

test('the result of a written calculation, in the way of writing of the answer', () => {
  for (const [text, result, question] of [
    ['50,000 + 53,000 + 52,000 + 70,000 + 45,000 =', '270,000'], ['Summe: 1.250 € + 184 € + 59 € =', '1.493'], ['1.250 + 184 = ', '1.434', 'Miete 1.250 €'], ['1.284,50 + 316,75 =', '1.601,25'],
    ['$899 * 0.15 = ', '$134.85'], ['$412 + $386 =', '$798'], ['1130円 × 86時間 =', '97,180'], ['1,130円×86=', '97,180'], ['12 * 90 = ', '1080'], ['1,365 - (546 + 477) =', '342'],
    ['Cost = cups x price\n= 340 cups/week x $1.15/cup\n= ', '$391'], ['1,537,800 / 4 = ', '384,450'], ['100 / 3 =', '33.33'], ['1480 × 21% =', '310.8'], ['5 × 3 = 15 + 2 =', '17'],
    ['0.1 + 0.2 =', '0.3'], ['100 − 130 =', '−30'], ['286.50 * 1.18 / 6 = ', '56.35'], ['**50 + 30 = **', '80'],
    ['Total cost = 340 cups x $1.15/cup\nTotal cost = ', '$391'], ['**Kosten** = 6,8 × 4,5\n\n**Kosten** =', '30,6'], ['Tax: 8.5% of $764.15 = 0.085 * 764.15 = ', '64.95'],
  ]) assert.equal(resultFor(text, question)?.result, result, text);
});

test('a calculation that could mean two things is left to the model', () => {
  for (const [text, question] of [['1.250 + 184 ='], ['1.480 * 0.21 =', 'una factura de 1.480 euros'], ['1,500 × 2,5 ='], ['x ='], ['2x + 3 ='], ['200 + 10% ='], ['```js\nlet a = 3 + 4 ='], ['1 hour + 30 minutes ='],
    ['x − 5 + 3 ='], ['50 ='], ['50 + 30 = 80'], ['50 + 30'], ['2^3 + 1 ='], ['if (3 + 4 =='], ['5 / 0 ='], ['Cost = 3 × 4\nPrice ='], ['a = 5\na ='], ['Cost = 3 × 4 = 12\nCost ='], ['1 + 2 + ... + 9 ='], ['']]) assert.equal(resultFor(text, question), null, text);
});

// A model that says its script piece by piece and goes on from what the answer already says.
const model = (script, limit, goesOn = true) => ({maxTokens: limit, asked: [], stopped: 0, continues: async () => goesOn, async *chat(options) {
  this.asked.push(options);
  const said = options.messages.at(-1).role === 'assistant' ? options.messages.at(-1).content : '';
  let ended = false;
  try {
    for (const text of script(said)) yield {text};
    ended = true;
    yield {done: true, finishReason: 'stop', inputTokens: 9, outputTokens: 7};
  } finally { if (!ended) this.stopped++; }
}});
const run = async (ai, answer = '') => {
  const parts = [];
  for await (const part of chatWithResults(ai, {model: 'm', messages: [{role: 'user', content: 'What is 50 + 30?'}]}, 'Q', answer)) parts.push(part);
  return {text: parts.map(p => p.text ?? '').join(''), end: parts.at(-1)};
};

// One answer without a correction, then what the model says after the corrected result.
const once = (first, then = ['.']) => run(model(said => said ? then : first, 100));

test('a wrong result is replaced and the model goes on from the right one', async () => {
  const ai = model(said => !said ? ['The sum: ', '50', ' + 30', ' =', ' 9', '0', ' dollars', '. Half'] : said.endsWith('= 80') ? [' dollars. Half', ' of it: 80 / 2', ' =', ' **', '45', '**', '\n', 'More'] : said.endsWith('= **40') ? ['**', ' Done.'] : assert.fail(said), 100);
  const {text, end} = await run(ai);
  assert.equal(text, 'The sum: 50 + 30 = 80 dollars. Half of it: 80 / 2 = **40** Done.');
  assert.equal(ai.asked.length, 3);
  assert.equal(ai.stopped, 2);
  assert.deepEqual(ai.asked.map(o => o.maxTokens), [100, 92, 85]);
  assert.deepEqual(end, {done: true, finishReason: 'stop', inputTokens: 9, outputTokens: 22});
});

test('a model is not disturbed when it is right, says no number, or means something else', async () => {
  for (const pieces of [['50 + 30 =', ' 80', ' dollars.', ' Bye'], ['50 + 30 =', ' **80**', '\n'], ['100 / 3 =', ' 33.3', ' each. '], ['5 + 3 =', ' _', '__\n', '2 + 2 =', ' ?\n'], ['x + 3 =', ' 9', '\n'],
    ['2 + 3 × 5 =', ' 2', ' + ', '15', ' =', ' 17', '.\n'], ['45 min + 45 min =', ' 1.5', ' hou', 'rs. '], ['150,000円 + 120,000円 =', ' 27', '万', '円です。'], ['30 / 200 =', ' 15', '%', ' of it '], ['1 081 + 1 134 =', ' 2', ' 215', ' €. '],
    ['50 + 30 =', ' 80'], ['50 + 30 ='], ['100 − 130 =', ' -', '30', '\n']]) {
    const ai = model(said => said ? assert.fail(said) : pieces, 100);
    assert.equal((await run(ai)).text, pieces.join(''));
    assert.equal(ai.asked.length, 1);
  }
});

test('the wrong number goes, in whatever way it was written', async () => {
  assert.equal((await once(['50 + 30 =', ' 90'])).text, '50 + 30 = 80');
  assert.equal((await once(['50 + 30 =', ' 90', '.'])).text, '50 + 30 = 80.');
  assert.equal((await once(['$50 + $30 =', ' $', '9', '0', '.', ' So'], [' in all.'])).text, '$50 + $30 = $80 in all.');
  assert.equal((await once(['1 081 + 1 134 =', ' 2', ' 315', ' €', ' en'], [' € en tout'])).text, '1 081 + 1 134 = 2 215 € en tout');
  assert.equal((await once(['100 − 130 =', ' ', '30', '\n'], ['\n2. More'])).text, '100 − 130 = −30\n2. More');
  assert.equal((await once(['50 + 30 =', ' 9', '0', ' yen '], [',0', '00', ' yen'])).text, '50 + 30 = 80 yen', 'digits after the result do not change it');
});

test('an answer without a calculation passes untouched, and a continued one is checked too', async () => {
  const plain = model(() => ['Hello', ' there']);
  assert.equal((await run(plain)).text, 'Hello there');
  assert.equal(plain.asked[0].messages.length, 1);
  const goOn = model(said => said === '2 + 2' ? [' =', ' 5', ' so '] : said === '2 + 2 = 4' ? [' ok'] : assert.fail(said));
  assert.equal((await run(goOn, '2 + 2')).text, ' = 4 ok');
  assert.equal((await run(model(said => said === '2 + 2 =' ? [' 5', '\n'] : ['\nBye']), '2 + 2 =')).text, ' 4\nBye');
});

test('a model that would start a new message, or a question without numbers, is left alone', async () => {
  const gemma = model(said => said ? assert.fail(said) : ['50 + 30 =', ' 90', ' yen'], 100, false);
  assert.equal((await run(gemma)).text, '50 + 30 = 90 yen');
  const ai = {...model(() => ['Hi']), continues: () => assert.fail('nothing to work out')};
  for await (const part of chatWithResults(ai, {model: 'm', messages: [{role: 'system', content: 'Today is 27'}, {role: 'user', content: 'Hello'}]}, 'Hello')) assert.ok(part);
});

test('an endless row of calculations comes to an end', async () => {
  const ai = model(() => ['\n1 + 1 =', ' 3', '\n']);
  await run(ai);
  assert.equal(ai.asked.length, 21);
});
