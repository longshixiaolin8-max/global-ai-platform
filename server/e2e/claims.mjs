// Measures the fact check of report.mjs with a REAL local model.
// Usage: node server/e2e/claims.mjs <model>
import {readFileSync} from 'node:fs';
import {splitPassages, terms} from '../knowledge.mjs';
import {LocalAI} from '../local-ai.mjs';
import {createCaller, isSupported} from '../report.mjs';

const model = process.argv[2];
if (!model) throw new Error('Give a model name');
const dir = new URL('../../test/fixtures/knowledge/', import.meta.url);
const docs = new URL('../../docs/', import.meta.url);
const read = name => readFileSync(new URL(encodeURIComponent(name), /^[A-Z_0-9]+\.md$/.test(name) ? docs : dir), 'utf8');
const ai = new LocalAI({url: process.env.LOCAL_AI_URL ?? 'http://127.0.0.1:11434', maxTokens: 100});
const caller = createCaller(ai, model);
// Like a report, check against the closest passage and not the whole file.
const source = (file, claim) => {
  const wanted = new Set(terms(claim));
  const score = p => { const present = new Set(terms(p.content)); return [...wanted].filter(w => present.has(w)).length; };
  return `${file}\n${splitPassages(read(file)).sort((a, b) => score(b) - score(a))[0].content.trim()}`;
};
const sets = JSON.parse(read('claims.json'));
for (const set of ['claims', 'heldout']) {
  const t = {kept: 0, supported: 0, caught: 0, unsupported: 0};
  for (const [file, claim, expected] of sets[set]) {
    const actual = await isSupported(caller, claim, source(file, claim));
    if (expected) { t.supported++; t.kept += actual; } else { t.unsupported++; t.caught += !actual; }
    if (actual !== expected) console.log(`${expected ? 'wrongly rejected' : 'WRONGLY ACCEPTED'}: ${claim}`);
  }
  console.log(`${model} ${set}: kept ${t.kept}/${t.supported} true claims, caught ${t.caught}/${t.unsupported} false claims`);
}
