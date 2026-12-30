// Search by meaning on a server without a local model: a cheap cloud model reads all of a person's files, each passage shortened to its
// most telling words, and names the passages that may hold the answer. Searching for words alone found 1 of 24 questions asked in
// other words than the file (docs/EXPERIMENTS.md, 0.82.0). Of more files than it can read, it first writes the words to search for.
import {setImmediate} from 'node:timers/promises';
import {terms} from './knowledge.mjs';

const MAX_BYTES = 80_000; // with the question less than 100,000: what is held stays below the higher price for long prompts
const MAX_PASSAGES = 1000, WORDS = 30;
const SEARCH_WORDS = 20, WORDS_TOKENS = 150, BEGINNING = 80;
const MAX_NAMED = 4, ANSWER_TOKENS = 120, QUESTION = 2000, EARLIER = 500;
const KEPT = 20; // shortened files of this many people or projects stay in memory
const HIRAGANA = /^\p{Script=Hiragana}+$/u; // mostly particles and verb endings
const segmenter = new Intl.Segmenter(undefined, {granularity: 'word'});

/** Like texts.map(), but lets other people's requests in between: a thousand passages take a quarter of a second. */
async function inSteps(list, change) {
  const result = [];
  let since = performance.now();
  for (const item of list) {
    result.push(change(item));
    if (performance.now() - since > 10) { await setImmediate(); since = performance.now(); }
  }
  return result;
}

/** The words of each text that tell it apart from the others, in their order. */
export async function shorten(texts, maxBytes = Infinity) {
  const uses = new Map(), keys = new Map(), lists = await inSteps(texts, text => {
    const words = new Map();
    let at = 0;
    for (const {segment, isWordLike} of segmenter.segment(text.normalize('NFKC'))) {
      if (!isWordLike) continue;
      if (!keys.has(segment)) keys.set(segment, !HIRAGANA.test(segment) && terms(segment).join(' '));
      const key = keys.get(segment);
      if (!key) continue;
      const known = words.get(key);
      if (known) known.count++; else words.set(key, {word: segment, key, at: at++, count: 1});
    }
    for (const key of words.keys()) uses.set(key, (uses.get(key) ?? 0) + 1);
    return [...words.values()];
  });
  const weight = ({word, key, count}) => Math.log(texts.length / uses.get(key)) * (1 + Math.log(count)) * (/^\d/.test(word) ? 0.6 : 1);
  return inSteps(lists, words => {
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
  async #list(userId, questions, project) {
    const count = this.#knowledge.countPassages(userId, project); // text read from scanned pages is added to a file later
    if (!count) return null;
    // Of very many passages only those are read that share a word with the question, or with what a model expects in the answer.
    const whole = count <= MAX_PASSAGES, key = `${count}:${this.#knowledge.list(userId, project).map(f => f.id)}`, owner = `${userId} ${project}`, known = whole && this.#lists.get(owner);
    this.#lists.delete(owner);
    const made = known && known.key === key ? known : {key, list: this.#make(userId, whole ? null : questions, project)};
    if (!whole) return made.list;
    this.#lists.set(owner, made); // at once, so that two questions at the same time make one list
    if (this.#lists.size > KEPT) this.#lists.delete(this.#lists.keys().next().value);
    try { return await made.list; } catch (error) { if (this.#lists.get(owner) === made) this.#lists.delete(owner); throw error; }
  }

  async #make(userId, questions, project) {
    const passages = this.#knowledge.passages(userId, {limit: MAX_PASSAGES, questions, project});
    if (!passages.length) return null;
    const names = passages.reduce((n, p, i) => n + (p.name === passages[i - 1]?.name ? 0 : Buffer.byteLength(p.name) + 8), 0);
    const short = await shorten(passages.map(p => p.content), Math.floor((MAX_BYTES - names) / passages.length) - 8);
    const files = new Map();
    let text = 'Passages from the files of a person, each shortened to its most important words:\n';
    for (const [i, {id, name}] of passages.entries()) {
      if (!files.has(name)) { files.set(name, []); text += `\nFile ${name}\n`; }
      text += `[${files.get(name).push(id)}] ${short[i]}\n`; // numbers begin again in each file: small models are often off by one in long lists
    }
    return {text, files};
  }

  /** keep(messages): whether the provider should keep the files for the next question (sent-chats.mjs). */
  #messages(list, question, earlier, keep) {
    const asked = `${this.#asks(question, earlier)}\n\n` +
      'Which passages are most likely to contain the answer? Answer with one line for each, best first, at most 4: the name of its file and its number, such as: report.pdf [2]\n' +
      'If no file is about the question, answer only: none';
    const messages = [{role: 'user', content: list.text}, {role: 'user', content: asked}];
    // As one message where no cache is asked for, because not every provider accepts two in a row.
    return keep(messages) ? [{...messages[0], cache: true}, messages[1]] : [{role: 'user', content: `${list.text}\n${asked}`}];
  }

  /** What a model is asked before the search in more files than it can read, or null if it reads them all. */
  #wordsFor(userId, question, earlier, project) {
    if (this.#knowledge.countPassages(userId, project) <= MAX_PASSAGES) return null;
    const files = this.#knowledge.beginnings(userId, BEGINNING, project).map(({name, text}) => `${name.slice(0, BEGINNING)}: ${text.replace(/\s+/g, ' ')}`);
    return [{role: 'user', content: `The files of a person, each with its first words:\n${files.join('\n')}\n\n${this.#asks(question, earlier)}\n\n` +
      'The files are too long to read, so a program will look for passages with certain words. Which words does a passage with the answer probably contain? ' +
      `Think of other words for the same thing and of names, in every language of the files. Answer only with at most ${SEARCH_WORDS} words in one line.`}];
  }

  #asks(question, earlier) { return (earlier ? `Their message before was: ${earlier.slice(0, EARLIER)}\n` : '') + `The person asks: ${question.slice(0, QUESTION)}`; }

  /** The highest cost of one search in these files, or null without files. maxCost: of the model, for messages and tokens. */
  async most(userId, maxCost, project = null) {
    const question = '語'.repeat(QUESTION), earlier = '語'.repeat(EARLIER), words = this.#wordsFor(userId, question, earlier, project);
    // Which passages will be read of very many depends on the question, but not how long they can be.
    const list = words ? {text: 'x'.repeat(MAX_BYTES + 200)} : await this.#list(userId, [], project);
    return list && maxCost(this.#messages(list, question, earlier, () => true), ANSWER_TOKENS) + (words ? maxCost(words, WORDS_TOKENS) : 0);
  }

  /** Ids of at most MAX_FOUND passages, best first; empty if none is about the question. */
  async find({ai, model, signal, userId, question, earlier = '', keep = () => false, project = null}) {
    const ask = async (messages, maxTokens) => {
      let text = '';
      for await (const part of ai.chat({model, signal, maxTokens, thinking: false, temperature: 0, messages})) text += part.text ?? '';
      return text;
    };
    const words = this.#wordsFor(userId, question, earlier, project);
    const list = await this.#list(userId, words ? [question, await ask(words, WORDS_TOKENS)] : [], project);
    if (!list) return [];
    signal?.throwIfAborted(); // stopped meanwhile: nothing more is paid for
    const text = await ask(this.#messages(list, question, earlier, keep), ANSWER_TOKENS);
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
