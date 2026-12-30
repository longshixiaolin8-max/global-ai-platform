// Projects keep the chats, files and reports of one piece of work apart from the others.
// What is in no project has project_id NULL. That is also what every reader sees who names no project, so forgetting it never mixes two projects.
import {randomUUID} from 'node:crypto';
import {tx} from './db.mjs';

const MAX_PROJECTS = 50, MAX_NAME = 60;
const MAX_INSTRUCTIONS = 500; // characters, because they are sent with every message
/** For an export: everything, whatever project it is in. */
export const EVERYWHERE = Symbol('everywhere');
/** A condition on the column project_id, and its two values. */
export const inScope = (table = '') => `(? OR ${table && `${table}.`}project_id IS ?)`;
export const scope = project => project === EVERYWHERE ? [1, null] : [0, project];

export class Projects {
  #db;
  constructor(db) { this.#db = db; }

  list(userId) { return this.#db.prepare('SELECT id, name, instructions FROM projects WHERE user_id=? ORDER BY name COLLATE NOCASE, id').all(userId); }

  has(userId, id) { return Boolean(this.#db.prepare('SELECT 1 FROM projects WHERE id=? AND user_id=?').get(id, userId)); }

  /** What the user wants in every answer of this project, or ''. */
  instructions(userId, id) { return this.#db.prepare('SELECT instructions FROM projects WHERE id=? AND user_id=?').get(id, userId)?.instructions ?? ''; }

  /** A new project, or a change of one. Without instructions those it has stay. */
  /** Whether no more can be added. */
  full(userId) { return this.list(userId).length >= MAX_PROJECTS; }

  save(userId, {name: given, instructions: wanted = null}, id = null) {
    const name = typeof given === 'string' ? given.replace(/\s+/g, ' ').trim() : '';
    if (wanted !== null && (typeof wanted !== 'string' || wanted.trim().length > MAX_INSTRUCTIONS)) return {ok: false, reason: 'project_instructions_too_long'};
    if (!name || name.length > MAX_NAME || /\p{Cc}/u.test(name)) return {ok: false, reason: 'invalid_project_name'};
    return tx(this.#db, () => {
      if (id && !this.has(userId, id)) return {ok: false, reason: 'project_not_found'};
      const all = this.list(userId);
      if (all.some(p => p.name === name && p.id !== id)) return {ok: false, reason: 'project_exists'};
      if (id) this.#db.prepare('UPDATE projects SET name=? WHERE id=?').run(name, id);
      else if (all.length >= MAX_PROJECTS) return {ok: false, reason: 'too_many_projects'};
      else this.#db.prepare('INSERT INTO projects (id,user_id,name,created_at) VALUES (?,?,?,?)').run(id = randomUUID(), userId, name, Date.now());
      if (wanted !== null) this.#db.prepare('UPDATE projects SET instructions=? WHERE id=?').run(wanted.trim(), id);
      return {ok: true, id, name};
    });
  }

  /** What was in it stays, without a project. */
  remove(userId, id) {
    return tx(this.#db, () => {
      if (!this.has(userId, id)) return {ok: false, reason: 'project_not_found'};
      // Its files would be out of reach for the report.
      if (this.#db.prepare("SELECT 1 FROM reports WHERE project_id=? AND state='running'").get(id)) return {ok: false, reason: 'project_busy'};
      this.#db.prepare('DELETE FROM projects WHERE id=?').run(id);
      return {ok: true};
    });
  }

  /** kind: 'conversations' or 'documents'. project: an id, or null for none. */
  move(userId, kind, id, project) {
    return tx(this.#db, () => (project === null || this.has(userId, project)) &&
      this.#db.prepare(`UPDATE ${kind} SET project_id=? WHERE id=? AND user_id=?`).run(project, id, userId).changes === 1);
  }
}

/** The part of the system prompt with the instructions of a project. */
export const projectPrompt = instructions => instructions && `\n\nThe user wants this in every answer of this project:\n${instructions}`;
