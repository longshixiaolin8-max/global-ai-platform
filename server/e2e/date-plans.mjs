// Writes the answers of a local model to requests for plans and messages with dates, to be read and judged by a person.
// Usage: node server/e2e/date-plans.mjs <model> [tuning|final] [--without]   (--without: only today's date, no calendar)
import {readFileSync} from 'node:fs';
import {LocalAI} from '../local-ai.mjs';
import {SYSTEM_PROMPT} from '../prompt.mjs';
import {dateNotes, dayOf, todayLine, withDates} from '../dates.mjs';

const [model = 'qwen3.5:4b', set = 'final'] = process.argv.slice(2).filter(a => !a.startsWith('--')), without = process.argv.includes('--without');
const questions = JSON.parse(readFileSync(new URL('../../test/fixtures/knowledge/date-plans.json', import.meta.url), 'utf8'))[set];
const today = dayOf(2026, 12, 27), ai = new LocalAI({url: process.env.LOCAL_AI_URL ?? 'http://127.0.0.1:11434', maxTokens: 700});
for (const question of questions) {
  let answer = '';
  for await (const part of ai.chat({model, thinking: false, signal: AbortSignal.timeout(300_000), messages: [
    {role: 'system', content: SYSTEM_PROMPT + todayLine(today)},
    {role: 'user', content: without ? question : withDates(question, dateNotes(question, today))}]})) answer += part.text ?? '';
  console.log(`\n## ${question}\n${answer.trim()}`);
}
