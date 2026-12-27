// Runs reports in the background of this process, so a page can be closed meanwhile.
// One quota hold covers the whole report and is returned if no report is delivered.
import {randomUUID} from 'node:crypto';
import {tx} from './db.mjs';
import {createCaller, reportMarkdown, writeReport} from './report.mjs';

export const REPORT_UNITS = 10;

export class ReportJobs {
  #db; #ai; #ledger; #knowledge; #timeoutMs; #maxInputTokens; #log; #embeddings;
  #running = new Map(); // user id -> {id, controller, finished}

  constructor({db, ai, ledger, knowledge, embeddings = null, timeoutMs, maxInputTokens, log}) {
    this.#db = db; this.#ai = ai; this.#ledger = ledger; this.#knowledge = knowledge;
    this.#embeddings = embeddings; this.#timeoutMs = timeoutMs; this.#maxInputTokens = maxInputTokens; this.#log = log;
    // Only one server process runs jobs, so anything still "running" died with the last one.
    for (const {id, user_id: userId} of db.prepare("SELECT id, user_id FROM reports WHERE state='running'").all())
      this.#fail(userId, id, 'interrupted');
  }

  start(user, plan, {topic, model, today = null}) {
    if (this.#running.has(user.id)) return {ok: false, reason: 'report_running'};
    const files = this.#knowledge.export(user.id);
    if (!files.length) return {ok: false, reason: 'no_files'};
    const id = randomUUID();
    const hold = this.#ledger.reserve({accountId: user.id, requestId: id, units: REPORT_UNITS, maxCostMicroUsd: 0,
      plan, ttlMs: this.#timeoutMs + 60_000});
    if (!hold.ok) return hold;
    this.#ledger.markDispatched(user.id, id);
    this.#db.prepare("INSERT INTO reports (id,user_id,topic,model,state,created_at) VALUES (?,?,?,?,'running',?)")
      .run(id, user.id, topic, model, Date.now());
    const job = {id, controller: new AbortController()};
    this.#running.set(user.id, job);
    job.finished = this.#run(user.id, job, {topic, model, today, files}).finally(() => this.#running.delete(user.id));
    return {ok: true, id};
  }

  async #run(userId, {id, controller}, {topic, model, today, files}) {
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; controller.abort(); }, this.#timeoutMs);
    try {
      const caller = createCaller(this.#ai, model, controller.signal);
      const saveProgress = this.#db.prepare('UPDATE reports SET progress=? WHERE id=?');
      const result = await writeReport({caller, topic,
        today, files, maxOutlineTokens: Math.floor(this.#maxInputTokens / 2),
        maxPassageTokens: Math.floor(this.#maxInputTokens / 2),
        search: async (question, options) => this.#knowledge.search(userId, question,
          {...options, vector: await this.#embeddings?.query(question, controller.signal)}),
        locate: ({name, line}) => this.#knowledge.passageAtLine(userId, name, line),
        onProgress: progress => saveProgress.run(JSON.stringify(progress), id)});
      controller.signal.throwIfAborted();
      if (!result.sections.some(s => s.claims.length)) return this.#fail(userId, id, result.periods ? 'nothing_in_time' : 'nothing_confirmed');
      tx(this.#db, () => {
        this.#ledger.settle(userId, id, {actualCostMicroUsd: 0,
          inputTokens: result.stats.inputTokens, outputTokens: result.stats.outputTokens});
        this.#db.prepare("UPDATE reports SET state='done', progress=NULL, result=?, finished_at=? WHERE id=?")
          .run(JSON.stringify(result), Date.now(), id);
      });
    } catch (error) {
      if (!controller.signal.aborted) this.#log(error);
      this.#fail(userId, id, timedOut ? 'timeout' : controller.signal.aborted ? 'cancelled' : 'model_failed');
    } finally { clearTimeout(timer); }
  }

  #fail(userId, id, reason) {
    tx(this.#db, () => {
      this.#ledger.cancel(userId, id);
      this.#db.prepare("UPDATE reports SET state='failed', progress=NULL, error=?, finished_at=? WHERE id=?")
        .run(reason, Date.now(), id);
    });
  }

  list(userId) {
    return this.#db.prepare(`SELECT id, topic, state, created_at AS createdAt FROM reports
      WHERE user_id=? ORDER BY created_at DESC, id LIMIT 100`).all(userId);
  }

  get(userId, id) {
    const row = this.#db.prepare(`SELECT id, topic, model, state, progress, result, error, created_at AS createdAt,
      finished_at AS finishedAt FROM reports WHERE id=? AND user_id=?`).get(id, userId);
    return row ? {...row, ...(row.state === 'running' && {seconds: Math.round((Date.now() - row.createdAt) / 1000)}), progress: row.progress && JSON.parse(row.progress), result: row.result && JSON.parse(row.result)} : null;
  }

  markdown(userId, id) {
    const report = this.get(userId, id);
    return report?.result ? reportMarkdown(report.result, report) : null;
  }

  export(userId) {
    return this.list(userId).filter(r => r.state === 'done').map(({id, topic}) => ({topic, markdown: this.markdown(userId, id)}));
  }

  /** Stops a running report, or deletes a finished one. */
  async remove(userId, id) {
    const job = this.#running.get(userId);
    if (job?.id === id) { job.controller.abort(); await job.finished; return true; }
    return this.#db.prepare('DELETE FROM reports WHERE id=? AND user_id=?').run(id, userId).changes === 1;
  }

  async stopFor(userId) {
    const job = this.#running.get(userId);
    if (job) { job.controller.abort(); await job.finished; }
  }

  async stopAll() {
    await Promise.all([...this.#running.keys()].map(userId => this.stopFor(userId)));
  }
}
