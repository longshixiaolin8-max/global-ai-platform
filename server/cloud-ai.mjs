// Client for one billable cloud API: an OpenAI-compatible one, or the Messages API of Anthropic. It is only created when the operator
// configures it, and app.mjs calls it only while money is held in the ledger for that request.
import {readMessage, messageRequest} from './anthropic.mjs';
import {readCompletion} from './local-ai.mjs';

const LOOPBACK = new Set(['127.0.0.1', 'localhost', '[::1]']);
/** The connection was never made, so nothing was sent that could cost something. */
const NOT_SENT = new Set(['ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN', 'UND_ERR_CONNECT_TIMEOUT']);
export const BYTES_PER_TOKEN = 4; // what estimateTokens() counts as one token has at most this many bytes, apart from very short messages
// A short message with its instructions, and an answer of a few hundred words. An assumption, not a measurement of customers.
const SHORT = {input: 1000, output: 500};
/** Added to a short limit for a model that thinks before it answers, because its thoughts count as part of the answer. An assumption, not a measurement. */
const THINKING_TOKENS = 1000;
const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'];
const positive = v => Number.isSafeInteger(v) && v > 0;
/** Dollars per million tokens is the same number as micro-dollars per token. */
const price = v => typeof v === 'number' && Number.isFinite(v) && v > 0 && v < 10_000;

/** Tokens a provider reads again from its cache cost less, and writing them there can cost more. Without these prices they count in full. */
const CACHE_PRICES = ['cacheReadUsdPerMillion', 'cacheWriteUsdPerMillion'];

/** Some models cost more for the whole request when its input is long. */
const prices = (model, inputTokens) => model.longPrompt && inputTokens > model.longPrompt.overTokens ? model.longPrompt : model;

export class CloudAI {
  #url; #key; #maxTokensField; #models; #messagesApi;

  /** config.models: [{id, name, inputUsdPerMillion, outputUsdPerMillion, contextTokens, maxAnswerTokens, reports, tables, helper, longPrompt: {overTokens, inputUsdPerMillion, outputUsdPerMillion}}]
   *  cacheReadUsdPerMillion and cacheWriteUsdPerMillion, there and in longPrompt: the prices of the provider's cache. With "anthropic" the app then asks for it.
   *  helper: true for one cheap model that chooses skills, whichever model answers.
   *  config.api: 'openai' (compatible) or 'anthropic'; only there a model can have thinking: false and effort. */
  constructor({url, models, api = 'openai', maxTokensField = 'max_tokens'}, key) {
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
    if (!['openai', 'anthropic'].includes(api)) throw new Error('Unknown api: use "openai" or "anthropic"');
    this.#messagesApi = api === 'anthropic';
    for (const m of models) {
      const long = m.longPrompt;
      if (long !== undefined && !(positive(long?.overTokens) && price(long.inputUsdPerMillion) && price(long.outputUsdPerMillion) &&
          long.inputUsdPerMillion >= m.inputUsdPerMillion && long.outputUsdPerMillion >= m.outputUsdPerMillion))
        throw new Error(`${m.id}: longPrompt needs overTokens and both prices, which are not lower than the normal ones`);
      for (const p of [m, ...(long ? [long] : [])]) {
        const [read, write] = CACHE_PRICES.map(key => p[key]);
        if (CACHE_PRICES.some(key => (p[key] === undefined) !== (m[key] === undefined))) throw new Error(`${m.id}: longPrompt needs the same cache prices as the model`);
        if ((read !== undefined && !(price(read) && read <= p.inputUsdPerMillion)) || (write !== undefined && !(price(write) && write >= p.inputUsdPerMillion)))
          throw new Error(`${m.id}: reading from the cache cannot cost more than normal input, and writing to it cannot cost less`);
        // Others keep a cache without being asked, so only their discount counts.
        if (this.#messagesApi ? (read === undefined) !== (write === undefined) : write !== undefined)
          throw new Error(`${m.id}: "anthropic" needs both cache prices, any other api only cacheReadUsdPerMillion`);
      }
      if (!this.#messagesApi && (m.thinking !== undefined || m.effort !== undefined)) throw new Error(`${m.id}: thinking and effort need "api": "anthropic"`);
      if (![undefined, false].includes(m.thinking)) throw new Error(`${m.id}: thinking can only be false, or left out`);
      if (m.effort !== undefined && !(m.thinking === false ? EFFORTS.slice(0, 3) : EFFORTS).includes(m.effort)) throw new Error(`${m.id}: this effort is not possible`);
      if (this.#messagesApi && m.reports === true && m.thinking !== false) throw new Error(`${m.id}: reports need "thinking": false, because they ask for answers of one word`);
    }
    const helpers = models.filter(m => m.helper !== undefined);
    if (helpers.length > 1 || helpers.some(m => m.helper !== true)) throw new Error('Only one model can have "helper": true');
    if (this.#messagesApi && helpers.some(m => m.thinking !== false)) throw new Error(`${helpers[0].id}: helper needs "thinking": false, because it gives answers of a few words`);
    this.#url = `${base.href.replace(/\/$/, '')}/${this.#messagesApi ? 'messages' : 'chat/completions'}`;
    this.#key = key.trim();
    this.#maxTokensField = maxTokensField;
    this.#models = new Map(models.map(m => [`cloud:${m.id}`, {...m}]));
  }

  models() { return [...this.#models].map(([id, {name}]) => ({id, name})); }
  model(id) { return this.#models.get(id) ?? null; }
  /** The model for small tasks next to an answer, or null. */
  helper() { return [...this.#models.values()].find(m => m.helper) ?? null; }

  #limit(model, maxTokens = model.maxAnswerTokens) {
    return this.#messagesApi && model.thinking !== false ? Math.min(maxTokens + THINKING_TOKENS, model.maxAnswerTokens) : maxTokens;
  }

  /** Whether the app has to ask for the provider's cache, by `cache: true` on the last message that is to be kept in it. */
  asksForCache(model) { return model.cacheWriteUsdPerMillion !== undefined; }

  /** The most this request can cost. Text never has more tokens than UTF-8 bytes. */
  maxCost(model, messages, maxTokens) {
    const size = list => list.reduce((n, m) => n + Buffer.byteLength(m.content) + 32, 64);
    const input = size(messages), kept = messages.findLastIndex(m => m.cache) + 1, price = prices(model, input);
    const writing = kept ? size(messages.slice(0, kept)) * (price.cacheWriteUsdPerMillion - price.inputUsdPerMillion) : 0;
    return Math.ceil(input * price.inputUsdPerMillion + writing + this.#limit(model, maxTokens) * price.outputUsdPerMillion);
  }

  /** The most tokens, as estimateTokens() counts them, that a request may send so that it costs no more than this. */
  affordableInput(model, microUsd) {
    const at = price => Math.floor((microUsd - model.maxAnswerTokens * price.outputUsdPerMillion) / price.inputUsdPerMillion / BYTES_PER_TOKEN);
    if (!model.longPrompt) return at(model);
    const short = Math.floor(model.longPrompt.overTokens * 0.9 / BYTES_PER_TOKEN); // the rest is for what maxCost() adds for each message
    return at(model) <= short ? at(model) : Math.max(short, at(model.longPrompt));
  }

  /** The most that a message in the longest chat can cost. */
  highestCost(model) {
    const input = (model.contextTokens - model.maxAnswerTokens) * BYTES_PER_TOKEN, price = prices(model, input);
    return Math.ceil(input * price.inputUsdPerMillion + model.maxAnswerTokens * price.outputUsdPerMillion);
  }

  /** About how many messages an amount pays for: short ones at the start of a chat, and ones in the longest chat a model takes. Rounded down to two digits. */
  messagesFor(model, microUsd) {
    const {inputUsdPerMillion: input, outputUsdPerMillion: output, contextTokens, maxAnswerTokens} = model;
    const round = n => { const step = 10 ** Math.max(0, Math.floor(Math.log10(Math.max(1, n))) - 1); return Math.max(0, Math.floor(n / step) * step); };
    // The highest possible cost of a message must still be there when it is sent, so the last credit cannot be used in a long chat.
    const most = this.cost(model, {inputTokens: contextTokens - maxAnswerTokens, outputTokens: maxAnswerTokens});
    const longest = Math.floor((microUsd - this.highestCost(model)) / most) + 1;
    return {short: round(Math.floor(microUsd / (SHORT.input * input + SHORT.output * output))), longest: round(longest)};
  }

  /** How many short messages a small amount pays for: the highest possible cost of the last one must still be there when it is sent. */
  shortMessages({inputUsdPerMillion: input, outputUsdPerMillion: output, maxAnswerTokens}, microUsd) {
    const hold = SHORT.input * BYTES_PER_TOKEN * input + maxAnswerTokens * output;
    return microUsd < hold ? 0 : Math.floor((microUsd - hold) / (SHORT.input * input + SHORT.output * output)) + 1;
  }

  /** Null when the provider did not report usage. inputTokens: all of them, also those read from the cache or written to it. */
  cost(model, {inputTokens, outputTokens, cacheReadTokens = 0, cacheWriteTokens = 0, free} = {}) {
    if (free) return 0;
    if (inputTokens == null || outputTokens == null) return null;
    const price = prices(model, inputTokens);
    const {inputUsdPerMillion: full, cacheReadUsdPerMillion: read = full, cacheWriteUsdPerMillion: write = full} = price;
    return Math.ceil((inputTokens - cacheReadTokens - cacheWriteTokens) * full + cacheReadTokens * read + cacheWriteTokens * write + outputTokens * price.outputUsdPerMillion);
  }

  /** The most a request can have cost whose real use was not fully reported. Never above what was held for it. input: what onInput got, if anything. */
  mostCost(model, input, heldMicroUsd, maxTokens) {
    return Math.min(heldMicroUsd, this.cost(model, {...input, outputTokens: this.#limit(model, maxTokens)}) ?? heldMicroUsd);
  }

  /** Same events as LocalAI.chat(). onInput: may get {inputTokens} and what of them was in the cache before the answer begins. An error with `refused` means that no answer was started. */
  async *chat({model, messages, signal, maxTokens, onInput}) {
    const limit = this.#limit(model, maxTokens), request = this.#messagesApi ? messageRequest(this.#key, model, messages, limit) : {
      headers: {authorization: `Bearer ${this.#key}`},
      body: {model: model.id, messages, stream: true, [this.#maxTokensField]: limit, stream_options: {include_usage: true}},
    };
    const response = await fetch(this.#url, {
      method: 'POST', redirect: 'error', signal,
      headers: {'content-type': 'application/json', ...request.headers},
      body: JSON.stringify(request.body),
    }).catch(error => { throw NOT_SENT.has(error.cause?.code) ? Object.assign(error, {refused: true}) : error; });
    if (!response.ok) {
      await response.body?.cancel();
      throw Object.assign(new Error(`Cloud AI returned HTTP ${response.status}`), {refused: true});
    }
    yield* (this.#messagesApi ? readMessage : readCompletion)(response, signal, onInput);
  }
}
