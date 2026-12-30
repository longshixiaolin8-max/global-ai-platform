// Runs reports in the background of this process, so a page can be closed meanwhile.
// On this computer's models one quota hold covers the whole report and is returned if no report is delivered.
// With a cloud model every call is paid from the customer's credit instead (paid-calls.mjs).
import {randomUUID} from 'node:crypto';
import {askedBefore, tx} from './db.mjs';
import {paidCalls, reportInputTokens, reportLimit} from './paid-calls.mjs';
import {MAX_FOUND} from './passage-finder.mjs';
import {EVERYWHERE, inScope, scope} from './projects.mjs';
import {BYTES_PER_TOKEN} from './cloud-ai.mjs';
import {estimateTokens} from './local-ai.mjs';
import {findWords, plain} from './word-search.mjs';
import {createCaller, outlineOf, reportMarkdown, writeReport} from './report.mjs';

export const REPORT_UNITS = 10;
const PAID_STOPS = new Set(['report_declined', 'report_cost_limit', 'insufficient_credit', 'paid_usage_disabled', 'platform_limit']);

/** Files with so many characters cannot be shown whole. That is known without reading them, which takes a quarter of a second for a full account. */
const tooLong = (characters, tokens) => characters / BYTES_PER_TOKEN > tokens;

/** The most a report about these files may cost. Short files are shown to the planner line by line, with numbers and names: no later call holds more of them. */
export function reportLimitFor(model, files) {
  const most = reportInputTokens(model) / 2;
  if (tooLong(files.reduce((sum, f) => sum + f.content.length, 0), most)) return reportLimit(model);
  const outline = outlineOf(files, most);
  return outline.complete ? reportLimit(model, estimateTokens(outline.text)) : reportLimit(model);
}

export class ReportJobs {
  #db; #ai; #cloud; #ledger; #knowledge; #timeoutMs; #maxInputTokens; #log; #embeddings; #finder; #findMs;
  #running = new Map(); // user id -> {id, controller, finished}

  constructor({db, ai, cloud = null, ledger, knowledge, embeddings = null, finder = null, findMs = 60_000, timeoutMs, maxInputTokens, log}) {
    this.#db = db; this.#ai = ai; this.#cloud = cloud; this.#ledger = ledger; this.#knowledge = knowledge;
    this.#embeddings = embeddings; this.#finder = finder; this.#findMs = findMs; this.#timeoutMs = timeoutMs; this.#maxInputTokens = maxInputTokens; this.#log = log;
    // Only one server process runs jobs, so anything still "running" died with the last one.
    for (const {id, user_id: userId} of db.prepare("SELECT id, user_id FROM reports WHERE state='running'").all())
      this.#fail(userId, id, 'interrupted');
  }

  /** For each model the most that a report about all files of this scope may cost. characters: of these files together. */
  limits(userId, project, characters, models) {
    if (!characters || tooLong(characters, Math.max(...models.map(reportInputTokens)) / 2)) return models.map(m => reportLimit(m));
    const files = [...this.#knowledge.export(userId, project)];
    return models.map(m => reportLimitFor(m, files));
  }

  /** paid: the settings of a cloud model that writes the report instead of `model`. helper: a cheap one that looks for the passages first. shownMicroUsd: the most it may cost, as the person has read it. */
  start(user, plan, {topic, model, paid = null, helper = null, today = null, id = randomUUID(), project = null, shownMicroUsd = Infinity}) {
    const before = askedBefore(this.#db, 'reports', user.id, id);
    if (before) return before;
    if (this.#running.has(user.id)) return {ok: false, reason: 'report_running'};
    const files = [...this.#knowledge.export(user.id, project)];
    if (!files.length) return {ok: false, reason: 'no_files'};
    const limit = paid ? reportLimitFor(paid, files) : 0;
    if (limit > shownMicroUsd) return {ok: false, reason: 'cost_changed'}; // a file came in meanwhile
    const hold = this.#ledger.reserve({accountId: user.id, requestId: id, units: REPORT_UNITS, maxCostMicroUsd: limit,
      plan, ttlMs: this.#timeoutMs + 60_000});
    if (!hold.ok) return hold;
    // For a cloud model this only made sure that the credit covers the most it can cost; the calls are held one by one.
    if (paid) this.#ledger.cancel(user.id, id); else this.#ledger.markDispatched(user.id, id);
    this.#db.prepare("INSERT INTO reports (id,user_id,topic,model,cloud,state,created_at,project_id) VALUES (?,?,?,?,?,'running',?,?)")
      .run(id, user.id, topic, paid?.name ?? model, paid ? 1 : 0, Date.now(), project);
    const job = {id, controller: new AbortController()};
    this.#running.set(user.id, job);
    job.finished = this.#run(user.id, job, {topic, model, paid, helper, plan, today, files, project, limit}).finally(() => this.#running.delete(user.id));
    return {ok: true, id};
  }

  async #run(userId, {id, controller}, {topic, model, paid, helper, plan, today, files, project, limit}) {
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; controller.abort(); }, this.#timeoutMs);
    try {
      // Looking for the passages is paid from the same limit, and may hold at most half of it.
      const looking = paid && helper ? paidCalls({cloud: this.#cloud, ledger: this.#ledger, accountId: userId, id: `${id}:find`, model: helper, plan, limitMicroUsd: limit / 2, pausesMs: []}) : null;
      const find = looking && (async question => {
        let chosen = [];
        try { chosen = await this.#finder.find({ai: looking, model: helper, signal: AbortSignal.any([controller.signal, AbortSignal.timeout(this.#findMs)]), userId, question, project}); }
        catch (error) { if (!controller.signal.aborted && !PAID_STOPS.has(error.code)) this.#log(error); } // the headings are enough for a report
        return chosen.length ? this.#knowledge.search(userId, '', {limit: MAX_FOUND, chosen, project}) : [];
      });
      const ai = paid ? paidCalls({cloud: this.#cloud, ledger: this.#ledger, accountId: userId, id, model: paid, plan, limitMicroUsd: () => limit - (looking?.costMicroUsd ?? 0)}) : this.#ai;
      const caller = createCaller(ai, model, controller.signal), tokens = Math.floor((paid ? reportInputTokens(paid) : this.#maxInputTokens) / 2);
      const saveProgress = this.#db.prepare('UPDATE reports SET progress=? WHERE id=?');
      const result = await writeReport({caller, topic,
        today, files, maxOutlineTokens: tokens, maxPassageTokens: tokens,
        search: async (question, options) => this.#knowledge.search(userId, question,
          {...options, project, vector: await this.#embeddings?.query(question, controller.signal)}),
        locate: ({name, line}) => this.#knowledge.passageAtLine(userId, name, line),
        find, onProgress: progress => saveProgress.run(JSON.stringify(progress), id)});
      if (!timedOut) controller.signal.throwIfAborted(); // what came back in spite of the time limit is complete
      if (!result.sections.some(s => s.claims.length)) return this.#fail(userId, id, result.periods ? 'nothing_in_time' : 'nothing_confirmed');
      tx(this.#db, () => {
        if (!paid) this.#ledger.settle(userId, id, {actualCostMicroUsd: 0,
          inputTokens: result.stats.inputTokens, outputTokens: result.stats.outputTokens});
        this.#db.prepare("UPDATE reports SET state='done', progress=NULL, result=?, finished_at=? WHERE id=?")
          .run(JSON.stringify(result), Date.now(), id);
      });
    } catch (error) {
      if (!controller.signal.aborted) this.#log(error);
      this.#fail(userId, id, timedOut ? 'timeout' : controller.signal.aborted ? 'cancelled' : !paid ? 'model_failed' : PAID_STOPS.has(error.code) ? error.code : 'cloud_stopped');
    } finally { clearTimeout(timer); }
  }

  #fail(userId, id, reason) {
    tx(this.#db, () => {
      this.#ledger.cancel(userId, id);
      this.#db.prepare("UPDATE reports SET state='failed', progress=NULL, error=?, finished_at=? WHERE id=?")
        .run(reason, Date.now(), id);
    });
  }

  /** The newest `count` reports; -1: all. */
  list(userId, project = null, count = -1) {
    return this.#db.prepare(`SELECT id, topic, state, created_at AS createdAt, project_id AS project FROM reports
      WHERE user_id=? AND ${inScope()} ORDER BY created_at DESC, id LIMIT ?`).all(userId, ...scope(project), count);
  }

  /** The newest reports that have every word in the request, the title, a heading or a sentence. */
  async search(userId, query) {
    const result = this.#db.prepare('SELECT result FROM reports WHERE id=?');
    const {found, more} = await findWords(query, this.list(userId, EVERYWHERE), ({id, topic}, has) => {
      if (has(plain(topic))) return null;
      const {title, sections = []} = JSON.parse(result.get(id)?.result ?? '{}'); // it may have been deleted meanwhile
      const text = plain([title, ...sections.flatMap(s => [s.heading, ...s.claims.map(c => c.text)])].filter(Boolean).join('\n'));
      return has(`${plain(topic)}\n${text}`) ? text : undefined;
    });
    return {reports: found, moreReports: more};
  }

  get(userId, id) {
    const row = this.#db.prepare(`SELECT id, topic, model, cloud, state, progress, result, error, created_at AS createdAt,
      finished_at AS finishedAt, project_id AS project FROM reports WHERE id=? AND user_id=?`).get(id, userId);
    return row ? {...row, cloud: row.cloud === 1, ...(row.cloud && {costMicroUsd: this.#ledger.costOf(userId, id)}), ...(row.state === 'running' && {seconds: Math.round((Date.now() - row.createdAt) / 1000)}), progress: row.progress && JSON.parse(row.progress), result: row.result && JSON.parse(row.result)} : null;
  }

  markdown(userId, id) {
    const report = this.get(userId, id);
    return report?.result ? reportMarkdown(report.result, report) : null;
  }

  /** One report after the other. */
  *export(userId) {
    for (const {id, topic, project} of this.list(userId, EVERYWHERE).filter(r => r.state === 'done')) yield {topic, project, markdown: this.markdown(userId, id)};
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
