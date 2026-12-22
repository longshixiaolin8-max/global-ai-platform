import {createHash, randomBytes, randomUUID, scrypt, timingSafeEqual} from 'node:crypto';
import {promisify} from 'node:util';

const scryptAsync = promisify(scrypt);
const COST = {N: 2 ** 15, r: 8, p: 3, maxmem: 64 * 1024 * 1024};
const SESSION_MS = 14 * 86400000;
const hashToken = token => createHash('sha256').update(token).digest('hex');
let dummyHash;

export async function hashPassword(password) {
  const salt = randomBytes(16);
  const key = await scryptAsync(password.normalize('NFKC'), salt, 32, COST);
  return `scrypt$${salt.toString('base64')}$${key.toString('base64')}`;
}

async function verifyPassword(password, stored) {
  const [, salt, key] = stored.split('$');
  const actual = await scryptAsync(password.normalize('NFKC'), Buffer.from(salt, 'base64'), 32, COST);
  return timingSafeEqual(actual, Buffer.from(key, 'base64'));
}

export class Auth {
  #db;
  constructor(db) { this.#db = db; }

  async register(email, password, now = Date.now()) {
    const normalized = normalizeEmail(email);
    if (!normalized) return {ok: false, reason: 'invalid_email'};
    if (typeof password !== 'string' || password.length < 12 || password.length > 256)
      return {ok: false, reason: 'invalid_password'};
    const hash = await hashPassword(password);
    const userId = randomUUID();
    const result = this.#db.prepare(`INSERT INTO users (id,email,password_hash,plan,created_at)
      VALUES (?,?,?,'free',?) ON CONFLICT(email) DO NOTHING`).run(userId, normalized, hash, now);
    return result.changes ? {ok: true, userId} : {ok: false, reason: 'email_taken'};
  }

  async login(email, password) {
    const normalized = normalizeEmail(email);
    if (typeof password !== 'string' || password.length > 256) return null;
    const user = normalized && this.#db.prepare('SELECT id,password_hash FROM users WHERE email=?').get(normalized);
    // Do the same work for unknown addresses so timing does not reveal who has an account.
    dummyHash ??= hashPassword(randomBytes(16).toString('hex'));
    const valid = await verifyPassword(password, user ? user.password_hash : await dummyHash);
    return user && valid ? user.id : null;
  }

  async checkPassword(userId, password) {
    const user = this.#db.prepare('SELECT password_hash FROM users WHERE id=?').get(userId);
    return Boolean(user) && typeof password === 'string' && password.length <= 256 && verifyPassword(password, user.password_hash);
  }

  /** Removes the account, chats, files and sessions. Ledger rows stay, tied only to a random id. */
  deleteAccount(userId) {
    return this.#db.prepare('DELETE FROM users WHERE id=?').run(userId).changes === 1;
  }

  /** Only the token's hash is stored, so a leaked database cannot be replayed as a session. */
  createSession(userId, now = Date.now()) {
    const token = randomBytes(32).toString('base64url');
    this.#db.prepare('DELETE FROM sessions WHERE expires_at<=?').run(now);
    this.#db.prepare('INSERT INTO sessions VALUES (?,?,?)').run(hashToken(token), userId, now + SESSION_MS);
    return {token, maxAgeSeconds: SESSION_MS / 1000};
  }

  user(token, now = Date.now()) {
    if (!token) return null;
    return this.#db.prepare(`SELECT u.id, u.email, u.plan FROM sessions s JOIN users u ON u.id=s.user_id
      WHERE s.token_hash=? AND s.expires_at>?`).get(hashToken(token), now) ?? null;
  }

  logout(token) {
    if (token) this.#db.prepare('DELETE FROM sessions WHERE token_hash=?').run(hashToken(token));
  }
}

function normalizeEmail(email) {
  if (typeof email !== 'string') return null;
  const value = email.trim().toLowerCase();
  return value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) ? value : null;
}
