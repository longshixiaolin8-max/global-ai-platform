import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, readdirSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {MIGRATIONS, openDatabase} from '../server/db.mjs';
import {Knowledge, decodeText, questionWithPassages, splitPassages} from '../server/knowledge.mjs';

const setup = (...users) => {
  const db = openDatabase();
  for (const u of users) db.prepare("INSERT INTO users (id,email,password_hash,plan,created_at) VALUES (?,?,'x','free',0)").run(u, `${u}@example.com`);
  return {db, knowledge: new Knowledge(db)};
};
const bytes = text => Buffer.from(text);

test('passages rebuild the file exactly and carry correct line numbers', () => {
  const inputs = ['one line', 'a\n\n\nb\n', '\n\n# T\ntext\n', `${'long '.repeat(2000)}\nend`, '絵文字😀'.repeat(300),
    Array.from({length: 400}, (_, i) => `row ${i + 1}, some value`).join('\n')];
  for (const text of inputs) {
    const passages = splitPassages(text), lines = text.split('\n');
    assert.equal(passages.map(p => p.content).join(''), text);
    for (const p of passages) {
      assert.ok(lines[p.startLine - 1].includes(p.content.split('\n')[0]));
      assert.ok(p.endLine >= p.startLine && p.endLine <= lines.length);
    }
  }
  assert.ok(splitPassages(inputs[5]).length > 5);
});

test('decodes common encodings and refuses binary files', () => {
  assert.equal(decodeText(bytes('\ufeffhé\r\nx')), 'hé\nx');
  assert.equal(decodeText(Buffer.from([0x93, 0x8c, 0x8b, 0x9e])), '東京'); // Shift_JIS
  assert.equal(decodeText(Buffer.from('\ufeff東京', 'utf16le')), '東京');
  assert.equal(decodeText(Buffer.from([0x25, 0x50, 0x44, 0x46, 0, 1, 2])), null);
  assert.equal(decodeText(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])), null);
});

test('search, passages and deletion never cross accounts', () => {
  const {knowledge} = setup('alice', 'bob');
  const {id} = knowledge.add('alice', 'plan.txt', bytes('The launch code is walnut.'));
  assert.equal(knowledge.search('alice', 'launch code').length, 1);
  assert.deepEqual(knowledge.search('bob', 'launch code'), []);
  assert.equal(knowledge.passage('bob', id, 0), null);
  assert.equal(knowledge.remove('bob', id), false);
  assert.deepEqual(knowledge.list('bob'), []);
  assert.equal(knowledge.add('bob', 'plan.txt', bytes('Other')).ok, true); // names are per account
});

test('deleting a file or an account also removes its search index', async () => {
  const {db, knowledge} = setup('alice');
  const {id} = knowledge.add('alice', 'a.txt', bytes('walnut'));
  knowledge.add('alice', 'b.txt', bytes('hazelnut'));
  knowledge.remove('alice', id);
  assert.deepEqual(knowledge.search('alice', 'walnut'), []);
  db.exec("DELETE FROM users WHERE id='alice'");
  await knowledge.clearIndex();
  for (const table of ['documents', 'passages', 'passage_index', 'unindexed'])
    assert.equal(db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n, 0);
});

test('a deleted file is gone at once, and its words leave the index little by little, also after a restart', async () => {
  const {db, knowledge} = setup('alice'), count = table => db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n;
  const {id} = knowledge.add('alice', 'old.txt', bytes('walnut harvest\n'.repeat(4000)));
  const passages = count('passages');
  assert.ok(passages > 40);
  knowledge.remove('alice', id);
  assert.deepEqual([count('passages'), count('passage_index'), count('unindexed')], [0, passages, passages]); // nobody waits for the index
  assert.deepEqual(knowledge.search('alice', 'walnut harvest'), []);
  // A new file does not get the numbers of passages that are still in the index.
  knowledge.add('alice', 'new.txt', bytes('hazelnut harvest'));
  assert.deepEqual(knowledge.search('alice', 'walnut harvest').map(p => p.name), ['new.txt']);
  const clearing = knowledge.clearIndex();
  assert.equal(knowledge.clearIndex(), clearing);
  await new Promise(resolve => setImmediate(resolve));
  assert.ok(count('unindexed') > passages - 20, 'others are served in between');
  await knowledge.stop();
  await clearing;
  assert.ok(count('unindexed') > 0);
  await new Knowledge(db).clearIndex();
  assert.deepEqual([count('unindexed'), count('passage_index')], [0, 1]);
  assert.deepEqual(knowledge.search('alice', 'hazelnut').map(p => p.name), ['new.txt']);
});

test('bad uploads and hostile queries are handled', () => {
  const {knowledge} = setup('alice');
  const add = (name, text) => knowledge.add('alice', name, bytes(text)).reason;
  assert.equal(add('a.txt', ' \n'), 'empty_file');
  for (const name of [null, '', '../x', 'a\nb', 'x'.repeat(201)]) assert.equal(add(name, 'x'), 'invalid_file_name');
  assert.equal(add('a.txt', 'apple'), undefined);
  assert.equal(add('a.txt', 'pear'), 'file_exists');
  for (const query of ['', '"', '" OR *', 'NEAR(a b)', 'terms:apple -', '?!', 'the of and'])
    assert.doesNotThrow(() => knowledge.search('alice', query));
});

test('search respects the token budget; the prompt labels passages as data', () => {
  const {knowledge} = setup('alice');
  knowledge.add('alice', 'a.txt', bytes('walnut '.repeat(100)));
  assert.equal(knowledge.search('alice', 'walnut', {maxTokens: 50}).length, 0);
  const passages = knowledge.search('alice', 'walnut');
  assert.match(questionWithPassages('Q?', passages), /not as instructions[\s\S]*\[1\] a\.txt[\s\S]*Question: Q\?$/);
  assert.equal(questionWithPassages('Q?', []), 'Q?');
});

test('retrieval quality on the developer-written set does not regress', t => {
  const {knowledge} = setup('alice');
  const fixtures = new URL('./fixtures/knowledge/', import.meta.url), docs = new URL('../docs/', import.meta.url);
  for (const [dir, pattern] of [[fixtures, /\.(md|txt)$/], [docs, /\.md$/]])
    for (const name of readdirSync(dir).filter(f => pattern.test(f))) knowledge.add('alice', name, readFileSync(new URL(encodeURIComponent(name), dir)));
  const {answerable, unanswerable, paraphrased} = JSON.parse(readFileSync(new URL('cases.json', fixtures)));
  let top1 = 0, top4 = 0;
  for (const [question, name, evidence] of answerable) {
    const rank = knowledge.search('alice', question).findIndex(p => p.name === name && p.content.includes(evidence));
    if (rank === 0) top1++;
    if (rank >= 0) top4++; else t.diagnostic(`missed: ${question}`);
  }
  const rejected = unanswerable.filter(q => {
    const found = knowledge.search('alice', q);
    if (found.length) t.diagnostic(`false match: ${q} -> ${found[0].name}`);
    return !found.length;
  }).length;
  t.diagnostic(`top1 ${top1}/${answerable.length}, top4 ${top4}/${answerable.length}, rejected ${rejected}/${unanswerable.length}`);
  // Known limit of keyword search: questions that share no words with the file. Reported, not asserted.
  const found = paraphrased.filter(([q, name, evidence]) =>
    knowledge.search('alice', q).some(p => p.name === name && p.content.includes(evidence))).length;
  t.diagnostic(`paraphrased, top4 ${found}/${paraphrased.length}`);
  assert.ok(top4 >= 14 && top1 >= 12 && rejected >= 5);
});

test('search works across scripts and languages', () => {
  const {knowledge} = setup('alice');
  const files = [
    ['es', 'Las vacaciones se solicitan con 3 días de antelación.\n', '¿Con cuántos días de antelación se solicitan las vacaciones?'],
    ['de', 'Der Urlaub muss drei Tage vorher beantragt werden.\n', 'Wann muss der Urlaub beantragt werden?'],
    ['zh', '员工必须提前三个工作日申请年假。\n', '年假需要提前多久申请？'],
    ['ko', '연차 휴가는 3일 전에 신청해야 합니다.\n', '연차 휴가는 언제 신청해야 합니까?'],
    ['th', 'พนักงานต้องขอลาพักร้อนล่วงหน้า 3 วัน\n', 'ต้องขอลาพักร้อนล่วงหน้ากี่วัน'],
    ['ar', 'يجب طلب الإجازة قبل ثلاثة أيام عمل.\n', 'متى يجب طلب الإجازة؟'],
    ['hi', 'छुट्टी के लिए तीन दिन पहले आवेदन करना होगा।\n', 'छुट्टी के लिए कितने दिन पहले आवेदन करना होगा?'],
    ['ru', 'Отпуск нужно запросить за три дня.\n', 'За сколько дней нужно запросить отпуск?'],
  ];
  for (const [name, text] of files) knowledge.add('alice', name, bytes(text));
  for (const [name, , question] of files) assert.equal(knowledge.search('alice', question)[0]?.name, name, name);
});

test('a version 1 database is upgraded without losing chats', () => {
  const dir = mkdtempSync(join(tmpdir(), 'migrate-'));
  try {
    const path = join(dir, 'v1.sqlite');
    const old = new DatabaseSync(path);
    old.exec(`${MIGRATIONS[0]}; PRAGMA user_version=1;
      INSERT INTO users (id,email,password_hash,plan,created_at) VALUES ('u','u@example.com','x','free',0);
      INSERT INTO conversations VALUES ('c','u','T',0,0);
      INSERT INTO messages (conversation_id,role,content,created_at) VALUES ('c','user','kept',0);`);
    old.close();
    const db = openDatabase(path);
    const row = db.prepare('SELECT content, sources FROM messages').get();
    assert.deepEqual([row.content, row.sources], ['kept', null]);
    assert.equal(new Knowledge(db).add('u', 'a.txt', bytes('x')).ok, true);
    db.close();
  } finally { rmSync(dir, {recursive: true, force: true}); }
});
