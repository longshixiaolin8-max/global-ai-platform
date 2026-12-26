// Measures whether a REAL local model picks the right calculation for a question about a table (tables.mjs).
// Usage: node server/e2e/calculations.mjs <model>   SET=final asks about two other tables, ONLY=<pattern> only some questions, SHOW=1 prints the results.
import {readFileSync} from 'node:fs';
import {LocalAI} from '../local-ai.mjs';
import {readSheets} from '../sheets.mjs';
import {calculate, chooseCalculation, resultText} from '../tables.mjs';

const model = process.argv[2], set = process.env.SET ?? 'tuning', read = name => readFileSync(new URL(`../../test/fixtures/${name}`, import.meta.url));
if (!model) throw new Error('Give a model');
const all = JSON.parse(read('knowledge/calculations.json')), [orders] = readSheets(read('sheets/workshop.xlsx')).tables;
const ai = new LocalAI({url: process.env.LOCAL_AI_URL ?? 'http://127.0.0.1:11434'}), counts = {right: 0, 'no result': 0, WRONG: 0}, times = [];
const only = new RegExp(process.env.ONLY ?? '');
const questions = (set === 'final' ? all.final.map(([table, ...q]) => [all.tables[table], ...q]) : all.tuning.map(q => [orders, ...q])).filter(([, question]) => only.test(question));
for (const [table, question, expected] of questions) {
  const started = performance.now();
  let choice = null, problem = '';
  try { choice = await chooseCalculation({ai, model, question, table}); } catch (error) { problem = error.message; }
  times.push(performance.now() - started);
  const result = choice && calculate(table, choice), text = result ? result.groups ? result.groups[0].name + ' ' + result.groups[0].value : result.value : '';
  const digits = t => t.replace(/[¥,\s]/g, ''), holds = expected && result && (result.groups ? digits(text).startsWith(digits(expected)) : digits(text) === digits(expected) || resultText(table, result).split('\n').slice(3).filter(Boolean).every(line => line.includes(expected)) && Boolean(result.listed.length));
  // No result is harmless: the answer is then written as before, with a note.
  const verdict = expected === null ? result ? 'WRONG' : 'right' : !result ? 'no result' : holds ? 'right' : 'WRONG';
  counts[verdict]++;
  console.log(`${verdict} ${(times.at(-1) / 1000).toFixed(1)} s  ${question} -> ${text || 'none'}${verdict === 'right' ? '' : `   expected ${expected}; ${problem || JSON.stringify(choice)}`}`);
  if (process.env.SHOW && result) console.log(resultText(table, result));
}
console.log(`${model}, ${set}: ${counts.right} of ${questions.length} right, ${counts['no result']} without a result, ${counts.WRONG} wrong; middle ${(times.sort((a, b) => a - b)[times.length >> 1] / 1000).toFixed(1)} s`);
