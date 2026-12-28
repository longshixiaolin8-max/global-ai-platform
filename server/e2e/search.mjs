// Measures file search with and without the REAL local embedding model.
// Usage: node server/e2e/search.mjs [tuning|final]   ('final' must not be used to choose limits or methods)
// FINDER_MODEL=qwen3.5:4b: with a local chat model in place of the cloud model that finds passages without an embedding model
// (passage-finder.mjs). It needs a context of 32k tokens. Without a graphics card a question takes half a minute.
import {readFileSync, readdirSync} from 'node:fs';
import {openDatabase} from '../db.mjs';
import {Embeddings} from '../embeddings.mjs';
import {Knowledge} from '../knowledge.mjs';
import {LocalAI} from '../local-ai.mjs';
import {MAX_FOUND, PassageFinder} from '../passage-finder.mjs';

const set = process.argv[2] ?? 'final', fixtures = new URL('../../test/fixtures/', import.meta.url);
const db = openDatabase(), knowledge = new Knowledge(db);
db.exec("INSERT INTO users (id,email,password_hash,plan,created_at) VALUES ('u','u@example.com','x','free',0)");
for (const dir of ['semantic/', 'knowledge/', '../../docs/'])
  for (const name of readdirSync(new URL(dir, fixtures)).filter(n => /\.(md|txt)$/.test(n)))
    knowledge.add('u', name, readFileSync(new URL(encodeURIComponent(name), new URL(dir, fixtures))));
const read = path => JSON.parse(readFileSync(new URL(path, fixtures)));
const cases = read('semantic/cases.json')[set], exact = read('knowledge/cases.json');
const ai = new LocalAI({url: process.env.LOCAL_AI_URL ?? 'http://127.0.0.1:11434', maxTokens: 40}), model = process.env.FINDER_MODEL, finder = new PassageFinder(knowledge);
const embeddings = new Embeddings({db, ai});
let started = performance.now();
if (!model) {
  embeddings.start();
  let status;
  while ((status = await embeddings.status('u')).pending && status.available) await new Promise(resolve => setTimeout(resolve, 100));
  if (!status.available) throw new Error('embeddinggemma is not installed');
  const {n, bytes} = db.prepare('SELECT COUNT(*) AS n, SUM(length(vector)) AS bytes FROM passage_vectors').get();
  console.log(`${n} passages prepared in ${((performance.now() - started) / 1000).toFixed(1)} s, ${bytes / n} bytes each`);
}
for (const meaning of [false, true]) {
  started = performance.now();
  let asked = 0;
  const search = async question => {
    asked++;
    if (!meaning) return knowledge.search('u', question);
    if (!model) return knowledge.search('u', question, {vector: await embeddings.query(question)});
    const chosen = await finder.find({ai, model, userId: 'u', question});
    return knowledge.search('u', question, chosen.length ? {chosen, limit: MAX_FOUND} : {});
  };
  console.log(`\n${meaning ? `Words and ${model ?? 'meaning'}` : 'Words only'}`);
  for (const [label, list] of [[`other words (${set})`, cases.paraphrased], ...(model ? [] : [['same words', exact.answerable]])]) {
    let first = 0, found = 0;
    for (const [question, name, evidence] of list) {
      const rank = (await search(question)).findIndex(p => p.name === name && p.content.includes(evidence));
      first += rank === 0; found += rank >= 0;
      if (rank < 0 && meaning) console.log(`  missed: ${question}`);
    }
    console.log(`  ${label}: first ${first}/${list.length}, in the top ${meaning && model ? MAX_FOUND : 4} ${found}/${list.length}`);
  }
  let empty = 0;
  const unrelated = [...cases.unrelated, ...(model ? [] : exact.unanswerable)];
  for (const question of unrelated) {
    const [found] = await search(question);
    if (!found) empty++; else console.log(`  false match: ${question} -> ${found.name}`);
  }
  console.log(`  unrelated questions with no result: ${empty}/${unrelated.length}\n  ${((performance.now() - started) / asked).toFixed(0)} ms per question`);
}
await embeddings.stop();
