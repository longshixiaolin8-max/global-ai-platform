import test from 'node:test';
import assert from 'node:assert/strict';
import {needsNoSearch} from '../server/needs-no-search.mjs';

const ANSWER = 'The shop opens at nine [1].';
const TALK = ['Thanks!', 'thank you 😊', 'Great, thanks a lot!', 'OK thanks', 'Perfect. Thank you so much for your help!', 'Hello', 'hi', 'Hey!', 'Thx', 'Gracias!', '¡Muchas gracias!', 'Merci beaucoup', 'Danke!', 'Vielen Dank', 'Obrigado', 'Grazie mille', 'Спасибо!', 'شكرا', 'धन्यवाद', '감사합니다', 'ありがとう！', 'ありがとうございます。', 'なるほど、ありがとうございました', '谢谢', '好的，谢谢！', 'ขอบคุณครับ', 'Terima kasih', '👍 thanks', 'Dziękuję', 'Bye!', 'こんにちは'];
const AGAIN = ['Shorter please', 'Make it shorter.', 'make it a bit shorter, please', 'Can you make it simpler', 'In English', 'in Spanish, please', 'Translate it into French', 'translate that to german', 'Same in Italian', 'English please', 'Please shorten it', 'Más corto, por favor', 'en inglés', 'En anglais s’il te plaît', 'plus court', 'kürzer bitte', 'auf Englisch', 'ins Englische', 'em inglês', 'in inglese', 'korter graag', 'in het Engels', 'по-английски', 'короче пожалуйста', '더 짧게 해줘', '영어로 번역해 주세요', '英語で', '英語にしてください', 'もっと短くして', 'もう少し短くしてください', 'スペイン語に翻訳して', '用英文', '请翻译成英文', '简短一点', 'more formal'];
const SEARCH = ['OK', 'Yes', 'Yes please', 'Sure', 'はい', 'お願いします', 'Great', 'go on', 'more', 'And the price', 'Thanks, and the rent?', 'Thanks. When does it open', 'Hello, what does my lease say about dogs', 'Shorter contract', 'Is there a shorter way', 'Translate this into Spanish', 'Translate the lease into Spanish', 'Summarize it', 'Summarize this', 'in Paris', 'In German law', 'in English and with the price', 'Thank you letter', 'thank you letter for Maria', 'Write thanks', 'hi res pictures', 'Bye laws', 'English lesson', 'English course please', 'もっと詳しく', '英語の授業', '英語で書かれた契約', '短く', 'これを英語にして', 'ありがとうの手紙', '你好的意思', '用英文写一封信给房东', 'longer', 'with more detail', 'kürzere Frist', 'auf Seite 3', 'en caso de lluvia', 'in case', 'the price', '감사합니다 그리고 가격은', 'to polish', '1', '…', '😊', 'Danke, und die Miete', 'polish it', 'more', 'Hola Maria contract', 'formal notice', 'hey siri manual', 'tak', 'chips salut'];

test('thanks and greetings need no search, with or without an answer before them', () => {
  for (const text of TALK) assert.deepEqual([needsNoSearch(text), needsNoSearch(text, ANSWER)], ['talk', 'talk'], text);
});

test('the last answer in other words needs no search, but only if there is one', () => {
  for (const text of AGAIN) assert.deepEqual([needsNoSearch(text), needsNoSearch(text, ANSWER)], [null, 'again'], text);
});

test('whatever could be about a file is searched for', () => {
  for (const text of SEARCH) assert.equal(needsNoSearch(text, ANSWER), null, text);
  // After an offer, thanks can mean "yes, look there".
  for (const text of [...TALK, ...AGAIN]) for (const question of ['Shall I look in your lease?', '契約書を見ますか？ 教えてください。']) assert.equal(needsNoSearch(text, question), null, text);
  assert.equal(needsNoSearch('Thanks!', `Which one? ${'It opens at nine. '.repeat(30)}`), 'talk', 'a question long before the end was answered');
  const from = performance.now();
  for (const text of ['hi '.repeat(26) + 'x', 'ありがとう'.repeat(15) + '。猫', 'ok '.repeat(26)]) assert.equal(needsNoSearch(text, ANSWER), null);
  assert.ok(performance.now() - from < 200);
});
