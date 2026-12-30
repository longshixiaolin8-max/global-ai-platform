// Long chats. When a chat no longer fits into the model, it still receives, word for word:
// the newest turns, the user's own older messages, and the older parts that match the question.
// Only long older answers are left out, which are most of the text. Nothing is rewritten by a model:
// that was tried, took minutes and lost the facts that mattered most (TEST_REPORT.md).
import {setImmediate} from 'node:timers/promises';
import {MIN_SIMILARITY, similarity} from './embeddings.mjs';
import {PASSAGE_TOKENS, splitPassages, terms} from './knowledge.mjs';
import {say, todayIn} from './dates.mjs';
import {estimateTokens} from './local-ai.mjs';
import {wrongSums} from './web/arithmetic.js';
import {wrongWeekdays} from './weekdays.mjs';

// Shares of the model's input.
const RECENT_MAX = 0.5, RECENT_AFTER_STEP = 0.25;
const OWN_WORDS = 0.25;
const RECALLED = 0.2;
const MIN_COVERAGE = 0.3; // as in knowledge.mjs
const RANK_OFFSET = 60;
const MAX_RECALLED = 4; // more loosely related parts distracted a small model

// Kept as long as the message: where a skill is chosen, a long chat is measured once for each of up to 55 skills.
const sizes = new WeakMap();
const sizeOf = m => {
  if (!sizes.has(m)) sizes.set(m, estimateTokens(m.content));
  return sizes.get(m);
};
const cost = list => list.reduce((sum, m) => sum + sizeOf(m), 0);

// A model builds on its earlier answers, so it is told what the reader was told: which totals and weekdays in them are wrong.
// Kept as long as the message, because a request needs it several times and a chat can be very long.
const notesOf = new WeakMap();
const corrected = m => {
  if (!notesOf.has(m)) notesOf.set(m, withCorrection(m));
  return notesOf.get(m);
};
const withCorrection = m => {
  const wrong = m.role === 'assistant' ? wrongSums(m.content) : [];
  const days = m.role === 'assistant' && m.createdAt ? wrongWeekdays(m.content, todayIn('UTC', m.createdAt)) : [];
  const notes = [...wrong.map(w => `${w.sum} = ${w.right}, not ${w.wrong}`), ...days.map(d => `${d.written}: this date is a ${say(new Date(d.date))}`)];
  return notes.length ? {...m, content: `${m.content.trimEnd()}\n\n(Correction: ${notes.join('; ')}.)`} : m;
};

/** The whole chat if it fits; otherwise see the top of this file. recall: result of ChatMemory.recall(). */
export function buildContext({system, history: saved, question, maxTokens, recall = []}) {
  const history = saved.map(corrected);
  const room = maxTokens - estimateTokens(system) - estimateTokens(question);
  const start = cost(history) <= room ? 0 : newestThatFit(history, recentStart(history, maxTokens), room);
  const messages = history.slice(start).map(({role, content}) => ({role, content}));
  if (start) {
    // With files, a large part of the input is already taken.
    const share = Math.min(maxTokens, room * 1.25);
    let left = room - cost(history.slice(start)) - 60; // 60: wording added below
    const own = [];
    let used = 0;
    for (let i = start - 2; i >= 0; i -= 2) {
      const size = sizeOf(history[i]);
      if (size > PASSAGE_TOKENS) continue; // pasted text; its matching parts can still be found below
      if (used + size > Math.min(share * OWN_WORDS, left)) break;
      used += size;
      own.unshift(history[i].content.trim());
    }
    left -= used;
    const found = [];
    let extra = 0;
    for (const part of recall) {
      // The user's own words are repeated here on purpose: a small model overlooks them further up.
      if (part.index >= start) continue;
      const size = estimateTokens(part.content) + 5;
      if (extra + size > Math.min(share * RECALLED, left)) continue;
      extra += size;
      found.push(part);
    }
    // Joined to user messages, because some models accept only alternating roles. What depends on the
    // question comes last, so the model server can reuse its work on everything before it.
    if (own.length) {
      const text = `My earlier messages in this chat, oldest first. Later ones are more up to date. Your answers to them are left out.\n` +
        `<earlier>\n${own.map(t => `- ${t}`).join('\n')}\n</earlier>`;
      if (messages.length) messages[0].content = `${text}\n\n${messages[0].content}`;
      else question = `${text}\n\n${question}`;
    }
    if (found.length) question = `Parts of our earlier chat that may help:\n<earlier>\n${found.sort((a, b) => a.index - b.index)
      .map(p => `${p.role === 'user' ? 'I wrote' : 'You wrote'}: ${p.content.trim()}`).join('\n\n')}\n</earlier>\n\n${question}`;
  }
  return [{role: 'system', content: system}, ...messages, {role: 'user', content: question}];
}

// Moves in steps instead of with every turn. Between two steps the beginning of the input stays
// the same, and the model server does not have to read it again.
function recentStart(history, maxTokens) {
  let start = 0, size = 0;
  for (let end = 0; end < history.length; end += 2) {
    size += cost(history.slice(end, end + 2));
    if (size <= maxTokens * RECENT_MAX) continue;
    while (start < end && size > maxTokens * RECENT_AFTER_STEP) {
      size -= cost(history.slice(start, start + 2));
      start += 2;
    }
  }
  return start;
}

function newestThatFit(history, start, room) {
  let size = cost(history.slice(start));
  for (; start < history.length && size > room; start += 2) size -= cost(history.slice(start, start + 2));
  return start;
}

export class ChatMemory {
  #db; #embeddings; #log;
  constructor({db, embeddings, log = console.error}) { this.#db = db; this.#embeddings = embeddings; this.#log = log; }

  /**
   * Older parts of a chat that match the question by words or by meaning, best first.
   * messages: [{id, role, content}]; vector: of the question, or null to use words alone.
   */
  async recall({messages, question, vector, maxTokens}) {
    const parts = [], shared = new Map(), wanted = [...new Set(terms(question))];
    let since = performance.now();
    for (const [index, {id, role, content}] of messages.slice(0, recentStart(messages, maxTokens)).entries()) {
      for (const [n, p] of splitPassages(content).entries()) {
        const part = {id, part: n, index, role, content: p.content}, present = new Set(terms(p.content));
        parts.push(part);
        shared.set(part, wanted.filter(t => present.has(t)).length / wanted.length);
      }
      if (performance.now() - since > 10) { await setImmediate(); since = performance.now(); } // a chat can be very long: lets others in between
    }
    return matching(parts, shared, vector, vector ? await this.#vectors(parts) : new Map());
  }

  // Each part is read by the search model once, the first time it is needed.
  async #vectors(parts) {
    const read = this.#db.prepare('SELECT part, vector FROM message_vectors WHERE message_id=?');
    const save = this.#db.prepare('INSERT OR IGNORE INTO message_vectors SELECT seq, ?, ? FROM messages WHERE seq=?');
    const known = new Map(), missing = [];
    for (const id of new Set(parts.map(p => p.id))) for (const {part, vector} of read.all(id))
      known.set(`${id}:${part}`, new Int8Array(vector.buffer, vector.byteOffset, vector.length));
    for (const p of parts) if (!known.has(`${p.id}:${p.part}`)) missing.push(p);
    try {
      for await (const [p, vector] of this.#embeddings.passages(missing)) {
        known.set(`${p.id}:${p.part}`, vector);
        save.run(p.part, new Uint8Array(vector.buffer), p.id); // no effect if the chat was deleted meanwhile
      }
    } catch (error) { this.#log(error); } // what is ready can still be used
    return new Map(parts.map(p => [p, known.get(`${p.id}:${p.part}`)]));
  }
}

/** shared: the share of the question's words that each part has. */
function matching(parts, shared, vector, vectors) {
  const byWords = parts.map(part => ({part, score: shared.get(part)})).filter(({score}) => score >= MIN_COVERAGE);
  const byMeaning = parts.filter(p => vectors.get(p)).map(part => ({part, score: similarity(vector, vectors.get(part))}))
    .filter(({score}) => score >= MIN_SIMILARITY);
  const merged = new Map();
  for (const list of [byWords, byMeaning])
    list.sort((a, b) => b.score - a.score || b.part.index - a.part.index)
      .forEach(({part}, rank) => merged.set(part, (merged.get(part) ?? 0) + 1 / (RANK_OFFSET + rank)));
  return [...merged].sort((a, b) => b[1] - a[1]).slice(0, MAX_RECALLED).map(([part]) => part);
}
