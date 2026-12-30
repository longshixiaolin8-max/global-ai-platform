// Long-term memory: short notes that every chat of a user can use. Only the user adds, changes and
// deletes them. The model may point at a sentence the user wrote; it never writes a note itself.
import {randomUUID} from 'node:crypto';
import {tx} from './db.mjs';
import {estimateTokens} from './local-ai.mjs';
import {createCaller} from './report.mjs';

export const MAX_MEMORY_TOKENS = 400; // all notes together, because they are sent with each message
const MAX_LENGTH = 300;
const MAX_LINES = 12;

const cost = text => estimateTokens(text) + 1;

export class Memories {
  #db;
  constructor(db) { this.#db = db; }

  /** Oldest first. */
  list(userId) {
    return this.#db.prepare('SELECT id, text, updated_at AS updatedAt FROM memories WHERE user_id=? ORDER BY rowid').all(userId);
  }

  /** use: send the notes with messages. suggest: offer new notes after an answer, by a free model. suggestPaid: the same by a cloud model, from their credit. */
  settings(userId) {
    const {use, suggest, suggestPaid} = this.#db.prepare('SELECT use_memory AS use, suggest_memory AS suggest, suggest_paid AS suggestPaid FROM users WHERE id=?').get(userId);
    return {use: use === 1, suggest: suggest === 1, suggestPaid: suggestPaid === 1};
  }

  /** Changes the given switches only. Returns null when nothing valid was given. */
  change(userId, {use, suggest, suggestPaid}) {
    const given = [use, suggest, suggestPaid];
    if (given.some(v => v !== undefined && typeof v !== 'boolean') || given.every(v => v === undefined)) return null;
    const number = v => v === undefined ? null : Number(v);
    this.#db.prepare('UPDATE users SET use_memory=coalesce(?,use_memory), suggest_memory=coalesce(?,suggest_memory), suggest_paid=coalesce(?,suggest_paid) WHERE id=?')
      .run(number(use), number(suggest), number(suggestPaid), userId);
    return this.settings(userId);
  }

  usedTokens(userId) { return this.list(userId).reduce((sum, m) => sum + cost(m.text), 0); }

  save(userId, given, id = null, now = Date.now()) {
    if (typeof given !== 'string' || !given.trim()) return {ok: false, reason: 'memory_empty'};
    const text = given.trim().replace(/\s+/g, ' ');
    if (text.length > MAX_LENGTH) return {ok: false, reason: 'memory_too_long'};
    return tx(this.#db, () => {
      const others = this.list(userId).filter(m => m.id !== id);
      const same = others.find(m => m.text === text);
      if (same && !id) return {ok: true, id: same.id};
      if (others.reduce((sum, m) => sum + cost(m.text), cost(text)) > MAX_MEMORY_TOKENS) return {ok: false, reason: 'memory_full'};
      if (id) return this.#db.prepare('UPDATE memories SET text=?, updated_at=? WHERE id=? AND user_id=?').run(text, now, id, userId).changes
        ? {ok: true, id} : {ok: false, reason: 'not_found'};
      const created = randomUUID();
      this.#db.prepare('INSERT INTO memories (id,user_id,text,updated_at) VALUES (?,?,?,?)').run(created, userId, text, now);
      return {ok: true, id: created};
    });
  }

  remove(userId, id) { return this.#db.prepare('DELETE FROM memories WHERE id=? AND user_id=?').run(id, userId).changes === 1; }

  export(userId) { return this.list(userId).map(({text, updatedAt}) => ({text, updatedAt: new Date(updatedAt).toISOString()})); }

  /** The part of the system prompt with the notes, or '' when there are none or the user switched them off. The newest are kept when not all fit. */
  prompt(userId, maxTokens) {
    if (!this.settings(userId).use) return '';
    let left = maxTokens - estimateTokens(memoryPrompt([]));
    const kept = [];
    for (const {text} of this.list(userId).reverse()) {
      left -= cost(text);
      if (left < 0) break;
      kept.unshift(text);
    }
    return kept.length ? memoryPrompt(kept) : '';
  }
}

// Without the last sentence, small models refused general questions that the notes do not answer.
export const memoryPrompt = texts => `\n\nAbout the user, in their own words, oldest first:\n${texts.map(t => `- ${t}`).join('\n')}\n\n` +
  'Use this only where it matters. Answer all other questions as usual, from your general knowledge.';

const QUOTED = /^["'“”„«‹「『]|[」』”»›]$/u; // text the user passes on, not their own words

const segmenter = new Intl.Segmenter('en', {granularity: 'sentence'});
function sentences(message) {
  return message.split('\n').flatMap(line => [...segmenter.segment(line)])
    .map(({segment}) => segment.trim()).filter(s => /[\p{L}]/u.test(s));
}

const NUMBER_TOKENS = 4;
/** The longest request of suggestMemory(), to know its highest cost. */
export const longestSuggestion = () => [{role: 'user', content: linePrompt(Array(MAX_LINES).fill('語'.repeat(MAX_LENGTH)))}];

/** The sentence of the message that is worth remembering, word for word, or null. */
export async function suggestMemory({ai, model, signal, message}) {
  const lines = message.length > MAX_LINES * MAX_LENGTH ? [] : sentences(message);
  if (!lines.length || lines.length > MAX_LINES) return null; // pasted text
  const {text} = await createCaller(ai, model, signal).call(linePrompt(lines), {maxTokens: NUMBER_TOKENS});
  const line = lines[Number(/\d+/.exec(text)?.[0] ?? 0) - 1];
  return line && line.length <= MAX_LENGTH && !QUOTED.test(line) ? line : null;
}

const linePrompt = lines => 'A person wrote this message to an assistant:\n' +
  `${lines.map((l, i) => `${i + 1}. ${l}`).join('\n')}\n\n` +
  'Which line states a lasting fact about the person who wrote it (such as their job, home, family, health, tools or tastes), ' +
  'or a rule for how they always want answers? Ignore lines that are the task itself, text to translate or correct, stories, ' +
  'and things that are only true today. Answer with the number of the line, or 0 if there is none.';
