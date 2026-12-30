// When may a new message get only the passages of the answer before it? Counts mistakes over all pairs of saved questions.
// Needs embeddinggemma, no chat model. Usage: node server/e2e/follow-gate.mjs
import {readFileSync, readdirSync} from 'node:fs';
import {openDatabase} from '../db.mjs';
import {Embeddings, similarity, UNRELATED} from '../embeddings.mjs';
import {Knowledge} from '../knowledge.mjs';
import {LocalAI} from '../local-ai.mjs';

const fixtures = new URL('../../test/fixtures/', import.meta.url), json = name => JSON.parse(readFileSync(new URL(name, fixtures)));
const db = openDatabase(), knowledge = new Knowledge(db);
db.exec("INSERT INTO users (id,email,password_hash,plan,created_at) VALUES ('u','u@example.com','x','free',0)");
for (const dir of ['semantic/', 'knowledge/'])
  for (const name of readdirSync(new URL(dir, fixtures)).filter(n => /\.(md|txt)$/.test(n)))
    knowledge.add('u', name, readFileSync(new URL(encodeURIComponent(name), new URL(dir, fixtures))));
const embeddings = new Embeddings({db, ai: new LocalAI({url: process.env.LOCAL_AI_URL ?? 'http://127.0.0.1:11434', maxTokens: 10})});
embeddings.start();
for (let s; (s = await embeddings.status('u')).pending;) { if (!s.available) throw new Error('embeddinggemma is not installed'); await new Promise(r => setTimeout(r, 100)); }
const passages = db.prepare(`SELECT p.id, d.name, p.content, v.vector AS s FROM passages p JOIN documents d ON d.id=p.document_id
  JOIN passage_vectors v ON v.passage_id=p.id`).all().map(p => ({...p, vector: new Int8Array(p.s.buffer, p.s.byteOffset, p.s.length)}));

// Complete questions, each with the passage that answers it.
const complete = [];
for (const set of Object.values(json('semantic/cases.json')).filter(s => typeof s === 'object'))
  for (const [q, name, text] of Object.values(set).flat().filter(c => c.length === 3)) complete.push([q, p => p.name === name && p.content.includes(text)]);
for (const {q, right = [], missing} of json('knowledge/file-questions.json').questions)
  if (!missing) complete.push([q, p => right.every(r => new RegExp(r, 'i').test(p.content))]);
const measure = async q => { const v = await embeddings.query(q); return {q, v, best: Math.max(...passages.map(p => similarity(v, p.vector)))}; };
const questions = [];
for (const [q, answers] of complete) { const ids = passages.filter(answers).map(p => p.id); if (ids.length) questions.push({...await measure(q), ids}); }
// Messages that continue; the passage before is the one found best for the first question.
const vague = [];
for (const [first, next] of Object.values(json('knowledge/follow-ups.json')).flatMap(s => s.about ?? [])) {
  const v = await embeddings.query(first), old = passages.toSorted((a, b) => similarity(v, b.vector) - similarity(v, a.vector))[0];
  vague.push({...await measure(next), old: old.vector});
}
console.log(`${questions.length} complete questions, ${vague.length} that continue`);
for (const clear of [0.42, 0.44, 0.46, 0.48, 0.5, 0.52, 0.55, 1]) {
  let pairs = 0, lost = 0;
  const which = new Set();
  for (const b of questions) for (const p of passages) if (!b.ids.includes(p.id)) {
    pairs++;
    if (b.best < clear && similarity(b.v, p.vector) >= UNRELATED) { lost++; which.add(b.q); }
  }
  const kept = vague.filter(m => m.best < clear && similarity(m.v, m.old) >= UNRELATED).length;
  console.log(`below ${clear.toFixed(2)}: ${kept} of ${vague.length} continue, ${lost} of ${pairs} complete questions would lose their passage (${which.size} different: ${[...which].slice(0, 6).join(' / ')})`);
}
process.exit();
