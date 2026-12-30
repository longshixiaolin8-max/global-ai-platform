import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {openDatabase} from '../server/db.mjs';
import {createApp} from '../server/app.mjs';
import {estimateTokens} from '../server/local-ai.mjs';
import {MAX_MEMORY_TOKENS, Memories, suggestMemory} from '../server/memories.mjs';

function setup() {
  const db = openDatabase();
  for (const id of ['a', 'b']) db.prepare("INSERT INTO users (id,email,password_hash,plan,created_at) VALUES (?,?,'x','free',0)").run(id, `${id}@example.com`);
  return {db, memories: new Memories(db)};
}
const model = answer => ({prompts: [], async *chat({messages}) { this.prompts.push(messages[0].content); yield {text: answer}; yield {done: true}; }});

test('notes are private, limited in size, and deleted with the account', () => {
  const {db, memories} = setup();
  const {id} = memories.save('a', '  I am\n left-handed. ');
  assert.deepEqual(memories.list('a').map(m => m.text), ['I am left-handed.']);
  assert.equal(memories.save('a', 'I am left-handed.').id, id);
  assert.equal(memories.list('a').length, 1);
  assert.deepEqual(memories.list('b'), []);
  assert.equal(memories.remove('b', id), false);
  assert.equal(memories.save('b', 'x', id).reason, 'not_found');
  assert.equal(memories.save('a', ' ').reason, 'memory_empty');
  assert.equal(memories.save('a', 'x'.repeat(301)).reason, 'memory_too_long');
  assert.equal(memories.save('a', 'I am right-handed.', id).ok, true);
  let result;
  for (let i = 0; i < 100 && (result = memories.save('a', `${i} ${'長'.repeat(40)}`)).ok; i++);
  assert.equal(result.reason, 'memory_full');
  assert.ok(memories.usedTokens('a') <= MAX_MEMORY_TOKENS);
  db.exec("DELETE FROM users WHERE id='a'");
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM memories').get().n, 0);
});

test('the prompt holds the newest notes that fit', () => {
  const {memories} = setup();
  assert.equal(memories.prompt('a', 400), '');
  for (let i = 0; i < 8; i++) memories.save('a', `Note ${i} ${'word '.repeat(20)}`);
  const all = memories.prompt('a', 460), some = memories.prompt('a', 160);
  assert.match(all, /- Note 0 .*\n- Note 1 /);
  assert.match(some, /Note 7/);
  assert.doesNotMatch(some, /Note 0/);
  assert.ok(estimateTokens(some) <= 160);
  assert.equal(memories.prompt('a', 10), '');
});

test('a suggestion is always a sentence the user wrote, never quoted or pasted text', async () => {
  const suggest = (answer, message) => suggestMemory({ai: model(answer), model: 'm', message});
  assert.equal(await suggest('2', 'Compare these pans. My stove is induction.'), 'My stove is induction.');
  assert.equal(await suggest('Line 1', '左利きです。はさみを選んでください。'), '左利きです。');
  for (const answer of ['0', 'none', '9', '']) assert.equal(await suggest(answer, 'Hello there.'), null);
  assert.equal(await suggest('2', '英語にしてください。「私は大阪に住んでいます。」'), null);
  assert.equal(await suggest('2', 'Translate this. "I live in Rome."'), null);
  assert.equal(await suggest('1', 'I live in Rome. '.repeat(20)), null);
  assert.equal(await suggest('1', '```'), null);
});

test('notes reach the model only when saved and switched on', async t => {
  const ai = model('1');
  Object.assign(ai, {models: async () => ['m'], embeddingModel: async () => null, continues: async () => false, async *chat({messages}) {
    this.prompts.push(messages); yield {text: '1'}; yield {done: true, finishReason: 'stop', inputTokens: 1, outputTokens: 1}; }});
  const app = createApp({db: openDatabase(), ai, log: () => {}, plans: {free: {weeklyUnits: 9, monthlyUnits: 9, maxConcurrent: 2}}});
  app.listen(0, '127.0.0.1');
  await once(app, 'listening');
  t.after(async () => { await app.stopJobs(); app.closeAllConnections(); app.close(); });
  const origin = `http://127.0.0.1:${app.address().port}`;
  let cookie = '', n = 0;
  const call = async (method, path, body) => {
    const response = await fetch(origin + path, {method, body: body && JSON.stringify(body), headers: {origin, cookie, 'content-type': 'application/json'}});
    cookie = response.headers.get('set-cookie')?.split(';')[0] ?? cookie;
    const text = await response.text();
    return {status: response.status, text, json: text.includes('\n') ? null : JSON.parse(text)};
  };
  assert.equal((await call('GET', '/api/memories')).status, 401);
  await call('POST', '/api/register', {email: 'a@example.com', password: 'correct horse battery'});
  assert.equal((await call('POST', '/api/memories/suggest', {content: 'I am vegan. Hi.', model: 'm'})).json.text, 'I am vegan.');
  assert.deepEqual((await call('GET', '/api/memories')).json.memories, []); // suggesting saves nothing
  const saved = await call('POST', '/api/memories', {text: 'I am vegan.'});
  assert.equal(saved.status, 201);
  assert.equal((await call('POST', '/api/memories/suggest', {content: 'I am vegan. Hi.', model: 'm'})).json.text, null);
  assert.equal((await call('POST', '/api/memories/suggest', {content: 'I am vegan.', model: 'other'})).json.text, null);

  const chat = (await call('POST', '/api/conversations')).json.id;
  const set = async settings => (await call('PUT', '/api/memories/settings', settings));
  const system = async () => {
    const {status} = await call('POST', `/api/conversations/${chat}/messages`, {requestId: `request-${n++}`, content: 'Dinner?', model: 'm', useMemory: true}); // older pages send a wish; the account decides
    assert.equal(status, 200);
    return ai.prompts.at(-1)[0].content;
  };
  assert.match(await system(), /- I am vegan\./);
  const {use, suggest} = (await call('GET', '/api/memories')).json;
  assert.deepEqual([use, suggest], [true, true]);
  for (const bad of [{}, {use: 'no'}, {suggest: 1}, {use: null}]) assert.equal((await set(bad)).status, 400);
  assert.deepEqual((await set({use: false})).json, {use: false, suggest: true, suggestPaid: false});
  assert.doesNotMatch(await system(), /vegan/);
  await call('POST', '/api/assist/questions', {content: 'Dinner', model: 'm'});
  assert.doesNotMatch(JSON.stringify(ai.prompts.at(-1)), /vegan/);
  const asked = ai.prompts.length;
  assert.equal((await call('POST', '/api/memories/suggest', {content: 'I like tea. Hi.', model: 'm'})).json.text, null);
  assert.deepEqual((await set({use: true, suggest: false})).json, {use: true, suggest: false, suggestPaid: false});
  assert.equal((await call('POST', '/api/memories/suggest', {content: 'I like tea. Hi.', model: 'm'})).json.text, null);
  assert.equal(ai.prompts.length, asked, 'the model does not even read the message');
  const mine = cookie;
  cookie = '';
  await call('POST', '/api/register', {email: 'b@example.com', password: 'correct horse battery'});
  assert.equal((await call('GET', '/api/memories')).json.suggest, true, 'another account has its own switches');
  cookie = mine;
  assert.match((await call('GET', '/api/export')).text, /"memorySettings":\{"use":true,"suggest":false,"suggestPaid":false\}/);
  assert.match((await call('GET', '/api/export')).text, /I am vegan\./);
  assert.equal((await call('PUT', `/api/memories/${saved.json.id}`, {text: 'I eat fish.'})).status, 200);
  assert.match(await system(), /- I eat fish\./);
  assert.equal((await call('DELETE', `/api/memories/${saved.json.id}`)).status, 200);
  assert.doesNotMatch(await system(), /fish/);
  assert.equal((await call('DELETE', `/api/memories/${saved.json.id}`)).status, 404);
});
