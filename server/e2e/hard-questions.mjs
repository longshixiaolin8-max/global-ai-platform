// Measures whether more thinking gives a REAL local model more right answers to hard questions, and what it costs in time.
// Usage: node server/e2e/hard-questions.mjs <model> <results file> [rounds] [way ...]   Finished answers are skipped.
// Ways: now (as the app asks), steps (told to work it out first), think (the model's own reasoning, cut off after BUDGET tokens). SHOW=1 prints failures.
import {appendFileSync, existsSync, readFileSync} from 'node:fs';

const [model, file, rounds = 1, ...ways] = process.argv.slice(2);
if (!file) throw new Error('Give a model and a results file');
const WAYS = ways.length ? ways : ['now', 'steps', 'think'], BUDGET = Number(process.env.BUDGET ?? 1500), set = process.env.SET ?? 'tuning';
const questions = JSON.parse(readFileSync(new URL('../../test/fixtures/knowledge/hard-questions.json', import.meta.url)))[set];
const SYSTEM = 'You are a helpful assistant. Answer clearly and concisely in the language the user writes in. If you are not sure of something, say so.';
const STEPS = ' Work the task out step by step before you state the result, and check the result once.';
const LINE = '\n\nEnd with one line that starts with "Answer:" and holds only the result. Write a date as YYYY-MM-DD, a time as HH:MM.';

/** Returns {text, reasoning, tokens, first, ms, cut}. Reads the stream itself, because the app does not pass reasoning on. */
async function ask(messages, {think = false, maxTokens = 1024} = {}) {
  const started = performance.now(), stop = new AbortController(), result = {text: '', reasoning: '', tokens: 0, first: null, cut: false};
  const response = await fetch(`${process.env.LOCAL_AI_URL ?? 'http://127.0.0.1:11434'}/v1/chat/completions`, {method: 'POST', signal: stop.signal,
    headers: {'content-type': 'application/json'}, body: JSON.stringify({model, messages, stream: true, max_tokens: maxTokens, ...(!think && {reasoning_effort: 'none'})})});
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  let buffer = '';
  try {
    for await (const part of response.body.pipeThrough(new TextDecoderStream())) {
      const lines = (buffer += part).split('\n');
      buffer = lines.pop();
      for (const line of lines) {
        if (!line.startsWith('data: {')) continue;
        const delta = JSON.parse(line.slice(6)).choices?.[0]?.delta ?? {};
        if (delta.reasoning || delta.content) result.tokens++;
        result.reasoning += delta.reasoning ?? '';
        if (delta.content) { result.text += delta.content; result.first ??= Math.round(performance.now() - started); }
      }
      if (think && !result.text && result.tokens >= BUDGET) { result.cut = true; stop.abort(); break; }
    }
  } catch (error) { if (!result.cut) throw error; }
  return {...result, ms: Math.round(performance.now() - started)};
}
const messagesFor = (question, extra = '') => [{role: 'system', content: SYSTEM + extra}, {role: 'user', content: question + LINE}];
async function answer(way, question) {
  if (way !== 'think') return ask(messagesFor(question, way === 'steps' ? STEPS : ''));
  const first = await ask(messagesFor(question), {think: true, maxTokens: BUDGET + 1024});
  if (!first.cut) return first;
  const [system, user] = messagesFor(question);
  const last = await ask([system, {role: 'user', content: `${user.content}\n\nYour notes so far, unfinished:\n${first.reasoning}\n\nNow give the answer.`}]);
  return {...last, reasoning: first.reasoning, tokens: first.tokens + last.tokens, first: first.ms + last.first, ms: first.ms + last.ms, cut: true};
}
const saved = () => existsSync(file) ? readFileSync(file, 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse) : [];
const keyOf = (way, question, round) => JSON.stringify([model, way, ...(way === 'think' ? [BUDGET] : []), question, round]);
for (let round = 1; round <= rounds; round++) for (const [question] of questions) for (const way of WAYS) {
  const key = keyOf(way, question, round);
  if (!saved().some(r => r.key === key)) appendFileSync(file, `${JSON.stringify({key, ...await answer(way, question)})}\n`);
}

const plain = text => text.replace(/[*`$\\]|\\text/g, '').replace(/(\d),(?=\d{3}\b)/g, '$1');
function right(text, expected) {
  const line = [...plain(text).matchAll(/(?:answer|答え|回答)\s*[:：]\s*([^\n]+)/gi)].at(-1)?.[1] ?? '';
  const want = /^\d+\.\d0$/.test(expected) ? `${expected.replace(/\.?0+$/, '').replace('.', '\\.')}(?:\\.0+|0)?` : /^\d+$/.test(expected) ? `${expected}(?:\\.0+)?` : expected.replace('.', '\\.');
  return new RegExp(`(?<![\\w.,-])${want.replace(/ /g, '')}(?![\\w-]|[.,]\\d)`, 'i').test(line.replace(/,\s+/g, ','));
}
const answers = new Map(saved().map(r => [r.key, r])), middle = list => list.sort((a, b) => a - b)[list.length >> 1];
for (const way of WAYS) {
  const all = questions.flatMap(([question, expected]) => Array.from({length: rounds}, (_, i) => ({question, expected, ...answers.get(keyOf(way, question, i + 1))})));
  const wrong = all.filter(a => !right(a.text, a.expected));
  console.log(`${way}: ${all.length - wrong.length} of ${all.length} right; middle: ${Math.round(middle(all.map(a => a.first ?? a.ms)) / 1000)} s to the first word, ${Math.round(middle(all.map(a => a.ms)) / 1000)} s in all, ${middle(all.map(a => a.tokens))} tokens; reasoning cut off ${all.filter(a => a.cut).length} times`);
  for (const a of wrong) console.log(`  wrong: ${a.question.slice(0, 60).replace(/\n/g, ' ')} (expected ${a.expected}): ${process.env.SHOW ? `\n${a.text}\n` : a.text.trim().split('\n').at(-1).slice(0, 80)}`);
}
console.log('harddone');
