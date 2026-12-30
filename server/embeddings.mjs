// Search by meaning: a small local model turns each passage into a vector once, in the background.
// Optional. Without the model, or until a passage is ready, search uses its words alone.
const BATCH = 8;
const RETRY_MS = 60_000;
const QUERY_TIMEOUT_MS = 15_000;
/** Lowest similarity that counts as a match, measured for this model (see TEST_REPORT.md). */
export const MIN_SIMILARITY = 0.42;
/** Below this, a passage that shares words with the question is about something else. */
export const UNRELATED = 0.32;

// The wording comes from the model's own instructions; it separates questions from documents.
const queryText = question => `task: search result | query: ${question.slice(0, 2000)}`;
const passageText = ({name, content}) => `title: ${name} | text: ${content.trim()}`;

/** One signed byte per dimension: a quarter of the size, with the same measured results. */
export function pack(values) {
  if (!Array.isArray(values) || !values.length || !values.every(Number.isFinite)) throw new Error('The model returned no usable vector');
  const largest = values.reduce((m, v) => Math.max(m, Math.abs(v)), 0) || 1;
  return Int8Array.from(values, v => Math.round(v / largest * 127));
}

export function similarity(a, b) {
  if (a.length !== b.length) return 0; // made by another version of the model
  let dot = 0, aa = 0, bb = 0;
  for (let i = 0; i < a.length; i++) { dot += a[i] * b[i]; aa += a[i] * a[i]; bb += b[i] * b[i]; }
  return aa && bb ? dot / Math.sqrt(aa * bb) : 0;
}

export class Embeddings {
  #db; #ai; #log; #busy; #timer = null; #running = null; #again = false; #stop = new AbortController();

  /** busy(): true while someone waits for an answer, so that indexing does not slow it down. */
  constructor({db, ai, log = console.error, busy = () => false}) {
    this.#db = db; this.#ai = ai; this.#log = log; this.#busy = busy;
  }

  /** The vector of a question, or null when search has to work without it. */
  async query(question, signal) {
    if (!question.trim()) return null;
    const limit = new AbortController(), abort = () => limit.abort();
    const timer = setTimeout(abort, QUERY_TIMEOUT_MS);
    signal?.addEventListener('abort', abort, {once: true});
    try {
      const model = await this.#ai.embeddingModel();
      return model && pack((await this.#ai.embed({model, input: [queryText(question)], signal: limit.signal}))[0]);
    } catch (error) {
      if (!signal?.aborted) this.#log(error);
      return null;
    } finally { clearTimeout(timer); signal?.removeEventListener('abort', abort); }
  }

  /** Yields [item, vector] for each {content}. Stops early after a while; the rest can be asked for next time. */
  async *passages(items) {
    const model = items.length ? await this.#ai.embeddingModel() : null;
    if (!model) return;
    const limit = new AbortController(), timer = setTimeout(() => limit.abort(), QUERY_TIMEOUT_MS);
    try {
      for (let i = 0; i < items.length; i += BATCH) {
        const batch = items.slice(i, i + BATCH);
        const vectors = await this.#ai.embed({model, signal: limit.signal, input: batch.map(({content}) => passageText({name: 'none', content}))});
        for (const [n, item] of batch.entries()) yield [item, pack(vectors[n])];
      }
    } finally { clearTimeout(timer); }
  }

  /** Prepares every passage that has no vector yet. Safe to call at any time. */
  start() {
    if (this.#stop.signal.aborted) return;
    if (this.#running) { this.#again = true; return; }
    clearTimeout(this.#timer);
    this.#running = this.#run().catch(error => {
      if (this.#stop.signal.aborted) return;
      this.#log(error);
      return true;
    }).then(retry => {
      this.#running = null;
      if (this.#stop.signal.aborted) return;
      if (this.#again) { this.#again = false; this.start(); }
      else if (retry) this.#timer = setTimeout(() => this.start(), RETRY_MS).unref();
    });
  }

  async stop() {
    this.#stop.abort();
    clearTimeout(this.#timer);
    await this.#running;
  }

  async status(userId) {
    const pending = this.#db.prepare(`SELECT COUNT(*) AS n FROM passages p JOIN documents d ON d.id=p.document_id
      LEFT JOIN passage_vectors v ON v.passage_id=p.id WHERE d.user_id=? AND v.passage_id IS NULL`).get(userId).n;
    return {available: Boolean(await this.#ai.embeddingModel()), pending};
  }

  // Resolves to true when passages are left for later.
  async #run() {
    const {signal} = this.#stop;
    const next = this.#db.prepare(`SELECT p.id, d.name, p.content FROM passages p JOIN documents d ON d.id=p.document_id
      LEFT JOIN passage_vectors v ON v.passage_id=p.id WHERE v.passage_id IS NULL ORDER BY p.id LIMIT ${BATCH}`);
    // The file may be deleted while its text is being read by the model.
    const save = this.#db.prepare('INSERT OR IGNORE INTO passage_vectors SELECT id, ? FROM passages WHERE id=?');
    for (;;) {
      const batch = next.all();
      if (!batch.length) return false;
      while (this.#busy() && !signal.aborted) await new Promise(resolve => setTimeout(resolve, 200));
      signal.throwIfAborted();
      const model = await this.#ai.embeddingModel();
      if (!model) return true;
      const vectors = await this.#ai.embed({model, input: batch.map(passageText), signal});
      signal.throwIfAborted();
      batch.forEach(({id}, i) => save.run(new Uint8Array(pack(vectors[i]).buffer), id));
    }
  }
}
