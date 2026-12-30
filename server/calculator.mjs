// Checks the arithmetic while a local model writes: models set up sums well and state wrong totals. As soon as the
// answer says "50 + 30 = 90", the model is stopped, 80 is put there instead, and the model goes on from the right number.
import {resultFor, wrongSums} from './web/arithmetic.js';

const MOST = 20; // corrections for one answer; each costs a short stop
// What a model writes after "=": [everything, what stands before the number, the number, what follows].
const NUMBER = /^(\s*(?:\*\*)?\s*)([-−]?\s?[$€£¥]?\s?\d(?:[\d.,]*\d)?(?:[ \u00a0\u202f'’]\d{3}(?!\d))*(?:[.,]\d+)?)([^]*)$/;
const BEFORE_NUMBER = /^\s*(?:\*{0,2})\s*[-−]?\s?[$€£¥]?\s?$/;
// The word after the number must be complete, because "= 1.5 hours" and "= 27万円" are no mistakes after minutes and yen.
const COMPLETE = /^(?:[.,]?\s*\n|[.,]\s|\s*[^\s\d.,][^]{0,30}?[\s.,;:!?。、]|[^]{30})/;
// "= 2 + 15" is the next step and not the result.
const GOES_ON = /^\s*(?:[+×÷·−–(]|[-*]\s|[-x*/]\s?[\d$€£(]|\\(?:times|cdot|div))/;

/** Like ai.chat(), but puts the right result where the model writes a wrong one. `answer`: what a continued answer already says. */
export async function* chatWithResults(ai, options, question, answer = '') {
  // Only a model that goes on from its own text can be stopped. Without numbers there is hardly anything to work out.
  const most = options.messages.some(m => m.role !== 'system' && /\d/.test(m.content)) && await ai.continues(options.model, options.signal) ? MOST : 0;
  let text = answer, outputTokens = 0;
  for (let corrected = 0; ; corrected++) {
    let due = corrected < most ? resultFor(text, question) : null, held = '', pieces = 0, right = null; // held: until the number is known
    const messages = text ? [...options.messages, {role: 'assistant', content: text}] : options.messages;
    const left = ai.maxTokens && {maxTokens: Math.max(1, ai.maxTokens - outputTokens)}; // the whole answer keeps its limit
    let afterResult = corrected > 0;
    for await (const part of ai.chat({...options, ...left, messages})) {
      if (!part.done) {
        pieces++; // about one token each; a stopped model does not report its use
        held += part.text;
        if (afterResult && /^[\d.,]+$/.test(held)) continue;
        if (due && undecided(held)) continue;
      }
      if (afterResult) held = held.replace(/^[.,]?\d[\d.,]*/, ''); // digits right there would change the result
      afterResult = false;
      right = due && correction(held, due);
      if (part.done) {
        const rest = right ? right + held.match(NUMBER)[3] : held;
        if (rest) yield {text: rest};
        yield {...part, outputTokens: part.outputTokens == null ? null : outputTokens + part.outputTokens};
        return;
      }
      if (right) break;
      if (!held) continue;
      yield {text: held};
      text += held;
      held = '';
      due = corrected < most ? resultFor(text, question) : null;
    }
    if (!right) return;
    outputTokens += pieces;
    text += right;
    yield {text: right};
  }
}

const undecided = held => {
  if (BEFORE_NUMBER.test(held)) return true;
  const after = held.match(NUMBER)?.[3];
  return after !== undefined && !COMPLETE.test(after);
};

/** What to write instead of a wrong number, or null when there is no number or nothing certainly wrong with it. */
function correction(held, {line, result}) {
  const found = held.match(NUMBER);
  if (!found || GOES_ON.test(found[3]) || wrongSums(line + held).length <= wrongSums(line).length) return null;
  return found[1] + result;
}
