// Client for one billable, OpenAI-compatible cloud API. It is only created when the operator
// configures it, and app.mjs calls it only while money is held in the ledger for that request.
import {readCompletion} from './local-ai.mjs';

const LOOPBACK = new Set(['127.0.0.1', 'localhost', '[::1]']);
/** The connection was never made, so nothing was sent that could cost something. */
const NOT_SENT = new Set(['ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN', 'UND_ERR_CONNECT_TIMEOUT']);
export const BYTES_PER_TOKEN = 4; // what estimateTokens() counts as one token has at most this many bytes, apart from very short messages
// A short message with its instructions, and an answer of a few hundred words. An assumption, not a measurement of customers.
const SHORT = {input: 1000, output: 500};
const positive = v => Number.isSafeInteger(v) && v > 0;
/** Dollars per million tokens is the same number as micro-dollars per token. */
const price = v => typeof v === 'number' && Number.isFinite(v) && v > 0 && v < 10_000;

export class CloudAI {
  #url; #key; #maxTokensField; #models;

  /** config.models: [{id, name, inputUsdPerMillion, outputUsdPerMillion, contextTokens, maxAnswerTokens, reports, tables}] */
  constructor({url, models, maxTokensField = 'max_tokens'}, key) {
    const base = new URL(url);
    if (base.username || base.password || (base.protocol !== 'https:' && !(base.protocol === 'http:' && LOOPBACK.has(base.hostname))))
      throw new Error('The cloud AI url must use https');
    if (typeof key !== 'string' || !key.trim()) throw new Error('The cloud AI key is missing');
    if (!['max_tokens', 'max_completion_tokens'].includes(maxTokensField)) throw new Error('Unknown maxTokensField');
    // Without a known price the cost cannot be held in advance, so nothing starts.
    if (!Array.isArray(models) || !models.length || !models.every(m => typeof m?.id === 'string' && m.id && typeof m.name === 'string' && m.name &&
        price(m.inputUsdPerMillion) && price(m.outputUsdPerMillion) && positive(m.maxAnswerTokens) &&
        positive(m.contextTokens) && m.contextTokens - m.maxAnswerTokens >= 256))
      throw new Error('Every cloud model needs id, name, both prices, contextTokens and maxAnswerTokens');
    this.#url = `${base.href.replace(/\/$/, '')}/chat/completions`;
    this.#key = key.trim();
    this.#maxTokensField = maxTokensField;
    this.#models = new Map(models.map(m => [`cloud:${m.id}`, {...m}]));
  }

  models() { return [...this.#models].map(([id, {name}]) => ({id, name})); }
  model(id) { return this.#models.get(id) ?? null; }

  /** The most this request can cost. Text never has more tokens than UTF-8 bytes. */
  maxCost(model, messages, maxTokens = model.maxAnswerTokens) {
    const input = messages.reduce((n, m) => n + Buffer.byteLength(m.content) + 32, 64);
    return Math.ceil(input * model.inputUsdPerMillion + maxTokens * model.outputUsdPerMillion);
  }

  /** The most tokens, as estimateTokens() counts them, that a request may send so that it costs no more than this. */
  affordableInput(model, microUsd) {
    return Math.floor((microUsd - model.maxAnswerTokens * model.outputUsdPerMillion) / model.inputUsdPerMillion / BYTES_PER_TOKEN);
  }

  /** The most that a message in the longest chat can cost. */
  highestCost(model) {
    return Math.ceil((model.contextTokens - model.maxAnswerTokens) * BYTES_PER_TOKEN * model.inputUsdPerMillion + model.maxAnswerTokens * model.outputUsdPerMillion);
  }

  /** About how many messages an amount pays for: short ones at the start of a chat, and ones in the longest chat a model takes. Rounded down to two digits. */
  messagesFor(model, microUsd) {
    const {inputUsdPerMillion: input, outputUsdPerMillion: output, contextTokens, maxAnswerTokens} = model;
    const round = n => { const step = 10 ** Math.max(0, Math.floor(Math.log10(Math.max(1, n))) - 1); return Math.max(0, Math.floor(n / step) * step); };
    // The highest possible cost of a message must still be there when it is sent, so the last credit cannot be used in a long chat.
    const longest = Math.floor((microUsd - this.highestCost(model)) / ((contextTokens - maxAnswerTokens) * input + maxAnswerTokens * output)) + 1;
    return {short: round(Math.floor(microUsd / (SHORT.input * input + SHORT.output * output))), longest: round(longest)};
  }

  /** How many short messages a small amount pays for: the highest possible cost of the last one must still be there when it is sent. */
  shortMessages({inputUsdPerMillion: input, outputUsdPerMillion: output, maxAnswerTokens}, microUsd) {
    const hold = SHORT.input * BYTES_PER_TOKEN * input + maxAnswerTokens * output;
    return microUsd < hold ? 0 : Math.floor((microUsd - hold) / (SHORT.input * input + SHORT.output * output)) + 1;
  }

  /** Null when the provider did not report usage. Cache discounts are ignored, so this is never too low. */
  cost(model, {inputTokens, outputTokens} = {}) {
    if (inputTokens == null || outputTokens == null) return null;
    return Math.ceil(inputTokens * model.inputUsdPerMillion + outputTokens * model.outputUsdPerMillion);
  }

  /** Same events as LocalAI.chat(). An error with `refused` means that no answer was started. */
  async *chat({model, messages, signal, maxTokens = model.maxAnswerTokens}) {
    const response = await fetch(this.#url, {
      method: 'POST', redirect: 'error', signal,
      headers: {'content-type': 'application/json', authorization: `Bearer ${this.#key}`},
      body: JSON.stringify({model: model.id, messages, stream: true, [this.#maxTokensField]: maxTokens,
        stream_options: {include_usage: true}}),
    }).catch(error => { throw NOT_SENT.has(error.cause?.code) ? Object.assign(error, {refused: true}) : error; });
    if (!response.ok) {
      await response.body?.cancel();
      throw Object.assign(new Error(`Cloud AI returned HTTP ${response.status}`), {refused: true});
    }
    yield* readCompletion(response, signal);
  }
}
