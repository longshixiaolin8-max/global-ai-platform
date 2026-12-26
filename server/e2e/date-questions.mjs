// Measures whether a REAL local model answers questions about dates better with today's date and the program's calendar facts.
// Usage: [SET=final|last] node server/e2e/date-questions.mjs <model> <results file> [rounds]   Finished answers are skipped. ONLY=after asks one way. SHOW=1 prints failures.
import {appendFileSync, existsSync, readFileSync} from 'node:fs';
import {dateNotes, todayIn, todayLine, withDates} from '../dates.mjs';
import {LocalAI} from '../local-ai.mjs';

const [model, file, rounds = 1] = process.argv.slice(2), set = process.env.SET ?? 'tuning';
if (!file) throw new Error('Give a model and a results file');
const ai = new LocalAI({url: process.env.LOCAL_AI_URL ?? 'http://127.0.0.1:11434'}), today = todayIn('UTC', Date.UTC(2026, 11, 26, 12));
const questions = JSON.parse(readFileSync(new URL('../../test/fixtures/knowledge/date-questions.json', import.meta.url)))[set];
const SYSTEM = 'You are a helpful assistant. Answer clearly and concisely in the language the user writes in. If you are not sure of something, say so.';
const LINE = '\n\nEnd with one line that starts with "Answer:" and holds only the result. If the question asks for a date, write it as YYYY-MM-DD.';
const WAYS = {before: q => [SYSTEM, q], after: q => [SYSTEM + todayLine(today), withDates(q, dateNotes(q, today))]};

const saved = () => new Map(existsSync(file) ? readFileSync(file, 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse).map(r => [r.key, r]) : []);
const keyOf = (...parts) => JSON.stringify([model, ...parts]);
for (let round = 1; round <= rounds; round++) for (const [question] of questions) for (const [way, prompt] of Object.entries(WAYS)) if (!process.env.ONLY || process.env.ONLY === way) {
  const key = keyOf(way, question, round), [system, content] = prompt(question);
  if (saved().has(key)) continue;
  const started = performance.now(), result = {key, text: '', first: null};
  for await (const part of ai.chat({model, thinking: false, messages: [{role: 'system', content: system}, {role: 'user', content: content + LINE}], maxTokens: 1024}))
    if (!part.done) { result.text += part.text; result.first ??= Math.round(performance.now() - started); }
  appendFileSync(file, `${JSON.stringify({...result, ms: Math.round(performance.now() - started)})}\n`);
}

const answers = saved(), middle = list => (list.sort((a, b) => a - b)[list.length >> 1] / 1000).toFixed(1);
function right(text, expected) {
  const line = [...text.replace(/[*`$\\]/g, '').replace(/(\d),(?=\d{3}\b)/g, '$1').matchAll(/(?:answer|antwort|respuesta|réponse|答え|回答)\s*[:：]\s*([^\n]+)/gi)].at(-1)?.[1] ?? '';
  const day = line.replace(/(\d{4})年(\d{1,2})月(\d{1,2})日/g, (_, y, m, d) => `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`);
  return new RegExp(`(?<![\\w.,-])${expected}(?![\\w-]|[.,]\\d)`, 'i').test(day);
}
for (const way of Object.keys(WAYS)) if (!process.env.ONLY || process.env.ONLY === way) {
  const all = questions.flatMap(([question, expected, kind]) => Array.from({length: rounds}, (_, i) => ({question, expected, kind, ...answers.get(keyOf(way, question, i + 1))})));
  const share = kind => { const some = all.filter(a => a.kind === kind); return `${kind} ${some.filter(a => right(a.text, a.expected)).length}/${some.length}`; };
  console.log(`${model}, ${set}, ${way}: ${['today', 'days', 'other'].map(share).join(', ')}; middle ${middle(all.map(a => a.first))} s to the first word, ${middle(all.map(a => a.ms))} s in all`);
  for (const a of all) if (!right(a.text, a.expected)) console.log(`  wrong: ${a.question.slice(0, 70)} (expected ${a.expected}): ${process.env.SHOW ? `\n${a.text}\n` : a.text.trim().split('\n').at(-1).slice(0, 80)}`);
}
console.log('done');
