// Checks with REAL local models what a report calls missing in the files.
// The worst mistake is to call something missing that is there.
// Usage: node server/e2e/report-missing.mjs <results file> <tuning|final> <model> [model ...]
import {appendFileSync, readFileSync, readdirSync} from 'node:fs';
import {basename} from 'node:path';
import {openDatabase} from '../db.mjs';
import {Embeddings} from '../embeddings.mjs';
import {Knowledge} from '../knowledge.mjs';
import {LocalAI} from '../local-ai.mjs';
import {createCaller, listedThings, missingThings} from '../report.mjs';

const [results, set, ...models] = process.argv.slice(2);
if (!models.length) throw new Error('Give a results file, a set and a model name');
const fixtures = new URL('../../test/fixtures/', import.meta.url), read = path => readFileSync(new URL(encodeURI(path), fixtures), 'utf8');
const every = ['knowledge', 'semantic'].flatMap(dir => readdirSync(new URL(`${dir}/`, fixtures)).filter(n => /\.(?:md|txt)$/.test(n)).map(n => `${dir}/${n}`));
const cases = JSON.parse(read('knowledge/report-missing.json'))[set], ai = new LocalAI({url: process.env.LOCAL_AI_URL ?? 'http://127.0.0.1:11434', maxTokens: 1024});
for (const model of models) {
  const sum = {listed: 0, found: 0, extra: 0, missing: 0, said: 0, wrong: 0, ms: 0};
  for (const {topic, path, file, items} of cases) {
    const files = file ? [{name: 'file.txt', content: file}] : (path === 'all' ? every : [path]).map(p => ({name: basename(p), content: read(p)}));
    const db = openDatabase(), knowledge = new Knowledge(db), embeddings = new Embeddings({db, ai});
    db.exec("INSERT INTO users (id,email,password_hash,plan,created_at) VALUES ('u','u@example.com','x','free',0)");
    for (const f of files) knowledge.add('u', f.name, Buffer.from(f.content));
    embeddings.start();
    for (let s; (s = await embeddings.status('u')).available && s.pending;) await new Promise(r => setTimeout(r, 100));
    const search = async (question, options) => knowledge.search('u', question, {...options, vector: await embeddings.query(question)});
    const caller = createCaller(ai, model, AbortSignal.timeout(600_000)), started = Date.now();
    const said = await missingThings({caller, topic, files, search, maxPassageTokens: 1536}), ms = Date.now() - started;
    const listed = await listedThings(caller, topic), wanted = Object.keys(items);
    const wrong = said.filter(i => items[i] !== 0);
    sum.listed += wanted.length; sum.found += listed.filter(i => i in items).length; sum.extra += listed.filter(i => !(i in items)).length;
    sum.missing += wanted.filter(i => !items[i]).length; sum.said += said.length - wrong.length; sum.wrong += wrong.length; sum.ms += ms;
    appendFileSync(results, `${JSON.stringify({model, topic, listed, said, wrong, ms})}\n`);
    console.log(model, `${ms} ms`, 'missing:', said.join('; ') || '-', wrong.length ? `WRONG: ${wrong.join('; ')}` : '', '|', wanted.filter(i => !items[i] && !said.includes(i)).length ? `not said: ${wanted.filter(i => !items[i] && !said.includes(i)).join('; ')}` : '');
  }
  console.log(model, JSON.stringify(sum));
}
process.exit(0);
