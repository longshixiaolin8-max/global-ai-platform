// The answers that are being written, and for a while how each of them ended. A lost connection does not stop an answer: the customer
// pays for all of it, and phones close connections whenever another app is opened. Only the person who asked can stop it.
const KEPT_MS = 10 * 60_000, MAX_STOPS = 1000;

export class RunningAnswers {
  #all = new Map(); // `${user id}:${request id}` -> {at, stop, conversationId, question, watched, event, done}
  #stops = new Map(); // a stop can arrive before the message it is for
  #closing = false;

  #forget(now) {
    for (const [key, {at, event}] of this.#all) if (event && now - at > KEPT_MS) this.#all.delete(key);
    for (const [key, at] of this.#stops) if (now - at > KEPT_MS || this.#stops.size > MAX_STOPS) this.#stops.delete(key);
  }

  /** Null: there is one with this id already. `res` is only watched, never closed. */
  begin(userId, requestId, conversationId, res, now = Date.now()) {
    this.#forget(now);
    const key = `${userId}:${requestId}`, stop = new AbortController();
    if (this.#all.has(key)) return null;
    let finished;
    const running = {at: now, stop, conversationId, question: null, watched: !res.destroyed, event: null, done: new Promise(resolve => { finished = resolve; })};
    this.#all.set(key, running);
    if (this.#stops.delete(key)) stop.abort();
    res.on('close', () => { running.watched = false; if (this.#closing) stop.abort(); });
    /** event: the last line of the answer, {type: 'done' | 'error', ...}. */
    running.end = event => { running.event ??= event; running.question = null; running.at = Date.now(); finished(); };
    return running;
  }

  stop(userId, requestId, now = Date.now()) {
    const key = `${userId}:${requestId}`, running = this.#all.get(key);
    if (running) running.stop.abort(); else { this.#forget(now); this.#stops.set(key, now); }
  }

  /** For a chat that is deleted while an answer is written. */
  stopInChat(conversationId) {
    for (const running of this.#all.values()) if (!running.event && running.conversationId === conversationId) running.stop.abort();
  }

  /** {type: 'running'}, how it ended, or null if nothing is known of it. */
  state(userId, requestId) {
    const running = this.#all.get(`${userId}:${requestId}`);
    return running ? running.event ?? {type: 'running'} : null;
  }

  /** {requestId, question} of the answer that is being written in this chat, or null. question is null if it is in the chat already. */
  inChat(userId, conversationId) {
    for (const [key, running] of this.#all) if (!running.event && running.asked && running.conversationId === conversationId && key.startsWith(`${userId}:`))
      return {requestId: key.slice(userId.length + 1), question: running.question};
    return null;
  }

  /** Before the server closes: ends those that nobody is connected to, because nothing else would wait for them. */
  async close() {
    this.#closing = true;
    await Promise.all([...this.#all.values()].filter(r => !r.event && !r.watched).map(r => { r.stop.abort(); return r.done; }));
  }
}
