// Writes reports about short files with REAL local models and saves them, to count what they say twice.
// Reports that are already in the results file are not written again. Usage: node server/e2e/report-repeats.mjs <results file> <tuning|final|gaps> <model> [model ...]
import {appendFileSync, existsSync, readFileSync} from 'node:fs';
import {openDatabase} from '../db.mjs';
import {Embeddings} from '../embeddings.mjs';
import {Knowledge} from '../knowledge.mjs';
import {Ledger} from '../ledger.mjs';
import {LocalAI} from '../local-ai.mjs';
import {ReportJobs} from '../report-jobs.mjs';

const [results, set, ...models] = process.argv.slice(2);
if (!models.length) throw new Error('Give a results file, a set and a model name');
const cases = JSON.parse(readFileSync(new URL('../../test/fixtures/knowledge/report-repeats.json', import.meta.url)))[set];
const done = existsSync(results) ? readFileSync(results, 'utf8').trim().split('\n').map(line => JSON.parse(line)) : [];
const ai = new LocalAI({url: process.env.LOCAL_AI_URL ?? 'http://127.0.0.1:11434', maxTokens: 1024});
for (const model of models) for (const {topic, name, file} of cases) {
  if (done.some(d => d.model === model && d.name === name)) continue;
  const db = openDatabase(), knowledge = new Knowledge(db), started = Date.now();
  db.exec("INSERT INTO users (id,email,password_hash,plan,created_at) VALUES ('u','u@example.com','x','free',0)");
  knowledge.add('u', name, Buffer.from(file));
  const embeddings = new Embeddings({db, ai});
  embeddings.start();
  for (let s; (s = await embeddings.status('u')).available && s.pending;) await new Promise(r => setTimeout(r, 100));
  const jobs = new ReportJobs({db, knowledge, embeddings, ledger: new Ledger(db), timeoutMs: 600_000, maxInputTokens: 3072, log: console.error, ai});
  const {id} = jobs.start({id: 'u'}, {weeklyUnits: 100, monthlyUnits: 100, maxConcurrent: 2}, {topic, model});
  while (jobs.get('u', id).state === 'running') await new Promise(r => setTimeout(r, 100));
  const {result, error} = jobs.get('u', id), seconds = Math.round((Date.now() - started) / 1000);
  appendFileSync(results, `${JSON.stringify({model, name, seconds, error, sections: result?.sections, stats: result?.stats})}\n`);
  console.log(model, name, `${seconds} s`, error ?? `${result.sections.length} sections, ${result.sections.flatMap(s => s.claims).length} sentences`);
}
process.exit(0);
