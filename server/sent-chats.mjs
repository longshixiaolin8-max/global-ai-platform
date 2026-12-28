// When a chat is worth keeping in a provider's cache. Writing to it costs a quarter more than normal input, reading from it a tenth
// or less, and it forgets after 5 minutes. So the app asks for it only once a message follows the one before that quickly: a customer
// who writes once an hour never pays for something that is forgotten before it is used. The calculation is in docs/PAID_AI.md.
import {createHash} from 'node:crypto';

const digest = (model, messages) => createHash('sha256').update(JSON.stringify([model, messages.map(m => [m.role, m.content])])).digest('base64');

export class SentChats {
  #ms; #chats = new Map(); // in the order they were sent

  constructor(ms) { this.#ms = ms; }

  #forget() {
    for (const [id, {at}] of this.#chats) {
      if (Date.now() - at < this.#ms) return;
      this.#chats.delete(id);
    }
  }

  /** messages: with the question at the end, which is never kept, because the app adds passages and dates to it only once. */
  add(id, model, messages) {
    const last = this.#continued(id, model, messages), before = this.#chats.get(id);
    this.#chats.delete(id);
    this.#chats.set(id, {at: Date.now(), uses: last ? last.uses + 1 : 0, usesBefore: last ? last.usesBefore : before?.uses ?? 0, count: messages.length - 1, digest: digest(model, messages.slice(0, -1))});
  }

  /** What was sent moments ago, if this begins with the same for the same model. After another skill, a new note or a shortened chat it does not. */
  #continued(id, model, messages) {
    this.#forget();
    const last = this.#chats.get(id);
    return last && messages.length > last.count && digest(model, messages.slice(0, last.count)) === last.digest ? last : null;
  }

  /** Where the beginning before this one was used again only once, as in a long chat for a model with little room, writing it cost more than reading saved. */
  worthKeeping(id, model, messages) {
    const last = this.#continued(id, model, messages);
    return Boolean(last) && messages.length > 2 && (last.usesBefore !== 1 || last.uses > 0);
  }
}
