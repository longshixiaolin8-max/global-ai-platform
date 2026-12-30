// Measures whether reports keep to the time a request means ("last month") with a REAL local model.
// Usage: [SET=final] node server/e2e/report-dates.mjs <model> <results file> [way ...]   Finished reports are skipped. SHOW=1 prints them.
import {appendFileSync, existsSync, readFileSync} from 'node:fs';
import {openDatabase} from '../db.mjs';
import {Knowledge} from '../knowledge.mjs';
import {LocalAI} from '../local-ai.mjs';
import {createCaller, writeReport} from '../report.mjs';

const [model, file, ...ways] = process.argv.slice(2), set = process.env.SET ?? 'tuning', today = new Date(Date.UTC(2026, 11, 27));
if (!file) throw new Error('Give a model and a results file');
const ai = new LocalAI({url: process.env.LOCAL_AI_URL ?? 'http://127.0.0.1:11434', maxTokens: 1024});
const cases = JSON.parse(readFileSync(new URL('../../test/fixtures/knowledge/report-dates.json', import.meta.url)))[set];
const WAYS = {before: null, today};
const saved = () => new Map(existsSync(file) ? readFileSync(file, 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse).map(r => [r.key, r]) : []);
for (const way of ways.length ? ways : Object.keys(WAYS)) {
  let wanted = 0, all = 0, unwanted = 0, others = 0, warnings = 0, seconds = 0;
  for (const c of cases) {
    const key = JSON.stringify([model, way, c.topic]);
    if (!saved().has(key)) {
      const db = openDatabase(), knowledge = new Knowledge(db), started = Date.now();
      db.exec("INSERT INTO users (id,email,password_hash,plan,created_at) VALUES ('u','u@example.com','x','free',0)");
      knowledge.add('u', 'notes.md', Buffer.from(c.file));
      const report = await writeReport({caller: createCaller(ai, model), topic: c.topic, today: WAYS[way], files: [...knowledge.export('u')], maxOutlineTokens: 1536, maxPassageTokens: 1536,
        search: async (question, options) => knowledge.search('u', question, options), locate: ({name, line}) => knowledge.passageAtLine('u', name, line)});
      appendFileSync(file, `${JSON.stringify({key, seconds: (Date.now() - started) / 1000, report})}\n`);
    }
    const {report, seconds: took} = saved().get(key), text = report.sections.flatMap(s => s.claims.map(x => x.text)).join('\n');
    const has = words => words.filter(w => text.includes(w)), missing = c.wanted.filter(w => !text.includes(w));
    wanted += has(c.wanted).length; all += c.wanted.length; unwanted += has(c.unwanted).length; others += c.unwanted.length; warnings += report.offTopic; seconds += took;
    console.log(`  ${c.topic} | missing: ${missing.join(', ') || '-'} | from another time: ${has(c.unwanted).join(', ') || '-'}${report.offTopic ? ' | warning' : ''} | ${Math.round(took)} s`);
    if (process.env.SHOW) console.log(report.sections.map(s => `    ## ${s.heading}\n${s.claims.map(x => `    ${x.quote ? '> ' : ''}${x.text}`).join('\n')}\n    left out: ${s.rejected.join(' / ')}`).join('\n'));
  }
  console.log(`${model}, ${set}, ${way}: ${wanted}/${all} wanted facts, ${unwanted}/${others} facts from another time, ${warnings}/${cases.length} false warnings, ${Math.round(seconds)} s\n`);
}
