// Measures how well a REAL local model picks a skill, and how much text is not sent.
// Usage: node server/e2e/skills.mjs <model> [tuning|final]   ('final' must not be used to choose the method)
import {readFileSync} from 'node:fs';
import {estimateTokens, LocalAI} from '../local-ai.mjs';
import {BUILT_IN, chooseSkill} from '../skills.mjs';

const [model, set = 'final'] = process.argv.slice(2);
if (!model) throw new Error('Give a model name');
const ai = new LocalAI({url: process.env.LOCAL_AI_URL ?? 'http://127.0.0.1:11434', maxTokens: 100});
const messages = JSON.parse(readFileSync(new URL('../../test/fixtures/knowledge/skill-messages.json', import.meta.url)))[set];
const right = {skill: 0, none: 0}, total = {skill: 0, none: 0}, started = Date.now();
for (const [question, expected] of messages) {
  const chosen = (await chooseSkill({ai, model, question, skills: BUILT_IN}))?.id ?? null, kind = expected ? 'skill' : 'none';
  total[kind]++;
  if (chosen === expected) right[kind]++;
  else console.log(`${question.slice(0, 60)}: expected ${expected}, chose ${chosen}`);
}
const sizes = BUILT_IN.map(s => estimateTokens(s.instructions));
console.log(`${model} ${set}: right skill ${right.skill}/${total.skill}, right to use none ${right.none}/${total.none}, ` +
  `${((Date.now() - started) / messages.length / 1000).toFixed(1)} s each`);
console.log(`Instructions: all ${sizes.reduce((a, b) => a + b)} tokens, one ${Math.min(...sizes)}-${Math.max(...sizes)} (estimates)`);
