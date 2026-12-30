import test from 'node:test';
import assert from 'node:assert/strict';
import {openDatabase} from '../server/db.mjs';
import {Knowledge} from '../server/knowledge.mjs';
import {MAX_FOUND, PassageFinder, shorten} from '../server/passage-finder.mjs';

test('a passage is shortened to the words that tell it apart, in their order', async () => {
  const [rent, pets] = await shorten(['The rent of the flat is 900 dollars. The rent is due monthly.', 'In the flat small dogs are allowed.']);
  assert.equal(rent, 'rent flat 900 dollars due monthly');
  assert.equal(pets, 'flat small dogs allowed');
  assert.equal((await shorten(['A rent of 900 dollars for the flat', 'The flat'], 13))[0], 'rent dollars'); // 13 bytes, the most telling first
  assert.deepEqual((await shorten(['有給休暇は3営業日前までに申請する。', '¿Cuánto cuesta?', ''])).map(Boolean), [true, true, false]);
  assert.ok(!/は|までに|する/.test((await shorten(['有給休暇は3営業日前までに申請する。', 'x']))[0]));
  assert.ok((await shorten([Array.from({length: 500}, (_, i) => `word${i}`).join(' '), 'x']))[0].split(' ').length === 30);
});

test('very many files stay below the highest size, and then a model first writes the words to look for', async () => {
  const db = openDatabase(), knowledge = new Knowledge(db), finder = new PassageFinder(knowledge), asked = [];
  let reply = '0.txt [1]', words = 'nonsense';
  for (const id of ['a', 'b']) db.prepare("INSERT INTO users (id,email,password_hash,plan,created_at) VALUES (?,?,'x','free',0)").run(id, `${id}@example.com`);
  const ai = {async *chat({messages}) { const text = messages.map(m => m.content).join(''); asked.push(text); yield {text: text.includes('Which words') ? words : reply}; yield {done: true}; }};
  const find = (question, earlier) => finder.find({ai, model: 'm', userId: 'a', question, earlier}), most = () => finder.most('a', (messages, tokens) => Buffer.byteLength(messages.map(m => m.content).join('')) + tokens);
  const text = (n, from) => Array.from({length: 150}, (_, i) => `term${from + n * 150 + i}`).join(' ');
  const fill = (name, count, from) => assert.ok(knowledge.add('a', name, Buffer.from(Array.from({length: count}, (_, n) => `# Part ${from + n}\n${text(n, from * 150)}\n`).join('\n'))).ok);
  knowledge.add('b', 'secret.txt', Buffer.from('term1 of somebody else'));
  assert.deepEqual(await find('anything'), []);
  assert.equal(asked.length, 0);
  for (let i = 0; i < 4; i++) fill(`${i}.txt`, 120, i * 120);
  const all = knowledge.countPassages('a');
  assert.ok(all >= 800 && all <= 1000, String(all));
  assert.equal((await find('Something')).length, 2); // with the one after it
  assert.ok(Buffer.byteLength(asked[0]) < 90_000 && asked[0].includes('File 3.txt') && !asked[0].includes('secret.txt'), `${Buffer.byteLength(asked[0])} bytes`);
  const cheaper = await most();
  for (let i = 4; i < 7; i++) fill(`${i}.txt`, 120, i * 120);
  assert.ok(await most() > cheaper, 'the price is still known');
  reply = '5.txt [1]';
  const priced = await most();
  knowledge.add('a', 'one more.txt', Buffer.from('A short note'));
  assert.ok(await most() > priced, 'with the question for the words, which names each file');
  const holds = async (found, term) => { const [id] = await found; return knowledge.passages('a', {limit: 2000}).find(p => p.id === id)?.content.includes(term); };
  assert.ok(await holds(find('Where is term100001?', 'Hello'), 'term100001'));
  assert.equal(asked.length, 3);
  assert.match(asked[1], /\n5\.txt: # Part 600 term90000[^]*before was: Hello\nThe person asks: Where is term100001\?/);
  assert.ok(asked[1].length < 3000 && asked[2].length < 2000 && !/somebody|secret/.test(asked[1] + asked[2]));
  // No word of the question is in the files, but one that the model thought of is, however long the question is.
  words = 'perhaps, TERM100002; "quoted" OR (term1';
  assert.ok(await holds(find('これはどこですか'), 'term100002'));
  assert.ok(await holds(find(Array.from({length: 200}, (_, i) => `absent${i}`).join(' ')), 'term100002'));
  assert.ok(asked.slice(1).reduce((n, t) => Math.max(n, Buffer.byteLength(t)), 0) < await most());
  words = 'nothing of this';
  const before = asked.length;
  assert.deepEqual(await find('Nothing shared'), []);
  assert.equal(asked.length, before + 1, 'nothing to read, so no second call');
});

test('others are answered while a list is made, and two questions at the same time make one', async () => {
  const db = openDatabase(), knowledge = new Knowledge(db), finder = new PassageFinder(knowledge), asked = [], passages = knowledge.passages.bind(knowledge);
  db.prepare("INSERT INTO users (id,email,password_hash,plan,created_at) VALUES ('a','a@example.com','x','free',0)").run();
  for (let i = 0; i < 4; i++) knowledge.add('a', `${i}.txt`, Buffer.from(Array.from({length: 120}, (_, n) => `# Part ${n}\n${Array.from({length: 150}, (_, w) => `term${i}x${n}x${w}`).join(' ')}\n`).join('\n')));
  const ai = {async *chat({messages}) { asked.push(messages.map(m => m.content).join('')); yield {text: '0.txt [1]'}; }}, find = signal => finder.find({ai, model: 'm', userId: 'a', question: 'q', signal});
  let made = 0, longest = 0, last = performance.now(), broken = true, turns = 0;
  knowledge.passages = (...args) => { made++; if (broken) throw new Error('disk'); return passages(...args); };
  for (const again of [1, 2]) await assert.rejects(find(), /disk/); // what failed is not kept
  assert.deepEqual([made, broken = false], [2, false]);
  const other = setInterval(() => { turns++; longest = Math.max(longest, performance.now() - last); last = performance.now(); }, 1);
  const [first, second] = await Promise.all([find(), find(), finder.most('a', () => 1)]);
  clearInterval(other);
  assert.deepEqual([first, made, asked[0] === asked[1]], [second, 3, true]);
  assert.ok(first.length === 2 && turns >= 5, `others had ${turns} turns, the longest wait was ${Math.round(longest)} ms`);
  // Stopped while the list is made: no call is paid for.
  knowledge.add('a', 'new.txt', Buffer.from('new'));
  const stop = new AbortController(), stopped = find(stop.signal);
  stop.abort();
  await assert.rejects(stopped, {name: 'AbortError'});
  assert.equal(asked.length, 2);
});

test('a word that is in thousands of passages is found at once', () => {
  const db = openDatabase(), knowledge = new Knowledge(db);
  for (const id of ['a', 'b']) db.prepare("INSERT INTO users (id,email,password_hash,plan,created_at) VALUES (?,?,'x','free',0)").run(id, `${id}@example.com`);
  for (const id of ['a', 'b']) for (let i = 0; i < 5; i++) knowledge.add(id, `${i}.txt`, Buffer.from(Array.from({length: 500}, (_, n) => `# Part ${n}\nThe garden ${`w${n} `.repeat(200)}\n`).join('\n')));
  assert.ok(knowledge.countPassages('a') >= 2500);
  const started = performance.now();
  assert.equal(knowledge.passages('a', {limit: 1000, questions: ['garden']}).length, 1000);
  assert.ok(performance.now() - started < 1500, `${Math.round(performance.now() - started)} ms, in which nobody else is answered`);
});

test('a file whose name ends like another is told apart, and a passage is named only once', async () => {
  const db = openDatabase(), knowledge = new Knowledge(db), finder = new PassageFinder(knowledge);
  db.exec("INSERT INTO users (id,email,password_hash,plan,created_at) VALUES ('a','a@example.com','x','free',0)");
  for (const name of ['notes.txt', 'my notes.txt', 'plan [2].txt']) knowledge.add('a', name, Buffer.from(`Written in ${name}`));
  db.exec('UPDATE documents SET created_at=length(name)'); // the short name comes first in the list
  const named = async text => (await finder.find({ai: {async *chat() { yield {text}; }}, model: 'm', userId: 'a', question: 'q'})).map(id => knowledge.passages('a', {limit: 9}).find(p => p.id === id).name);
  assert.deepEqual(await named('my notes.txt [1]\n1. notes.txt [1]\nnotes.txt [1]'), ['my notes.txt', 'notes.txt']);
  assert.deepEqual(await named('plan [2].txt [1]'), ['plan [2].txt']);
  for (const nothing of ['none', '[1]', 'notes.txt', 'plan [2].txt', 'notes.txt [0]', 'constructor [1]']) assert.deepEqual(await named(nothing), [], nothing);
});

test('the passages around the best one are given as well, because a number is easily one off', async () => {
  const db = openDatabase(), knowledge = new Knowledge(db), finder = new PassageFinder(knowledge);
  db.exec("INSERT INTO users (id,email,password_hash,plan,created_at) VALUES ('a','a@example.com','x','free',0)");
  const words = n => Array.from({length: 200}, (_, i) => `w${n}x${i}`).join(' ');
  for (const name of ['a.txt', 'b.txt']) knowledge.add('a', name, Buffer.from([1, 2, 3, 4, 5, 6, 7].map(n => `# Part ${n}\n${words(n)}\n`).join('\n')));
  const all = knowledge.passages('a', {limit: 99}), number = id => { const p = all.find(p => p.id === id); return `${p.name[0]}${all.filter(q => q.name === p.name).indexOf(p) + 1}`; };
  const named = async text => (await finder.find({ai: {async *chat() { yield {text}; }}, model: 'm', userId: 'a', question: 'q'})).map(number);
  assert.deepEqual(await named('b.txt [1]'), ['b1', 'b2']);
  assert.deepEqual(await named('a.txt [3]\nb.txt [5]\na.txt [2]\nb.txt [1]\nb.txt [2]'), ['a3', 'a4', 'a2', 'b5', 'b1']);
  const chosen = await finder.find({ai: {async *chat() { yield {text: 'a.txt [3]\nb.txt [5]\nb.txt [1]\nb.txt [3]'}; }}, model: 'm', userId: 'a', question: 'q'});
  assert.equal(chosen.length, MAX_FOUND);
  assert.deepEqual(knowledge.search('a', 'q', {chosen, limit: MAX_FOUND}).map(p => `${p.name[0]}${p.position + 1}`), chosen.map(number));
});

test('nobody gets passages of somebody else, also not by their numbers', () => {
  const db = openDatabase(), knowledge = new Knowledge(db);
  for (const id of ['a', 'b']) db.prepare("INSERT INTO users (id,email,password_hash,plan,created_at) VALUES (?,?,'x','free',0)").run(id, `${id}@example.com`);
  knowledge.add('b', 'secret.txt', Buffer.from('The code of the safe is 1234'));
  knowledge.add('a', 'mine.txt', Buffer.from('The safe was painted green and stands in the small room next to the kitchen'));
  const [secret] = knowledge.passages('b', {limit: 9}), names = list => list.map(p => p.name);
  assert.equal(secret.name, 'secret.txt');
  assert.deepEqual(names(knowledge.passages('a', {limit: 9})), ['mine.txt']);
  assert.deepEqual(names(knowledge.passages('a', {limit: 1, questions: ['code of the safe']})), ['mine.txt'], 'nor do they take its place');
  assert.deepEqual(knowledge.search('a', 'something else', {chosen: [secret.id]}), []);
  assert.deepEqual(names(knowledge.search('b', 'something else', {chosen: [secret.id]})), ['secret.txt']);
});
