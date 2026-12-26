// Compares two ways to send ordinary questions about files, with REAL local models and the app's own search.
// Usage: node server/e2e/files.mjs <model> <results file> [rounds]   Finished questions are skipped, so it can be started again.
import {appendFileSync, existsSync, readFileSync, readdirSync} from 'node:fs';
import {openDatabase} from '../db.mjs';
import {Embeddings} from '../embeddings.mjs';
import {Knowledge, questionWithPassages} from '../knowledge.mjs';
import {LocalAI} from '../local-ai.mjs';

const [model, file, rounds = 3] = process.argv.slice(2);
if (!file) throw new Error('Give a model and a results file');
const fixtures = new URL('../../test/fixtures/', import.meta.url);
const ai = new LocalAI({url: process.env.LOCAL_AI_URL ?? 'http://127.0.0.1:11434', maxTokens: 400});
const {questions} = JSON.parse(readFileSync(new URL('knowledge/file-questions.json', fixtures)));
const SYSTEM = 'You are a helpful assistant. Answer clearly and concisely in the language the user writes in. If you are not sure of something, say so.';
const SAYS_MISSING = /(?:not|n't|no)\b[^.]*\b(?:contain|mention|specif|say|state|includ|information|provide|cover|address|found|list)|(?:含まれて|記載|記述|書かれて|情報は?|規定)[^。]*(?:ません|ない|なく)|no (?:tengo|contienen?|menciona|incluye|especifica|indica|hay|aparece|proporciona)/i;
// Graded from the saved text, so a mistake in the grading can be corrected without asking again.
const right = ({i, text}) => {
  const {right = [], wrong = [], missing} = questions[i], has = p => new RegExp(p, 'i').test(text);
  return missing ? SAYS_MISSING.test(text) : right.every(has) && !wrong.some(has);
};
const VARIANTS = {now: text => text, twice: text => `${text}\n\n${text}`};

const saved = () => existsSync(file) ? readFileSync(file, 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse) : [];
let passages = saved().find(r => r.passages)?.passages;
if (!passages) {
  const db = openDatabase(), knowledge = new Knowledge(db);
  db.exec("INSERT INTO users (id,email,password_hash,plan,created_at) VALUES ('u','u@example.com','x','free',0)");
  for (const dir of ['semantic/', 'knowledge/'])
    for (const name of readdirSync(new URL(dir, fixtures)).filter(n => /\.(md|txt)$/.test(n)))
      knowledge.add('u', name, readFileSync(new URL(encodeURIComponent(name), new URL(dir, fixtures))));
  const embeddings = new Embeddings({db, ai});
  embeddings.start();
  for (let s; (s = await embeddings.status('u')).pending;) { if (!s.available) throw new Error('embeddinggemma is not installed'); await new Promise(r => setTimeout(r, 100)); }
  passages = [];
  for (const {q} of questions) passages.push(knowledge.search('u', q, {vector: await embeddings.query(q), maxTokens: 1200}).map(({name, content}) => ({name, content})));
  appendFileSync(file, `${JSON.stringify({passages})}\n`);
  for await (const _ of ai.chat({model, thinking: false, messages: [{role: 'user', content: 'Say hi'}]})); // loads the model
}
for (let round = 1; round <= rounds; round++) for (const [variant, build] of Object.entries(VARIANTS)) {
  const done = new Set(saved().filter(r => r.model === model && r.round === round && r.variant === variant).map(r => r.i));
  // All questions of one variant first: the same passages twice in a row would come from the server's cache and look too fast.
  for (const [i, {q}] of questions.entries()) {
    if (done.has(i)) continue;
    const started = performance.now();
    let text = '', first, end;
    for await (const part of ai.chat({model, thinking: false, messages: [{role: 'system', content: SYSTEM}, {role: 'user', content: build(questionWithPassages(q, passages[i]))}]})) {
      if (part.text) { first ??= performance.now() - started; text += part.text; }
      if (part.done) end = part;
    }
    appendFileSync(file, `${JSON.stringify({model, round, variant, i, cited: /\[\d+\]/.test(text), first, total: performance.now() - started, input: end.inputTokens, text})}\n`);
  }
  const rows = saved().filter(r => r.model === model && r.round === round && r.variant === variant);
  const median = key => { const v = rows.map(r => r[key]).sort((a, b) => a - b); return v[v.length >> 1]; };
  console.log(`${model} round ${round} ${variant}: ${rows.filter(right).length}/${rows.length} right, wrong ${JSON.stringify(rows.filter(r => !right(r)).map(r => r.i + 1))}, ` +
    `${rows.filter(r => r.cited && !questions[r.i].missing).length} cited, first word ${(median('first') / 1000).toFixed(1)} s, whole ${(median('total') / 1000).toFixed(1)} s, ${median('input')} tokens read (medians)`);
}
console.log('filesdone');
