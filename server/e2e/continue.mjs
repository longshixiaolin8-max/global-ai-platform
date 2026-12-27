// Measures how well a REAL local model goes on with an answer that was cut off.
// Usage: node server/e2e/continue.mjs <model> <results file> [way ...]   Finished answers are skipped. Read the printed joins.
import {appendFileSync, existsSync, readFileSync} from 'node:fs';
import {LocalAI} from '../local-ai.mjs';
import {SYSTEM_PROMPT} from '../prompt.mjs';

const [model, file, ...ways] = process.argv.slice(2);
if (!file) throw new Error('Give a model and a results file');
const ai = new LocalAI({url: process.env.LOCAL_AI_URL ?? 'http://127.0.0.1:11434'});
const QUESTIONS = [['How do I plan a vegetable garden for a small balcony?', 150], ['引っ越しの準備は何から始めればいいですか？', 170],
  ['Write a Python function that reads a CSV file and returns the sum of one column, with checks for errors.', 130],
  ['Vergleiche Zug, Auto und Flugzeug für eine Reise von Berlin nach Rom in einer Tabelle.', 160]];
const WAYS = {
  // The unfinished answer is the last message, so the model goes on writing it.
  open: text => [{role: 'assistant', content: text}],
  ask: text => [{role: 'assistant', content: text}, {role: 'user', content: 'Your last message was cut off. Continue exactly where it stopped. Do not repeat anything and do not comment.'}],
  tail: text => [{role: 'assistant', content: text}, {role: 'user', content: `Your last message was cut off after these words:\n${text.slice(-80)}\n\nWrite only what comes next, starting in the middle of the sentence.`}],
};
const saved = () => new Map(existsSync(file) ? readFileSync(file, 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse).map(r => [r.key, r]) : []);
const answer = async (key, messages, maxTokens) => {
  if (saved().has(key)) return saved().get(key);
  let text = '', end;
  for await (const part of ai.chat({model, thinking: false, maxTokens, messages})) part.done ? end = part : text += part.text;
  appendFileSync(file, `${JSON.stringify({key, text, finish: end.finishReason})}\n`);
  return {text, finish: end.finishReason};
};
for (const [question, cut] of QUESTIONS) {
  const start = [{role: 'system', content: SYSTEM_PROMPT}, {role: 'user', content: question}];
  const half = await answer(JSON.stringify([model, question, cut]), start, cut);
  console.log(`\n===== ${model}: ${question} (${half.finish})`);
  if (half.finish !== 'length') continue;
  for (const way of ways.length ? ways : Object.keys(WAYS)) {
    const more = await answer(JSON.stringify([model, question, cut, way]), [...start, ...WAYS[way](half.text)], 90);
    console.log(`--- ${way}: ${half.text.slice(-90).replace(/\n/g, '⏎')}█${more.text.slice(0, 260).replace(/\n/g, '⏎')}`);
  }
}
