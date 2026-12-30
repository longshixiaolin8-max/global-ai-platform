import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {openDatabase} from '../server/db.mjs';
import {Knowledge} from '../server/knowledge.mjs';
import {Embeddings, MIN_SIMILARITY, pack, similarity} from '../server/embeddings.mjs';
import {LocalAI} from '../server/local-ai.mjs';

// A stand-in model: texts about the same topic get the same direction.
const TOPICS = [/bag|suitcase/i, /coffee|espresso/i, /rent|landlord/i];
const vectorOf = text => [...TOPICS.map(t => t.test(text) ? 1 : 0), 0.05];
function fakeAI(overrides = {}) {
  const calls = [];
  return {calls, model: 'embeddinggemma:latest', async embeddingModel() { return this.model; },
    async embed({input}) { calls.push(input); return input.map(vectorOf); }, ...overrides};
}
function setup(ai = fakeAI(), options = {}) {
  const db = openDatabase(), logged = [];
  for (const id of ['a', 'b']) db.prepare("INSERT INTO users (id,email,password_hash,plan,created_at) VALUES (?,?,'x','free',0)").run(id, `${id}@example.com`);
  const knowledge = new Knowledge(db), embeddings = new Embeddings({db, ai, log: e => logged.push(e.message), ...options});
  const add = (user, name, text) => knowledge.add(user, name, Buffer.from(text)).id;
  const ready = async user => { for (let i = 0; i < 300 && (await embeddings.status(user)).pending; i++) await new Promise(r => setTimeout(r, 5)); };
  const find = async (user, q) => knowledge.search(user, q, {vector: await embeddings.query(q)}).map(p => p.name);
  return {db, ai, knowledge, embeddings, add, ready, find, logged, stored: () => db.prepare('SELECT COUNT(*) AS n FROM passage_vectors').get().n};
}

test('a question finds a file that shares its meaning but none of its words', async () => {
  const s = setup();
  s.add('a', 'insurance.txt', 'Lost bags are covered up to 1,500 USD.');
  s.add('a', 'kitchen.txt', 'Coffee beans cost 80 euros.');
  const question = 'My suitcase never arrived';
  assert.deepEqual(await s.find('a', question), []); // not prepared yet: words only, and no error
  s.embeddings.start();
  await s.ready('a');
  assert.deepEqual(await s.find('a', question), ['insurance.txt']);
  assert.deepEqual(await s.find('a', 'What is the capital of Mongolia?'), []);
  assert.deepEqual(await s.find('b', question), []); // another user's files stay private
  assert.deepEqual(Object.keys(s.knowledge.search('a', question, {vector: await s.embeddings.query(question)})[0]).sort(),
    ['content', 'documentId', 'endLine', 'name', 'page', 'position', 'startLine']);
});

test('both kinds of search are merged without repeats, and limits still hold', async () => {
  const s = setup();
  s.add('a', 'both.txt', 'The espresso machine needs coffee beans.');
  s.add('a', 'meaning.txt', 'Coffee is served at noon.');
  s.add('a', 'words.txt', 'This machine prints labels for the espresso bag.');
  s.embeddings.start(); await s.ready('a');
  assert.deepEqual((await s.find('a', 'espresso machine')).sort(), ['both.txt', 'meaning.txt', 'words.txt']);
  assert.equal((await s.find('a', 'espresso machine'))[0], 'both.txt');
  const vector = await s.embeddings.query('espresso machine');
  assert.equal(s.knowledge.search('a', 'espresso machine', {vector, limit: 1}).length, 1);
  assert.equal(s.knowledge.search('a', 'espresso machine', {vector, maxTokens: 3}).length, 0);
});

test('a vague next message keeps the passage the last answer named, a clear or unrelated one does not', async () => {
  // Likeness to the bag, the coffee and the rent file. The rest is about something else.
  const next = {'How do I fix that?': [0, 0.4, 0.45, 0.8], 'And the landlord?': [0, 0.4, 0.9, 0.17], 'Capital of Peru?': [0.1, 0.2, 0.1, 0.97]};
  const s = setup(fakeAI({async embed({input}) { return input.map(t => Object.entries(next).find(([q]) => t.includes(q))?.[1] ?? vectorOf(t)); }}));
  const coffee = s.add('a', 'coffee.txt', 'Coffee machine: refill the tank.'), foreign = s.add('b', 'coffee.txt', 'Secret coffee plans.');
  s.add('a', 'rent.txt', 'The rent is due on the first.');
  s.embeddings.start(); await s.ready('a'); await s.ready('b');
  const search = async (q, before, more) => s.knowledge.search('a', q, {vector: await s.embeddings.query(q), before, ...more}).map(p => p.name);
  const before = [{documentId: coffee, position: 0}];
  assert.deepEqual(await search('How do I fix that?', []), ['rent.txt', 'coffee.txt']);
  assert.deepEqual(await search('How do I fix that?', before), ['coffee.txt', 'rent.txt']); // first, and only once
  assert.deepEqual(await search('How do I fix that?', before, {limit: 1}), ['coffee.txt']);
  assert.deepEqual(await search('And the landlord?', before), ['rent.txt']);
  assert.deepEqual(await search('Capital of Peru?', before), []);
  // Another user's file and one that is gone are passed over.
  assert.deepEqual(await search('How do I fix that?', [{documentId: foreign, position: 0}, {documentId: coffee, position: 9}]), ['rent.txt', 'coffee.txt']);
  assert.deepEqual(s.knowledge.search('a', 'How do I fix that?', {before}), []); // without meaning it cannot be told
});

test('shared words alone are not enough when the meaning is far away', async () => {
  const s = setup();
  s.add('a', 'rent.txt', 'The landlord sends a joke with the rent letter.');
  assert.deepEqual(await s.find('a', 'Tell me a joke about coffee'), ['rent.txt']); // words only
  s.embeddings.start(); await s.ready('a');
  assert.deepEqual(await s.find('a', 'Tell me a joke about coffee'), []);
});

test('vectors go away with the file, including one deleted while it is being read', async () => {
  let release; const gate = new Promise(resolve => { release = resolve; });
  const s = setup(fakeAI({async embed({input}) { await gate; return input.map(vectorOf); }}));
  const first = s.add('a', 'one.txt', 'A bag.');
  s.add('a', 'two.txt', 'The rent.');
  s.embeddings.start();
  await new Promise(resolve => setTimeout(resolve, 20));
  s.knowledge.remove('a', first);
  release();
  await s.ready('a');
  assert.equal(s.stored(), 1);
  s.db.prepare("DELETE FROM users WHERE id='a'").run();
  assert.equal(s.stored(), 0);
});

test('without the model or when it fails, search falls back to words', async () => {
  const none = setup(fakeAI({model: null}));
  none.add('a', 'x.txt', 'Lost bag rules.');
  none.embeddings.start();
  assert.deepEqual(await none.embeddings.status('a'), {available: false, pending: 1});
  assert.deepEqual(await none.find('a', 'lost bag'), ['x.txt']);
  const broken = setup(fakeAI({async embed() { throw new Error('crashed'); }}));
  broken.add('a', 'x.txt', 'Lost bag rules.');
  broken.embeddings.start();
  assert.deepEqual(await broken.find('a', 'lost bag'), ['x.txt']);
  assert.ok(broken.logged.includes('crashed'));
  await broken.embeddings.stop();
});

test('files added during indexing are included, answers come first, and stopping is safe', async () => {
  let busy = true;
  const s = setup(fakeAI(), {busy: () => busy});
  s.add('a', 'one.txt', 'A bag.');
  s.embeddings.start();
  await new Promise(resolve => setTimeout(resolve, 30));
  assert.equal(s.ai.calls.length, 0);
  s.add('a', 'two.txt', 'The rent.');
  s.embeddings.start();
  busy = false;
  await s.ready('a');
  assert.equal(s.stored(), 2);
  busy = true;
  s.add('a', 'three.txt', 'Coffee.');
  s.embeddings.start();
  await s.embeddings.stop();
  assert.equal(s.stored(), 2);
  s.embeddings.start(); // ignored after stop
  assert.deepEqual(s.logged, []);
});

test('packed vectors keep their direction, and unusable ones are refused', () => {
  const random = seed => Array.from({length: 768}, (_, i) => Math.sin(seed * (i + 1) * 12.9898));
  const cosine = (a, b) => a.reduce((n, v, i) => n + v * b[i], 0) / Math.hypot(...a) / Math.hypot(...b);
  const a = random(1), b = a.map((v, i) => v + random(2)[i]);
  assert.ok(Math.abs(similarity(pack(a), pack(b)) - cosine(a, b)) < 0.005);
  assert.equal(pack(a).byteLength, 768);
  assert.equal(similarity(pack(a), pack([1, 2])), 0);
  assert.equal(similarity(pack([0, 0]), pack([1, 2])), 0);
  for (const bad of [null, [], [NaN], ['1']]) assert.throws(() => pack(bad));
  assert.ok(MIN_SIMILARITY > 0 && MIN_SIMILARITY < 1);
});

test('embedding models are not offered for chat, and vectors keep their order', async t => {
  const server = createServer(async (req, res) => {
    if (req.url === '/v1/models') return res.end(JSON.stringify({data: ['qwen3.5:4b', 'embeddinggemma:latest', 'nomic-embed-text', 'bge-m3:latest', 'all-minilm'].map(id => ({id}))}));
    let raw = ''; for await (const part of req) raw += part;
    const {input} = JSON.parse(raw);
    res.end(JSON.stringify({data: input.slice(0, input[0] === 'short' ? 1 : undefined).map((x, index) => ({index, embedding: [x.length]})).reverse()}));
  });
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  t.after(() => { server.closeAllConnections(); server.close(); });
  const ai = new LocalAI({url: `http://127.0.0.1:${server.address().port}`, maxTokens: 10});
  assert.deepEqual(await ai.models(), ['qwen3.5:4b']);
  assert.equal(await ai.embeddingModel(), 'embeddinggemma:latest');
  assert.deepEqual(await ai.embed({model: 'm', input: ['a', 'bbb']}), [[1], [3]]);
  await assert.rejects(ai.embed({model: 'm', input: ['short', 'x']}), /number of vectors/);
});
