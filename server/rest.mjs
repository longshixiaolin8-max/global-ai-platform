// Writes the rest of an answer that was cut off. Most models go on when the unfinished answer is the last message.
// Others (Gemma 3 in Ollama) start a new message then. They are asked to write the unfinished line once more and to go on;
// what is there already is cut off by the program, so that both parts fit together (docs/EXPERIMENTS.md, 0.58.0).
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
  const line = unfinishedLine(answer), messages = [...options.messages, {role: 'assistant', content: answer}, {role: 'user', content: request(line)}];
  const last = line.split('\n').at(-1);
  let held = '', joined = false, atSpace = /\s$/.test(answer);
  for await (const part of ai.chat({...options, messages})) {
    let {text = ''} = part;
    if (!joined) {
      held += text;
      let rest = afterLine(line, held, Boolean(part.done));
      if (rest === undefined) continue; // not known yet
      // Of a short line and the one before it, a model may write only the short one: "4. **Remove the wheel**".
      if (rest === null && last !== line && letters(last) > 1) rest = afterLine(last, held, true);
      if (rest === null) throw new Error('The model did not go on with its answer');
      joined = true;
      text = rest;
    }
    if (atSpace) text = text.trimStart();
    if (text) { atSpace = false; yield {text}; }
    if (part.done) yield part;
  }
}

const letters = text => text.split('').filter(c => !FORM.test(c)).length;

/** The last line with words; of a long paragraph only its last sentence. */
export function unfinishedLine(answer) {
  const lines = answer.trimEnd().split('\n');
  let line = lines.pop().trim();
  while (lines.length && letters(line) < MIN_LINE) line = `${lines.pop().trim()}\n${line}`.trim();
  if (line.length <= MAX_LINE) return line;
  const sentence = line.slice(-MAX_LINE).match(/(?:[.!?]\s+|[。！？])((?:(?![.!?]\s|[。！？])[^]){12,})$/u)?.[1];
  return (sentence ?? line.slice(-MAX_LINE).replace(/^\S{0,20}\s/, '')).toWellFormed();
}

/** What `text` says after `line`: undefined if more text is needed to know, null if the line is not there. */
export function afterLine(line, text, complete = false) {
  // A code fence or a word such as "Sure:" may stand in the lines before.
  const starts = [0, ...[...text.matchAll(/\n/g)].map(m => m.index + 1)].slice(0, 4);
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
      if (line[i] !== text[j]) break;
      i++; j++; same++;
    }
    if (j < text.length && same >= letters(line) * ENOUGH) return text.slice(j);
  }
  if (complete) return null;
  return waiting || starts.length < 4 && text.length < line.length + 200 ? undefined : null;
}
