// Skills are reusable instructions. Only the one a message needs is sent to the model: the
// others cost nothing but one line each when the model chooses, so small context sizes suffice.
import {randomUUID} from 'node:crypto';
import {readFileSync, readdirSync} from 'node:fs';
import {tx} from './db.mjs';
import {estimateTokens} from './local-ai.mjs';
import {createCaller, likelyYes} from './report.mjs';

const MAX_SKILLS = 50;
export const MAX_SKILL_TOKENS = 800;

/** Reads the common SKILL.md format: a name and description between --- lines, then instructions. */
export function parseSkill(text) {
  const match = /^\ufeff?---[^\S\n]*\n([\s\S]*?)\n---[^\S\n]*(?:\n([\s\S]*))?$/.exec(text.replace(/\r\n?/g, '\n'));
  if (!match) return null;
  const fields = {};
  const lines = match[1].split('\n');
  for (let i = 0; i < lines.length; i++) {
    const field = /^([\w-]+):\s*(.*)$/.exec(lines[i]);
    if (!field) continue;
    let value = field[2].trim();
    // Folded and literal blocks, and values continued on indented lines.
    if (/^[>|][+-]?$/.test(value)) value = '';
    while (/^\s+\S/.test(lines[i + 1] ?? '')) value += ` ${lines[++i].trim()}`;
    fields[field[1]] = unquote(value.trim());
  }
  return {name: fields.name ?? '', description: fields.description ?? '', instructions: (match[2] ?? '').trim()};
}

function unquote(value) {
  if (/^".*"$/.test(value)) try { return JSON.parse(value); } catch { /* not escaped the JSON way */ }
  return value.replace(/^(["'])(.*)\1$/, '$2');
}

export const formatSkill = ({name, description, instructions}) =>
  `---\nname: ${JSON.stringify(name)}\ndescription: ${JSON.stringify(description)}\n---\n\n${instructions}\n`;

function problem({name, description, instructions}) {
  if ([name, description, instructions].some(v => typeof v !== 'string' || !v.trim())) return 'skill_incomplete';
  if (name.trim().length > 64 || description.trim().length > 300 || /[\p{Cc}]/u.test(name + description)) return 'skill_invalid';
  if (estimateTokens(instructions) > MAX_SKILL_TOKENS) return 'skill_too_long';
  return null;
}

const folder = new URL('./skills/', import.meta.url);
export const BUILT_IN = readdirSync(folder).filter(f => f.endsWith('.md')).sort().map(file => {
  const skill = parseSkill(readFileSync(new URL(file, folder), 'utf8'));
  if (!skill || problem(skill)) throw new Error(`Built-in skill ${file} is invalid`);
  return {id: file.slice(0, -3), builtIn: true, ...skill};
});

export class Skills {
  #db;
  constructor(db) { this.#db = db; }

  list(userId) {
    return [...this.#db.prepare(`SELECT id, name, description, instructions FROM skills
      WHERE user_id=? ORDER BY name, id`).all(userId).map(s => ({...s, builtIn: false})), ...BUILT_IN];
  }

  get(userId, id) { return this.list(userId).find(s => s.id === id) ?? null; }

  /** Whether no more can be added. */
  full(userId) { return this.#db.prepare('SELECT COUNT(*) AS n FROM skills WHERE user_id=?').get(userId).n >= MAX_SKILLS; }

  save(userId, skill, id = null) {
    const reason = problem(skill);
    if (reason) return {ok: false, reason};
    const values = [skill.name.trim(), skill.description.trim(), skill.instructions.trim()];
    return tx(this.#db, () => {
      if (this.#db.prepare('SELECT 1 FROM skills WHERE user_id=? AND name=? AND id IS NOT ?').get(userId, values[0], id))
        return {ok: false, reason: 'skill_exists'};
      if (id) {
        const {changes} = this.#db.prepare('UPDATE skills SET name=?, description=?, instructions=? WHERE id=? AND user_id=?').run(...values, id, userId);
        return changes ? {ok: true, id} : {ok: false, reason: 'not_found'};
      }
      if (this.full(userId)) return {ok: false, reason: 'too_many_skills'};
      const created = randomUUID();
      this.#db.prepare('INSERT INTO skills VALUES (?,?,?,?,?)').run(created, userId, ...values);
      return {ok: true, id: created};
    });
  }

  remove(userId, id) {
    return this.#db.prepare('DELETE FROM skills WHERE id=? AND user_id=?').run(id, userId).changes === 1;
  }

  export(userId) {
    return this.list(userId).filter(s => !s.builtIn).map(({name, description, instructions}) => ({name, description, instructions}));
  }
}

// Neither message asks for a skill, so a model that names one cannot say "none" by itself.
const PROBES = ['Hello there!', 'What is the tallest mountain in the world?'];
const namesOnly = new WeakMap(); // model client -> Map(model -> can it say "none"?)

// The middle of a long message rarely changes what kind of task it is.
const LONGEST = 1500;
const shortened = question => question.length > LONGEST ? `${question.slice(0, LONGEST - 300)}\n…\n${question.slice(-300)}` : question;

/** The longest request that a choice among these skills can send, to know its highest cost. */
export const longestChoice = skills => [{role: 'user', content: choicePrompt('語'.repeat(LONGEST + 3), skills)}]; // no character has more bytes for its length

/**
 * Lets the model choose from names and descriptions only. Returns a skill or null.
 * Models differ: some choose well on their own, and a second question only makes them worse;
 * others always name a skill and need that question. Each model is tried once to find out.
 * A customer pays for every question to a cloud model, so that one is asked once and believed.
 */
export async function chooseSkill({ai, model, signal, question, skills}) {
  if (!skills.length) return null;
  const caller = createCaller(ai, model, signal);
  const message = shortened(question);
  const chosen = await nameSkill(caller, message, skills);
  if (!chosen || ai.billed) return chosen;
  if (!namesOnly.has(ai)) namesOnly.set(ai, new Map());
  const known = namesOnly.get(ai);
  if (!known.has(model)) {
    let reliable = true;
    for (const probe of PROBES) reliable &&= !await nameSkill(caller, probe, BUILT_IN);
    known.set(model, reliable);
  }
  if (known.get(model)) return chosen;
  const likely = await likelyYes(caller, `Message:\n<message>\n${message}\n</message>\n\nTask: ${chosen.description}\n\n` +
    'Is the message asking for this task? Answer with one word: yes or no.');
  return likely >= 0.4 ? chosen : null;
}

const choicePrompt = (message, skills) => `Message:\n<message>\n${message}\n</message>\n\n` +
    `Kinds of task:\n${skills.map(s => `- ${s.name}: ${s.description}`).join('\n')}\n` +
    '- None: anything else, such as questions, greetings or writing something new.\n\n' +
    // Without this, a message that is only the material, such as a recipe to convert, got no skill.
    'The message can ask for the task, or be only the material for it. Which kind of task fits the message? Answer with the name only.';

export const CHOICE_TOKENS = 24;
async function nameSkill(caller, message, skills) {
  const {text} = await caller.call(choicePrompt(message, skills), {maxTokens: CHOICE_TOKENS});
  const answer = text.toLowerCase();
  return skills.filter(s => answer.includes(s.name.toLowerCase())).sort((a, b) => b.name.length - a.name.length)[0] ?? null;
}
