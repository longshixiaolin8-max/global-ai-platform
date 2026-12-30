// Measures how well a REAL local model goes on with an answer that was cut off.
// Usage: node server/e2e/continue.mjs <model> <results file> [way ...]   Finished answers are skipped. Read the printed joins.
import {appendFileSync, existsSync, readFileSync} from 'node:fs';
import {LocalAI} from '../local-ai.mjs';
import {SYSTEM_PROMPT} from '../prompt.mjs';
import {onlyRest, restMessages, writeRest} from '../rest.mjs';

const [model, file, ...ways] = process.argv.slice(2);
if (!file) throw new Error('Give a model and a results file');
const ai = new LocalAI({url: process.env.LOCAL_AI_URL ?? 'http://127.0.0.1:11434'});
const QUESTIONS = [['How do I plan a vegetable garden for a small balcony?', 150], ['引っ越しの準備は何から始めればいいですか？', 170],
  ['Write a Python function that reads a CSV file and returns the sum of one column, with checks for errors.', 130],
  ['Vergleiche Zug, Auto und Flugzeug für eine Reise von Berlin nach Rom in einer Tabelle.', 160],
  // Written after the way was chosen.
  ['Explain in three long paragraphs why the sky is blue.', 200], ['冷蔵庫の掃除のやり方を、文章で詳しく教えて。', 140],
  ['Escribe una carta formal para cancelar el contrato de un gimnasio.', 120], ['Give me a JSON list of five planets with name, diameter in km and number of moons.', 90],
  ['Write a short story about a lighthouse keeper who finds a letter.', 220], ['Donne-moi une recette de ratatouille pour quatre personnes.', 180],
  ['日本の歴史を時代ごとに表にまとめて。', 210], ['List the steps to change a bicycle tyre.', 75]];
const WAYS = {
  // The unfinished answer is the last message, so the model goes on writing it.
  open: text => [{role: 'assistant', content: text}],
  ask: text => [{role: 'assistant', content: text}, {role: 'user', content: 'Your last message was cut off. Continue exactly where it stopped. Do not repeat anything and do not comment.'}],
  tail: text => [{role: 'assistant', content: text}, {role: 'user', content: `Your last message was cut off after these words:\n${text.slice(-80)}\n\nWrite only what comes next, starting in the middle of the sentence.`}],
  // The model writes the unfinished line again and goes on; a program can then cut off what is there already.
  line: text => [{role: 'assistant', content: text}, {role: 'user', content: `Your last message was cut off in this line:\n${text.slice(text.lastIndexOf('\n') + 1)}\n\nWrite this line again in full, then the rest of the message. Do not write anything that comes before this line, and do not comment.`}],
  begin: text => [{role: 'assistant', content: text}, {role: 'user', content: `Your last message was cut off. Write the rest. Begin with these last words of it, then go on:\n${text.slice(-60)}`}],
};
const saved = () => new Map(existsSync(file) ? readFileSync(file, 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse).map(r => [r.key, r]) : []);
const answer = async (key, messages, maxTokens, stream) => {
  if (saved().has(key)) return saved().get(key);
  let text = '', end;
  try {
    for await (const part of stream ?? ai.chat({model, thinking: false, maxTokens, messages})) part.done ? end = part : text += part.text;
  } catch (error) { end = {finishReason: error.message}; }
  appendFileSync(file, `${JSON.stringify({key, text, finish: end.finishReason})}\n`);
  return {text, finish: end.finishReason};
};
for (const [question, cut] of QUESTIONS) {
  const start = [{role: 'system', content: SYSTEM_PROMPT}, {role: 'user', content: question}];
  const half = await answer(JSON.stringify([model, question, cut]), start, cut);
  console.log(`\n===== ${model}: ${question} (${half.finish})`);
  if (half.finish !== 'length') continue;
  for (const way of ways.length ? ways : [...Object.keys(WAYS), 'app', 'cloud']) {
    const key = JSON.stringify([model, question, cut, way]); // app: as the app does it, with the parts already put together; cloud: as it asks a cloud model, here with a local one in its place
    const more = way === 'cloud' ? await answer(key, null, 0, onlyRest(ai.chat({model, thinking: false, maxTokens: 600, messages: restMessages(start, half.text)}), half.text, {keepAll: true}))
      : way === 'app' ? await answer(key, null, 0, writeRest(ai, {model, thinking: false, maxTokens: 130, messages: start}, question, half.text))
      : await answer(key, [...start, ...WAYS[way](half.text)], 90);
    console.log(`--- ${way}: ${half.text.slice(-90).replace(/\n/g, '⏎')}█${more.text.slice(0, 260).replace(/\n/g, '⏎')} (${more.finish})`);
  }
}
