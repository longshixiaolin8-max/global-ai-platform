// Which wrong weekdays and results in a report does a REAL local model confirm, and which does the program find?
// Usage: node server/e2e/report-mistakes.mjs <model>   Sentences: test/fixtures/knowledge/report-mistakes.json
// LONG=1 puts the source between other paragraphs, as in the passages of a real report.
import {readFileSync} from 'node:fs';
import {LocalAI} from '../local-ai.mjs';
import {createCaller, isSupported, likelyYes, numbersSupported} from '../report.mjs';

const [model] = process.argv.slice(2);
if (!model) throw new Error('Give a model name');
const {cases} = JSON.parse(readFileSync(new URL('../../test/fixtures/knowledge/report-mistakes.json', import.meta.url), 'utf8'));
const caller = createCaller(new LocalAI({url: process.env.LOCAL_AI_URL ?? 'http://127.0.0.1:11434'}), model, new AbortController().signal);
const around = process.env.LONG ? readFileSync(new URL('../../test/fixtures/knowledge/travel-insurance.md', import.meta.url), 'utf8').trim() : '';
const right = {model: [0, 0], app: [0, 0]};
for (const {source: short, claim, fits} of cases) {
  const half = around.indexOf('\n#', around.length / 2), source = around ? `${around.slice(0, half)}\n\n${short}\n${around.slice(half)}` : short;
  // The model as it was asked before 0.60, and the whole check of the app.
  const alone = numbersSupported(claim, source) && await likelyYes(caller, `Text:\n${source}\n\nStatement: ${claim}\n\nDoes the text support the statement? Answer with one word: yes or no.`) >= 0.5;
  const app = await isSupported(caller, claim, source);
  right.model[Number(fits)] += alone === fits;
  right.app[Number(fits)] += app === fits;
  if (alone !== fits || app !== fits) console.log(`${fits ? 'right' : 'wrong'} sentence, model ${alone ? 'confirms' : 'refuses'}, app ${app ? 'confirms' : 'refuses'}: ${claim}`);
}
const all = fits => cases.filter(c => c.fits === fits).length;
for (const [way, [refused, kept]] of Object.entries(right)) console.log(`${model}, ${way}: ${refused} of ${all(false)} wrong sentences refused, ${kept} of ${all(true)} right ones kept`);
