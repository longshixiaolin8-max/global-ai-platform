// Does a model repeat wrong weekdays of its earlier answer less often when it is told about them?
// Usage: node server/e2e/weekday-corrections.mjs <model>
import {readFileSync} from 'node:fs';
import {LocalAI} from '../local-ai.mjs';
import {SYSTEM_PROMPT} from '../prompt.mjs';
import {buildContext} from '../chat-memory.mjs';
import {dayOf, todayLine} from '../dates.mjs';
import {wrongWeekdays} from '../weekdays.mjs';

const model = process.argv[2] ?? 'llama3.2:3b', today = dayOf(2026, 12, 27), total = {without: 0, told: 0};
const cases = JSON.parse(readFileSync(new URL('../../test/fixtures/knowledge/wrong-weekdays.json', import.meta.url), 'utf8')).cases;
const ai = new LocalAI({url: process.env.LOCAL_AI_URL ?? 'http://127.0.0.1:11434', maxTokens: 600});
for (const {request, answer, next} of cases) for (const way of ['without', 'told']) {
  let text = '';
  const history = [{role: 'user', content: request}, {role: 'assistant', content: answer, ...(way === 'told' && {createdAt: today.getTime()})}];
  for await (const part of ai.chat({model, thinking: false, signal: AbortSignal.timeout(300_000),
    messages: buildContext({system: SYSTEM_PROMPT + todayLine(today), history, question: next, maxTokens: 6000})})) text += part.text ?? '';
  const wrong = wrongWeekdays(text, today);
  if (wrong.length) total[way]++;
  console.log(`\n## ${way}: ${next}\n${text.trim()}\n-> wrong: ${wrong.map(w => w.written).join('; ') || 'none'}`);
}
console.log(`\n${model}: answers with a wrong weekday, of ${cases.length}: ${JSON.stringify(total)}`);
