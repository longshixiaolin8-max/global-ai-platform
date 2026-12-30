// Writes real reports from the fixture files with a REAL local model and prints them for review.
// Usage: node server/e2e/reports.mjs <model> [request]   (PDFS=a.pdf:b.pdf adds PDF files)
import {readFileSync, readdirSync} from 'node:fs';
import {basename} from 'node:path';
import {openDatabase} from '../db.mjs';
import {Embeddings} from '../embeddings.mjs';
import {Knowledge} from '../knowledge.mjs';
import {Ledger} from '../ledger.mjs';
import {LocalAI} from '../local-ai.mjs';
import {readPdf} from '../pdf.mjs';
import {ReportJobs} from '../report-jobs.mjs';

const [model, request = 'Write a guide for new employees: working hours, paid leave, remote work and the coffee machine.'] = process.argv.slice(2);
if (!model) throw new Error('Give a model name');
const db = openDatabase(), knowledge = new Knowledge(db), dir = new URL('../../test/fixtures/knowledge/', import.meta.url);
db.exec("INSERT INTO users (id,email,password_hash,plan,created_at) VALUES ('u','u@example.com','x','free',0)");
for (const name of readdirSync(dir).filter(n => !n.endsWith('.json')))
  knowledge.add('u', name, readFileSync(new URL(encodeURIComponent(name), dir)));
for (const path of (process.env.PDFS ?? '').split(':').filter(Boolean)) {
  const {pages, error} = await readPdf(readFileSync(path));
  console.log(basename(path), error ?? knowledge.addPages('u', basename(path), pages));
}
const ai = new LocalAI({url: process.env.LOCAL_AI_URL ?? 'http://127.0.0.1:11434', maxTokens: 1024});
const embeddings = new Embeddings({db, ai});
embeddings.start(); // search by meaning is used when embeddinggemma is installed
for (let s; (s = await embeddings.status('u')).available && s.pending;) await new Promise(r => setTimeout(r, 100));
const jobs = new ReportJobs({db, knowledge, embeddings, ledger: new Ledger(db), timeoutMs: 600_000, maxInputTokens: 3072, log: console.error, ai});
const started = Date.now();
const {id} = jobs.start({id: 'u'}, {weeklyUnits: 100, monthlyUnits: 100, maxConcurrent: 2}, {topic: request, model});
while (jobs.get('u', id).state === 'running') await new Promise(r => setTimeout(r, 100));
const report = jobs.get('u', id);
console.log(report.result ? jobs.markdown('u', id) : `FAILED: ${report.error}`);
console.log(`${((Date.now() - started) / 1000).toFixed(0)} s`, JSON.stringify(report.result?.stats));
console.log('Search questions:', report.result?.sections.map(s => s.question));
