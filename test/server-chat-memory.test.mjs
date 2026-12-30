import test from 'node:test';
import assert from 'node:assert/strict';
import {openDatabase} from '../server/db.mjs';
import {buildContext, ChatMemory} from '../server/chat-memory.mjs';
import {ChatStore} from '../server/chat-store.mjs';
import {Embeddings} from '../server/embeddings.mjs';
import {estimateTokens} from '../server/local-ai.mjs';

const MAX = 1000;
const turn = (n, answer = 'y'.repeat(400), question = `question ${n}`) =>
  [{role: 'user', content: question}, {role: 'assistant', content: `answer ${n} ${answer}`}];
const turns = n => Array.from({length: n}, (_, i) => turn(i)).flat();
const cost = list => list.reduce((n, m) => n + estimateTokens(m.content), 0);
const build = (history, extra = {}) => buildContext({system: 's', history, question: 'Q', maxTokens: MAX, ...extra});

test('a chat that fits is sent unchanged', () => {
  const history = turns(5);
  assert.deepEqual(build(history, {recall: [{index: 0, role: 'user', content: 'x'}]}),
    [{role: 'system', content: 's'}, ...history, {role: 'user', content: 'Q'}]);
});

test('a long chat keeps the newest turns and all of the user\'s own messages', () => {
  const messages = build(turns(20));
  assert.ok(cost(messages) <= MAX);
  assert.deepEqual(messages.map(m => m.role), ['system', ...Array.from({length: messages.length - 1}, (_, i) => i % 2 ? 'assistant' : 'user')]);
  assert.match(messages.at(-2).content, /^answer 19 /);
  const all = messages.map(m => m.content).join('\n');
  for (let i = 0; i < 20; i++) assert.match(all, new RegExp(`question ${i}\\b`));
  assert.doesNotMatch(all, /answer 0\b/);
});

test('between two steps the beginning of the input stays the same', () => {
  let same = 0, previous = build(turns(20));
  for (let n = 21; n <= 40; n++) {
    const next = build(turns(n));
    if (next[1].content === previous[1].content) same++;
    previous = next;
  }
  assert.ok(same >= 10, `${same} of 20`);
});

test('others are served while a very long chat is searched', async () => {
  const messages = Array.from({length: 1200}, (_, i) => ({id: i, role: i % 2 ? 'assistant' : 'user', content: `${'the red kite flies over the hill. '.repeat(60)}${i === 3 ? 'The walnut code is 7.' : ''}`}));
  let turns = 0, on = true;
  const count = () => { turns++; if (on) setImmediate(count); };
  count();
  const found = await new ChatMemory({db: null, embeddings: null}).recall({messages, question: 'What is the walnut code?', vector: null, maxTokens: 4000});
  on = false;
  assert.equal(found[0].index, 3);
  assert.ok(turns > 5, `${turns} turns`);
});

test('the limit holds for large questions, large messages and large recalled parts', () => {
  const huge = 'z'.repeat(9000), recall = Array.from({length: 8}, (_, i) => ({index: i, role: 'assistant', content: 'r'.repeat(300)}));
  for (const history of [turns(30), [...turns(20), ...turn(20, huge)], [...turn(0, '', huge), ...turns(20)], [...turns(20), ...turn(20, '', huge)]])
    for (const question of ['Q', 'q'.repeat(2000), 'q'.repeat(3600), 'q'.repeat(3940)]) {
      const messages = build(history, {question, recall});
      assert.ok(cost(messages) <= MAX, `${cost(messages)}`);
      assert.ok(messages.at(-1).content.endsWith(question));
    }
  // One pasted text does not push out the user's other messages.
  assert.match(build([...turns(3), ...turn(3, '', huge), ...turns(20)])[1].content, /question 0\n- question 1/);
});

// A stand-in search model: texts about the same topic get the same direction.
function setup({fail = false, model = 'embeddinggemma'} = {}) {
  const db = openDatabase(), chats = new ChatStore(db), read = [], logged = [];
  db.exec("INSERT INTO users (id,email,password_hash,plan,created_at) VALUES ('a','a@example.com','x','free',0), ('b','b@example.com','x','free',0)");
  const embeddings = new Embeddings({db, log: () => {}, ai: {async embeddingModel() { return model; }, async embed({input}) {
    if (fail) throw new Error('crashed');
    read.push(...input);
    return input.map(t => [/station|platform/i.test(t) ? 1 : 0, /cake|dessert/i.test(t) ? 1 : 0, 0.05]);
  }}});
  const memory = new ChatMemory({db, embeddings, log: e => logged.push(e.message)}), {id} = chats.create('a');
  const add = ([q, a]) => chats.addTurn('a', id, {question: q.content, answer: a.content, model: 'm', truncated: false});
  add(turn(0, 'Trains leave from the northern platform.'));
  for (let i = 1; i < 20; i++) add(turn(i));
  const recall = async question => memory.recall({messages: chats.history('a', id), question, vector: await embeddings.query(question), maxTokens: MAX});
  return {db, chats, id, recall, read, logged};
}

test('an old answer is found again by its meaning and sent with the question', async () => {
  const s = setup();
  const recall = await s.recall('Which station was it?');
  assert.deepEqual(recall.map(p => [p.index, p.role]), [[1, 'assistant']]);
  const last = build(s.chats.history('a', s.id), {question: 'Which station was it?', recall}).at(-1).content;
  assert.match(last, /You wrote: answer 0 Trains leave from the northern platform\.[\s\S]*Which station was it\?$/);
  assert.deepEqual(await s.recall('A good dessert?'), []);
  const before = s.read.length;
  await s.recall('Which station was it?');
  assert.equal(s.read.length, before + 1); // only the question: older parts are read once
  assert.deepEqual(s.chats.history('b', s.id), []);
  s.chats.remove('a', s.id);
  assert.equal(s.db.prepare('SELECT COUNT(*) AS n FROM message_vectors').get().n, 0);
});

test('without the search model, or when it fails, words are used', async () => {
  for (const options of [{model: null}, {fail: true}]) {
    const s = setup(options);
    assert.deepEqual((await s.recall('northern trains')).map(p => p.index), [1]);
  }
});
