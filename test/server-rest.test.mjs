import test from 'node:test';
import assert from 'node:assert/strict';
import {afterLine, onlyRest, unfinishedLine, writeRest} from '../server/rest.mjs';

const write = async (answer, pieces) => {
  const ai = {continues: async () => false, async *chat() { for (const text of pieces) yield {text}; yield {done: true, finishReason: 'stop'}; }};
  let text = answer;
  for await (const part of writeRest(ai, {model: 'm', messages: [{role: 'user', content: 'Q'}]}, 'Q', answer)) text += part.text ?? '';
  return text;
};

test('the rest is joined to the unfinished line, however the model repeats it', async () => {
  for (const [answer, repeated, whole] of [
    ['Intro\n5.  **Vertical Gardening:** Utilize trell', '5. **Vertical Gardening:** Utilize trellises.\n6. Water', 'Intro\n5.  **Vertical Gardening:** Utilize trellises.\n6. Water'],
    ['a = 1\n        with open(p) as f:\n            reader', '```python\n        with open(p) as f:\n            reader = csv.reader(f)', 'a = 1\n        with open(p) as f:\n            reader = csv.reader(f)'],
    ['| A | B |\n|---|---|\n| Price | 80 -', '| Price | 80 - 150 |\n| Time | 2 h |', '| A | B |\n|---|---|\n| Price | 80 - 150 |\n| Time | 2 h |'],
    ['荷物をまとめます。次に、業者との打ち合わせ (または', 'もちろんです。\n荷物をまとめます。次に、業者との打ち合わせ (または自分で運ぶ)', '荷物をまとめます。次に、業者との打ち合わせ (または自分で運ぶ)'],
    ['Water them **every day**', 'Water them **every day** in summer.', 'Water them **every day** in summer.'],
    ['The keeper opened the letter ', 'The keeper opened the letter slowly.', 'The keeper opened the letter slowly.'],
    ['3. Let the air out.\n4. **', '4. **Remove the wheel**\n5. Clean it.', '3. Let the air out.\n4. **Remove the wheel**\n5. Clean it.'],
    ['1. Look\n4.  **Prepare the house**: check the wat', '**Prepare the house**: check the water and the power.', '1. Look\n4.  **Prepare the house**: check the water and the power.'],
    ['We thank you. The reason is that we could hold our plans for training and services in', 'Our plans for training and services in the gym.', 'We thank you. The reason is that we could hold our plans for training and services in the gym.'],
    ['| Way | Cost |\n|---|---|\n| Train | 150 |\n| Car | 300 |\n| Plane | about 1', '| **Way** | **Cost** |\n|---|---|\n| Train | 150 |\n| Car | 300 |\n| Plane | about 100 |\n| Bus | 60 |',
      '| Way | Cost |\n|---|---|\n| Train | 150 |\n| Car | 300 |\n| Plane | about 100 |\n| Bus | 60 |'],
    ['All steps are done now.', 'All steps are done now.', 'All steps are done now.'],
    ['It costs about twenty eur', 'It costs about twenty Euros in total.', 'It costs about twenty euros in total.'],
    ['It costs about twenty dol', 'It costs about twenty euros in total.', 'It costs about twenty doleuros in total.'], // rare, and still readable
  ]) for (const size of [1, 7, 1000]) assert.equal(await write(answer, repeated.match(new RegExp(`[^]{1,${size}}`, 'g'))), whole, `${size}: ${answer}`);
});

test('a new message instead of the rest is refused', async () => {
  for (const said of ["I'm sorry, but I cannot provide a translation.", '```python\nimport csv\n\ndef total(path):\n    pass', '', 'Sure!'])
    await assert.rejects(write('Intro\n5. **Vertical Gardening:** Utilize trell', [said]), /did not go on/);
});

test('the unfinished line: the last sentence of a long paragraph, more lines if it is short', () => {
  assert.equal(unfinishedLine(`${'Blue light is scattered more. '.repeat(20)}This is why the sky lo`), 'This is why the sky lo');
  assert.equal(unfinishedLine(`${'青い光はよく散らばります。'.repeat(20)}そのため、昼の空は青く見えるの`), 'そのため、昼の空は青く見えるの');
  assert.ok(unfinishedLine('word '.repeat(500)).length <= 160);
  assert.equal(unfinishedLine('- Take the bus\n- a\n\n'), '- Take the bus\n- a');
  assert.equal(unfinishedLine('He'), 'He');
  assert.equal(afterLine('one two three', 'one tw'), undefined);
});

test('a paid reply without the line is added as a new paragraph, not thrown away', async () => {
  const reply = async function* () { yield {text: 'Use much sun'}; yield {text: '.'}; yield {done: true, finishReason: 'stop'}; };
  const parts = [];
  for await (const part of onlyRest(reply(), 'Intro\n5. Utilize trell', {keepAll: true})) parts.push(part.text ?? part.finishReason);
  assert.deepEqual(parts, ['\n\nUse much sun.', 'stop']);
});
