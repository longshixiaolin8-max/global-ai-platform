// Client for a model server on this machine (Ollama, llama.cpp, LM Studio and
// others expose the same OpenAI-compatible API). Non-loopback addresses are
// refused, so this code path cannot reach a billable cloud API.
const LOOPBACK = new Set(['127.0.0.1', 'localhost', '[::1]']);
// Ollama proxies "-cloud" models to a remote, account-metered service.
const REMOTE_MODEL = /[:-]cloud$/i;
// These only turn text into vectors, so they cannot answer in a chat.
const EMBEDDING_MODEL = /embed|minilm|(?:^|[/-])bge-/i;
// The one model whose match limit has been measured (embeddings.mjs).
const SEARCH_MODEL = /^embeddinggemma(?::|$)/;
export const MAX_ANSWER_CHARS = 100_000;

export class LocalAI {
  #base;
  #maxTokens;
  #continues = new Map(); // model -> whether it goes on writing its own unfinished text
  #plainOnly = false; // the server refused the optional fields below
  constructor({url, maxTokens}) {
    const parsed = new URL(url);
    if (parsed.protocol !== 'http:' || !LOOPBACK.has(parsed.hostname) || parsed.username || parsed.password)
      throw new Error('LOCAL_AI_URL must be a plain http:// loopback address');
    this.#base = parsed.origin;
    this.#maxTokens = maxTokens;
  }

  /** The longest answer, in tokens. */
  get maxTokens() { return this.#maxTokens; }

  /** Models that can chat. Returns [] when no local model server is running. */
  async models() { return (await this.#installed()).filter(id => !EMBEDDING_MODEL.test(id)); }

  /** The installed model for search by meaning, or null. */
  async embeddingModel() { return (await this.#installed()).find(id => SEARCH_MODEL.test(id)) ?? null; }

  /** One vector for each input text. */
  async embed({model, input, signal}) {
    const response = await fetch(`${this.#base}/v1/embeddings`, {method: 'POST', redirect: 'error', signal,
      headers: {'content-type': 'application/json'}, body: JSON.stringify({model, input})});
    if (!response.ok) {
      await response.body?.cancel();
      throw new Error(`Local model server returned HTTP ${response.status} for embeddings`);
    }
    const {data} = await response.json();
    if (!Array.isArray(data) || data.length !== input.length) throw new Error('Local model server returned the wrong number of vectors');
    return data.toSorted((a, b) => a.index - b.index).map(d => d.embedding);
  }

  /**
   * Whether a model goes on from its own unfinished text. The server decides that with the model's template: some
   * (Gemma 3 in Ollama) start a new message instead. Asked once for each model, with a few words.
   */
  async continues(model, signal) {
    if (!this.#continues.has(model)) {
      let text = '';
      for await (const part of this.chat({model, signal, thinking: false, temperature: 0, maxTokens: 6,
        messages: [{role: 'user', content: 'Count to five.'}, {role: 'assistant', content: 'One, two, th'}]})) text += part.text ?? '';
      this.#continues.set(model, /^re/.test(text));
    }
    return this.#continues.get(model);
  }

  async #installed() {
    try {
      const response = await fetch(`${this.#base}/v1/models`, {redirect: 'error', signal: AbortSignal.timeout(3000)});
      if (!response.ok) return [];
      const {data} = await response.json();
      return (Array.isArray(data) ? data : []).map(m => m?.id)
        .filter(id => typeof id === 'string' && id && !REMOTE_MODEL.test(id));
    } catch { return []; }
  }

  /**
   * Yields {text} pieces, then one {done, finishReason, inputTokens, outputTokens, firstToken}.
   * thinking: false stops reasoning models from spending a short answer on their reasoning.
   * likelihoods: true asks for firstToken, [{token, logprob}] for the first position, or null.
   */
  async *chat({model, messages, signal, maxTokens = this.#maxTokens, temperature, schema, thinking = true, likelihoods = false}) {
    const optional = {...(!thinking && {reasoning_effort: 'none'}), ...(likelihoods && {logprobs: true, top_logprobs: 10})};
    const post = extra => fetch(`${this.#base}/v1/chat/completions`, {
      method: 'POST', redirect: 'error', signal,
      headers: {'content-type': 'application/json'},
      body: JSON.stringify({model, messages, stream: true, max_tokens: maxTokens, temperature,
        stream_options: {include_usage: true},
        ...(schema && {response_format: {type: 'json_schema', json_schema: {name: 'answer', strict: true, schema}}}), ...extra}),
    });
    let response = await post(this.#plainOnly ? {} : optional);
    if (response.status === 400 && !this.#plainOnly && Object.keys(optional).length) {
      await response.body?.cancel();
      response = await post({});
      if (response.ok) this.#plainOnly = true;
    }
    if (!response.ok) {
      await response.body?.cancel();
      throw new Error(`Local model server returned HTTP ${response.status}`);
    }
    yield* readCompletion(response, signal);
  }
}

/** Reads a streamed OpenAI-compatible answer; see LocalAI.chat() for the events. */
export async function* readCompletion(response, signal) {
  let finishReason = null, usage = null, length = 0, firstToken = null;
  for await (const data of sseData(response.body, signal)) {
    if (data === '[DONE]') break;
    const chunk = JSON.parse(data);
    if (chunk.error) throw new Error('The model server reported an error');
    usage = chunk.usage ?? usage;
    const choice = chunk.choices?.[0];
    finishReason = choice?.finish_reason ?? finishReason;
    const top = choice?.logprobs?.content?.[0]?.top_logprobs;
    if (!firstToken && Array.isArray(top)) firstToken = top;
    const text = choice?.delta?.content;
    if (typeof text === 'string' && text) {
      length += text.length;
      yield {text};
      if (length > MAX_ANSWER_CHARS) { finishReason = 'length'; break; }
    }
  }
  // A stream that just stops is a crashed model server, not a finished answer.
  if (!finishReason) throw new Error('The model stream ended early');
  const count = v => Number.isSafeInteger(v) && v >= 0 ? v : null;
  const inputTokens = count(usage?.prompt_tokens), cached = count(usage?.prompt_tokens_details?.cached_tokens);
  yield {done: true, finishReason, firstToken, inputTokens, outputTokens: count(usage?.completion_tokens),
    ...(cached && cached <= inputTokens && {cacheReadTokens: cached})}; // a part of prompt_tokens
}

/** The data of every server-sent event. */
export async function* sseData(body, signal) {
  const decoder = new TextDecoder(), reader = body.getReader();
  // fetch() only holds its own link to the signal weakly: after a garbage collection
  // an abort can be lost and the model keeps generating. Cancelling here closes the connection.
  const stop = () => { reader.cancel(signal.reason).catch(() => {}); };
  signal?.addEventListener('abort', stop, {once: true});
  let buffer = '';
  try {
    for (;;) {
      signal?.throwIfAborted();
      const {done, value} = await reader.read();
      signal?.throwIfAborted();
      if (done) return;
      buffer += decoder.decode(value, {stream: true});
      let end;
      while ((end = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, end).trimEnd();
        buffer = buffer.slice(end + 1);
        if (line.startsWith('data:')) yield line.slice(5).trim();
      }
    }
  } finally {
    signal?.removeEventListener('abort', stop);
    reader.cancel().catch(() => {});
  }
}

/** Rough and deliberately high: ~4 ASCII chars per token, one token per other character. */
export function estimateTokens(text) {
  let ascii = 0, other = 0;
  for (const c of text) c.codePointAt(0) < 128 ? ascii++ : other++;
  return Math.ceil(ascii / 4) + other + 4;
}
