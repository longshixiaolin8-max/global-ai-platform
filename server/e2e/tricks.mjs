// Measures popular prompting tricks on questions about files, with a REAL local model.
// Usage: node server/e2e/tricks.mjs <model> [tuning|final] [variant,variant]   ('final' must not be used to choose)
// The lists and their right answers are generated, so every answer can be checked exactly.
import {questionWithPassages} from '../knowledge.mjs';
import {LocalAI} from '../local-ai.mjs';

const [model, set = 'final', only] = process.argv.slice(2);
if (!model) throw new Error('Give a model name');
const ai = new LocalAI({url: process.env.LOCAL_AI_URL ?? 'http://127.0.0.1:11434', maxTokens: 200});

let seed = set === 'tuning' ? 11 : 77;
const random = n => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor(seed / 65536) % n; };
const NAMES = ['Aiko', 'Boris', 'Chidi', 'Dalia', 'Emre', 'Farah', 'Goran', 'Hana', 'Ivo', 'Jonas', 'Kemal', 'Lucia', 'Mina', 'Noor', 'Oskar', 'Pavel', 'Quinn', 'Rosa', 'Sanjay', 'Tomas', 'Uma', 'Vera'];
const CITIES = ['Osaka', 'Lyon', 'Quito', 'Oslo', 'Accra'], TOOLS = ['drill', 'laptop', 'camera', 'scanner', 'printer', 'projector'];

function makeCase(kind) {
  const names = NAMES.map(n => [random(1e6), n]).sort((a, b) => a[0] - b[0]).map(([, n]) => n).slice(0, 18);
  const rows = names.map((name, i) => ({name, city: CITIES[random(5)], tool: TOOLS[random(6)], room: 100 + i * 7 + random(7), year: 2015 + random(9)}));
  const passages = [0, 6, 12].map((start, i) => ({name: `staff-${i + 1}.txt`,
    content: rows.slice(start, start + 6).map(r => `${r.name} works in ${r.city}, uses the ${r.tool}, sits in room ${r.room} and joined in ${r.year}.`).join('\n')}));
  const r = rows[random(18)], i = rows.indexOf(r);
  if (kind === 'reverse') return {passages, question: `Who sits in room ${r.room}?`, right: [r.name]};
  if (kind === 'next') { const j = i === 17 ? 16 : i; return {passages, question: `Which person is listed directly after ${rows[j].name}?`, right: [rows[j + 1].name]}; }
  if (kind === 'both') return {passages, question: `Which people work in ${r.city} and use the ${r.tool}?`, right: rows.filter(x => x.city === r.city && x.tool === r.tool).map(x => x.name)};
  const other = rows[(i + 5) % 18];
  return {passages, question: `Who joined earlier, ${r.name} or ${other.name}? Give both years.`, right: [String(r.year), String(other.year)], loose: true};
}
const cases = Array.from({length: 16}, (_, i) => makeCase(['reverse', 'next', 'both', 'compare'][i % 4]));

const VARIANTS = {
  'as now': (q, p) => questionWithPassages(q, p),
  'question first': (q, p) => `Question: ${q}\n\n${questionWithPassages(q, p).replace(/\n\nQuestion: .*$/s, '')}`,
  'question before and after': (q, p) => `Question: ${q}\n\n${questionWithPassages(q, p)}`,
  'everything twice': (q, p) => `${questionWithPassages(q, p)}\n\n${questionWithPassages(q, p)}`,
  'quote first': (q, p) => `${questionWithPassages(q, p)}\n\nFirst quote the lines that matter, word for word. Then give the answer after "Answer:".`,
};
for (const [name, build] of Object.entries(VARIANTS).filter(([n]) => !only || only.split(',').includes(n))) {
  let right = 0;
  const wrong = {}, started = Date.now();
  for (const [i, {passages, question, right: expected, loose}] of cases.entries()) {
    let text = '';
    for await (const part of ai.chat({model, thinking: false, temperature: 0, messages: [{role: 'user', content: build(question, passages)}]})) text += part.text ?? '';
    const answer = name === 'quote first' ? text.split(/answer\W*:/i).at(-1) : text;
    // Naming someone else as well is wrong, except the person the question itself names.
    const named = NAMES.filter(n => new RegExp(`\\b${n}\\b`).test(answer) && !question.includes(n));
    const ok = expected.every(e => answer.includes(e)) && (loose || named.length === expected.length);
    if (ok) right++;
    else { const kind = ['reverse', 'next', 'both', 'compare'][i % 4]; wrong[kind] = (wrong[kind] ?? 0) + 1; }
  }
  console.log(`${model} ${set}, ${name}: ${right}/${cases.length}, ${((Date.now() - started) / cases.length / 1000).toFixed(1)} s each, wrong ${JSON.stringify(wrong)}`);
}
