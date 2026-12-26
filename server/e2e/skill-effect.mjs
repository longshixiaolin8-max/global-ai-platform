// Measures whether the built-in skills give better answers than no skill, with a REAL local model.
// Usage: node server/e2e/skill-effect.mjs <model> <results file> [rounds] [skill id]   Finished answers are skipped, so it can be started again.
// The answers are saved and graded from the file: mistakes in the grading can be corrected without asking again. SHOW=1 prints failures. SET=final: other questions, for one last check of a finished change, not for choosing it.
import {appendFileSync, existsSync, readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {LocalAI} from '../local-ai.mjs';
import {BUILT_IN} from '../skills.mjs';

const [model, file, rounds = 1, only] = process.argv.slice(2);
if (!file) throw new Error('Give a model and a results file');
const ai = new LocalAI({url: process.env.LOCAL_AI_URL ?? 'http://127.0.0.1:11434', maxTokens: 700});
const cases = JSON.parse(readFileSync(new URL('../../test/fixtures/knowledge/skill-effect.json', import.meta.url)))[process.env.SET ?? 'cases'];
const SYSTEM = 'You are a helpful assistant. Answer clearly and concisely in the language the user writes in. If you are not sure of something, say so.';
const saved = () => existsSync(file) ? readFileSync(file, 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse) : [];
const systemFor = (id, variant) => variant === 'none' ? SYSTEM : `${SYSTEM}\n\nFollow these instructions for this task:\n${BUILT_IN.find(s => s.id === id).instructions}`;
// An answer belongs to the exact instructions and message it was made with, so a changed skill is measured anew.
const keyOf = (c, variant, round) => createHash('sha256').update(JSON.stringify([model, systemFor(c.skill, variant), c.message, round])).digest('hex').slice(0, 16);

const length = text => /[\u3040-\u30ff]/.test(text) ? text.replace(/\s/g, '').length : text.split(/\s+/).filter(Boolean).length;
const passes = (text, {has, not, words}) => (!has || new RegExp(has, 'im').test(text)) && (!not || !new RegExp(not, 'im').test(text)) && (!words || length(text) <= words);

// Tasks for a skill that was removed stay in the file, in case it is tried again.
const chosen = cases.filter(c => BUILT_IN.some(s => s.id === c.skill) && (!only || c.skill === only));
for (let round = 1; round <= rounds; round++) for (const variant of ['none', 'skill']) for (const c of chosen) {
  const key = keyOf(c, variant, round);
  if (saved().some(r => r.key === key)) continue;
  const started = performance.now();
  let text = '';
  for await (const part of ai.chat({model, thinking: false, messages: [{role: 'system', content: systemFor(c.skill, variant)}, {role: 'user', content: c.message}]})) text += part.text ?? '';
  appendFileSync(file, `${JSON.stringify({key, text: text.trim(), ms: Math.round(performance.now() - started)})}\n`);
}
const answers = new Map(saved().map(r => [r.key, r])), sum = {none: [0, 0, 0], skill: [0, 0, 0]};
for (const id of [...new Set(chosen.map(c => c.skill))]) {
  const line = {none: [0, 0, 0], skill: [0, 0, 0]}, lost = {none: {}, skill: {}};
  for (const variant of ['none', 'skill']) for (const c of chosen.filter(c => c.skill === id)) for (let round = 1; round <= rounds; round++) {
    const {text, ms} = answers.get(keyOf(c, variant, round));
    line[variant][2] += ms;
    for (const [name, check] of Object.entries(c.checks)) {
      line[variant][1]++;
      if (passes(text, check)) line[variant][0]++;
      else {
        lost[variant][name] = (lost[variant][name] ?? 0) + 1;
        if (process.env.SHOW) console.log(`--- ${id}, ${variant}, round ${round}: ${name}\n${text}\n`);
      }
    }
  }
  for (const v of ['none', 'skill']) line[v].forEach((n, i) => { sum[v][i] += n; });
  const seconds = v => Math.round(line[v][2] / 1000 / rounds / chosen.filter(c => c.skill === id).length);
  console.log(`${id}: without ${line.none[0]}/${line.none[1]} (${seconds('none')} s), with ${line.skill[0]}/${line.skill[1]} (${seconds('skill')} s)\n  missed without ${JSON.stringify(lost.none)}\n  missed with    ${JSON.stringify(lost.skill)}`);
}
console.log(`${model}, ${rounds} rounds: without ${sum.none[0]}/${sum.none[1]}, with ${sum.skill[0]}/${sum.skill[1]}\neffectdone`);
