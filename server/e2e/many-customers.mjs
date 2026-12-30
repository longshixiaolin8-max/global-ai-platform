// Whether a search in the files of one person takes longer the more other customers there are. No model, costs nothing; about five
// minutes and 1 GB of disk for 200 others. With SMALL_MACHINE=0.25,1000 before it, the searches run as on a small server (small-machine.mjs).
// Usage: node server/e2e/many-customers.mjs <empty folder for the test database> [numbers of other customers: 0 20 60 200]
import {spawnSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {readFileSync, statSync} from 'node:fs';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {openDatabase} from '../db.mjs';
import {Knowledge} from '../knowledge.mjs';
import {node} from './small-machine.mjs';

const TIMES = 15, QUESTIONS = ['Which words are about the coffee machine and the reports?', 'How long did the model take to write an answer from the files?'];
const [folder, ...rest] = process.argv.slice(2), file = join(folder ?? '', 'many.sqlite');
if (!folder) { console.error('Give an empty folder for the test database.'); process.exit(1); }

if (rest[0] === 'search') {
  const db = openDatabase(file), knowledge = new Knowledge(db), me = db.prepare("SELECT id FROM users WHERE email='me'").get().id;
  const milliseconds = work => {
    const times = [];
    for (let i = 0; i < TIMES; i++) for (const q of QUESTIONS) { const started = performance.now(); work(q); times.push(performance.now() - started); }
    times.sort((a, b) => a - b);
    return `${times[times.length >> 1].toFixed(1)} ms, at most ${times.at(-1).toFixed(1)} ms`;
  };
  console.log(`  search: ${milliseconds(q => knowledge.search(me, q))}; before a model looks for passages: ${milliseconds(q => knowledge.passages(me, {limit: 400, questions: [q]}))}`);
} else {
  const db = openDatabase(file), knowledge = new Knowledge(db), words = readFileSync(fileURLToPath(new URL('../../docs/EXPERIMENTS.md', import.meta.url)), 'utf8').match(/[A-Za-z]{2,}/g);
  let seed = 7, others = 0;
  const any = n => (seed = (seed * 48271) % 2147483647) % n;
  const text = length => { let s = ''; for (let n = 1; s.length < length; n++) s += words[any(words.length)] + (n % 14 ? ' ' : n % 98 ? '. ' : '.\n\n'); return Buffer.from(s); };
  const customer = (email, files, length) => {
    const id = randomUUID();
    db.prepare("INSERT INTO users (id,email,password_hash,plan,created_at) VALUES (?,?,'x','free',1)").run(id, email);
    for (let i = 0; i < files; i++) if (!knowledge.add(id, `${i}.md`, text(length)).ok) throw new Error('A file was not accepted');
  };
  customer('me', 1, 100_000);
  for (const goal of rest.length ? rest.map(Number) : [0, 20, 60, 200]) {
    while (others < goal) customer(`other-${others++}`, 5, 200_000);
    db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
    console.log(`${others} others with a million characters each (${Math.round(statSync(file).size / 1e6)} MB), middle of ${TIMES * QUESTIONS.length}:`);
    const [command, args] = node(fileURLToPath(import.meta.url), folder, 'search');
    if (spawnSync(command, args, {stdio: 'inherit'}).status) process.exit(1);
  }
}
