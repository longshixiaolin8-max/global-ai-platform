// Tasks that run at a set time while nobody looks. Design and limits: docs/SCHEDULES.md.
import {nextRun, valid} from './schedule-times.mjs';
import {askedBefore, tx} from './db.mjs';

const MAX_TASKS = 10, MAX_CONTENT = 4000, AT_ONCE = 3, MAX_FAILURES = 3, MAX_UNREAD = 7;
// These do not end by themselves, so the next try would fail as well.
const STOPS_AT_ONCE = ['insufficient_credit', 'over_limit'];

/** The ledger for one run: all that it holds and spends together stays within the limit the customer agreed to. */
export function within(ledger, limitMicroUsd) {
  let spent = 0;
  const held = new Map(), left = () => limitMicroUsd - spent - [...held.values()].reduce((a, b) => a + b, 0);
  return {
    reached: false,
    balance(accountId) {
      const balance = ledger.balance(accountId);
      return {...balance, availableMicroUsd: Math.min(balance.availableMicroUsd, left())};
    },
    reserve(request) {
      if (request.maxCostMicroUsd > left()) { this.reached = true; return {ok: false, reason: 'insufficient_credit'}; }
      const result = ledger.reserve(request);
      if (result.ok) held.set(request.requestId, request.maxCostMicroUsd);
      return result;
    },
    markDispatched: (...of) => ledger.markDispatched(...of),
    settle(accountId, requestId, use) {
      const result = ledger.settle(accountId, requestId, use);
      if (result.reason === 'settled') { held.delete(requestId); spent += use.actualCostMicroUsd; }
      return result;
    },
    cancel(accountId, requestId) {
      const result = ledger.cancel(accountId, requestId);
      if (result.ok) held.delete(requestId);
      return result;
    },
  };
}

export class Schedules {
  #db; #run; #log; #timer = null; #running = new Map(); // id -> {userId, done}
  /** run(task) writes the answer into a new chat: {ok, reason, chat}. */
  constructor({db, run, log}) { this.#db = db; this.#run = run; this.#log = log; }

  list(userId) {
    return this.#db.prepare(`SELECT id, content, model, use_web AS useWeb, days, minutes, time_zone AS timeZone, limit_micro_usd AS limitMicroUsd, project_id AS project,
      next_at AS nextAt, paused, last_at AS lastAt, last_result AS lastResult,
      (SELECT count(*) FROM conversations WHERE schedule_id=schedules.id AND unread=1) AS unread,
      (SELECT id FROM conversations WHERE schedule_id=schedules.id ORDER BY created_at DESC LIMIT 1) AS lastChat FROM schedules WHERE user_id=? ORDER BY created_at, id`).all(userId)
      .map(({useWeb, nextAt, lastAt, ...s}) => ({...s, useWeb: useWeb === 1, nextAt: iso(nextAt), lastAt: iso(lastAt)}));
  }

  /** Whether no more can be added. */
  full(userId) { return this.#db.prepare('SELECT COUNT(*) AS n FROM schedules WHERE user_id=?').get(userId).n >= MAX_TASKS; }

  /** What is wrong with it, or null. */
  problem({content, model, useWeb, days, minutes, timeZone}) {
    if (typeof content !== 'string' || !content.trim()) return 'empty_message';
    if (content.length > MAX_CONTENT) return 'message_too_long';
    return typeof model === 'string' && typeof useWeb === 'boolean' && valid({days, minutes, timeZone}) ? null : 'invalid_request';
  }

  /** limitMicroUsd: the most one run may cost, as the customer was shown. id: chosen by the browser, so that asking twice adds one. replaces: the task that this one is a new version of. */
  add(userId, {id, replaces = null, content, model, useWeb, days, minutes, timeZone}, limitMicroUsd, project = null, now = Date.now()) {
    return tx(this.#db, () => {
      const before = askedBefore(this.#db, 'schedules', userId, id);
      if (before) return before;
      const own = this.#db.prepare('SELECT id FROM schedules WHERE user_id=?').all(userId).map(s => s.id);
      if (replaces !== null && !own.includes(replaces)) return {ok: false, reason: 'task_not_found'};
      if (replaces === null && own.length >= MAX_TASKS) return {ok: false, reason: 'too_many_tasks'};
      this.#db.prepare(`INSERT INTO schedules (id,user_id,project_id,content,model,use_web,days,minutes,time_zone,limit_micro_usd,created_at,resumed_at,next_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`)
        .run(id, userId, project, content.trim(), model, useWeb ? 1 : 0, days, minutes, timeZone, limitMicroUsd, now, now, nextRun({days, minutes, timeZone}, now));
      if (replaces !== null) { // its answers stay with it
        this.#db.prepare('UPDATE conversations SET schedule_id=? WHERE schedule_id=?').run(id, replaces);
        this.remove(userId, replaces);
      }
      return {ok: true, id};
    });
  }

  /** Going on starts with the next set time: what was missed is not made up for. */
  pause(userId, id, paused, now = Date.now()) {
    const s = this.#db.prepare('SELECT days, minutes, time_zone AS timeZone FROM schedules WHERE id=? AND user_id=?').get(id, userId);
    if (!s) return false;
    if (paused) this.#db.prepare("UPDATE schedules SET paused='user', next_at=NULL WHERE id=?").run(id);
    else this.#db.prepare('UPDATE schedules SET paused=NULL, failures=0, resumed_at=?, next_at=? WHERE id=? AND paused IS NOT NULL').run(now, nextRun(s, now), id);
    return true;
  }

  remove(userId, id) { return this.#db.prepare('DELETE FROM schedules WHERE id=? AND user_id=?').run(id, userId).changes === 1; }

  start(everyMs) {
    // A run that the end of the server cut off may have cost something, so it is not repeated.
    this.#db.prepare("UPDATE schedules SET last_result='interrupted' WHERE last_result='running'").run();
    this.#db.prepare('DELETE FROM conversations WHERE schedule_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM messages WHERE conversation_id=conversations.id)').run();
    const look = () => { try { this.#startDue(); } catch (error) { this.#log(error); } };
    this.#timer = setInterval(look, everyMs).unref();
  }

  async stop() {
    clearInterval(this.#timer);
    await Promise.all([...this.#running.values()].map(r => r.done));
  }

  /** One at a time for each person, so that one person's tasks do not hold up everybody's. */
  #startDue(now = Date.now()) {
    if (this.#running.size >= AT_ONCE) return;
    for (const {id, user_id: userId} of this.#db.prepare('SELECT id, user_id FROM schedules WHERE next_at<=? ORDER BY next_at, id').all(now)) {
      if (this.#running.size >= AT_ONCE) return;
      if ([...this.#running.values()].some(r => r.userId === userId)) continue;
      const task = this.#claim(id, now);
      if (task) this.#running.set(id, {userId, done: this.#work(task).catch(this.#log).finally(() => this.#running.delete(id))});
    }
  }

  /** The next time is saved before the work begins. So nothing runs twice, and times that passed while the server was off count as one. */
  #claim(id, now) {
    return tx(this.#db, () => {
      const s = this.#db.prepare(`SELECT id, user_id AS userId, project_id AS project, content, model, use_web AS useWeb, days, minutes, time_zone AS timeZone, limit_micro_usd AS limitMicroUsd, resumed_at AS resumedAt
        FROM schedules WHERE id=? AND next_at<=?`).get(id, now);
      if (!s) return null;
      const unread = this.#db.prepare('SELECT count(*) AS n FROM conversations WHERE schedule_id=? AND unread=1 AND created_at>?').get(id, s.resumedAt).n;
      if (unread >= MAX_UNREAD) {
        this.#db.prepare("UPDATE schedules SET paused='unread', next_at=NULL WHERE id=?").run(id);
        return null;
      }
      this.#db.prepare("UPDATE schedules SET next_at=?, last_at=?, last_result='running' WHERE id=?").run(nextRun(s, now), now, id);
      return {...s, useWeb: s.useWeb === 1};
    });
  }

  async #work(task) {
    let result = {ok: false, reason: 'internal_error'};
    try { result = await this.#run(task); } catch (error) { this.#log(error); }
    if (result.ok) {
      this.#db.prepare("UPDATE schedules SET last_result='done', failures=0 WHERE id=?").run(task.id);
      return;
    }
    this.#db.prepare('UPDATE schedules SET last_result=?, failures=failures+1 WHERE id=?').run(result.reason, task.id);
    // Not if the person paused it meanwhile.
    this.#db.prepare('UPDATE schedules SET paused=?, next_at=NULL WHERE id=? AND paused IS NULL AND (? OR failures>=?)')
      .run(STOPS_AT_ONCE.includes(result.reason) ? result.reason : 'failed', task.id, STOPS_AT_ONCE.includes(result.reason) ? 1 : 0, MAX_FAILURES);
  }
}

const iso = ms => ms === null ? null : new Date(ms).toISOString();
