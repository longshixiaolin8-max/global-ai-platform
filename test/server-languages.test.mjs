import test from 'node:test';
import assert from 'node:assert/strict';
import {readdirSync, readFileSync} from 'node:fs';
import {languageOf, withLanguage} from '../server/languages.mjs';

const added = (question, before, said) => withLanguage('', question, [before], said).trim();
const JA = '店で曲を流すには、著作権の手続きが必要です。', DE = 'Füllen Sie ihn mit Wasser und lassen Sie ihn eine Stunde stehen.', EN = 'Keep it in a paper bag and freeze what you will not eat.';

test('the language of short questions is recognised, or left open', () => {
  for (const [text, language] of [['What should I cook tonight?', 'English'], ['Wer bezahlt den Versand?', 'German'], ['Où est la gare ?', 'French'], ['¿Puedo devolver comida?', 'Spanish'],
    ["Dov'è la stazione?", 'Italian'], ['Waar is het station?', 'Dutch'], ['Onde fica a estação de trem?', 'Portuguese'], ['Gdzie jest dworzec?', 'Polish'], ['Di mana stasiun dan berapa harganya?', 'Indonesian'],
    ['返品は何日以内？', 'Japanese'], ['车站在哪里？', 'Chinese'], ['역이 어디예요?', 'Korean'], ['返品条件', null], ['Hallo', null], ['ok', null], ['', null], ['12 + 5 = ?', null], ['Где вокзал?', null], ['const x = [1, 2];', null]])
    assert.equal(languageOf(text), language, text);
});

test('the language is named only when what came before is in another one', () => {
  assert.equal(added('What should I cook tonight?', JA), '(Answer in English.)');
  assert.equal(added('返品は何日以内にできますか？', EN), '(Answer in Japanese.)');
  assert.equal(added('What should I cook tonight?', EN), '');
  assert.equal(withLanguage('x', 'What should I cook tonight?', [undefined]), 'x'); // a new chat
});

test('whoever asks for a language gets it', () => {
  for (const question of ['Please answer in German: how do I make tea?', 'Can you summarise it in Spanish?', '英語で自己紹介を書いてください。', '「駅はどこですか」を英語にしてください。', 'Wie sagt man das auf Japanisch?', '¿Cómo se dice en inglés?', 'Can you translate this for me?'])
    assert.equal(added(question, question.includes('J') || /[ぁ-ん]/.test(question) ? DE : JA), '', question);
  assert.equal(added('What should I cook tonight?', JA, ['これからは日本語で答えてください。']), '');
  assert.equal(added('What should I cook tonight?', JA, ['Remember: always answer me in Japanese.']), '');
  assert.equal(added(`What does this mean: ${DE}`, JA), ''); // two languages in one question
  assert.equal(added(`What does this mean?\n${DE}`, JA), '');
});

test('measured cases: every request for a language is left alone', () => {
  const {tuning, final, turns, files} = JSON.parse(readFileSync(new URL('./fixtures/knowledge/language-cases.json', import.meta.url)));
  for (const c of [...tuning, ...final]) assert.equal(withLanguage('', c.question, [turns[c.chat]?.at(-1)[1], files[c.file]]) !== '', ['chat', 'file'].includes(c.kind), c.question);
});

test('long and hostile texts are read quickly', () => {
  const started = performance.now();
  for (const piece of ['a', 'the ', '的', '\u0301', ':', '\n', '🙂']) { languageOf(piece.repeat(200_000)); withLanguage('', piece.repeat(200_000), [piece.repeat(200_000)]); }
  assert.ok(performance.now() - started < 1500);
});

test('measuring scripts ask models what the app asks', () => {
  const dir = new URL('../server/e2e/', import.meta.url);
  const copies = readdirSync(dir).filter(name => readFileSync(new URL(name, dir), 'utf8').includes('You are a helpful assistant'));
  assert.deepEqual(copies, ['languages.mjs']); // it compares older wordings on purpose
});
