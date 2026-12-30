// The Messages API of Anthropic, for CloudAI: how a request is written and how its streamed answer is read.
// https://platform.claude.com/docs/en/build-with-claude/streaming (read on 2026-12-28; not yet tried with the real service)
import {MAX_ANSWER_CHARS, sseData} from './local-ai.mjs';

const VERSION = '2026-10-21';
const STOPS = {end_turn: 'stop', stop_sequence: 'stop', max_tokens: 'length', model_context_window_exceeded: 'length'};
/** Declined for one of these reasons before any output, a request is not billed (docs/PAID_AI.md). */
const FREE_REFUSALS = new Set(['cyber', 'cryptanalysis', 'general_harms', null]);
const count = v => Number.isSafeInteger(v) && v >= 0 ? v : null;

/** Keeps everything up to this message for 5 minutes. https://platform.claude.com/docs/en/build-with-claude/prompt-caching */
const inCache = ({cache, ...m}) => cache ? {...m, content: [{type: 'text', text: m.content, cache_control: {type: 'ephemeral'}}]} : m;

export function messageRequest(key, model, messages, maxTokens) {
  const system = messages.filter(m => m.role === 'system').map(m => m.content).join('\n\n');
  return {headers: {'x-api-key': key, 'anthropic-version': VERSION}, body: {
    model: model.id, max_tokens: maxTokens, stream: true, ...(system && {system}), messages: messages.filter(m => m.role !== 'system').map(inCache),
    ...(model.thinking === false && {thinking: {type: 'disabled'}}), ...(model.effort && {output_config: {effort: model.effort}}),
  }};
}

/** Same events as readCompletion(). onInput: gets the tokens of the input as soon as they are known, before the answer. finishReason 'refusal': the provider's safety check stopped the answer; free: that is not billed. */
export async function* readMessage(response, signal, onInput = () => {}) {
  let begun = false, finishReason = null, category, length = 0;
  const usage = {};
  // input_tokens are only those that were neither read from the cache nor written to it.
  const input = () => {
    const cacheWriteTokens = count(usage.cache_creation_input_tokens) ?? 0, cacheReadTokens = count(usage.cache_read_input_tokens) ?? 0;
    return {inputTokens: count(usage.input_tokens) === null ? null : usage.input_tokens + cacheWriteTokens + cacheReadTokens, cacheWriteTokens, cacheReadTokens};
  };
  for await (const data of sseData(response.body, signal)) {
    const event = JSON.parse(data);
    // Too much traffic can also be reported here. Before the answer has begun, that is the same as a refused request.
    if (event.type === 'error') throw Object.assign(new Error('The model server reported an error'), !begun && {refused: true});
    if (event.type === 'message_start') {
      begun = true;
      Object.assign(usage, event.message?.usage, {output_tokens: null}); // the output is only known at the end
      onInput(input());
    } else if (event.type === 'content_block_delta' && event.delta?.type === 'text_delta' && event.delta.text) {
      length += event.delta.text.length;
      yield {text: event.delta.text};
      if (length > MAX_ANSWER_CHARS) { finishReason = 'length'; usage.output_tokens = null; break; }
    } else if (event.type === 'message_delta') {
      Object.assign(usage, event.usage); // totals, not additions
      const {stop_reason: reason, stop_details: details} = event.delta ?? {};
      if (reason) { finishReason = STOPS[reason] ?? reason; category = details?.category; }
    } else if (event.type === 'message_stop') break;
  }
  if (!finishReason) throw new Error('The model stream ended early');
  const outputTokens = count(usage.output_tokens);
  yield {done: true, finishReason, firstToken: null, ...input(), outputTokens,
    ...(finishReason === 'refusal' && outputTokens === 0 && FREE_REFUSALS.has(category) && {free: true})};
}
