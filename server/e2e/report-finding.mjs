// How many facts of long files reach the writer of a report, with and without a search for the whole request before the plan?
// A REAL local model takes the place of the cloud models. Results: docs/EXPERIMENTS.md, 0.85.0. The files are our own documents, so the
// numbers change with them. Ollama needs a context of about 36,000 tokens (OLLAMA_CONTEXT_LENGTH).
// Usage: node server/e2e/report-finding.mjs <model> [tuning|second|third] [headings|plain]   (about two minutes for each request)
import {readFileSync, readdirSync} from 'node:fs';
import {openDatabase} from '../db.mjs';
import {Knowledge} from '../knowledge.mjs';
import {LocalAI} from '../local-ai.mjs';
import {PassageFinder} from '../passage-finder.mjs';
import {createCaller, findPassages, outlineOf, planReport} from '../report.mjs';

const [model, set = 'tuning', kind = 'headings'] = process.argv.slice(2), TOKENS = 2000;
if (!model) throw new Error('Give a model name');
const root = new URL('../../', import.meta.url), read = path => readFileSync(new URL(path.split('/').map(encodeURIComponent).join('/'), root), 'utf8');
const db = openDatabase(), knowledge = new Knowledge(db);
db.exec("INSERT INTO users (id,email,password_hash,plan,created_at) VALUES ('u','u@example.com','x','free',0)");
const semantic = 'test/fixtures/semantic/', other = 'test/fixtures/knowledge/';
const add = (path, plain) => knowledge.add('u', path.split('/').at(-1), Buffer.from(plain ? read(path).replace(/^#+ /gm, '') : read(path)));
if (kind === 'plain') for (const path of ['docs/PAID_AI.md', 'docs/PUBLISHING.md', `${semantic}home-lease.txt`, `${other}coffee-machine.txt`]) add(path, true);
else for (const dir of [semantic, other, 'docs/']) for (const name of readdirSync(new URL(dir, root))) if (/\.(md|txt)$/.test(name) && name !== 'EXPERIMENTS.md') add(dir + name);

const ai = new LocalAI({url: process.env.LOCAL_AI_URL ?? 'http://127.0.0.1:11434', maxTokens: 1024}), signal = AbortSignal.timeout(4 * 3_600_000);
const files = [...knowledge.export('u')], finder = new PassageFinder(knowledge), caller = createCaller(ai, model, signal);
const tools = {search: async (question, options) => knowledge.search('u', question, options), locate: ({name, line}) => knowledge.passageAtLine('u', name, line)};
const totals = {before: 0, after: 0, facts: 0};
for (const {topic, facts} of JSON.parse(read(`${other}report-finding.json`))[set]) {
  const chosen = await finder.find({ai, model, signal, userId: 'u', question: topic});
  const found = chosen.length ? knowledge.search('u', '', {limit: chosen.length, chosen}).map(passage => ({...passage, passage})) : [], reached = {};
  for (const [version, passages] of [['before', []], ['after', found]]) {
    let text = '';
    for (const section of (await planReport({caller, topic, outline: outlineOf(files, TOKENS, passages)})).sections)
      for await (const first of findPassages(tools, section, TOKENS)) { text += first.map(p => p.lines?.join('\n') ?? p.content).join('\n') + '\n'; break; } // the writer reads more only if this says nothing
    reached[version] = facts.filter(fact => new RegExp(fact).test(text)).length;
    totals[version] += reached[version];
  }
  totals.facts += facts.length;
  console.log(`${reached.before} -> ${reached.after} of ${facts.length}  ${topic.slice(0, 90)}`);
}
console.log(`${set}, ${kind}: ${totals.before} without, ${totals.after} with the search, of ${totals.facts} facts`);
process.exit();
