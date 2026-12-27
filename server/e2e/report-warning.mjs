// Measures when a report warns that the files may not cover the request, with a REAL local model.
// Usage: [SET=final|final2] node server/e2e/report-warning.mjs <model> [way ...]   SHOW=1 prints every likelihood. The app asks 'facts' about the finished report, with a second question.
import {readFileSync} from 'node:fs';
import {LocalAI} from '../local-ai.mjs';
import {createCaller, likelyYes} from '../report.mjs';

const [model, ...ways] = process.argv.slice(2), set = process.env.SET ?? 'tuning';
if (!model) throw new Error('Give a model name');
const fixtures = new URL('../../test/fixtures/', import.meta.url), read = name => readFileSync(new URL(encodeURI(name), fixtures), 'utf8');
const caller = createCaller(new LocalAI({url: process.env.LOCAL_AI_URL ?? 'http://127.0.0.1:11434', maxTokens: 100}), model);
const material = (file, headings) => {
  if (file.includes('\n')) return file.trim();
  const parts = read(file).split(/\n\n+/); // a heading starts its part
  return headings.length ? parts.filter(p => headings.includes(p.split('\n')[0].replace(/^#+ /, ''))).join('\n\n') : parts.join('\n\n').trim();
};
const end = 'Answer with one word: yes or no.';
const WAYS = {
  contain: (m, r) => `Material:\n${m}\n\nRequest: ${r}\n\nDoes the material contain information that the request asks for? ${end}`,
  part: (m, r) => `Material:\n${m}\n\nRequest: ${r}\n\nDoes the material answer at least a part of the request? ${end}`,
  subject: (m, r) => `Material:\n${m}\n\nRequest: ${r}\n\nIs the material about the subject of the request? ${end}`,
  useful: (m, r) => `Material:\n${m}\n\nRequest: ${r}\n\nWould someone who writes this report use the material? ${end}`,
  before: (m, r) => `Request: ${r}\n\nMaterial:\n${m}\n\nDoes the material answer at least a part of the request? ${end}`,
  help: (m, r) => `Request: ${r}\n\nMaterial:\n${m}\n\nCan the material help with the request, at least a little? ${end}`,
  facts: (m, r) => `Someone asked: ${r}\n\nThey have these notes:\n${m}\n\nIs there anything in the notes that belongs in the answer? ${end}`,
  different: (m, r) => `Material:\n${m}\n\nRequest: ${r}\n\nAre the material and the request about completely different subjects? ${end}`,
};
for (const way of ways.length ? ways : Object.keys(WAYS)) {
  const found = {fits: [], other: [], near: []}, started = Date.now();
  for (const [request, file, headings, kind] of JSON.parse(read('knowledge/report-warning.json'))[set]) {
    const text = material(file, headings);
    if (!text) throw new Error(`No material for ${request}`);
    const yes = await likelyYes(caller, WAYS[way](text, request)), p = way === 'different' ? 1 - yes : yes;
    found[kind].push(p);
    if (process.env.SHOW) console.log(`  ${kind.padEnd(5)} ${p.toFixed(3)} ${request}`);
  }
  const at = limit => Object.entries(found).map(([kind, all]) => `${kind} ${all.filter(p => p < limit).length}/${all.length}`).join(', ');
  console.log(`${model}, ${set}, ${way}: warnings at 0.5: ${at(0.5)} | at 0.2: ${at(0.2)} | at 0.07: ${at(0.07)} | ${((Date.now() - started) / 1000).toFixed(0)} s`);
}
