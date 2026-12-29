// Every query is scoped by user id: a foreign conversation id behaves like a missing one.
import {randomUUID} from 'node:crypto';
import {setImmediate} from 'node:timers/promises';
import {askedBefore, tx} from './db.mjs';
import {inScope, scope} from './projects.mjs';

const MAX_RESULTS = 50, AT_ONCE = 20;
export const MAX_TITLE = 200;

export class ChatStore {
  #db;
  constructor(db) { this.#db = db; }

  /** The newest `count` chats. */
  list(userId, project = null, count = 200) {
    return this.#db.prepare(`SELECT id, title, updated_at AS updatedAt, project_id AS project, unread FROM conversations
      WHERE user_id=? AND temporary=0 AND ${inScope()} ORDER BY updated_at DESC, id LIMIT ?`).all(userId, ...scope(project), count)
      .map(({unread, ...chat}) => ({...chat, ...(unread && {unread: true})}));
  }

  /** temporary: in no list, search or export, and deleted by forget() at the latest. schedule: the task that it is for. */
  create(userId, {project = null, temporary = false, schedule = null, now = Date.now()} = {}) {
    const conversation = {id: randomUUID(), title: temporary ? 'Temporary chat' : 'New chat', updatedAt: now, project, ...(temporary && {temporary})};
    this.#db.prepare('INSERT INTO conversations (id,user_id,title,created_at,updated_at,project_id,temporary,schedule_id) VALUES (?,?,?,?,?,?,?,?)')
      .run(conversation.id, userId, conversation.title, now, now, project, temporary ? 1 : 0, schedule);
    return conversation;
  }

  /**
   * A new chat with the first `count` messages of another one, up to an answer; the other one stays as it is.
   * Not from a temporary chat: what is said there must not come into one that is kept.
   */
  copy(userId, conversationId, {id, count, now = Date.now()}) {
    return tx(this.#db, () => {
      const before = askedBefore(this.#db, 'conversations', userId, id);
      if (before) return before;
      const from = this.#db.prepare('SELECT title, project_id AS project FROM conversations WHERE id=? AND user_id=? AND temporary=0').get(conversationId, userId);
      if (!from) return {ok: false, reason: 'not_found'};
      const roles = this.#db.prepare('SELECT role FROM messages WHERE conversation_id=? ORDER BY seq').all(conversationId);
      if (!Number.isInteger(count) || roles[count - 1]?.role !== 'assistant') return {ok: false, reason: 'invalid_request'};
      const taken = this.#db.prepare('SELECT 1 FROM conversations WHERE user_id=? AND title=?'), name = [...from.title.replace(/ \(\d{1,2}\)$/, '')].slice(0, 90).join('');
      let number = 2;
      while (number < 99 && taken.get(userId, `${name} (${number})`)) number++;
      this.#db.prepare('INSERT INTO conversations (id,user_id,title,created_at,updated_at,project_id) VALUES (?,?,?,?,?,?)').run(id, userId, `${name} (${number})`, now, now, from.project);
      this.#db.prepare(`INSERT INTO messages (conversation_id,role,content,model,truncated,sources,created_at,skill,checked)
        SELECT ?,role,content,model,truncated,sources,created_at,skill,checked FROM messages WHERE conversation_id=? ORDER BY seq LIMIT ?`).run(id, conversationId, count);
      return {ok: true, id};
    });
  }

  get(userId, conversationId) {
    const found = this.#db.prepare(`SELECT id, title, updated_at AS updatedAt, project_id AS project, temporary FROM conversations
      WHERE id=? AND user_id=?`).get(conversationId, userId);
    if (!found) return null;
    const {temporary, ...conversation} = found;
    return {...conversation, ...(temporary && {temporary: true}), messages: this.#db.prepare(`SELECT role, content, model, truncated, sources, skill, checked,
      created_at AS createdAt FROM messages WHERE conversation_id=? ORDER BY seq`).all(conversationId)
      .map(({checked, ...m}) => ({...m, truncated: m.truncated === 1, sources: m.sources && JSON.parse(m.sources), ...(checked && {checked: JSON.parse(checked)})}))};
  }

  /** The messages as the model needs them, for a conversation that belongs to the user. */
  history(userId, conversationId) {
    return this.#db.prepare(`SELECT m.seq AS id, m.role, m.content FROM messages m JOIN conversations c ON c.id=m.conversation_id
      WHERE c.id=? AND c.user_id=? ORDER BY m.seq`).all(conversationId, userId);
  }

  /**
   * The newest chats in which one message, or the title, has every word, and whether there are more. All chats
   * are searched, not only the listed ones. Plain reading instead of an index: it finds parts of words in every script.
   */
  async search(userId, query) {
    const words = [...new Set(plain(query).toLowerCase().split(/\s+/).filter(Boolean))].slice(0, 10), results = [];
    if (!words.length) return {conversations: results, more: false};
    const has = text => { const lower = text.toLowerCase(); return words.every(w => lower.includes(w)); };
    const all = this.#db.prepare('SELECT id, title, updated_at AS updatedAt, project_id AS project FROM conversations WHERE user_id=? AND temporary=0 ORDER BY updated_at DESC, id').all(userId);
    const messages = this.#db.prepare('SELECT content FROM messages WHERE conversation_id=? ORDER BY seq');
    for (const [i, chat] of all.entries()) {
      if (i % AT_ONCE === AT_ONCE - 1) await setImmediate(); // lets other people's requests in between
      let found = null;
      for (const {content} of messages.iterate(chat.id)) {
        const text = plain(content);
        if (has(text)) { found = excerpt(text, words); break; }
      }
      if (found === null && !has(plain(chat.title))) continue;
      if (results.length === MAX_RESULTS) return {conversations: results, more: true};
      results.push({...chat, excerpt: found});
    }
    return {conversations: results, more: false};
  }

  rename(userId, conversationId, title) {
    return this.#db.prepare('UPDATE conversations SET title=? WHERE id=? AND user_id=?').run(title, conversationId, userId).changes === 1;
  }

  /** An answer that was written while nobody looked. */
  arrived(conversationId, before) { this.#db.prepare('UPDATE conversations SET unread=1, title=? || title WHERE id=?').run(before, conversationId); }

  seen(conversationId) { this.#db.prepare('UPDATE conversations SET unread=0 WHERE id=? AND unread=1').run(conversationId); }

  remove(userId, conversationId) {
    return this.#db.prepare('DELETE FROM conversations WHERE id=? AND user_id=?')
      .run(conversationId, userId).changes === 1;
  }

  /** Deletes the temporary chats without a message since `before`, except those for which busy(id) is true. */
  forget(before, busy = () => false) {
    for (const {id} of this.#db.prepare('SELECT id FROM conversations WHERE temporary=1 AND updated_at<?').all(before))
      if (!busy(id)) this.#db.prepare('DELETE FROM conversations WHERE id=?').run(id);
  }

  /**
   * Saves the question and answer together, so a failed generation leaves no orphan message.
   * replaceLast: in place of the newest question and answer.
   */
  addTurn(userId, conversationId, {question, answer, model, truncated, sources = null, skill = null, replaceLast = false, now = Date.now()}) {
    return tx(this.#db, () => {
      const conversation = this.#db.prepare('SELECT title FROM conversations WHERE id=? AND user_id=?')
        .get(conversationId, userId);
      if (!conversation) return null;
      const insert = this.#db.prepare(`INSERT INTO messages
        (conversation_id,role,content,model,truncated,sources,created_at,skill) VALUES (?,?,?,?,?,?,?,?)`);
      const last = replaceLast ? this.#db.prepare('SELECT seq, content FROM messages WHERE conversation_id=? ORDER BY seq DESC LIMIT 2').all(conversationId) : [];
      for (const {seq} of last) this.#db.prepare('DELETE FROM messages WHERE seq=?').run(seq);
      const first = !this.#db.prepare('SELECT 1 FROM messages WHERE conversation_id=? LIMIT 1').get(conversationId);
      const automatic = last.length ? titleFrom(last[1].content) : 'New chat'; // a name the user gave stays
      insert.run(conversationId, 'user', question, null, 0, null, now, null);
      insert.run(conversationId, 'assistant', answer, model, truncated ? 1 : 0, sources && JSON.stringify(sources), now, skill);
      const title = first && conversation.title === automatic ? titleFrom(question) : conversation.title;
      this.#db.prepare('UPDATE conversations SET title=?, updated_at=? WHERE id=?').run(title, now, conversationId);
      return {title};
    });
  }

  /** What another model said about one answer: {model, text, truncated}. False if the answer is gone or was written anew. */
  addCheck(userId, conversationId, messageId, check) {
    return this.#db.prepare(`UPDATE messages SET checked=? WHERE seq=? AND role='assistant' AND conversation_id=
      (SELECT id FROM conversations WHERE id=? AND user_id=?)`).run(JSON.stringify(check), messageId, conversationId, userId).changes === 1;
  }

  export(userId) {
    return this.#db.prepare('SELECT id FROM conversations WHERE user_id=? AND temporary=0 ORDER BY created_at').all(userId)
      .map(({id}) => this.get(userId, id));
  }
}

// Full-width letters and digits count as the ordinary ones.
const plain = text => text.normalize('NFKC');

function excerpt(text, words) {
  const at = Math.max(0, Math.min(...words.map(w => text.toLowerCase().indexOf(w)).filter(i => i >= 0)));
  const start = Math.max(0, at - 30), cut = text.slice(start, start + 120).toWellFormed().replaceAll('\uFFFD', '').replace(/[#*`|]+/g, ' ').replace(/\s+/g, ' ').trim();
  return `${start ? '…' : ''}${cut}${start + 120 < text.length ? '…' : ''}`;
}

function titleFrom(text) {
  const characters = [...text.trim().split(/\n\s*\n/)[0].replace(/\s+/g, ' ').trim()];
  return characters.length > 60 ? characters.slice(0, 59).join('') + '…' : characters.join('');
}
