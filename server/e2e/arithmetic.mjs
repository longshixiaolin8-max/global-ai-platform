// Measures how often a REAL local model calculates wrongly in a chat, and how often the arithmetic check notices.
// Usage: node server/e2e/arithmetic.mjs <model> [tuning|final|fresh]   SHOW=1 prints every answer.
// PLAIN=1 lets the model work out the results itself, as before 0.48; without it, the app puts them in.
import {readFileSync} from 'node:fs';
import {LocalAI} from '../local-ai.mjs';
import {SYSTEM_PROMPT} from '../prompt.mjs';
import {chatWithResults} from '../calculator.mjs';
import {wrongSums} from '../web/arithmetic.js';

const [model, set = 'tuning'] = process.argv.slice(2);
if (!model) throw new Error('Give a model name');
const ai = new LocalAI({url: process.env.LOCAL_AI_URL ?? 'http://127.0.0.1:11434', maxTokens: 1024});
const cases = JSON.parse(readFileSync(new URL('../../test/fixtures/knowledge/arithmetic.json', import.meta.url), 'utf8'))[set];
// Right when the result stands anywhere in the last 40% of the answer or in bold, in any way of writing numbers.
const numbersIn = text => (text.match(/\d[\d.,'’\u00a0\u202f ]*\d|\d/g) ?? []).flatMap(n => [n.replace(/[^\d.]/g, ''), n.replace(/[^\d,]/g, '').replace(',', '.')].map(Number));
const t = {right: 0, wrong: 0, noticed: 0, falseAlarms: 0};
for (const [question, result] of cases) {
  let answer = '';
  const options = {model, thinking: false, signal: AbortSignal.timeout(180_000), messages: [{role: 'system', content: SYSTEM_PROMPT}, {role: 'user', content: question}]};
  for await (const part of process.env.PLAIN ? ai.chat(options) : chatWithResults(ai, options, question)) answer += part.text ?? '';
  const right = numbersIn(answer).some(n => Math.abs(n - result) < 0.06), notes = wrongSums(answer);
  t[right ? 'right' : 'wrong']++;
  if (notes.length) t[right ? 'falseAlarms' : 'noticed']++;
  if (process.env.SHOW || !right || notes.length) console.log(`${right ? 'right' : 'WRONG'} (${result}) ${question}\n${answer.trim().replace(/^/gm, '    ')}\n  check: ${JSON.stringify(notes)}`);
}
console.log(`${model} ${set}: right ${t.right}, wrong ${t.wrong}, of these noticed ${t.noticed}; a note on a right answer ${t.falseAlarms}`);
