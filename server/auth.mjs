import {createHash, randomBytes, randomUUID, scrypt, timingSafeEqual} from 'node:crypto';
import {setImmediate} from 'node:timers/promises';
import {promisify} from 'node:util';
import {tx} from './db.mjs';
import {places} from './places.mjs';

const scryptAsync = promisify(scrypt), one = places(1, Infinity);
/** One at a time: each takes a processor core for a quarter of a second or more, and four at once left nothing for all other people on a small server. */
async function derive(password, salt) {
  await one.take();
  try { return await scryptAsync(password.normalize('NFKC'), salt, 32, COST); } finally { one.free(); }
}
const COST = {N: 2 ** 15, r: 8, p: 3, maxmem: 64 * 1024 * 1024};
const DAY = 86_400_000;
// Use keeps a person signed in, but a stolen session must not live for ever. NIST SP 800-63B-4 recommends at most 30 days in all.
const UNUSED_MS = 14 * DAY, SESSION_MS = 30 * DAY;
const LINK_MS = {confirm: 3 * DAY, reset: 3_600_000};
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // 32, without I, O, 0 and 1, which look alike
const hashToken = token => createHash('sha256').update(token).digest('hex');
let dummyHash;

export async function hashPassword(password) {
  const salt = randomBytes(16);
  const key = await derive(password, salt);
  return `scrypt$${salt.toString('base64')}$${key.toString('base64')}`;
}

async function verifyPassword(password, stored) {
  const [, salt, key] = stored.split('$');
  const actual = await derive(password, Buffer.from(salt, 'base64'));
  return timingSafeEqual(actual, Buffer.from(key, 'base64'));
}

export class Auth {
  #db;
  constructor(db) { this.#db = db; }

  /** terms: the version of the terms the person has accepted, if there are any. */
  async register(email, password, now = Date.now(), terms = null) {
    const normalized = normalizeEmail(email);
    if (!normalized) return {ok: false, reason: 'invalid_email'};
    if (!allowed(password)) return {ok: false, reason: 'invalid_password'};
    const hash = await hashPassword(password);
    const userId = randomUUID();
    const result = this.#db.prepare(`INSERT INTO users (id,email,password_hash,plan,created_at,terms_date,terms_at)
      VALUES (?,?,?,'free',?,?,?) ON CONFLICT(email) DO NOTHING`).run(userId, normalized, hash, now, terms, terms && now);
    return result.changes ? {ok: true, userId} : {ok: false, reason: 'email_taken'};
  }

  async login(email, password) {
    const normalized = normalizeEmail(email);
    if (typeof password !== 'string' || password.length > 256) return null;
    const user = normalized && this.#db.prepare('SELECT id,password_hash FROM users WHERE email=?').get(normalized);
    // Do the same work for unknown addresses so timing does not reveal who has an account.
    dummyHash ??= hashPassword(randomBytes(16).toString('hex'));
    const valid = await verifyPassword(password, user ? user.password_hash : await dummyHash);
    // The password may have been changed during the check; the old one must not open a new session then.
    return user && valid && this.#hash(user.id) === user.password_hash ? user.id : null;
  }

  #hash(userId) { return this.#db.prepare('SELECT password_hash FROM users WHERE id=?').get(userId)?.password_hash ?? null; }

  async checkPassword(userId, password) {
    const hash = this.#hash(userId);
    return hash !== null && typeof password === 'string' && password.length <= 256 && verifyPassword(password, hash);
  }

  /** Signs out every device; the caller starts a new session for this one. */
  async changePassword(userId, current, next) {
    if (!allowed(next)) return {ok: false, reason: 'invalid_password'};
    const before = this.#hash(userId);
    if (!await this.checkPassword(userId, current)) return {ok: false, reason: 'wrong_password'};
    if (current.normalize('NFKC') === next.normalize('NFKC')) return {ok: false, reason: 'same_password'};
    const hash = await hashPassword(next);
    return tx(this.#db, () => {
      if (!this.#db.prepare('UPDATE users SET password_hash=? WHERE id=? AND password_hash=?').run(hash, userId, before).changes)
        return {ok: false, reason: 'wrong_password'}; // changed elsewhere in the meantime
      this.#signOut(userId);
      return {ok: true};
    });
  }

  /** On every device. A link to set a new password that is still under way must not work any more either. */
  #signOut(userId) {
    this.#db.prepare('DELETE FROM sessions WHERE user_id=?').run(userId);
    this.#db.prepare("DELETE FROM mail_links WHERE user_id=? AND kind='reset'").run(userId);
  }

  /** What has been agreed and confirmed: {terms, confirmed}. */
  standing(userId) {
    const row = this.#db.prepare('SELECT terms_date, confirmed_at FROM users WHERE id=?').get(userId);
    return {terms: row?.terms_date ?? null, confirmed: Boolean(row?.confirmed_at)};
  }

  acceptTerms(userId, date, now = Date.now()) { this.#db.prepare('UPDATE users SET terms_date=?, terms_at=? WHERE id=?').run(date, now, userId); }

  /** The secret of a link for a letter to this person. A newer one replaces the older; only its hash is stored. */
  createLink(userId, kind, now = Date.now()) {
    const token = randomBytes(32).toString('base64url');
    this.#db.prepare(`INSERT INTO mail_links VALUES (?,?,?,?) ON CONFLICT (user_id, kind) DO UPDATE SET token_hash=excluded.token_hash, expires_at=excluded.expires_at`)
      .run(hashToken(token), userId, kind, now + LINK_MS[kind]);
    return token;
  }

  #linked(token, kind, now) {
    return typeof token === 'string' && token.length <= 100 ? this.#db.prepare('SELECT user_id AS id FROM mail_links WHERE token_hash=? AND kind=? AND expires_at>?').get(hashToken(token), kind, now)?.id : undefined;
  }

  confirm(token, now = Date.now()) {
    return tx(this.#db, () => {
      const userId = this.#linked(token, 'confirm', now);
      if (!userId) return false;
      this.#db.prepare('UPDATE users SET confirmed_at=? WHERE id=?').run(now, userId);
      this.#db.prepare("DELETE FROM mail_links WHERE user_id=? AND kind='confirm'").run(userId);
      return true;
    });
  }

  /** Whoever opens the link owns the address. A recovery code made before may be of somebody who signed up with an address that is not theirs, so it goes too. */
  async resetByMail(token, next, now = Date.now()) {
    if (!allowed(next)) return {ok: false, reason: 'invalid_password'};
    const expired = {ok: false, reason: 'link_expired'};
    if (!this.#linked(token, 'reset', now)) return expired;
    const hash = await hashPassword(next);
    return tx(this.#db, () => {
      const userId = this.#linked(token, 'reset', now);
      if (!userId) return expired; // used or replaced in the meantime
      this.#db.prepare('UPDATE users SET password_hash=?, recovery_hash=NULL, confirmed_at=coalesce(confirmed_at,?) WHERE id=?').run(hash, now, userId);
      this.#signOut(userId);
      return {ok: true, userId};
    });
  }

  byEmail(email) { return this.#db.prepare('SELECT id, email FROM users WHERE email=?').get(normalizeEmail(email) ?? '') ?? null; }

  /** A new code replaces the old one. It is shown once; only its hash is stored. */
  async createRecoveryCode(userId, password) {
    if (!await this.checkPassword(userId, password)) return null;
    const code = Array.from(randomBytes(25), byte => LETTERS[byte % 32]).join('');
    return this.#db.prepare('UPDATE users SET recovery_hash=? WHERE id=?').run(hashToken(code), userId).changes
      ? code.match(/.{5}/g).join('-') : null;
  }

  hasRecoveryCode(userId) { return this.#db.prepare('SELECT recovery_hash IS NOT NULL AS yes FROM users WHERE id=?').get(userId)?.yes === 1; }

  /** Works once and signs out every device. The answer does not reveal whether the address has an account. */
  async recover(email, code, next) {
    if (!allowed(next)) return {ok: false, reason: 'invalid_password'};
    const typed = typeof code === 'string' && code.length <= 100 ? code.normalize('NFKC').toUpperCase().replace(/[^A-Z0-9]/g, '') : '';
    const wrong = {ok: false, reason: 'invalid_recovery_code'};
    const user = this.#db.prepare('SELECT id FROM users WHERE email=? AND recovery_hash=?').get(normalizeEmail(email) ?? '', hashToken(typed));
    if (!user) return wrong;
    const hash = await hashPassword(next);
    return tx(this.#db, () => {
      if (!this.#db.prepare('UPDATE users SET password_hash=?, recovery_hash=NULL WHERE id=? AND recovery_hash=?').run(hash, user.id, hashToken(typed)).changes)
        return wrong; // used or replaced in the meantime
      this.#signOut(user.id);
      return {ok: true, userId: user.id};
    });
  }

  /** Removes the account, chats, files and sessions. Ledger rows stay, tied only to a random id. */
  /** What can be large goes first and in parts, so that others are served in between. Whoever is cut off on the way still has the account and can delete it again. */
  async deleteAccount(userId) {
    for (const [table, atOnce] of [['documents', 10], ['pictures', 5], ['reports', 100], ['conversations', 200]]) {
      const some = this.#db.prepare(`DELETE FROM ${table} WHERE id IN (SELECT id FROM ${table} WHERE user_id=? LIMIT ${atOnce})`);
      while (some.run(userId).changes) await setImmediate();
    }
    return this.#db.prepare('DELETE FROM users WHERE id=?').run(userId).changes === 1;
  }

  /** Only the token's hash is stored, so a leaked database cannot be replayed as a session. */
  createSession(userId, now = Date.now()) {
    const token = randomBytes(32).toString('base64url');
    this.#db.prepare('DELETE FROM sessions WHERE expires_at<=?').run(now);
    this.#db.prepare('INSERT INTO sessions (token_hash,user_id,expires_at,signed_in_at) VALUES (?,?,?,?)').run(hashToken(token), userId, now + UNUSED_MS, now);
    return {token, maxAgeSeconds: UNUSED_MS / 1000};
  }

  /** The person is using the app. Written at most once a day; null when there is nothing new to tell the browser. */
  extendSession(token, now = Date.now()) {
    const hash = hashToken(token), s = this.#db.prepare('SELECT signed_in_at, expires_at FROM sessions WHERE token_hash=? AND expires_at>?').get(hash, now);
    const until = s && Math.min(now + UNUSED_MS, s.signed_in_at + SESSION_MS);
    if (!s || until - s.expires_at < DAY) return null;
    this.#db.prepare('UPDATE sessions SET expires_at=? WHERE token_hash=?').run(until, hash);
    return {maxAgeSeconds: Math.floor((until - now) / 1000)};
  }

  /** For work without a session: {id, email, plan}. */
  account(userId) { return this.#db.prepare('SELECT id, email, plan FROM users WHERE id=?').get(userId) ?? null; }

  user(token, now = Date.now()) {
    if (!token) return null;
    return this.#db.prepare(`SELECT u.id, u.email, u.plan FROM sessions s JOIN users u ON u.id=s.user_id
      WHERE s.token_hash=? AND s.expires_at>?`).get(hashToken(token), now) ?? null;
  }

  /** Sign-ins, not devices: nothing is stored that could tell devices apart. */
  otherSessions(userId, token, now = Date.now()) {
    return this.#db.prepare('SELECT count(*) AS n FROM sessions WHERE user_id=? AND token_hash<>? AND expires_at>?').get(userId, hashToken(token), now).n;
  }

  logoutOthers(userId, token) { this.#db.prepare('DELETE FROM sessions WHERE user_id=? AND token_hash<>?').run(userId, hashToken(token)); }

  logout(token) {
    if (token) this.#db.prepare('DELETE FROM sessions WHERE token_hash=?').run(hashToken(token));
  }
}

const allowed = password => typeof password === 'string' && password.length >= 12 && password.length <= 256;

function normalizeEmail(email) {
  if (typeof email !== 'string') return null;
  const value = email.trim().toLowerCase();
  return value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) ? value : null;
}
