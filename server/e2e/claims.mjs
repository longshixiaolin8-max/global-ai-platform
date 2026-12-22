// Measures the fact check of report.mjs with a REAL local model.
// Usage: node server/e2e/claims.mjs <model> [tuning|final]   ('final' must not be used to choose the check)
import {readFileSync} from 'node:fs';
import {splitPassages, terms} from '../knowledge.mjs';
import {readPdf} from '../pdf.mjs';
import {LocalAI} from '../local-ai.mjs';
import {createCaller, isSupported} from '../report.mjs';

const [model, set = 'final'] = process.argv.slice(2);
if (!model) throw new Error('Give a model name');
const dir = new URL('../../test/fixtures/knowledge/', import.meta.url);
const docs = new URL('../../docs/', import.meta.url);
const pdfs = new URL('../../test/fixtures/pdf/', import.meta.url);
const read = name => readFileSync(new URL(encodeURIComponent(name), /^[A-Z_0-9]+\.md$/.test(name) ? docs : dir), 'utf8');
const ai = new LocalAI({url: process.env.LOCAL_AI_URL ?? 'http://127.0.0.1:11434', maxTokens: 100});
const caller = createCaller(ai, model);
// Like a report, check against the closest passage and not the whole file.
const passages = {};
const load = async file => file.endsWith('.pdf')
  ? (await readPdf(readFileSync(new URL(encodeURIComponent(file), pdfs)))).pages.flatMap(splitPassages) : splitPassages(read(file));
const source = async (file, claim) => {
  const wanted = new Set(terms(claim));
  const score = p => { const present = new Set(terms(p.content)); return [...wanted].filter(w => present.has(w)).length; };
  const all = passages[file] ??= await load(file), best = all.toSorted((a, b) => score(b) - score(a))[0];
  // Across languages the words do not say which passage is meant, so give the whole (short) file.
  return `${file}\n${(score(best) >= wanted.size * 0.3 ? best.content : all.map(p => p.content).join('')).trim()}`;
};
const t = {kept: 0, supported: 0, caught: 0, unsupported: 0}, started = Date.now();
for (const [file, claim, expected] of JSON.parse(read('claims.json'))[set]) {
  const actual = await isSupported(caller, claim, await source(file, claim));
  if (expected) { t.supported++; t.kept += actual; } else { t.unsupported++; t.caught += !actual; }
  if (actual !== expected) console.log(`${expected ? 'wrongly rejected' : 'WRONGLY ACCEPTED'}: ${claim}`);
}
console.log(`${model} ${set}: kept ${t.kept}/${t.supported} true claims, caught ${t.caught}/${t.unsupported} false claims, ` +
  `${((Date.now() - started) / 1000).toFixed(0)} s, ${caller.stats.modelCalls} model calls`);
