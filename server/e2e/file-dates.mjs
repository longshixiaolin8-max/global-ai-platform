// Measures whether a REAL local model answers questions about dates in files better with facts counted by the program.
// Usage: [SET=final|periods|last] node server/e2e/file-dates.mjs <model> <results file> [way ...]   Finished answers are skipped. SHOW=1 prints the wrong ones.
import {appendFileSync, existsSync, readFileSync} from 'node:fs';
import {dateNotes, datedTexts, todayIn, todayLine, withDates} from '../dates.mjs';
import {questionWithPassages} from '../knowledge.mjs';
import {LocalAI} from '../local-ai.mjs';
import {SYSTEM_PROMPT} from '../prompt.mjs';

const [model, file, ...ways] = process.argv.slice(2), set = process.env.SET ?? 'tuning';
if (!file) throw new Error('Give a model and a results file');
const ai = new LocalAI({url: process.env.LOCAL_AI_URL ?? 'http://127.0.0.1:11434'}), today = todayIn('UTC', Date.UTC(2026, 11, 26, 12));
const {files, questions} = JSON.parse(readFileSync(new URL('../../test/fixtures/knowledge/file-dates.json', import.meta.url)))[set], names = Object.keys(files);
const WAYS = {
  before: (q, passages) => withDates(questionWithPassages(q, passages), dateNotes(q, today)), // only dates in the question, as until 0.61
  now: (q, passages) => { const texts = datedTexts(passages.map(p => p.content), today); return withDates(questionWithPassages(q, passages.map((p, i) => ({...p, content: texts[i]}))), dateNotes(q, today)); },
};
/** The file that has the answer among two others, as the search would find them. */
const passagesFor = (name, i) => { const others = names.filter(n => n !== name), list = [others[i % others.length], others[(i + 1) % others.length]]; list.splice(i % 3, 0, name); return list.map(n => ({name: n, content: files[n]})); };
const saved = () => new Map(existsSync(file) ? readFileSync(file, 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse).map(r => [r.key, r]) : []);
const monthNames = month => ['en', 'de', 'es', 'fr'].flatMap(l => ['long', 'short'].map(style => new Intl.DateTimeFormat(l, {month: style, timeZone: 'UTC'}).format(new Date(Date.UTC(2026, month - 1, 15))).replace('.', ''))).join('|');
/** Any usual way to write the day; a pattern stays as it is. */
const pattern = expected => /^\d{4}-/.test(expected) ? expected.split('|').map(day => {
  const [y, m, d] = day.split('-').map(Number), names = monthNames(m);
  const year = `(?!,?\\s*(?:de |of )?(?!${y})\\d{4})`; // without a year is fine, with a wrong one not
  return `${day}|(?<!\\d)${d}(?:st|nd|rd|th|\\.)?\\s*(?:of |de )?(?:${names})\\b${year}|(?:${names})\\.? ${d}(?!\\d)${year}|(?<!(?!${y})\\d{4}\\s*年\\s*)(?<!\\d)${m}\\s*月\\s*${d}\\s*日|(?<!\\d)0?${d}\\.\\s?0?${m}\\.${year}`;
}).join('|') : expected;
const right = (text, expected) => new RegExp(pattern(expected), 'i').test(text.replace(/[*`$\\]/g, ''));
for (const way of ways.length ? ways : Object.keys(WAYS)) {
  const score = {}, times = [], wrong = [];
  for (const [i, [question, expected, kind, name]] of questions.entries()) {
    const key = JSON.stringify([model, way, question]);
    if (!saved().has(key)) {
      const started = performance.now(), result = {key, text: ''};
      for await (const part of ai.chat({model, thinking: false, maxTokens: 1024, messages: [{role: 'system', content: SYSTEM_PROMPT + todayLine(today)}, {role: 'user', content: WAYS[way](question, passagesFor(name, i)) }]}))
        if (!part.done) { result.text += part.text; result.first ??= Math.round(performance.now() - started); }
      appendFileSync(file, `${JSON.stringify(result)}\n`);
    }
    const {text, first} = saved().get(key), ok = right(text, expected);
    (score[kind] ??= [0, 0])[1]++; score[kind][0] += ok; times.push(first);
    if (!ok) wrong.push(`  wrong: ${question} (expected ${expected}): ${process.env.SHOW ? `\n${text}\n` : text.trim().replace(/\s+/g, ' ').slice(-160)}`);
  }
  console.log(`${model}, ${set}, ${way}: ${Object.entries(score).map(([kind, [n, all]]) => `${kind} ${n}/${all}`).join(', ')}; middle ${(times.sort((a, b) => a - b)[times.length >> 1] / 1000).toFixed(1)} s to the first word\n${wrong.join('\n')}`);
}
