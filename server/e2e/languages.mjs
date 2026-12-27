// Measures whether a REAL local model answers in the language the user writes in, when the chat or the file is in another one.
// Usage: [SET=final|wishes|wishes-final] node server/e2e/languages.mjs <model> <results file> [rounds] [way ...]   Finished answers are skipped. SHOW=1 prints failures.
import {appendFileSync, existsSync, readFileSync} from 'node:fs';
import {todayIn, todayLine} from '../dates.mjs';
import {languageOf, withLanguage} from '../languages.mjs';
import {questionWithPassages} from '../knowledge.mjs';
import {LocalAI} from '../local-ai.mjs';
import {SYSTEM_PROMPT} from '../prompt.mjs';

const [model, file, rounds = 1, ...ways] = process.argv.slice(2), set = process.env.SET ?? 'tuning';
if (!file) throw new Error('Give a model and a results file');
const ai = new LocalAI({url: process.env.LOCAL_AI_URL ?? 'http://127.0.0.1:11434'});
const cases = JSON.parse(readFileSync(new URL('../../test/fixtures/knowledge/language-cases.json', import.meta.url)));
// The wording until 0.42.1, from which the other ways start. 'first' is what the app asks now.
const SYSTEM = 'You are a helpful assistant. Answer clearly and concisely in the language the user writes in. If you are not sure of something, say so.' + todayLine(todayIn('UTC'));
const WAYS = {
  before: text => text,
  hint: (text, {chat, file}) => chat || file ? `${text}\n\n(Answer in the language of this question, unless it asks for another one.)` : text,
  system: text => text,
  named: (text, c) => withLanguage(text, c.question, [cases.turns[c.chat]?.at(-1)[1], cases.files[c.file]]),
};
Object.assign(WAYS, {plain: WAYS.named, unless: WAYS.named, first: WAYS.named});
const CLAUSE = ' in the language the user writes in', SYSTEMS = {
  system: SYSTEM + ' The newest message decides the language, whatever language came before or is in the files.',
  plain: SYSTEM.replace(CLAUSE, ''),
  unless: SYSTEM.replace(CLAUSE, `${CLAUSE}, or in the language the user asks for`),
  first: SYSTEM_PROMPT + todayLine(todayIn('UTC')),
};
const names = ways.length ? ways : Object.keys(WAYS);

const CODES = {English: 'en', German: 'de', Spanish: 'es', Japanese: 'ja'};
const saved = () => new Map(existsSync(file) ? readFileSync(file, 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse).map(r => [r.key, r]) : []);
const keyOf = (way, c, round) => JSON.stringify([model, way, c.chat ?? '', c.file ?? '', c.question, round]);
for (const way of names) for (let round = 1; round <= rounds; round++) for (const c of cases[set]) {
  const key = keyOf(way, c, round);
  if (saved().has(key)) continue;
  const history = (cases.turns[c.chat] ?? []).flatMap(([q, a]) => [{role: 'user', content: q}, {role: 'assistant', content: a}]);
  const question = questionWithPassages(c.question, c.file ? [{name: 'returns.txt', content: cases.files[c.file]}] : []);
  let text = '';
  for await (const part of ai.chat({model, thinking: false, maxTokens: 120, messages: [{role: 'system', content: SYSTEMS[way] ?? SYSTEM}, ...history, {role: 'user', content: WAYS[way](question, c)}]})) text += part.text ?? '';
  appendFileSync(file, `${JSON.stringify({key, text})}\n`);
}
const answers = saved();
for (const way of names) {
  const all = Array.from({length: rounds}, (_, i) => cases[set].map(c => ({...c, text: answers.get(keyOf(way, c, i + 1)).text}))).flat(), right = c => (CODES[languageOf(c.text)] ?? (/[ぁ-ヿ]/.test(c.text) ? 'mixed' : null)) === c.answer;
  console.log(`${model}, ${set}, ${way}: ${[...new Set(cases[set].map(c => c.kind))].map(kind => { const some = all.filter(c => c.kind === kind); return `${kind} ${some.filter(right).length}/${some.length}`; }).join(', ')}`);
  for (const c of all) if (!right(c)) console.log(`  wrong: ${c.kind} ${c.chat ?? c.file ?? ''}: ${c.question.slice(0, 50)} (expected ${c.answer}) -> ${c.text.slice(0, process.env.SHOW ? 1000 : 90).replace(/\n/g, ' ')}`);
}
console.log('done');
