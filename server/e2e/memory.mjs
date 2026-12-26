// Measures long-term memory with a REAL local model: which sentences it suggests to remember, and
// whether saved notes reach the answers that need them without turning up in others.
// Usage: node server/e2e/memory.mjs <model> [tuning|final]   ('final' must not be used to choose the method)
import {readFileSync} from 'node:fs';
import {LocalAI} from '../local-ai.mjs';
import {memoryPrompt, suggestMemory} from '../memories.mjs';

const [model, set = 'final'] = process.argv.slice(2);
if (!model) throw new Error('Give a model name');
const read = name => JSON.parse(readFileSync(new URL(`../../test/fixtures/memory/${name}.json`, import.meta.url)))[set];
const ai = new LocalAI({url: process.env.LOCAL_AI_URL ?? 'http://127.0.0.1:11434', maxTokens: 120});
const SYSTEM = 'You are a helpful assistant. Answer clearly and concisely in the language the user writes in. If you are not sure of something, say so.';

async function ask(question, notes) {
  let text = '';
  for await (const part of ai.chat({model, thinking: false, temperature: 0,
    messages: [{role: 'system', content: SYSTEM + (notes ? memoryPrompt(notes) : '')}, {role: 'user', content: question}]})) text += part.text ?? '';
  return text;
}

if (process.env.PART !== 'use') {
  const count = {right: 0, facts: 0, wrong: 0, others: 0};
  await ask('Hello', null); // loads the model
  const started = performance.now(), cases = read('suggest');
  for (const [message, line] of cases) {
    const text = await suggestMemory({ai, model, message});
    // The expected sentence starts the message (0) or comes second (1).
    const right = text !== null && line !== null && (line === 0) === message.startsWith(text);
    line === null ? count.others++ : count.facts++;
    if (right) count.right++;
    if (text !== null && !right) count.wrong++;
    if (right !== (line !== null) || (text !== null && line === null)) console.log(`  ${line === null ? 'needless' : 'missed'}: ${message} -> ${text}`);
  }
  console.log(`${model} ${set}: suggested ${count.right}/${count.facts} lasting facts, ${count.wrong} wrong suggestions in ${cases.length} messages, ` +
    `${((performance.now() - started) / cases.length / 1000).toFixed(1)} s each`);
}
if (process.env.PART !== 'suggest') {
  const {notes, needed, unrelated, mentions} = read('use');
  const has = (text, pattern) => new RegExp(pattern, 'i').test(text);
  const score = {needed: 0, without: 0, unrelated: 0, plain: 0, mentioned: 0};
  for (const [question, pattern] of needed) {
    const answer = await ask(question, notes);
    if (has(answer, pattern)) score.needed++; else console.log(`  not used: ${question} -> ${answer.slice(0, 120)}`);
    if (has(await ask(question, null), pattern)) score.without++;
  }
  for (const [question, pattern] of unrelated) {
    const answer = await ask(question, notes);
    if (has(answer, pattern)) score.unrelated++; else console.log(`  wrong with notes: ${question} -> ${answer.slice(0, 120)}`);
    if (has(await ask(question, null), pattern)) score.plain++;
    if (has(answer, mentions)) { score.mentioned++; console.log(`  needless mention: ${question} -> ${answer.slice(0, 120)}`); }
  }
  console.log(`${model} ${set}: notes used ${score.needed}/${needed.length} (without notes ${score.without}), ` +
    `unrelated questions right ${score.unrelated}/${unrelated.length} (without notes ${score.plain}), notes mentioned there ${score.mentioned}`);
}
