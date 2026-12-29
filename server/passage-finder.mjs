// Search by meaning on a server without a local model: a cheap cloud model reads all of a person's files, each passage shortened to its
// most telling words, and names the passages that may hold the answer. Searching for words alone found 1 of 24 questions asked in
// other words than the file (docs/EXPERIMENTS.md, 0.82.0).
import {terms} from './knowledge.mjs';

const MAX_BYTES = 80_000; // with the question less than 100,000: what is held stays below the higher price for long prompts
const MAX_PASSAGES = 1000, WORDS = 30;
const MAX_NAMED = 4, ANSWER_TOKENS = 120, QUESTION = 2000, EARLIER = 500;
const KEPT = 20; // shortened files of this many people or projects stay in memory
const HIRAGANA = /^\p{Script=Hiragana}+$/u; // mostly particles and verb endings
const segmenter = new Intl.Segmenter(undefined, {granularity: 'word'});

/** The words of each text that tell it apart from the others, in their order. */
export function shorten(texts, maxBytes = Infinity) {
  const uses = new Map(), lists = texts.map(text => {
    const words = new Map();
    let at = 0;
    for (const {segment, isWordLike} of segmenter.segment(text.normalize('NFKC'))) {
      const key = isWordLike && !HIRAGANA.test(segment) && terms(segment).join(' ');
      if (!key) continue;
      const known = words.get(key);
      if (known) known.count++; else words.set(key, {word: segment, key, at: at++, count: 1});
    }
    for (const key of words.keys()) uses.set(key, (uses.get(key) ?? 0) + 1);
    return [...words.values()];
  });
  const weight = ({word, key, count}) => Math.log(texts.length / uses.get(key)) * (1 + Math.log(count)) * (/^\d/.test(word) ? 0.6 : 1);
  return lists.map(words => {
    let left = maxBytes;
    return words.map(w => ({...w, weight: weight(w)})).sort((a, b) => b.weight - a.weight || a.at - b.at).slice(0, WORDS)
      .filter(({word}) => (left -= Buffer.byteLength(word) + 1) >= 0).sort((a, b) => a.at - b.at).map(w => w.word).join(' ');
  });
}

/** Passages for an answer when a model has looked for them: those it named, what surrounds the best, and what the words find. */
export const MAX_FOUND = 6;

export class PassageFinder {
  #knowledge; #lists = new Map();
  constructor(knowledge) { this.#knowledge = knowledge; }

  /** {files, text}: the ids of the passages of each file by its name, and what the model reads. Null without files. */
  #list(userId, question, project) {
    const count = this.#knowledge.countPassages(userId, project); // text read from scanned pages is added to a file later
    if (!count) return null;
    // Of very many passages only those are read that share a word with the question.
    const whole = count <= MAX_PASSAGES, key = `${count}:${this.#knowledge.list(userId, project).map(f => f.id)}`, owner = `${userId} ${project}`, known = whole && this.#lists.get(owner);
    if (known && known.key === key) { this.#lists.delete(owner); this.#lists.set(owner, known); return known; }
    const passages = this.#knowledge.passages(userId, {limit: MAX_PASSAGES, question: whole ? null : question, project});
    if (!passages.length) return null;
    const names = passages.reduce((n, p, i) => n + (p.name === passages[i - 1]?.name ? 0 : Buffer.byteLength(p.name) + 8), 0);
    const short = shorten(passages.map(p => p.content), Math.floor((MAX_BYTES - names) / passages.length) - 8);
    const files = new Map();
    let text = 'Passages from the files of a person, each shortened to its most important words:\n';
    for (const [i, {id, name}] of passages.entries()) {
      if (!files.has(name)) { files.set(name, []); text += `\nFile ${name}\n`; }
      text += `[${files.get(name).push(id)}] ${short[i]}\n`; // numbers begin again in each file: small models are often off by one in long lists
    }
    const list = {key, text, files};
    if (whole) {
      this.#lists.set(owner, list);
      if (this.#lists.size > KEPT) this.#lists.delete(this.#lists.keys().next().value);
    }
    return list;
  }

  /** keep(messages): whether the provider should keep the files for the next question (sent-chats.mjs). */
  #messages(list, question, earlier, keep) {
    const asked = (earlier ? `Their message before was: ${earlier.slice(0, EARLIER)}\n` : '') + `The person asks: ${question.slice(0, QUESTION)}\n\n` +
      'Which passages are most likely to contain the answer? Answer with one line for each, best first, at most 4: the name of its file and its number, such as: report.pdf [2]\n' +
      'If no file is about the question, answer only: none';
    const messages = [{role: 'user', content: list.text}, {role: 'user', content: asked}];
    // As one message where no cache is asked for, because not every provider accepts two in a row.
    return keep(messages) ? [{...messages[0], cache: true}, messages[1]] : [{role: 'user', content: `${list.text}\n${asked}`}];
  }

  /** The highest cost of one search in these files, or null without files. maxCost: of the model, for messages and tokens. */
  most(userId, maxCost, project = null) {
    const list = this.#list(userId, '', project);
    return list && maxCost(this.#messages(list, '語'.repeat(QUESTION), '語'.repeat(EARLIER), () => true), ANSWER_TOKENS);
  }

  /** Ids of at most MAX_FOUND passages, best first; empty if none is about the question. */
  async find({ai, model, signal, userId, question, earlier = '', keep = () => false, project = null}) {
    const list = this.#list(userId, question, project);
    if (!list) return [];
    let text = '';
    for await (const part of ai.chat({model, signal, maxTokens: ANSWER_TOKENS, thinking: false, temperature: 0, messages: this.#messages(list, question, earlier, keep)})) text += part.text ?? '';
    const found = new Set(), names = [...list.files.keys()].sort((a, b) => b.length - a.length); // "my notes.txt" before "notes.txt"
    for (const line of text.split('\n')) {
      const name = names.find(n => line.includes(n)), ids = list.files.get(name);
      const number = ids && /\[(\d+)\]/.exec(line.slice(line.lastIndexOf(name) + name.length))?.[1];
      if (number && ids[number - 1]) found.add(ids[number - 1]);
    }
    // The file is mostly right, but the number is easily one off, because the words left of a passage do not say everything in it.
    const [best, ...others] = [...found].slice(0, MAX_NAMED), file = [...list.files.values()].find(ids => ids.includes(best)) ?? [], at = file.indexOf(best);
    return [...new Set([best, file[at + 1], file[at - 1], ...others])].filter(Boolean);
  }
}
