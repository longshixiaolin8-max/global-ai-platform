// Asks a REAL local model about the PowerPoint and Excel fixtures, through the app's own search.
// Usage: node server/e2e/office.mjs <model>   ONLY=whole asks only what needs a whole table.
import {readFileSync, readdirSync} from 'node:fs';
import {openDatabase} from '../db.mjs';
import {Embeddings} from '../embeddings.mjs';
import {Knowledge, questionWithPassages} from '../knowledge.mjs';
import {LocalAI} from '../local-ai.mjs';
import {readSheets} from '../sheets.mjs';
import {readSlides} from '../slides.mjs';

const model = process.argv[2], fixtures = new URL('../../test/fixtures/', import.meta.url);
if (!model) throw new Error('Give a model');
const {parts, whole} = JSON.parse(readFileSync(new URL('knowledge/office-questions.json', fixtures)));
const ai = new LocalAI({url: process.env.LOCAL_AI_URL ?? 'http://127.0.0.1:11434', maxTokens: 400}), db = openDatabase(), knowledge = new Knowledge(db);
db.exec("INSERT INTO users (id,email,password_hash,plan,created_at) VALUES ('u','u@example.com','x','free',0)");
for (const [dir, read] of [['slides/', readSlides], ['sheets/', readSheets]]) for (const name of readdirSync(new URL(dir, fixtures)).filter(n => /x$/.test(n)))
  knowledge.addPages('u', name, read(readFileSync(new URL(dir + encodeURIComponent(name), fixtures))).pages);
const embeddings = new Embeddings({db, ai});
embeddings.start();
for (let s; (s = await embeddings.status('u')).pending;) { if (!s.available) throw new Error('embeddinggemma is not installed'); await new Promise(r => setTimeout(r, 100)); }
if (process.env.ONLY === 'whole') parts.length = 0;
const questions = [...parts, ...whole], vectors = [];
for (const [question] of questions) vectors.push(await embeddings.query(question));
const SYSTEM = 'You are a helpful assistant. Answer clearly and concisely in the language the user writes in. If you are not sure of something, say so.';
const UNKNOWN = /(?:cannot|can't|not (?:able|possible|contain|enough|show)|n't (?:contain|have|show|include)|only (?:part|some|show|contain)|incomplete)|(?:含まれて|記載されて|わかり|分かり|計算でき)ません/i;
const right = {parts: 0, whole: 0};
for (const [i, [question, expected]] of questions.entries()) {
  const passages = knowledge.search('u', question, {vector: vectors[i], maxTokens: 1500}), kind = i < parts.length ? 'parts' : 'whole';
  let text = '';
  for await (const part of ai.chat({model, thinking: false, messages: [{role: 'system', content: SYSTEM}, {role: 'user', content: questionWithPassages(question, passages)}]})) text += part.text ?? '';
  const good = kind === 'parts' ? expected.every(e => new RegExp(e, 'i').test(text)) : new RegExp(expected, 'i').test(text) || UNKNOWN.test(text);
  if (good) right[kind]++;
  console.log(`${good ? 'right' : 'WRONG'} (${kind}) ${question}\n    from ${passages.map(p => `${p.name} ${p.page}`).join(', ') || 'nothing'}\n    ${text.trim().replace(/\n+/g, '\n    ')}`);
}
console.log(`${model}: one place ${right.parts} of ${parts.length}, whole table ${right.whole} of ${whole.length}`);
process.exit();
