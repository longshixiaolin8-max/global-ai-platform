// Writes the rest of an answer that was cut off. Most models go on when the unfinished answer is the last message.
// Others (Gemma 3 in Ollama) start a new message then, and some cloud providers refuse such a chat.
// They are asked to write the unfinished line once more and to go on; what is there already is cut off by the program,
// so that both parts fit together (docs/EXPERIMENTS.md, 0.58.0 and 0.59.0).
import {chatWithResults} from './calculator.mjs';
import {estimateTokens} from './local-ai.mjs';

const MAX_LINE = 160, MIN_LINE = 8; // one short word could be found in the wrong place
const FORM = /[\s*_`|]/; // spaces and signs that only shape the text may differ
const ENOUGH = 0.8; // a model may correct the last word or two of its line

const request = line => `Your last message was cut off in this line:\n${line}\n\nWrite this line again in full, then the rest of the message. Do not write anything that comes before this line, and do not comment.`;
/** What the request takes on top of the unfinished answer. */
export const restTokens = answer => estimateTokens(request(unfinishedLine(answer)));

export async function* writeRest(ai, options, question, answer) {
  if (await ai.continues(options.model, options.signal)) return yield* chatWithResults(ai, options, question, answer);
  yield* onlyRest(ai.chat({...options, messages: restMessages(options.messages, answer)}), answer);
}

/** The chat that asks for the unfinished line once more and for the rest. */
export const restMessages = (messages, answer) => [...messages, {role: 'assistant', content: answer}, {role: 'user', content: request(unfinishedLine(answer))}];

/** What the reply to restMessages() adds. With `keepAll`, a reply without the line is not refused but added as a new paragraph. */
export async function* onlyRest(reply, answer, {keepAll = false} = {}) {
  const line = unfinishedLine(answer);
  const last = line.split('\n').at(-1);
  let held = '', joined = false, before = null, atSpace = /\s$/.test(answer);
  for await (const part of reply) {
    let {text = ''} = part;
    if (!joined) {
      held += text;
      // A model that begins with an earlier line, such as the head of the table, is likely to come to the unfinished one.
      if (before === null && held.trimStart().includes('\n')) {
        const first = bare(held.trimStart().split('\n')[0]);
        before = first && answer.split('\n').some(l => bare(l) === first) ? Math.min(answer.length, 20_000) : 0;
      }
      let rest = afterLine(line, held, Boolean(part.done), before ?? 0);
      if (rest === undefined) continue; // not known yet
      // Of a short line and the one before it, a model may write only the short one: "4. **Remove the wheel**".
      if (rest === null && last !== line && letters(last) > 1) rest = afterLine(last, held, true);
      // It may leave out the beginning of the line: the number of a list item, or the first half of a long sentence.
      if (rest === null) {
        const begin = bare(held).slice(0, MIN_LINE).toLowerCase(), at = begin.length === MIN_LINE ? bare(line).toLowerCase().indexOf(begin) : -1;
        if (at > 0) rest = afterLine(bare(line).slice(at) + line.match(/[*_`|]*$/)[0], held, true);
      }
      if (rest === null && !keepAll) throw new Error('The model did not go on with its answer');
      rest ??= held.trim() && `\n\n${held.trimStart()}`;
      joined = true;
      text = rest;
    }
    if (atSpace) text = text.trimStart();
    if (text) { atSpace = false; yield {text}; }
    if (part.done) yield part;
  }
}

const bare = text => text.split('').filter(c => !FORM.test(c)).join(''), letters = text => bare(text).length;

/** The last line with words; of a long paragraph only its last sentence. */
export function unfinishedLine(answer) {
  const lines = answer.trimEnd().split('\n');
  let line = lines.pop().trim();
  while (lines.length && line.length <= MAX_LINE && letters(line) < MIN_LINE) line = `${lines.pop().trim()}\n${line}`.trim();
  if (line.length <= MAX_LINE) return line;
  const sentence = line.slice(-MAX_LINE).match(/(?:[.!?]\s+|[。！？])((?:(?![.!?]\s|[。！？])[^]){12,})$/u)?.[1];
  return (sentence ?? line.slice(-MAX_LINE).replace(/^\S{0,20}\s/, '')).toWellFormed();
}

/** What `text` says after `line`: undefined if more text is needed to know, null if the line is not there. `before`: characters that may come first. */
export function afterLine(line, text, complete = false, before = 0) {
  // A code fence or a word such as "Sure:" may stand in the lines before.
  const starts = [0, ...[...text.matchAll(/\n/g)].map(m => m.index + 1)].slice(0, before ? Infinity : 4);
  let waiting = false;
  search: for (const start of starts) {
    let i = 0, j = start, same = 0;
    for (;;) {
      while (i < line.length && FORM.test(line[i])) i++;
      if (i === line.length) {
        // The signs at the end of the line, such as "**", are there already.
        const signs = line.match(/[*_`|]*$/)[0], rest = text.slice(j), first = rest.trimStart();
        if (!signs) return rest;
        if (!complete && first.length < signs.length && signs.startsWith(first)) { waiting = true; continue search; }
        return first.startsWith(signs) ? first.slice(signs.length) : rest;
      }
      while (j < text.length && FORM.test(text[j])) j++;
      if (j === text.length) { waiting = true; break; }
      if (line[i].toLowerCase() !== text[j].toLowerCase()) break;
      i++; j++; same++;
    }
    if (j < text.length && same >= letters(line) * ENOUGH) return text.slice(j);
  }
  if (complete) return null;
  return waiting || (before || starts.length < 4) && text.length < line.length + before + 200 ? undefined : null;
}
