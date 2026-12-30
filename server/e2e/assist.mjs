// Measures the questions a REAL local model asks back, and the skills it names.
// Usage: node server/e2e/assist.mjs <model> [tuning|final]   (PART=questions|skills for one of them)
// Questions are checked by keywords: whether a topic is touched, not how good the wording is.
import {readFileSync} from 'node:fs';
import {askBack, describeSkill} from '../assist.mjs';
import {LocalAI} from '../local-ai.mjs';
import {BUILT_IN, chooseSkill} from '../skills.mjs';

const [model, set = 'final'] = process.argv.slice(2), part = process.env.PART;
if (!model) throw new Error('Give a model name');
const ai = new LocalAI({url: process.env.LOCAL_AI_URL ?? 'http://127.0.0.1:11434', maxTokens: 700});
const read = name => JSON.parse(readFileSync(new URL(`../../test/fixtures/assist/${name}.json`, import.meta.url)))[set];
const script = text => /[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(text) ? 'ja' : /\p{Script=Han}/u.test(text) ? 'zh' : 'latin';

if (part !== 'skills') {
  const list = read('questions'), started = Date.now();
  let useful = 0, needless = 0, asked = 0, failed = 0, wrongScript = 0;
  for (const [request, missing, said] of list) {
    const questions = await askBack({ai, model, request}).catch(() => null);
    if (!questions) { failed++; console.log(`  failed: ${request}`); continue; }
    asked += questions.length;
    if (questions.some(q => new RegExp(missing, 'i').test(q.question) && !new RegExp(said, 'i').test(q.question))) useful++;
    const again = questions.filter(q => new RegExp(said, 'i').test(q.question));
    needless += again.length;
    if (questions.some(q => script(q.question) !== script(request))) wrongScript++;
    if (process.env.SHOW) console.log(`  ${request}\n${questions.map(q => `    ${again.includes(q) ? 'NEEDLESS ' : ''}${q.question} [${q.options.join(' | ')}]`).join('\n')}`);
  }
  console.log(`${model} ${set}, questions: useful for ${useful}/${list.length} requests, ${needless} of ${asked} ask what was said, ` +
    `other script ${wrongScript}, failed ${failed}, ${((Date.now() - started) / list.length / 1000).toFixed(1)} s each`);
}
if (part !== 'questions') {
  const list = read('skills'), started = Date.now(), general = ['Hello!', 'What is the capital of France?', 'なぜ空は青いの？'];
  let chosen = 0, needless = 0, failed = 0, writing = 0;
  for (const [i, [instructions, message]] of list.entries()) {
    const at = Date.now(), skill = await describeSkill({ai, model, instructions}).catch(() => null);
    writing += Date.now() - at;
    if (!skill) { failed++; continue; }
    const skills = [{id: 'new', instructions, ...skill}, ...BUILT_IN];
    const picked = (await chooseSkill({ai, model, question: message, skills}))?.id ?? null;
    if (picked === 'new') chosen++;
    if ((await chooseSkill({ai, model, question: general[i % 3], skills}))?.id === 'new') needless++;
    if (picked !== 'new' || process.env.SHOW) console.log(`  ${picked === 'new' ? 'ok' : `chose ${picked}`}: ${skill.name} | ${skill.description}`);
  }
  console.log(`${model} ${set}, skills: chosen for its message ${chosen}/${list.length}, for a general message ${needless}/${list.length}, ` +
    `failed ${failed}, name and description ${(writing / list.length / 1000).toFixed(1)} s each`);
}
