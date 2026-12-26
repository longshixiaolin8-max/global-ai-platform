// Measures whether "Ask me first" leads to better answers, with a REAL local model.
// Usage: node server/e2e/needs.mjs <model>   (SHOW=1 prints the texts)
// A scripted person sends one short request and has needs they did not mention. When a question asks about a need, they
// reply with it; other questions stay empty. The answer is then compared with the answer to the short request alone.
import {readFileSync} from 'node:fs';
import {askBack} from '../assist.mjs';
import {LocalAI} from '../local-ai.mjs';

const model = process.argv[2];
if (!model) throw new Error('Give a model name');
const ai = new LocalAI({url: process.env.LOCAL_AI_URL ?? 'http://127.0.0.1:11434', maxTokens: 400});
const {cases} = JSON.parse(readFileSync(new URL('../../test/fixtures/assist/needs.json', import.meta.url)));
const SYSTEM = 'You are a helpful assistant. Answer clearly and concisely in the language the user writes in. If you are not sure of something, say so.';
const answer = async content => {
  let text = '';
  for await (const part of ai.chat({model, thinking: false, temperature: 0, messages: [{role: 'system', content: SYSTEM}, {role: 'user', content}]})) text += part.text ?? '';
  return text;
};
const isMet = (check, text) => check.startsWith('WORDS<=') ? text.split(/\s+/).length <= Number(check.slice(7)) : new RegExp(check, 'i').test(text);

let total = 0, asked = 0, before = 0, after = 0, failed = 0;
for (const [request, needs] of cases) {
  total += needs.length;
  const questions = await askBack({ai, model, request}).catch(() => { failed++; return []; });
  const left = new Set(needs), lines = [];
  for (const {question} of questions) {
    const need = [...left].find(([topic]) => new RegExp(topic, 'i').test(question));
    if (!need) continue;
    left.delete(need);
    lines.push(`- ${question} ${need[1]}`);
  }
  const plain = await answer(request), informed = lines.length ? await answer(`${request}\n\n${lines.join('\n')}`) : plain;
  const count = text => needs.filter(n => isMet(n[2], text)).length;
  asked += needs.length - left.size; before += count(plain); after += count(informed);
  console.log(`${request} asked about ${needs.length - left.size}/${needs.length}, met ${count(plain)} -> ${count(informed)}`);
  if (process.env.SHOW) console.log(`${questions.map(q => `  ? ${q.question}`).join('\n')}\n--- alone\n${plain}\n--- with answers\n${informed}\n`);
}
console.log(`${model}: ${total} needs, asked about ${asked}, met without questions ${before}, met with questions ${after}, failed ${failed}`);
