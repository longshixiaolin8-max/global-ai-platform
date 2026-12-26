// Measures whether the next message about a file is understood, with REAL local models and the app's own search.
// Usage: node server/e2e/follow-ups.mjs <model> <results file> [rounds]   Finished answers are skipped. SHOW=1 prints whole failures, SET=final is the last check, WAYS=carry measures one way only.
import {appendFileSync, existsSync, readFileSync, readdirSync} from 'node:fs';
import {buildContext} from '../chat-memory.mjs';
import {openDatabase} from '../db.mjs';
import {Embeddings} from '../embeddings.mjs';
import {Knowledge, questionWithPassages} from '../knowledge.mjs';
import {LocalAI} from '../local-ai.mjs';

const [model, file, rounds = 1] = process.argv.slice(2), set = process.env.SET ?? 'tuning';
if (!file) throw new Error('Give a model and a results file');
const fixtures = new URL('../../test/fixtures/', import.meta.url);
const ai = new LocalAI({url: process.env.LOCAL_AI_URL ?? 'http://127.0.0.1:11434', maxTokens: 300});
const data = JSON.parse(readFileSync(new URL('knowledge/follow-ups.json', fixtures)))[set];
const cases = Object.entries(data).flatMap(([kind, list]) => list.map(([first, next, right, wrong]) => ({kind, first, next, right, wrong})));
const SYSTEM = 'You are a helpful assistant. Answer clearly and concisely in the language the user writes in. If you are not sure of something, say so.';
const saved = () => existsSync(file) ? readFileSync(file, 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse) : [];
const once = async (key, make) => {
  const old = saved().find(r => r.key === key);
  if (old) return old.value;
  const value = await make();
  appendFileSync(file, `${JSON.stringify({key, value})}\n`);
  return value;
};

const db = openDatabase(), knowledge = new Knowledge(db);
db.exec("INSERT INTO users (id,email,password_hash,plan,created_at) VALUES ('u','u@example.com','x','free',0)");
for (const dir of ['semantic/', 'knowledge/'])
  for (const name of readdirSync(new URL(dir, fixtures)).filter(n => /\.(md|txt)$/.test(n)))
    knowledge.add('u', name, readFileSync(new URL(encodeURIComponent(name), new URL(dir, fixtures))));
const embeddings = new Embeddings({db, ai});
embeddings.start();
for (let s; (s = await embeddings.status('u')).pending;) { if (!s.available) throw new Error('embeddinggemma is not installed'); await new Promise(r => setTimeout(r, 100)); }
const vectors = new Map();
for (const text of new Set(cases.flatMap(c => [c.first, c.next]))) vectors.set(text, await embeddings.query(text));
const search = (text, options) => knowledge.search('u', text, {vector: vectors.get(text), maxTokens: 1200, ...options});
const ask = async messages => {
  const started = performance.now();
  let text = '', firstWord;
  for await (const part of ai.chat({model, thinking: false, messages})) if (part.text) { firstWord ??= performance.now() - started; text += part.text; }
  return {text: text.trim(), first: Math.round(firstWord)};
};

const WAYS = {
  now: () => ({}),
  carry: before => ({before}),
};
const ways = (process.env.WAYS ?? 'now,carry').split(',');
// The app gives the passages that the last answer named.
const build = (way, {first, next}, answer) => {
  const all = search(first), cited = new Set([...answer.matchAll(/\[(\d+(?:\s*,\s*\d+)*)\]/g)].flatMap(m => m[1].split(',').map(n => n - 1)));
  return questionWithPassages(next, search(next, WAYS[way](all.filter((_, i) => cited.has(i)))));
};
for (let round = 1; round <= rounds; round++) for (const way of ways) for (const c of cases) {
  const {text} = await once(JSON.stringify([model, 'first', c.first]), () => ask([{role: 'system', content: SYSTEM}, {role: 'user', content: questionWithPassages(c.first, search(c.first))}]));
  const history = [{role: 'user', content: c.first}, {role: 'assistant', content: text}];
  const question = build(way, c, text);
  await once(JSON.stringify([model, question, c.first, round]), () => ask(buildContext({system: SYSTEM, recall: [], history, question, maxTokens: 3072})));
}
const answers = new Map(saved().map(r => [r.key, r.value]));
for (const way of ways) for (const kind of ['about', 'other', 'switch', 'near']) {
  let good = 0, all = 0;
  const waits = [];
  for (const c of cases) if (c.kind === kind) for (let round = 1; round <= rounds; round++) {
    const {text, first} = answers.get(JSON.stringify([model, build(way, c, answers.get(JSON.stringify([model, 'first', c.first])).text), c.first, round]));
    all++; waits.push(first);
    if (new RegExp(c.right, 'i').test(text) && !(c.wrong && new RegExp(c.wrong, 'i').test(text))) good++;
    else console.log(`  ${way}, wrong: ${c.next}: ${process.env.SHOW ? text : text.slice(0, 110).replace(/\n/g, ' ')}`);
  }
  console.log(`${model} ${way}, ${kind}: ${good} of ${all} right, first word after ${(waits.sort((a, b) => a - b)[waits.length >> 1] / 1000).toFixed(1)} s (middle)`);
}
console.log('followdone');
process.exit();
