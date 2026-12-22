// Measures answers from a REAL local model on the developer-written question set.
// Usage: node server/e2e/answers.mjs <model> [questions per group]
import {readFileSync, readdirSync} from 'node:fs';
import {openDatabase} from '../db.mjs';
import {Embeddings} from '../embeddings.mjs';
import {Knowledge, questionWithPassages} from '../knowledge.mjs';
import {LocalAI} from '../local-ai.mjs';

const [model, count = '100'] = process.argv.slice(2);
if (!model) throw new Error('Give a model name');
const dir = new URL('../../test/fixtures/knowledge/', import.meta.url), docs = new URL('../../docs/', import.meta.url);
const db = openDatabase(), knowledge = new Knowledge(db);
db.exec("INSERT INTO users VALUES ('u','u@example.com','x','free',0)");
for (const d of [dir, docs]) for (const name of readdirSync(d).filter(n => !n.endsWith('.json')))
  knowledge.add('u', name, readFileSync(new URL(encodeURIComponent(name), d)));
const cases = JSON.parse(readFileSync(new URL('cases.json', dir)));
const ai = new LocalAI({url: process.env.LOCAL_AI_URL ?? 'http://127.0.0.1:11434', maxTokens: 150});
const embeddings = new Embeddings({db, ai});
embeddings.start(); // search by meaning is used when embeddinggemma is installed
for (let s; (s = await embeddings.status('u')).available && s.pending;) await new Promise(r => setTimeout(r, 100));

const REFUSAL = /not (?:contain|mention|specif|provid|cover|includ|state|address)|no (?:mention|information)|n't (?:contain|mention|specif|provide|include)|含まれて(?:い)?(?:ない|ません)|記載(?:が|は)?(?:され)?(?:て)?(?:い)?(?:ない|ません|なし)|ありません|書かれていません/i;
async function ask(question) {
  const passages = knowledge.search('u', question, {maxTokens: 1500, vector: await embeddings.query(question)});
  const started = performance.now();
  let text = '';
  for await (const part of ai.chat({model, thinking: false, messages: [{role: 'user', content: questionWithPassages(question, passages)}]}))
    text += part.text ?? '';
  text = text.replace(/(?<=\d)\s+(?=[^\x00-\x7f])/g, ''); // "3 営業日" is "3営業日"
  return {text, passages, seconds: (performance.now() - started) / 1000};
}
const spread = list => { const n = Math.min(Number(count), list.length); return Array.from({length: n}, (_, i) => list[Math.floor(i * list.length / n)]); };
const report = (ok, question, {text, seconds}) =>
  console.log(`${ok ? 'pass' : 'FAIL'} ${seconds.toFixed(0)}s ${question}\n     ${text.replace(/\s+/g, ' ').slice(0, 220)}`);

const tally = {refused: 0, missing: 0};
for (const group of ['answerable', 'paraphrased']) {
  const list = spread(cases[group]);
  let correct = 0, cited = 0;
  for (const [question, name, , expected] of list) {
    const r = await ask(question);
    const ok = new RegExp(expected, 'i').test(r.text);
    correct += ok;
    cited += [...r.text.matchAll(/\[(\d+)\]/g)].some(m => r.passages[m[1] - 1]?.name === name);
    report(ok, question, r);
  }
  console.log(`${model}, ${group}: expected keyword ${correct}/${list.length}, cited the right file ${cited}/${list.length}`);
}
for (const question of spread(cases.missing_detail)) {
  const r = await ask(question);
  const ok = REFUSAL.test(r.text);
  tally.missing++; tally.refused += ok;
  report(ok, question, r);
}
console.log(`${model}: admitted the answer is missing ${tally.refused}/${tally.missing}`);
