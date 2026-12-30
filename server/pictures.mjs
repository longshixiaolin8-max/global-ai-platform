// Pictures that customers have made by a cloud service from their credit. Each is made in the background of this process,
// so the page can be closed meanwhile, and is seen only by the account that paid for it.
import {randomUUID} from 'node:crypto';
import {askedBefore, tx} from './db.mjs';
import {MAX_PROMPT, SHAPES} from './images.mjs';

export const MAX_SPACE = 50 * 1024 * 1024; // for each account; about 150 pictures of 300 KB
// The provider can shut out the whole service because of a few who keep asking for what is not allowed.
const MAX_DECLINED = 5, DECLINED_MS = 24 * 3_600_000;

const ENDING = {'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp'};
/** Starts with a number, so it is never a path or a name that Windows keeps for itself, and none comes twice. */
const fileName = (prompt, type, n) => `${String(n).padStart(3, '0')} ${[...prompt.replace(/[\p{C}\s\\/:*?"<>|]+/gu, ' ')].slice(0, 60).join('').trim()}`.trim() + `.${ENDING[type]}`;

export class Pictures {
  #db; #images; #ledger; #log; #timeoutMs;
  #running = new Map(); // user id -> {id, controller, finished}

  constructor({db, images, ledger, log, timeoutMs = 180_000}) {
    this.#db = db; this.#images = images; this.#ledger = ledger; this.#log = log; this.#timeoutMs = timeoutMs;
    // Their holds are charged at the highest cost once they expire, because nobody knows the real one.
    db.prepare("UPDATE pictures SET state='failed', error='interrupted', finished_at=? WHERE state='making'").run(Date.now());
  }

  start(user, plan, {prompt, shape, id = randomUUID()}, now = Date.now()) {
    const before = askedBefore(this.#db, 'pictures', user.id, id);
    if (before) return before;
    if (typeof prompt !== 'string' || !prompt.trim()) return {ok: false, reason: 'empty_message'};
    if (prompt.length > MAX_PROMPT || !Object.hasOwn(SHAPES, shape)) return {ok: false, reason: 'invalid_request'};
    if (this.#running.has(user.id)) return {ok: false, reason: 'picture_running'};
    // What was paid for is kept even if it goes a little beyond.
    if (this.#used(user.id) >= MAX_SPACE) return {ok: false, reason: 'pictures_full'};
    if (this.#db.prepare('SELECT COUNT(*) AS n FROM declined_pictures WHERE user_id=? AND at>?').get(user.id, now - DECLINED_MS).n >= MAX_DECLINED)
      return {ok: false, reason: 'pictures_declined'};
    const text = prompt.trim().toWellFormed(), requestId = `picture-${id}:1`, maxCostMicroUsd = this.#images.maxCost(text);
    const hold = this.#ledger.reserve({accountId: user.id, requestId, maxCostMicroUsd, model: this.#images.name,
      plan: {...plan, maxConcurrent: plan.maxConcurrent + 2}, ttlMs: this.#timeoutMs + 60_000}); // next to a report and the calculations of all chats
    if (!hold.ok) return {...hold, maxCostMicroUsd};
    this.#db.prepare("INSERT INTO pictures (id,user_id,prompt,shape,model,state,created_at) VALUES (?,?,?,?,?,'making',?)")
      .run(id, user.id, text, shape, this.#images.name, now);
    const job = {id, controller: new AbortController()};
    this.#running.set(user.id, job);
    job.finished = this.#make(user.id, job, {requestId, text, shape, maxCostMicroUsd}).catch(this.#log).finally(() => this.#running.delete(user.id));
    return {ok: true, id};
  }

  async #make(userId, {id, controller}, {requestId, text, shape, maxCostMicroUsd}) {
    let costMicroUsd = maxCostMicroUsd, made = null, error = null; // what is not known counts as the most it can be
    const timer = setTimeout(() => controller.abort(), this.#timeoutMs);
    try {
      if (!this.#ledger.markDispatched(userId, requestId)) throw Object.assign(new Error('The hold for this picture is gone'), {refused: true});
      made = await this.#images.make({prompt: text, shape, userId, signal: controller.signal});
      costMicroUsd = made.costMicroUsd ?? maxCostMicroUsd;
      if (!made.bytes) error = 'charged';
    } catch (cause) {
      if (cause.refused) costMicroUsd = 0;
      error = cause.declined ? 'declined' : cause.refused ? 'failed' : 'charged';
      if (error !== 'declined') this.#log(cause);
    } finally { clearTimeout(timer); }
    tx(this.#db, () => {
      this.#ledger.settle(userId, requestId, {actualCostMicroUsd: costMicroUsd, inputTokens: made?.inputTokens ?? null, outputTokens: made?.outputTokens ?? null});
      if (error === 'declined') this.#db.prepare('INSERT INTO declined_pictures (user_id,at) VALUES (?,?)').run(userId, Date.now());
      this.#db.prepare('UPDATE pictures SET state=?, error=?, type=?, data=?, size=?, cost_micro_usd=?, finished_at=? WHERE id=?')
        .run(error ? 'failed' : 'done', error, error ? null : made.type, error ? null : made.bytes, error ? 0 : made.bytes.length, costMicroUsd, Date.now(), id);
    });
  }

  #used(userId) { return this.#db.prepare('SELECT COALESCE(SUM(size),0) AS n FROM pictures WHERE user_id=?').get(userId).n; }

  /** Newest first. */
  list(userId) {
    return {usedBytes: this.#used(userId), maxBytes: MAX_SPACE, pictures: this.#db.prepare(`SELECT id, prompt, shape, model, state, error,
      cost_micro_usd AS costMicroUsd, created_at AS createdAt FROM pictures WHERE user_id=? ORDER BY created_at DESC, id`).all(userId)
      .map(p => ({...p, createdAt: new Date(p.createdAt).toISOString()}))};
  }

  /** {type, data} or null. */
  get(userId, id) {
    return this.#db.prepare("SELECT type, data FROM pictures WHERE user_id=? AND id=? AND state='done'").get(userId, id) ?? null;
  }

  /** All that are finished, oldest first, as entries for a ZIP file: [{name, size, at, id}]. */
  files(userId) {
    return this.#db.prepare("SELECT id, prompt, type, size, created_at AS at FROM pictures WHERE user_id=? AND state='done' ORDER BY created_at, id").all(userId)
      .map(({id, prompt, type, size, at}, i) => ({id, size, at, name: fileName(prompt, type, i + 1)}));
  }

  /** Null: not found. False: still being made. */
  remove(userId, id) {
    if (this.#running.get(userId)?.id === id) return false;
    return this.#db.prepare('DELETE FROM pictures WHERE user_id=? AND id=?').run(userId, id).changes === 1 || null;
  }

  async stopFor(userId) {
    const job = this.#running.get(userId);
    job?.controller.abort();
    await job?.finished;
  }

  stopAll() { return Promise.all([...this.#running.keys()].map(userId => this.stopFor(userId))); }
}
