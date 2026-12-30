import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync, mkdtempSync, readFileSync, statSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {createServer, request as httpRequest} from 'node:http';
import {once} from 'node:events';
import {randomUUID} from 'node:crypto';
import {MIGRATIONS, openDatabase} from '../server/db.mjs';
import {addressGroup, createApp} from '../server/app.mjs';
import {Auth} from '../server/auth.mjs';
import {todayIn, todayLine} from '../server/dates.mjs';
import {sendPieces} from '../server/web-files.mjs';
import {LocalAI, estimateTokens} from '../server/local-ai.mjs';
import {ChatStore} from '../server/chat-store.mjs';

const PASSWORD = 'correct horse battery';
const listen = async server => { server.listen(0, '127.0.0.1'); await once(server, 'listening'); return `http://127.0.0.1:${server.address().port}`; };
const sse = (...chunks) => chunks.map(c => `data: ${typeof c === 'string' ? c : JSON.stringify(c)}\n\n`).join('');
const delta = (content, finish_reason = null) => ({choices: [{delta: {content}, finish_reason}]});

// A stand-in for Ollama. `behaviour.reply(res, body)` controls each answer.
async function until(done) {
  for (let i = 0; i < 500; i++) { if (done()) return; await new Promise(resolve => setTimeout(resolve, 10)); }
  assert.fail('It did not happen within 5 seconds');
}

async function start(t, options = {}) {
  const behaviour = {requests: [], reply: res => res.end(sse(delta('Hel'), delta('lo', 'stop'),
    {choices: [], usage: {prompt_tokens: 7, completion_tokens: 2}}, '[DONE]'))};
  const model = createServer(async (req, res) => {
    if (req.url === '/v1/models') return res.end(JSON.stringify({data: [{id: 'tiny'}, {id: 'big:120b-cloud'}, ...(behaviour.calculator ? [{id: 'qwen3.5:4b'}] : []), ...(behaviour.vector ? [{id: 'embeddinggemma'}] : [])]}));
    let raw = ''; for await (const part of req) raw += part;
    if (req.url === '/v1/embeddings') return res.end(JSON.stringify({data: JSON.parse(raw).input.map((text, index) => ({index, embedding: behaviour.vector(text)}))}));
    if (raw.includes('"Count to five."')) return res.end(sse(delta(behaviour.continues ? 'ree' : 'One', 'stop'), '[DONE]')); // LocalAI.continues()
    behaviour.requests.push(JSON.parse(raw));
    behaviour.reply(res, behaviour.requests.at(-1));
  });
  const db = openDatabase();
  const app = createApp({db, ai: new LocalAI({url: await listen(model), maxTokens: 100}), log: () => {},
    plans: {free: {weeklyUnits: 3, monthlyUnits: 5, maxConcurrent: 2}}, ...options});
  const base = await listen(app);
  t.after(() => { for (const s of [app, model]) { s.closeAllConnections(); s.close(); } });

  const client = () => {
    let cookie = '';
    const call = async (method, path, body, {headers = {}, signal} = {}) => {
      const response = await fetch(base + path, {method, signal, body: body && JSON.stringify(body),
        headers: {origin: base, cookie, ...(body ? {'content-type': 'application/json'} : {}), ...headers}});
      const set = response.headers.get('set-cookie');
      if (set) cookie = set.split(';')[0];
      return response;
    };
    const json = async (...args) => { const r = await call(...args); return {status: r.status, ...await r.json()}; };
    const signUp = (email = `${randomUUID()}@example.com`) => json('POST', '/api/register', {email, password: PASSWORD});
    const chat = async (id, content = 'Hi', extra = {}) => {
      const r = await call('POST', `/api/conversations/${id}/messages`, {requestId: randomUUID(), content, model: 'tiny', ...extra});
      const lines = (await r.text()).trim().split('\n').map(l => JSON.parse(l));
      return {status: r.status, last: lines.at(-1), lines};
    };
    return {base, call, json, signUp, chat, cookie: () => cookie};
  };
  return {base, db, behaviour, client};
}

test('a model is made ready while the person types, without using messages', async t => {
  const {client, behaviour} = await start(t);
  const c = client(), ready = model => c.call('POST', '/api/models/ready', {model}).then(r => r.status);
  assert.equal(await ready('tiny'), 401);
  await c.signUp();
  let release;
  const held = new Promise(resolve => { release = resolve; }), normal = behaviour.reply;
  behaviour.reply = async (res, body) => { await held; normal(res, body); };
  assert.equal(await ready('tiny'), 202, 'answers before the model is loaded');
  assert.equal(await ready('tiny'), 202);
  assert.equal(await ready('big:120b-cloud'), 503);
  release();
  assert.equal(behaviour.requests.length, 1, 'once is enough');
  assert.equal(behaviour.requests[0].max_tokens, 1);
  assert.equal((await c.json('GET', '/api/usage')).weekly.used, 0);
  behaviour.reply = normal;
  const {id} = await c.json('POST', '/api/conversations');
  assert.equal((await c.chat(id)).last.type, 'done');
  assert.equal(behaviour.requests[1].messages[0].content.startsWith(behaviour.requests[0].messages[0].content), true, 'the start of the prompt is reused');
});

test('a model that cannot be made ready is tried again', async t => {
  const {client, behaviour} = await start(t);
  const c = client(), normal = behaviour.reply;
  await c.signUp();
  behaviour.reply = res => { res.statusCode = 500; res.end(); };
  await c.call('POST', '/api/models/ready', {model: 'tiny'});
  for (let i = 0; i < 50 && !behaviour.requests.length; i++) await new Promise(r => setTimeout(r, 10));
  await new Promise(r => setTimeout(r, 30));
  behaviour.reply = normal;
  const before = behaviour.requests.length;
  await c.call('POST', '/api/models/ready', {model: 'tiny'});
  for (let i = 0; i < 50 && behaviour.requests.length === before; i++) await new Promise(r => setTimeout(r, 10));
  assert.ok(behaviour.requests.length > before);
});

test('sign up, chat, history, usage and export work end to end', async t => {
  const {client, behaviour} = await start(t);
  const c = client();
  assert.equal((await c.signUp('User@Example.com')).status, 201);
  assert.equal((await c.json('GET', '/api/me')).email, 'user@example.com');
  assert.equal((await c.json('GET', '/api/models')).preferred, null);
  assert.deepEqual((await c.json('GET', '/api/models')).models, ['tiny']); // metered cloud model hidden
  const {id} = await c.json('POST', '/api/conversations');
  const first = await c.chat(id, 'Say hello');
  assert.deepEqual(first.lines, [{type: 'delta', text: 'Hel'}, {type: 'delta', text: 'lo'},
    {type: 'done', truncated: false, title: 'Say hello'}]);
  await c.chat(id, 'Again');
  assert.deepEqual(behaviour.requests[1].messages.slice(1).map(m => m.content), ['Say hello', 'Hello', 'Again']);
  const usage = await c.json('GET', '/api/usage');
  assert.deepEqual([usage.weekly.used, usage.weekly.inputTokens, usage.weekly.outputTokens], [2, 14, 4]);
  const exported = await c.json('GET', '/api/export');
  assert.equal(exported.conversations[0].messages.length, 4);
  assert.equal(JSON.stringify(exported).includes('scrypt'), false);
  assert.equal((await c.json('DELETE', `/api/conversations/${id}`)).status, 200);
  assert.equal((await c.json('GET', '/api/usage')).weekly.used, 2); // deleting chats does not refund quota
});

test('an answer is sent bit by bit, but not every word alone, and nothing of it is held back', async t => {
  const {client, behaviour} = await start(t), c = client();
  await c.signUp();
  const {id} = await c.json('POST', '/api/conversations'), wait = ms => new Promise(resolve => setTimeout(resolve, ms)), words = Array.from({length: 100}, (_, i) => `word${i} `);
  let took;
  behaviour.reply = async res => {
    const started = performance.now();
    for (const word of words) { res.write(sse(delta(word))); await wait(4); }
    took = performance.now() - started;
    res.end(sse(delta('end', 'stop'), '[DONE]'));
  };
  const {lines, last} = await c.chat(id), texts = lines.slice(0, -1).map(l => l.text);
  assert.equal(last.type, 'done');
  assert.equal(texts[0], 'word0 ', 'the first word does not wait for the second');
  assert.equal(texts.join(''), `${words.join('')}end`);
  assert.ok(texts.length > 3 && texts.length <= took / 100 + 3, `${texts.length} parts in ${took} ms`);

  // A model that pauses or breaks off: what it has written is shown all the same.
  let model;
  behaviour.reply = res => { model = res; res.write(sse(delta('One, ')) + sse(delta('two, '))); setTimeout(() => res.write(sse(delta('three'))), 20); };
  const response = await c.call('POST', `/api/conversations/${id}/messages`, {requestId: randomUUID(), content: 'Count', model: 'tiny'}), reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let read = '';
  while (!read.includes('three')) read += (await Promise.race([reader.read(), wait(2000).then(() => { throw new Error(`only ${read}`); })])).value;
  model.write(sse(delta(', fo')) + sse(delta('ur')));
  await wait(5);
  model.destroy();
  for (let part; !(part = await reader.read()).done;) read += part.value;
  const all = read.trim().split('\n').map(l => JSON.parse(l));
  assert.deepEqual([all.filter(l => l.type === 'delta').map(l => l.text).join(''), all.at(-1).type], ['One, two, three, four', 'error']);
});

test('the model is told the date where the user is, and exact days, but the chat keeps the question as written', async t => {
  const {client, behaviour} = await start(t);
  const c = client();
  await c.signUp();
  const {id} = await c.json('POST', '/api/conversations'), today = todayIn('Pacific/Auckland');
  await c.chat(id, 'Which date is it in 45 days?', {timeZone: 'Pacific/Auckland'});
  const [system, user] = behaviour.requests[0].messages;
  assert.ok(system.content.includes(todayLine(today)));
  assert.match(user.content, /^Which date is it in 45 days\?\n\n<calendar>\n45 days after today: [^]*<\/calendar>\n/);
  assert.equal((await c.json('GET', `/api/conversations/${id}`)).messages[0].content, 'Which date is it in 45 days?');
  assert.equal((await c.chat(id, 'Hi', {timeZone: 5})).status, 400);
  assert.equal((await c.chat(id, 'Hi', {timeZone: 'x'.repeat(101)})).status, 400);
  assert.equal((await c.chat(id, 'Hi', {timeZone: 'No/Where'})).status, 200);
});

test('the model is told the language when the user changes it, but not against a wish or a skill', async t => {
  const {client, behaviour} = await start(t, {plans: {free: {weeklyUnits: 9, monthlyUnits: 9, maxConcurrent: 2}}});
  const c = client();
  await c.signUp();
  behaviour.reply = res => res.end(sse(delta('Das ist nicht mit dem Fahrrad zu machen.', 'stop'), '[DONE]'));
  const ask = async (id, content, extra) => { await c.chat(id, content, extra); return behaviour.requests.at(-1).messages.at(-1).content; };
  const {id} = await c.json('POST', '/api/conversations');
  assert.equal(await ask(id, 'Wie ist das mit dem Fahrrad?'), 'Wie ist das mit dem Fahrrad?');
  assert.equal(await ask(id, 'How do I clean my windows?'), 'How do I clean my windows?\n\n(Answer in English.)');
  const {skills} = await c.json('GET', '/api/skills');
  assert.equal(await ask(id, 'How do I clean my windows?', {skill: skills[0].id}), 'How do I clean my windows?');
  await ask(id, 'Please answer in German from now on.');
  assert.equal(await ask(id, 'How do I clean my windows?'), 'How do I clean my windows?');
});

test('answers use the user\'s files, record sources, and say when nothing matched', async t => {
  const {client, behaviour} = await start(t);
  const c = client(), other = client();
  await c.signUp(); await other.signUp();
  const fetchUpload = async (who, name, body) => {
    const r = await fetch(`${who.base}/api/files?name=${encodeURIComponent(name)}`,
      {method: 'POST', body, headers: {origin: who.base, cookie: who.cookie()}});
    return {status: r.status, ...await r.json()};
  };
  const file = await fetchUpload(c, '計画.md', 'The launch code is walnut.');
  assert.equal(file.status, 201);
  assert.equal((await fetchUpload(c, '計画.md', 'x')).error, 'file_exists');
  assert.equal((await fetchUpload(c, 'big.txt', 'x'.repeat(1024 * 1024 + 1))).status, 413);
  const {id} = await c.json('POST', '/api/conversations');

  const used = await c.chat(id, 'What is the launch code?', {useFiles: true});
  const source = {documentId: file.id, name: '計画.md', position: 0, startLine: 1, endLine: 1, page: null};
  assert.deepEqual(used.lines[0], {type: 'sources', sources: [source]});
  assert.equal(behaviour.requests[0].reasoning_effort, 'none'); // or it can use up the answer
  assert.match(behaviour.requests[0].messages.at(-1).content, /walnut[\s\S]*What is the launch code\?$/);
  await c.chat(id, 'Capital of Mongolia?', {useFiles: true});
  await c.chat(id, 'launch code?');
  assert.equal(behaviour.requests[2].messages.at(-1).content, 'launch code?');
  const {messages} = await c.json('GET', `/api/conversations/${id}`);
  assert.equal(messages[0].content, 'What is the launch code?'); // the passages are not stored in the chat
  assert.deepEqual([1, 3, 5].map(i => messages[i].sources), [[source], [], null]);

  assert.equal((await c.json('GET', `/api/files/${file.id}/passages/0`)).content, 'The launch code is walnut.');
  for (const [method, path] of [['GET', `/api/files/${file.id}/passages/0`], ['DELETE', `/api/files/${file.id}`]])
    assert.equal((await other.json(method, path)).status, 404);
  assert.deepEqual((await c.json('GET', '/api/export')).files, [{name: '計画.md', project: null, content: 'The launch code is walnut.'}]);
  assert.equal((await c.json('DELETE', `/api/files/${file.id}`)).status, 200);
  assert.equal((await c.json('GET', `/api/files/${file.id}/passages/0`)).status, 404);
});

test('the model gets the distance of dates in files, sources stay as in the file, and the input limit holds', async t => {
  const {client, behaviour} = await start(t, {plans: {free: {weeklyUnits: 99, monthlyUnits: 99, maxConcurrent: 2}}});
  const c = client();
  await c.signUp();
  const add = async (name, body) => (await fetch(`${c.base}/api/files?name=${name}`, {method: 'POST', body, headers: {origin: c.base, cookie: c.cookie()}})).json();
  const text = 'The lease ends on 31 August 2099.', file = await add('lease.txt', text);
  const {id} = await c.json('POST', '/api/conversations'), asked = () => behaviour.requests.at(-1).messages.at(-1).content;
  await c.chat(id, 'When does the lease end?', {useFiles: true});
  assert.match(asked(), /The lease ends on 31 August 2099 \(Monday, in \d+ days\)\./);
  assert.equal((await c.json('GET', `/api/files/${file.id}/passages/0`)).content, text);
  await add('log.txt', Array.from({length: 400}, (_, i) => `${i % 12 ? '' : 'walnut 2099年5月3日の会議, '}walnut harvest`).join('\n'));
  const dated = new Set();
  for (let words = 1100; words < 1400; words += 10) {
    await c.chat(id, 'walnut '.repeat(words), {useFiles: true, replaceLast: true});
    if (asked().includes('5月3日')) dated.add(asked().includes('5月3日（日曜日'));
    const tokens = behaviour.requests.at(-1).messages.reduce((n, m) => n + estimateTokens(m.content), 0);
    assert.ok(tokens <= 4096 - 1024, `${tokens} tokens`);
  }
  assert.deepEqual([...dated].sort(), [false, true], 'notes that do not fit are left out');
});

test('the next message about a file still gets the passage the answer named', async t => {
  const {client, behaviour} = await start(t, {plans: {free: {weeklyUnits: 9, monthlyUnits: 9, maxConcurrent: 2}}});
  behaviour.vector = text => /tank|E4/.test(text) ? [1, 0, 0] : /fix/.test(text) ? [0.35, 0, 0.94] : [0, 1, 0];
  const c = client();
  await c.signUp();
  for (const [name, body] of [['coffee.txt', 'The tank is empty: refill it.'], ['garden.txt', 'Roses need sun.']])
    await fetch(`${c.base}/api/files?name=${name}`, {method: 'POST', body, headers: {origin: c.base, cookie: c.cookie()}});
  for (let i = 0; i < 300 && (await c.json('GET', '/api/files')).meaning.pending; i++) await new Promise(r => setTimeout(r, 5));
  const ask = async (id, content, extra) => (await c.chat(id, content, {useFiles: true, ...extra})).lines[0].sources?.map(s => s.name);
  const says = text => { behaviour.reply = res => res.end(sse(delta(text, 'stop'), '[DONE]')); };

  const {id} = await c.json('POST', '/api/conversations');
  says('The tank is empty [1].');
  assert.deepEqual(await ask(id, 'What does E4 mean?'), ['coffee.txt']);
  assert.deepEqual(await ask(id, 'How do I fix it?'), ['coffee.txt']);
  assert.match(behaviour.requests.at(-1).messages.at(-1).content, /refill it[\s\S]*How do I fix it\?$/);
  assert.deepEqual(await ask(id, 'How do I fix it?', {replaceLast: true}), ['coffee.txt']);
  const other = await c.json('POST', '/api/conversations');
  says('I do not know.'); // names no passage
  await ask(other.id, 'What does E4 mean?');
  assert.deepEqual(await ask(other.id, 'How do I fix it?'), []);
});

test('a long question plus large files stays inside the model input limit', async t => {
  const {client, behaviour} = await start(t);
  const c = client();
  await c.signUp();
  await fetch(`${c.base}/api/files?name=a.txt`, {method: 'POST', headers: {origin: c.base, cookie: c.cookie()},
    body: 'walnut harvest report line\n'.repeat(2000)});
  const {id} = await c.json('POST', '/api/conversations');
  for (const words of [3, 1200, 1500]) {
    const r = await c.chat(id, 'walnut '.repeat(words), {useFiles: true});
    assert.equal(r.last.type, 'done');
    const tokens = behaviour.requests.at(-1).messages.reduce((n, m) => n + estimateTokens(m.content), 0);
    assert.ok(tokens <= 4096 - 1024, `${tokens} tokens`);
  }
});

test('PDF, PowerPoint and Excel upload: stored by page, larger limit than text, clear refusals', async t => {
  const {client} = await start(t, {ocr: {languages: () => []}});
  const c = client();
  await c.signUp();
  const pdf = name => readFileSync(new URL(`./fixtures/pdf/${name}`, import.meta.url));
  const upload = async (name, body) => {
    const response = await fetch(`${c.base}/api/files?name=${encodeURIComponent(name)}`, {method: 'POST', headers: {origin: c.base, cookie: c.cookie()}, body});
    return {status: response.status, ...await response.json()};
  };
  const added = await upload('agreement.pdf', pdf('supplier-agreement.pdf'));
  assert.deepEqual([added.status, added.pages, added.unreadPages], [201, 2, 0]);
  assert.equal((await c.json('GET', `/api/files/${added.id}/passages/1`)).page, 2);
  assert.equal((await upload('part.pdf', pdf('partly-scanned.pdf'))).unreadPages, 1);
  const slides = await upload('plan.pptx', readFileSync(new URL('./fixtures/slides/cafe-plan.pptx', import.meta.url)));
  assert.deepEqual([slides.status, slides.pages, slides.unreadPages], [201, 5, 1]);
  const sheets = await upload('workshop.xlsx', readFileSync(new URL('./fixtures/sheets/workshop.xlsx', import.meta.url)));
  assert.deepEqual([sheets.status, sheets.pages, sheets.unreadPages], [201, 4, 1]);
  for (const [name, body, status, error] of [
    ['agreement.pdf', pdf('supplier-agreement.pdf'), 409, 'file_exists'],
    ['scan.pdf', pdf('scanned.pdf'), 400, 'pdf_without_text'], ['locked.pdf', pdf('password.pdf'), 400, 'pdf_password'],
    ['fake.pdf', Buffer.alloc(2 * 1024 * 1024, 'a'), 400, 'not_a_text_file'], ['fake.pptx', Buffer.alloc(2 * 1024 * 1024, 'a'), 400, 'not_a_text_file'],
    ['old.ppt', Buffer.concat([Buffer.from('d0cf11e0a1b11ae1', 'hex'), Buffer.alloc(2 * 1024 * 1024)]), 400, 'slides_old_format'],
    ['old.xls', Buffer.concat([Buffer.from('d0cf11e0a1b11ae1', 'hex'), Buffer.alloc(2 * 1024 * 1024)]), 400, 'sheets_old_format'], ['big.txt', Buffer.alloc(2 * 1024 * 1024, 'a'), 413, 'body_too_large'],
  ]) {
    const result = await upload(name, body);
    assert.deepEqual([result.status, result.error], [status, error], name);
  }
});

test('a file is not kept when the person leaves or deletes the account while it is read', async t => {
  const {client, db} = await start(t), c = client();
  await c.signUp();
  const table = Buffer.from(`day;amount\n${Array.from({length: 55_000}, (_, i) => `2026-12-10;${i},5`).join('\n')}`); // 0.9 MB, takes half a second or more
  const upload = signal => fetch(`${c.base}/api/files?name=long.csv`, {method: 'POST', signal, headers: {origin: c.base, cookie: c.cookie()}, body: table});
  const stored = () => db.prepare('SELECT COUNT(*) AS n FROM documents').get().n, leave = new AbortController();
  setTimeout(() => leave.abort(), 150);
  await assert.rejects(upload(leave.signal));
  await new Promise(resolve => setTimeout(resolve, 1500));
  assert.equal(stored(), 0);
  const adding = upload();
  await new Promise(resolve => setTimeout(resolve, 150));
  assert.equal((await c.call('DELETE', '/api/me', {password: PASSWORD})).status, 200);
  assert.equal((await adding).status, 401);
  assert.equal(stored(), 0);
});

test('a total over a table is worked out by the program, and shown with how it came about', async t => {
  const {client, behaviour, db} = await start(t, {plans: {free: {weeklyUnits: 50, monthlyUnits: 50, maxConcurrent: 2}}});
  const c = client();
  behaviour.continues = true;
  await c.signUp();
  const bytes = readFileSync(new URL('./fixtures/sheets/workshop.xlsx', import.meta.url));
  const upload = await fetch(`${c.base}/api/files?name=workshop.xlsx`, {method: 'POST', body: bytes, headers: {origin: c.base, cookie: c.cookie(), 'content-type': 'application/octet-stream'}});
  assert.equal(upload.status, 201);
  const {id: chat} = await c.json('POST', '/api/conversations'), question = 'What do all orders of Wei Lan cost together?';
  const ask = async () => { behaviour.requests = []; return c.chat(chat, question, {useFiles: true}); };

  await ask(); // without a model that chooses well enough, nothing is calculated
  assert.equal(behaviour.requests.length, 1);
  behaviour.calculator = true;
  let choice = {calculation: 'sum', column: 'Price', filters: [{column: 'Customer', compare: 'is', value: 'Wei Lan'}], forEach: '(none)'};
  behaviour.reply = (res, {response_format}) => res.end(sse(delta(response_format ? JSON.stringify(choice) : 'It is 436.5 EUR [1].', 'stop'), '[DONE]'));
  const {lines} = await ask();
  assert.deepEqual(behaviour.requests.map(r => r.model), ['qwen3.5:4b', 'tiny']);
  const prompt = behaviour.requests[1].messages.at(-1).content;
  assert.match(prompt, /\[1\] workshop\.xlsx\nCalculated by a program over all 60 rows[^]*Sum of Price, only rows where Customer is Wei Lan: 436\.5 EUR \(from 9 rows\)/);
  assert.equal(prompt.match(/## Orders, rows/g)?.length ?? 0, 1); // of the table itself only the best part is left
  assert.ok(lines.some(l => l.type === 'calculating'));
  const [source] = lines.find(l => l.type === 'sources').sources;
  assert.deepEqual(source.calculation, {calculation: 'sum', column: 'Price', forEach: null, filters: [{column: 'Customer', compare: 'is', value: 'Wei Lan'}], rows: 9, all: 60, value: '436.5 EUR', skipped: 0});
  assert.deepEqual((await c.json('GET', `/api/conversations/${chat}`)).messages.at(-1).sources[0], source); // it is still there tomorrow

  // Going on with an answer that was cut off uses the same result without calculating again.
  db.prepare("UPDATE messages SET truncated=1 WHERE role='assistant'").run();
  behaviour.requests = [];
  assert.equal((await c.chat(chat, undefined, {goOn: true})).last.type, 'done');
  assert.equal(behaviour.requests.length, 1);
  assert.match(behaviour.requests[0].messages.at(-2).content, /Sum of Price, only rows where Customer is Wei Lan: 436\.5 EUR \(from 9 rows\)/);
  assert.deepEqual((await c.json('GET', `/api/conversations/${chat}`)).messages.at(-1).sources[0], source);

  for (const bad of [{...choice, calculation: 'none'}, {...choice, column: 'users'}, {...choice, column: 'Repair'}]) { // none, made up, words only
    choice = bad;
    const {lines, last} = await ask();
    assert.equal(last.type, 'done');
    assert.ok(lines.find(l => l.type === 'sources').sources.every(s => !s.calculation), JSON.stringify(bad));
  }
  assert.equal((await c.json('DELETE', `/api/files/${(await upload.json()).id}`)).status, 200);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM sheet_tables').get().n, 0);
});

test('projects: answers and reports see only the files of their project, and nothing is lost when one is deleted', async t => {
  const {client, behaviour, db} = await start(t, {plans: {free: {weeklyUnits: 90, monthlyUnits: 90, maxConcurrent: 2}}});
  behaviour.vector = () => [1, 0]; // every passage has the meaning of every question
  const c = client(), other = client();
  await c.signUp(); await other.signUp();
  const upload = async (who, name, text, project = '') => {
    const r = await fetch(`${who.base}/api/files?name=${name}&project=${project}`, {method: 'POST', body: text, headers: {origin: who.base, cookie: who.cookie()}});
    return {status: r.status, ...await r.json()};
  };
  const make = (name, who = c) => who.json('POST', '/api/projects', {name});
  const a = await make(' Launch   2027 '), b = await make('Garden');
  assert.deepEqual([a.status, a.name], [201, 'Launch 2027']);
  for (const [name, error] of [['Garden', 'project_exists'], [' ', 'invalid_project_name'], ['x'.repeat(61), 'invalid_project_name'], [5, 'invalid_project_name']]) assert.equal((await make(name)).error, error);
  assert.deepEqual((await c.json('GET', '/api/projects')).projects.map(p => p.name), ['Garden', 'Launch 2027']);

  const nuts = {[a.id]: 'walnut', [b.id]: 'hazelnut', '': 'pecan'}, files = {}, chats = {};
  for (const [project, nut] of Object.entries(nuts)) {
    files[project] = await upload(c, `${nut}.txt`, `The secret code is ${nut}.`, project);
    assert.equal(files[project].status, 201);
    chats[project] = await c.json('POST', `/api/conversations?project=${project}`);
    assert.equal(chats[project].project, project || null);
  }
  assert.equal((await upload(c, 'walnut.txt', 'x', a.id)).error, 'file_exists');
  assert.equal((await upload(c, 'walnut.txt', 'x', b.id)).error, 'file_elsewhere');
  while ((await c.json('GET', '/api/files')).meaning.pending) await new Promise(r => setTimeout(r, 10));
  const list = async (what, project) => (await c.json('GET', `/api/${what}?project=${project}`))[what];
  const sees = async (chat, question = 'What is the secret code?') => {
    const {lines} = await c.chat(chat.id, question, {useFiles: true});
    return [lines[0].sources.map(s => s.name), Object.values(nuts).filter(nut => behaviour.requests.at(-1).messages.at(-1).content.includes(nut))];
  };
  for (const [project, nut] of Object.entries(nuts)) {
    assert.deepEqual(await sees(chats[project]), [[`${nut}.txt`], [nut]]);
    assert.deepEqual(await sees(chats[project], 'Something in other words?'), [[`${nut}.txt`], [nut]], 'by meaning');
    assert.deepEqual((await list('files', project)).map(f => f.name), [`${nut}.txt`]);
    assert.deepEqual((await list('conversations', project)).map(f => f.id), [chats[project].id]);
  }
  assert.equal((await c.json('POST', '/api/conversations/search', {query: 'secret'})).conversations.length, 3, 'all chats are searched');

  // A chat and a file can change their place.
  const chat = chats[''];
  assert.equal((await c.json('PUT', `/api/conversations/${chat.id}`, {title: 'Moved', project: b.id})).title, 'Moved');
  assert.deepEqual(await sees(chat), [['hazelnut.txt'], ['hazelnut']]);
  assert.equal((await c.json('PUT', `/api/conversations/${chat.id}`, {title: 'Again'})).status, 200);
  assert.equal((await c.json('GET', `/api/conversations/${chat.id}`)).project, b.id, 'a new name does not move it');
  assert.equal((await c.json('PUT', `/api/files/${files[''].id}`, {project: a.id})).status, 200);
  assert.deepEqual((await list('files', a.id)).map(f => f.name).sort(), ['pecan.txt', 'walnut.txt']);
  assert.equal((await c.json('PUT', `/api/files/${files[''].id}`, {project: null})).status, 200);
  for (const project of [undefined, 5]) assert.equal((await c.json('PUT', `/api/files/${files[''].id}`, {project})).status, 400);

  // Nobody reaches the projects of somebody else, nor puts anything into them.
  const theirs = await upload(other, 'theirs.txt', 'Their code is almond.');
  const theirChat = await other.json('POST', '/api/conversations');
  for (const [method, path, body] of [['GET', `/api/files?project=${a.id}`], ['GET', `/api/conversations?project=${a.id}`], ['GET', `/api/reports?project=${a.id}`],
    ['POST', `/api/conversations?project=${a.id}`], ['PUT', `/api/projects/${a.id}`, {name: 'Mine'}], ['DELETE', `/api/projects/${a.id}`],
    ['PUT', `/api/files/${theirs.id}`, {project: a.id}], ['PUT', `/api/conversations/${theirChat.id}`, {title: 'T', project: a.id}]])
    assert.deepEqual(await other.json(method, path, body).then(r => [r.status, r.error]), [404, 'project_not_found'], `${method} ${path}`);
  assert.equal((await other.json('PUT', `/api/files/${files[a.id].id}`, {project: null})).status, 404);
  assert.equal((await upload(other, 'x.txt', 'x', a.id)).status, 404);
  assert.deepEqual((await other.json('GET', '/api/projects')).projects, []);
  assert.equal((await list('files', a.id)).length, 1);

  // A report reads only the files of its project, and the project stays until it is written.
  let go;
  let written = 0;
  const held = new Promise(resolve => { go = resolve; }), read = [];
  behaviour.reply = async (res, {messages: [{content}]}) => {
    read.push(content);
    await held;
    res.end(sse(delta(content.startsWith('Plan a') ? JSON.stringify({title: 'Code', sections: [{heading: 'Code', materials: [1], question: 'secret code'}]})
      : content.startsWith('Text:') ? 'Yes' : !content.includes('Section: ') || written++ ? 'The secret code is hazelnut [1].' : 'NONE', 'stop'), '[DONE]'));
  };
  const {id} = await c.json('POST', `/api/reports?project=${b.id}`, {topic: 'Secret code', model: 'tiny'});
  assert.equal((await c.json('DELETE', `/api/projects/${b.id}`)).error, 'project_busy');
  go();
  let report;
  do { await new Promise(r => setTimeout(r, 10)); report = await c.json('GET', `/api/reports/${id}`); } while (report.state === 'running');
  assert.deepEqual([report.project, report.result.sources.map(s => s.name)], [b.id, ['hazelnut.txt']]);
  assert.ok(written >= 2, 'the passages of the plan and those of the search were used');
  assert.ok(read.every(text => !/walnut|pecan/.test(text)));
  assert.deepEqual([(await list('reports', b.id)).length, (await list('reports', '')).length], [1, 0]);

  assert.equal((await c.json('PUT', `/api/projects/${b.id}`, {name: 'Garden'})).status, 200, 'the same name again');
  assert.equal((await c.json('PUT', `/api/projects/${b.id}`, {name: 'Yard'})).name, 'Yard');
  const saved = await c.json('GET', '/api/export');
  assert.deepEqual([saved.projects.map(p => p.name), saved.files.length, saved.conversations.length, saved.reports[0].project], [['Launch 2027', 'Yard'], 3, 3, b.id]);
  assert.equal((await c.json('DELETE', `/api/projects/${b.id}`)).status, 200);
  assert.equal((await c.json('GET', `/api/files?project=${b.id}`)).error, 'project_not_found');
  assert.deepEqual((await list('files', '')).map(f => f.name).sort(), ['hazelnut.txt', 'pecan.txt']);
  assert.deepEqual([(await list('conversations', '')).length, (await list('reports', '')).length], [2, 1]);
  assert.equal((await c.json('GET', `/api/conversations/${chats[b.id].id}`)).messages.length, 4);
  for (let i = 2; i <= 50; i++) assert.equal((await make(`P${i}`)).status, 201);
  assert.equal((await make('One more')).error, 'too_many_projects');
  assert.equal((await c.json('DELETE', '/api/me', {password: PASSWORD})).status, 200);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM projects').get().n, 0);
});

test('what is sent in pieces lets others in between, and breaks off if it cannot be finished', async t => {
  const slow = function* (count, fail) { for (let i = 0; i < count; i++) { const until = performance.now() + 5; while (performance.now() < until); yield {i}; } if (fail) throw new Error('gone'); };
  let ended = null;
  const server = createServer((req, res) => sendPieces(req, res, {a: 'é', list: () => slow(40, req.url === '/fail'), none: () => [], last: null}).then(() => { ended = true; }, () => { ended = false; }));
  const base = await listen(server);
  t.after(() => { server.closeAllConnections(); server.close(); });
  for (const encoding of ['gzip', 'identity']) {
    let turns = 0, on = true;
    const count = () => { turns++; if (on) setImmediate(count); };
    const asked = fetch(base, {headers: {'accept-encoding': encoding}}).then(r => r.json());
    count();
    const got = await asked;
    on = false;
    assert.deepEqual([got.a, got.list.length, got.list[39].i, got.none, got.last], ['é', 40, 39, [], null]);
    assert.ok(turns > 15, `${turns} turns`);
    await until(() => ended === true);
    ended = null;
    await assert.rejects(fetch(`${base}/fail`, {headers: {'accept-encoding': encoding}}).then(r => r.text()));
    await until(() => ended === false);
    ended = null;
  }
});

test('a chat that is deleted while everything is saved is left out', () => {
  const db = openDatabase(), chats = new ChatStore(db);
  db.prepare("INSERT INTO users (id,email,password_hash,plan,created_at) VALUES ('a','a@example.com','x','free',0)").run();
  const [first, second, third] = [1, 2, 3].map(now => chats.create('a', {now}).id), saving = chats.export('a');
  assert.equal(saving.next().value.id, first);
  chats.remove('a', second);
  assert.deepEqual([...saving].map(c => c.id), [third]);
});

test('large accounts are saved and deleted piece by piece, so that others are served in between', async t => {
  const {client, db} = await start(t), c = client(), other = client(), count = table => db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n;
  await c.signUp('large@example.com'); await other.signUp();
  assert.deepEqual((({conversations, files, reports}) => [conversations, files, reports])(await other.json('GET', '/api/export')), [[], [], []]);
  const user = db.prepare("SELECT id FROM users WHERE email='large@example.com'").get().id;
  const chat = db.prepare('INSERT INTO conversations (id,user_id,title,created_at,updated_at) VALUES (?,?,?,?,?)'), said = db.prepare("INSERT INTO messages (conversation_id,role,content,created_at) VALUES (?,'user',?,1)");
  db.exec('BEGIN');
  for (let i = 0; i < 900; i++) { const id = randomUUID(); chat.run(id, user, `Chat ${i}`, i, i); for (let n = 0; n < 5; n++) said.run(id, `${'kite '.repeat(400)}${i}`); }
  db.exec('COMMIT');
  const upload = await fetch(`${c.base}/api/files?name=kites.txt`, {method: 'POST', headers: {origin: c.base, cookie: c.cookie()}, body: 'The kite is red.\n'.repeat(4000)});
  assert.equal(upload.status, 201);

  const saving = await c.call('GET', '/api/export', null, {headers: {'accept-encoding': 'gzip'}});
  assert.deepEqual([saving.status, saving.headers.get('content-encoding'), saving.headers.get('content-disposition')], [200, 'gzip', 'attachment; filename="global-ai-platform-export.json"']);
  const saved = await saving.json();
  assert.deepEqual([saved.conversations.length, saved.conversations[899].messages.length, saved.files[0].content.length, saved.email], [900, 5, 68000, 'large@example.com']);

  const left = [];
  const deleting = c.json('DELETE', '/api/me', {password: PASSWORD}).then(r => { left.push('done'); return r; });
  while (left.at(-1) !== 'done') { left.push(count('conversations')); await new Promise(resolve => setImmediate(resolve)); }
  assert.equal((await deleting).status, 200);
  assert.ok(new Set(left).size > 4, `in parts: ${[...new Set(left)]}`);
  assert.deepEqual([count('conversations'), count('messages'), count('documents'), count('passages')], [0, 0, 0, 0]);
  assert.equal((await c.json('GET', '/api/me')).status, 401);
  assert.equal((await other.json('GET', '/api/me')).status, 200);
  await until(() => count('passage_index') === 0 && count('unindexed') === 0);
});

test('words of deleted files leave the index after the deletion, and after a start what was left before', async t => {
  const db = openDatabase(), count = table => db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n;
  db.exec("INSERT INTO unindexed VALUES (7); INSERT INTO passage_index (rowid,terms) VALUES (7,'walnut')");
  const {client} = await start(t, {db}), c = client();
  await until(() => count('passage_index') === 0 && count('unindexed') === 0);
  await c.signUp();
  const {id} = await (await fetch(`${c.base}/api/files?name=kites.txt`, {method: 'POST', headers: {origin: c.base, cookie: c.cookie()}, body: 'The kite is red.'})).json();
  assert.equal(count('passage_index'), 1);
  assert.equal((await c.json('DELETE', `/api/files/${id}`)).status, 200);
  await until(() => count('passage_index') === 0);
});

test('a temporary chat is in no list, uses no memory and is deleted when it is left or old', async t => {
  const {client, behaviour, db} = await start(t, {plans: {free: {weeklyUnits: 90, monthlyUnits: 90, maxConcurrent: 2}}});
  const c = client(), other = client();
  await c.signUp(); await other.signUp();
  await c.json('POST', '/api/memories', {text: 'I live in Oslo.'});
  const {id: project} = await c.json('POST', '/api/projects', {name: 'P', instructions: 'Say ZEBRA-5.'});
  const begin = async (query = '?temporary=1') => (await c.json('POST', `/api/conversations${query}`)).id;
  const id = await begin(`?project=${project}&temporary=1`), kept = await begin('');
  const system = async chat => { assert.equal((await c.chat(chat, 'The word is WALRUS')).last.type, 'done'); return behaviour.requests.at(-1).messages[0].content; };
  assert.match(await system(kept), /Oslo/);
  const said = await system(id);
  assert.match(said, /ZEBRA-5/);
  assert.doesNotMatch(said, /Oslo/);
  await c.chat(id, 'Which word?');
  assert.match(JSON.stringify(behaviour.requests.at(-1).messages), /WALRUS/); // the chat itself is known

  const chat = await c.json('GET', `/api/conversations/${id}`);
  assert.deepEqual([chat.title, chat.temporary, chat.messages.length], ['Temporary chat', true, 4]);
  assert.equal((await c.json('GET', `/api/conversations/${kept}`)).temporary, undefined);
  assert.deepEqual((await c.json('GET', `/api/conversations?project=${project}`)).conversations, []);
  assert.deepEqual((await c.json('POST', '/api/conversations/search', {query: 'walrus'})).conversations.map(x => x.id), [kept]);
  assert.deepEqual((await c.json('GET', '/api/export')).conversations.map(x => x.id), [kept]);
  assert.equal((await other.json('GET', `/api/conversations/${id}`)).status, 404);
  assert.equal((await other.json('DELETE', `/api/conversations/${id}`)).status, 404);

  // The questions before the work do not use the notes either.
  behaviour.reply = (res, {messages: [{content}]}) => res.end(sse(delta(content.includes('A person asks for this') ? '{"questions": []}' : 'English', 'stop'), '[DONE]'));
  for (const temporary of [true, false]) {
    await c.json('POST', '/api/assist/questions', {content: 'Write a card', model: 'tiny', temporary});
    assert.equal(/Oslo/.test(behaviour.requests.at(-1).messages[0].content), !temporary);
  }

  // Left: nothing of it stays in the database, also when an answer is just being written.
  const left = table => db.prepare(`SELECT count(*) AS n FROM ${table}`).get().n;
  assert.equal((await c.json('DELETE', `/api/conversations/${id}`)).status, 200);
  assert.deepEqual([left('conversations'), left('messages')], [1, 2]);
  let closed = false;
  behaviour.reply = res => { res.on('close', () => { closed = true; }); res.write(sse(delta('Never ends'))); };
  const second = await begin(), writing = c.chat(second, 'WALRUS again');
  await until(() => behaviour.requests.at(-1).messages.at(-1).content.includes('WALRUS again'));
  assert.equal((await c.json('DELETE', `/api/conversations/${second}`)).status, 200);
  await writing;
  await until(() => closed);
  assert.deepEqual([left('conversations'), left('messages')], [1, 2]);
});

test('a temporary chat that is never left is deleted when it is old', async t => {
  const {client, db} = await start(t, {temporaryMs: 200}), c = client();
  await c.signUp();
  const {id} = await c.json('POST', '/api/conversations'), all = () => db.prepare('SELECT id FROM conversations').all().map(x => x.id);
  await c.json('POST', '/api/conversations?temporary=1');
  await until(() => all().length === 1);
  assert.deepEqual(all(), [id]); // an ordinary chat of the same age stays
});

test('old temporary chats go when the server starts, but not while an answer is written', () => {
  const db = openDatabase(), chats = new ChatStore(db);
  db.exec("INSERT INTO users (id,email,password_hash,plan,created_at) VALUES ('u','u@example.com','x','free',0)");
  const [old, busy, fresh] = [0, 0, 100].map(now => chats.create('u', {temporary: true, now}).id);
  chats.forget(50, id => id === busy);
  assert.deepEqual([old, busy, fresh].map(id => Boolean(chats.get('u', id))), [false, true, true]);
  const app = createApp({db, ai: {}, plans: {free: {weeklyUnits: 1, monthlyUnits: 1, maxConcurrent: 1}}});
  assert.deepEqual([busy, fresh].map(id => Boolean(chats.get('u', id))), [false, false]);
  app.emit('close');
});

test('the instructions of a project are in every answer of it, and nowhere else', async t => {
  const {client, behaviour} = await start(t, {plans: {free: {weeklyUnits: 90, monthlyUnits: 90, maxConcurrent: 2}}});
  const c = client(), other = client();
  await c.signUp(); await other.signUp();
  const {id: project} = await c.json('POST', '/api/projects', {name: 'Letters', instructions: '  Be polite.\nBegin with ZEBRA-5.  '});
  const all = async () => (await c.json('GET', '/api/projects')).projects;
  assert.deepEqual(await all(), [{id: project, name: 'Letters', instructions: 'Be polite.\nBegin with ZEBRA-5.'}]);
  const inside = await c.json('POST', `/api/conversations?project=${project}`), outside = await c.json('POST', '/api/conversations');
  const system = async (chat, content = 'Hi', extra = {}) => { assert.equal((await c.chat(chat.id, content, extra)).last.type, 'done'); return behaviour.requests.at(-1).messages[0].content; };
  await c.json('POST', '/api/memories', {text: 'I live in Oslo.'});
  assert.match(await system(inside, 'Hi', {skill: 'translate'}), /Oslo[^]*in every answer of this project:\nBe polite\.\nBegin with ZEBRA-5\.\n\nFollow these instructions for this task/);
  assert.doesNotMatch(await system(outside), /ZEBRA|project/);

  // A new name keeps them; they can be changed and removed, and count from the next message on.
  await c.json('PUT', `/api/projects/${project}`, {name: 'Post'});
  assert.match(await system(inside), /ZEBRA-5/);
  for (const instructions of ['x'.repeat(501), 5]) assert.equal((await c.json('PUT', `/api/projects/${project}`, {name: 'Post', instructions})).error, 'project_instructions_too_long');
  assert.equal((await c.json('PUT', `/api/projects/${project}`, {name: 'Post', instructions: `${'語'.repeat(495)}END-7`})).status, 200);
  // A question that does not fit next to them is refused, instead of leaving them out unnoticed. The notes give way.
  await c.json('POST', '/api/memories', {text: '記'.repeat(300)});
  const limit = 3072, long = n => '長'.repeat(n);
  let most = 2000;
  while ((await c.chat(inside.id, long(most + 100))).last.type === 'done') most += 100;
  const {messages} = behaviour.requests.at(-1);
  assert.match(messages[0].content, /END-7/);
  assert.doesNotMatch(messages[0].content, /記|Oslo/);
  assert.ok(messages.at(-1).content.includes(long(most)));
  assert.ok(messages.reduce((n, m) => n + estimateTokens(m.content), 0) <= limit);
  assert.equal((await c.chat(inside.id, long(most + 100))).last.error, 'message_too_long');
  assert.equal((await c.chat(outside.id, long(most + 100))).last.type, 'done');

  // The questions before the work know them too.
  behaviour.reply = (res, {messages: [{content}]}) => res.end(sse(delta(content.includes('A person asks for this') ? '{"questions": []}' : 'English', 'stop'), '[DONE]'));
  const asked = async query => { assert.equal((await c.json('POST', `/api/assist/questions${query}`, {content: 'Write a card', model: 'tiny'})).status, 200); return behaviour.requests.at(-1).messages[0].content; };
  assert.match(await asked(`?project=${project}`), /END-7/);
  assert.doesNotMatch(await asked(''), /END-7/);

  assert.match((await c.json('GET', '/api/export')).projects[0].instructions, /END-7$/);
  assert.equal((await other.json('PUT', `/api/projects/${project}`, {name: 'Post', instructions: 'Theirs'})).status, 404);
  assert.equal((await other.json('POST', `/api/assist/questions?project=${project}`, {content: 'Hi', model: 'tiny'})).status, 404);
  await c.json('PUT', `/api/projects/${project}`, {name: 'Post', instructions: ''});
  assert.equal((await all())[0].instructions, '');
  behaviour.reply = res => res.end(sse(delta('ok', 'stop'), '[DONE]'));
  assert.doesNotMatch(await system(inside), /every answer of this project/);
});

test('skills over HTTP: chosen, automatic, private, and only the used one reaches the model', async t => {
  const {client, behaviour} = await start(t, {plans: {free: {weeklyUnits: 50, monthlyUnits: 50, maxConcurrent: 2}}});
  const c = client(), other = client();
  await c.signUp(); await other.signUp();
  const {id: chat} = await c.json('POST', '/api/conversations');
  assert.equal((await c.json('GET', '/api/skills')).full, false);
  const mine = await c.json('POST', '/api/skills', {name: 'Pirate', description: 'Talk like a pirate.', instructions: 'Say ARRR-7.'});
  assert.equal(mine.status, 201);
  assert.equal((await c.json('POST', '/api/skills', {markdown: 'nope'})).error, 'not_a_skill_file');
  assert.equal((await c.json('POST', '/api/skills', {markdown: '---\nname: Two\ndescription: d\n---\nDo two.'})).status, 201);
  assert.match(await (await c.call('GET', `/api/skills/${mine.id}.md`)).text(), /name: "Pirate"[\s\S]*ARRR-7/);
  assert.equal((await other.json('GET', `/api/skills/${mine.id}.md`)).status, 404);
  assert.equal((await c.json('DELETE', '/api/skills/translate')).status, 404);

  const chosen = await c.chat(chat, 'Hello', {skill: mine.id});
  assert.deepEqual(chosen.lines[0], {type: 'skill', name: 'Pirate', builtIn: false});
  const sent = JSON.stringify(behaviour.requests.at(-1));
  assert.match(sent, /ARRR-7/);
  assert.doesNotMatch(sent, /Do two|ready to send/);
  assert.equal((await c.json('GET', `/api/conversations/${chat}`)).messages.at(-1).skill, 'Pirate');
  const {id: foreign} = await other.json('POST', '/api/conversations');
  assert.equal((await other.chat(foreign, 'Hello', {skill: mine.id})).last.error, 'skill_not_found');

  const normal = behaviour.reply;
  behaviour.reply = (res, body) => body.max_tokens < 30 ? res.end(sse(delta(/Ahoy/.test(body.messages[0].content) ? 'Pirate' : 'None', 'stop'), '[DONE]')) : normal(res, body);
  assert.equal((await c.chat(chat, 'Ahoy', {skill: 'auto'})).lines[0].name, 'Pirate');
  behaviour.reply = (res, body) => { if (body.max_tokens < 30) { res.writeHead(500); res.end(); } else normal(res, body); };
  const failed = await c.chat(chat, 'Ahoy', {skill: 'auto'}); // the choice fails, the answer still comes
  assert.deepEqual([failed.lines[0].type, failed.last.type], ['delta', 'done']);
  assert.equal((await c.json('GET', '/api/usage')).weekly.used, 3);
  assert.equal((await c.json('GET', '/api/export')).skills.length, 2);
});

test('a server that refuses the optional fields is asked again without them', async t => {
  const {behaviour} = await start(t);
  const requests = behaviour.requests, normal = behaviour.reply;
  behaviour.reply = (res, body) => { if (body.reasoning_effort || body.logprobs) { res.writeHead(400); res.end('{}'); } else normal(res, body); };
  const server = createServer(async (req, res) => { let raw = ''; for await (const part of req) raw += part; requests.push(JSON.parse(raw)); behaviour.reply(res, requests.at(-1)); });
  const ai = new LocalAI({url: await listen(server), maxTokens: 10});
  t.after(() => { server.closeAllConnections(); server.close(); });
  for (let i = 0; i < 2; i++) {
    let text = '';
    for await (const part of ai.chat({model: 'tiny', messages: [], thinking: false, likelihoods: true})) text += part.text ?? '';
    assert.equal(text, 'Hello');
  }
  assert.deepEqual(requests.map(r => r.reasoning_effort ?? null), ['none', null, null]);
});

test('reports over HTTP: start, read, download, privacy, and account deletion while running', async t => {
  const {client, behaviour, db} = await start(t, {plans: {free: {weeklyUnits: 50, monthlyUnits: 50, maxConcurrent: 2}}});
  const c = client(), other = client();
  await c.signUp(); await other.signUp();
  const ask = {topic: 'Launch summary', model: 'tiny'};
  assert.equal((await c.json('POST', '/api/reports', ask)).error, 'no_files');
  await fetch(`${c.base}/api/files?name=a.txt`, {method: 'POST', headers: {origin: c.base, cookie: c.cookie()}, body: 'The launch code is walnut.'});
  assert.equal((await c.json('POST', '/api/reports', {...ask, topic: ' '})).status, 400);
  assert.equal((await c.json('POST', '/api/reports', {...ask, model: 'nope'})).error, 'model_unavailable');
  const scripted = (res, {messages: [{content}]}) => res.end(sse(delta(
    content.startsWith('Plan a') ? JSON.stringify({title: 'Launch', sections: [{heading: 'Code', materials: [1], question: 'launch code'}]})
      : content.startsWith('Text:') ? 'Yes' : 'The launch code is walnut [1].', 'stop'), '[DONE]'));
  behaviour.reply = scripted;
  // Asked for again with the same id, while it is written and after it: it is the same report.
  const id = '0f0e0d0c-1111-4222-8333-444455556666', again = async () => assert.equal((await c.json('POST', '/api/reports', {...ask, id})).id, id);
  assert.equal((await c.json('POST', '/api/reports', {...ask, id: 'x'})).status, 400);
  await again(); await again();
  let report;
  do { await new Promise(r => setTimeout(r, 10)); report = await c.json('GET', `/api/reports/${id}`); } while (report.state === 'running');
  await again();
  assert.equal((await c.json('GET', '/api/reports')).reports.length, 1);
  assert.equal(report.result.sections[0].claims[0].text, 'The launch code is walnut.');
  const file = await c.call('GET', `/api/reports/${id}.md`);
  assert.match(file.headers.get('content-disposition'), /attachment/);
  assert.match(await file.text(), /^# Launch/);
  for (const path of [`/api/reports/${id}`, `/api/reports/${id}.md`]) assert.equal((await other.json('GET', path)).status, 404);
  assert.equal((await other.json('DELETE', `/api/reports/${id}`)).status, 404);
  assert.equal((await c.json('GET', '/api/export')).reports.length, 1);

  behaviour.reply = () => {}; // hangs
  await c.json('POST', '/api/reports', ask);
  assert.equal((await c.json('POST', '/api/reports', ask)).error, 'report_running');
  assert.equal((await c.json('DELETE', '/api/me', {password: PASSWORD})).status, 200);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM reports').get().n, 0);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM reservations WHERE state='reserved'").get().n, 0);
});

test('account deletion needs the password and removes personal data', async t => {
  const {client, db} = await start(t);
  const c = client();
  await c.signUp('gone@example.com');
  const {id} = await c.json('POST', '/api/conversations');
  await c.chat(id);
  assert.equal((await c.json('DELETE', '/api/me', {password: 'wrong password!'})).error, 'wrong_password');
  assert.equal((await c.json('DELETE', '/api/me', {password: PASSWORD})).status, 200);
  for (const table of ['users', 'sessions', 'conversations', 'messages'])
    assert.equal(db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n, 0);
  assert.equal((await client().json('POST', '/api/login', {email: 'gone@example.com', password: PASSWORD})).status, 401);
});

test('changing the password signs out all other sessions', async t => {
  const {client} = await start(t);
  const c = client(), other = client(), next = 'a new long passphrase';
  await c.signUp('change@example.com');
  assert.equal((await other.json('POST', '/api/login', {email: 'change@example.com', password: PASSWORD})).status, 200);
  const change = (password, newPassword) => c.json('POST', '/api/me/password', {password, newPassword});
  assert.equal((await change('wrong password!', next)).error, 'wrong_password');
  assert.equal((await change(PASSWORD, 'short')).error, 'invalid_password');
  assert.equal((await change(PASSWORD, PASSWORD)).error, 'same_password');
  assert.equal((await other.json('GET', '/api/me')).status, 200); // nothing changed so far
  assert.equal((await change(PASSWORD, next)).status, 200);
  assert.equal((await c.json('GET', '/api/me')).status, 200);
  assert.equal((await other.json('GET', '/api/me')).status, 401);
  assert.equal((await other.json('POST', '/api/login', {email: 'change@example.com', password: PASSWORD})).status, 401);
  assert.equal((await other.json('POST', '/api/login', {email: 'change@example.com', password: next})).status, 200);
});

test('all other devices can be signed out, and nobody else', async t => {
  const {client, db} = await start(t);
  const c = client(), phone = client(), old = client(), stranger = client(), others = who => who.json('GET', '/api/me/sessions');
  await c.signUp('many@example.com'); await stranger.signUp('stranger@example.com');
  assert.equal((await others(c)).others, 0);
  for (const device of [old, phone]) await device.json('POST', '/api/login', {email: 'many@example.com', password: PASSWORD});
  assert.equal((await others(c)).others, 2);
  db.prepare('UPDATE sessions SET expires_at=1 WHERE rowid=(SELECT rowid FROM sessions WHERE user_id=(SELECT id FROM users WHERE email=?) ORDER BY signed_in_at, rowid LIMIT 1 OFFSET 1)').run('many@example.com');
  assert.equal((await others(c)).others, 1, 'what has ended does not count');
  assert.equal((await client().json('DELETE', '/api/me/sessions')).status, 401);
  // Both at the same moment: one of them stays signed in.
  const both = await Promise.all([c, phone].map(device => device.json('DELETE', '/api/me/sessions')));
  assert.deepEqual(both.map(r => r.status).sort(), [200, 401]);
  assert.equal(both.find(r => r.status === 200).others, 0);
  const [stays, left] = both[0].status === 200 ? [c, phone] : [phone, c];
  assert.deepEqual([(await stays.json('GET', '/api/me')).status, (await left.json('GET', '/api/me')).status, (await stranger.json('GET', '/api/me')).status], [200, 401, 200]);
  assert.equal((await left.json('POST', '/api/login', {email: 'many@example.com', password: PASSWORD})).status, 200, 'with the password there is a way back');
});

test('a sign-in that is still being checked fails when the password changes meanwhile', async () => {
  const db = openDatabase(), auth = new Auth(db);
  const {userId} = await auth.register('race@example.com', PASSWORD);
  assert.equal(await auth.login('race@example.com', PASSWORD), userId);
  const late = auth.login('race@example.com', PASSWORD); // has read the old hash and is comparing
  db.prepare('UPDATE users SET password_hash=?').run('scrypt$AAAA$AAAA');
  assert.equal(await late, null);
});

test('one user cannot read, write or delete another user\'s conversation', async t => {
  const {client} = await start(t);
  const alice = client(), bob = client();
  await alice.signUp(); await bob.signUp();
  const {id} = await alice.json('POST', '/api/conversations');
  await alice.chat(id, 'secret');
  assert.equal((await bob.json('GET', `/api/conversations/${id}`)).status, 404);
  assert.equal((await bob.json('DELETE', `/api/conversations/${id}`)).status, 404);
  assert.equal((await bob.chat(id)).status, 404);
  assert.deepEqual((await bob.json('GET', '/api/conversations')).conversations, []);
  assert.deepEqual((await bob.json('GET', '/api/export')).conversations, []);
});

test('authentication: every API needs a session, logout revokes it, secrets are hashed at rest', async t => {
  const {client, db} = await start(t);
  const c = client();
  for (const path of ['/api/me', '/api/usage', '/api/models', '/api/export', '/api/conversations'])
    assert.equal((await c.json('GET', path)).status, 401);
  await c.signUp('a@example.com');
  assert.equal((await client().signUp('A@example.com')).error, 'email_taken');
  assert.equal((await client().json('POST', '/api/login', {email: 'a@example.com', password: 'wrong password!'})).status, 401);
  assert.equal((await client().json('POST', '/api/login', {email: 'nobody@example.com', password: PASSWORD})).status, 401);
  assert.equal((await client().json('POST', '/api/register', {email: 'b@example.com', password: 'short'})).error, 'invalid_password');
  const token = c.cookie().split('=')[1];
  assert.notEqual(db.prepare('SELECT token_hash AS h FROM sessions').get().h, token);
  const old = c.cookie();
  await c.json('POST', '/api/logout');
  assert.equal((await client().json('GET', '/api/me', null, {headers: {cookie: old}})).status, 401);
  assert.equal((await c.json('POST', '/api/login', {email: 'A@example.com ', password: PASSWORD})).status, 200);
});

const DAY = 86_400_000;

test('use keeps a person signed in, for 30 days at most', async () => {
  const db = openDatabase(), auth = new Auth(db);
  const {userId} = await auth.register('daily@example.com', PASSWORD, 0);
  const {token, maxAgeSeconds} = auth.createSession(userId, 0), other = auth.createSession(userId, 0).token;
  assert.equal(maxAgeSeconds, 14 * 86400);
  assert.equal(auth.extendSession(token, DAY - 1), null, 'at most one change a day');
  assert.deepEqual(auth.extendSession(token, 10 * DAY), {maxAgeSeconds: 14 * 86400});
  assert.deepEqual([auth.user(token, 24 * DAY - 1)?.id, auth.user(token, 24 * DAY)], [userId, null], 'two weeks after the last use');
  assert.equal(auth.user(other, 14 * DAY), null, 'another device does not profit');
  assert.equal(auth.extendSession(other, 14 * DAY), null, 'what has ended does not come back');
  assert.equal(auth.user(other, 14 * DAY), null);
  assert.deepEqual(auth.extendSession(token, 20 * DAY), {maxAgeSeconds: 10 * 86400}, 'never beyond the 30 days');
  assert.equal(auth.extendSession(token, 29.5 * DAY), null);
  assert.deepEqual([auth.user(token, 30 * DAY - 1)?.id, auth.user(token, 30 * DAY)], [userId, null]);
  const daily = auth.createSession(userId, 0).token;
  let days = 0;
  while (auth.user(daily, days * DAY)) auth.extendSession(daily, days++ * DAY);
  assert.equal(days, 30);
  assert.equal(auth.extendSession('unknown', 0), null);
});

test('opening the page and sending count as use, a page left open does not, and no other answer undoes signing out', async t => {
  const {client, db} = await start(t);
  const c = client();
  await c.signUp('a@example.com');
  const ends = () => db.prepare('SELECT max(expires_at) AS at FROM sessions').get().at, soon = Date.now() + 5 * DAY;
  const older = () => db.prepare('UPDATE sessions SET expires_at=?, signed_in_at=?').run(soon, soon - 14 * DAY);
  const token = c.cookie();
  older();
  for (const path of ['/api/conversations', '/api/tasks', '/api/usage']) assert.equal((await c.call('GET', path)).headers.get('set-cookie'), null);
  assert.equal(ends(), soon);
  const me = await c.call('GET', '/api/me');
  assert.match(me.headers.get('set-cookie'), new RegExp(`^${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=1209[56]\\d\\d$`));
  assert.ok(ends() > soon + 8 * DAY);
  assert.equal((await c.call('GET', '/api/me')).headers.get('set-cookie'), null, 'said once');
  older();
  assert.ok((await c.call('POST', '/api/conversations')).headers.get('set-cookie').startsWith(token));
  assert.ok(ends() > soon + 8 * DAY);
  older();
  const changed = await c.call('POST', '/api/me/password', {password: PASSWORD, newPassword: 'a new long passphrase'});
  assert.ok(!changed.headers.get('set-cookie').includes(token), 'only the new session');
  assert.equal((await client().json('GET', '/api/me', null, {headers: {cookie: token}})).status, 401);
  older();
  assert.match((await c.call('POST', '/api/logout')).headers.get('set-cookie'), /^gap_session=; .*Max-Age=0$/);
  assert.equal(ends(), null);
});

test('who was signed in before the update stays so, with the time that has passed counted', () => {
  const path = join(mkdtempSync(join(tmpdir(), 'gap-')), 'old.db'), old = new DatabaseSync(path), n = MIGRATIONS.findIndex(m => m.includes('signed_in_at'));
  for (const m of MIGRATIONS.slice(0, n)) old.exec(m);
  old.exec(`INSERT INTO users (id,email,password_hash,plan,created_at) VALUES ('a','a@example.com','x','free',0); INSERT INTO sessions VALUES ('h','a',${20 * DAY}); PRAGMA user_version=${n}`);
  old.close();
  const db = openDatabase(path);
  assert.deepEqual({...db.prepare('SELECT signed_in_at AS since, expires_at AS until FROM sessions').get()}, {since: 6 * DAY, until: 20 * DAY});
  db.close();
});

test('what is deleted is soon gone from every file on the disk', async t => {
  const path = join(mkdtempSync(join(tmpdir(), 'gap-')), 'app.sqlite'), db = openDatabase(path), errors = [];
  t.after(() => db.close());
  const {client, behaviour} = await start(t, {db, eraseMs: 20, log: error => errors.push(error)}), c = client();
  behaviour.reply = res => res.end(sse(delta('The replyword', 'stop'), {choices: [], usage: {prompt_tokens: 7, completion_tokens: 2}}, '[DONE]'));
  const words = ['chatword', 'replyword', 'fileword', 'memoryword', 'person@example.com'];
  const found = () => words.filter(word => ['', '-wal', '-shm'].some(end => existsSync(path + end) && readFileSync(path + end).toString('latin1').toLowerCase().includes(word)));
  const emptied = () => statSync(`${path}-wal`).size === 0;
  const fill = async () => {
    const {id} = await c.json('POST', '/api/conversations');
    await c.chat(id, 'A chatword');
    await fetch(`${c.base}/api/files?name=a.txt`, {method: 'POST', body: 'A fileword to find', headers: {origin: c.base, cookie: c.cookie()}});
    await c.json('POST', '/api/memories', {text: 'A memoryword'});
    return id;
  };
  await c.signUp('person@example.com');
  const chat = await fill();
  assert.deepEqual(found(), words);
  await c.json('DELETE', `/api/conversations/${chat}`);
  await c.json('DELETE', `/api/files/${(await c.json('GET', '/api/files')).files[0].id}`);
  await c.json('PUT', `/api/memories/${(await c.json('GET', '/api/memories')).memories[0].id}`, {text: 'Something else'});
  await until(emptied);
  assert.deepEqual(found(), ['person@example.com']);
  // The backup or another program is reading: nobody waits for it, and it is made up for afterwards.
  await fill();
  await until(emptied);
  const reader = new DatabaseSync(path);
  reader.exec('BEGIN');
  assert.equal(reader.prepare('SELECT count(*) AS n FROM users').get().n, 1);
  assert.equal((await c.json('DELETE', '/api/me', {password: PASSWORD})).status, 200);
  const before = performance.now();
  await new Promise(resolve => setTimeout(resolve, 100));
  assert.ok(performance.now() - before < 2000, 'the server went on');
  assert.deepEqual(found(), words);
  assert.equal(db.prepare('PRAGMA busy_timeout').get().timeout, 10_000, 'a normal write still waits for its turn');
  reader.exec('COMMIT');
  reader.close();
  await until(emptied);
  assert.deepEqual(found(), []);
  assert.deepEqual(errors, []);
});

test('login attempts are limited per account', async t => {
  const {client} = await start(t);
  const c = client();
  await c.signUp('a@example.com');
  for (let i = 0; i < 10; i++) await client().json('POST', '/api/login', {email: 'a@example.com', password: 'wrong password!'});
  assert.equal((await client().json('POST', '/api/login', {email: 'a@example.com', password: PASSWORD})).status, 429);
});

test('cross-site requests and unknown hosts are refused', async t => {
  const {client, base} = await start(t);
  const c = client();
  await c.signUp();
  assert.equal((await c.json('POST', '/api/conversations', null, {headers: {origin: 'https://evil.example'}})).error, 'bad_origin');
  const status = await new Promise((resolve, reject) => {
    const {port} = new URL(base);
    httpRequest({host: '127.0.0.1', port, path: '/', headers: {host: `evil.example:${port}`}}, r => { r.resume(); resolve(r.statusCode); })
      .on('error', reject).end();
  });
  assert.equal(status, 421);
  const page = await c.call('GET', '/');
  assert.match(page.headers.get('content-security-policy'), /script-src 'self'/);
  assert.equal((await c.call('GET', '/../db.mjs')).status, 404);
});

test('quota is enforced and failures do not consume it', async t => {
  const {client, behaviour} = await start(t);
  const c = client();
  await c.signUp();
  const {id} = await c.json('POST', '/api/conversations');
  const good = behaviour.reply;
  for (const [reply, error] of [
    [res => { res.statusCode = 500; res.end('{}'); }, 'model_failed'],
    [res => res.end(sse(delta('partial'))), 'model_failed'], // stream dies mid-answer
    [res => res.end(sse(delta('', 'stop'), '[DONE]')), 'empty_answer'],
  ]) {
    behaviour.reply = reply;
    assert.deepEqual((await c.chat(id)).last, {type: 'error', error});
  }
  assert.equal((await c.json('GET', '/api/usage')).weekly.used, 0);
  assert.equal((await c.json('GET', `/api/conversations/${id}`)).messages.length, 0);
  behaviour.reply = good;
  for (let i = 0; i < 3; i++) assert.equal((await c.chat(id)).last.type, 'done');
  const blocked = await c.chat(id);
  assert.equal(blocked.status, 429);
  assert.equal(blocked.last.error, 'weekly_quota_exceeded');
  assert.equal(behaviour.requests.length, 6); // the blocked request never reached the model
});

test('stopping keeps the partial answer, cancels the model call and frees the chat', async t => {
  const {client, behaviour} = await start(t);
  const c = client();
  await c.signUp();
  const {id} = await c.json('POST', '/api/conversations');
  let upstreamClosed;
  const closed = new Promise(resolve => { upstreamClosed = resolve; });
  behaviour.reply = res => { res.on('close', upstreamClosed); res.write(sse(delta('partial answer'))); };
  const requestId = randomUUID();
  const response = await c.call('POST', `/api/conversations/${id}/messages`, {requestId, content: 'Long one', model: 'tiny'});
  await response.body.getReader().read();
  assert.equal((await c.chat(id)).last.error, 'conversation_busy');
  assert.equal((await c.json('DELETE', `/api/conversations/${id}`)).status, 409);
  await c.call('DELETE', `/api/answers/${requestId}`);
  await closed;
  let saved;
  for (let i = 0; i < 50 && !saved?.messages.length; i++) {
    await new Promise(r => setTimeout(r, 20));
    saved = await c.json('GET', `/api/conversations/${id}`);
  }
  assert.deepEqual(saved.messages.map(m => [m.content, m.truncated]), [['Long one', false], ['partial answer', true]]);
  assert.equal((await c.json('GET', '/api/usage')).weekly.used, 1);
});

test('timeout without any output reports an error and releases quota', async t => {
  const {client, behaviour} = await start(t, {requestTimeoutMs: 100});
  const c = client();
  await c.signUp();
  const {id} = await c.json('POST', '/api/conversations');
  behaviour.reply = () => {};
  assert.equal((await c.chat(id)).last.error, 'timeout');
  assert.equal((await c.json('GET', '/api/usage')).weekly.used, 0);
});

test('input validation, unknown models and replayed request ids', async t => {
  const {client, behaviour} = await start(t);
  const c = client();
  await c.signUp();
  const {id} = await c.json('POST', '/api/conversations');
  assert.equal((await c.chat(id, '  ')).status, 400);
  assert.equal((await c.chat(id, '長'.repeat(4000))).last.error, 'message_too_long');
  assert.equal((await c.chat(id, 'x'.repeat(200_000))).last.error, 'body_too_large');
  assert.equal((await c.chat(id, 'Hi', {model: 'big:120b-cloud'})).last.error, 'model_unavailable');
  assert.equal((await c.chat(id, 'Hi', {requestId: 'same-request'})).status, 200);
  assert.equal((await c.chat(id, 'Hi', {requestId: 'same-request'})).last.error, 'duplicate_request');
  assert.equal(behaviour.requests.length, 1);
});

test('the AI client refuses anything but a loopback server', () => {
  for (const url of ['https://api.openai.com', 'http://example.com', 'http://127.0.0.1.evil.example', 'http://user:pw@localhost', 'http://10.0.0.5:11434'])
    assert.throws(() => new LocalAI({url, maxTokens: 1}), /loopback/);
});

test('a long chat still knows what the user said first', async t => {
  const {client, behaviour} = await start(t, {contextTokens: 1100, maxAnswerTokens: 100, plans: {free: {weeklyUnits: 50, monthlyUnits: 50, maxConcurrent: 2}}});
  const c = client();
  await c.signUp();
  const {id} = await c.json('POST', '/api/conversations');
  behaviour.reply = res => res.end(sse(delta('long answer '.repeat(80), 'stop'), '[DONE]'));
  await c.chat(id, 'My sister is called Ingrid');
  assert.equal((await c.chat(id, 'Question 0')).last.shortened, undefined);
  let shortened;
  for (let i = 1; i < 12; i++) ({last: {shortened}} = await c.chat(id, `Question ${i}`));
  const {messages} = behaviour.requests.at(-1);
  assert.match(messages[1].content, /- My sister is called Ingrid/);
  assert.ok(messages.at(-1).content.endsWith('Question 11'));
  assert.equal(shortened, true);
  assert.ok(messages.reduce((n, m) => n + estimateTokens(m.content), 0) <= 1000);
  assert.equal((await c.json('GET', `/api/conversations/${id}`)).messages.length, 26); // the stored chat is complete
});

test('search finds words in any chat and script, and only in the user\'s own', async t => {
  const {client, db} = await start(t);
  const c = client(), other = client();
  await c.signUp(); await other.signUp();
  const user = db.prepare('SELECT user_id AS id FROM sessions ORDER BY rowid LIMIT 1').get().id;
  const add = (title, content, at) => {
    const id = randomUUID();
    db.prepare('INSERT INTO conversations (id,user_id,title,created_at,updated_at) VALUES (?,?,?,?,?)').run(id, user, title, at, at);
    db.prepare("INSERT INTO messages (conversation_id,role,content,created_at) VALUES (?,'user',?,?)").run(id, content, at);
    return id;
  };
  const oldest = add('Trip', `${'x'.repeat(100)} We visit the ÉCOLE in Lyon. ${'y'.repeat(200)}`, 1);
  add('旅行', '金沢の庭園を見たい。ＡＢＣホテル', 2);
  for (let i = 0; i < 210; i++) add(`Note ${i}`, 'nothing special 100% sure', 10 + i);
  const search = async (query, who = c) => (await who.json('POST', '/api/conversations/search', {query})).conversations;

  const [hit, ...rest] = await search('lyon école');
  assert.equal(hit.id, oldest, 'found although it is no longer in the list of 200');
  assert.equal(rest.length, 0);
  assert.match(hit.excerpt, /^….*ÉCOLE in Lyon.*…$/);
  assert.equal((await search('庭園'))[0].title, '旅行');
  assert.equal((await search('abcホテル')).length, 1);
  assert.deepEqual((await search('trip'))[0].excerpt, null, 'a match in the title only');
  assert.equal((await search('lyon kanazawa')).length, 0);
  assert.equal((await search('_')).length, 0, 'signs have no special meaning');
  assert.equal((await search('100%')).length, 50);
  assert.deepEqual(await search('lyon', other), []);
  for (const query of ['', '  ', 'x'.repeat(201), 5]) assert.equal((await c.json('POST', '/api/conversations/search', {query})).status, 400);
});

test('a chat can be renamed, and its first message does not undo it', async t => {
  const {client} = await start(t);
  const c = client(), other = client();
  await c.signUp(); await other.signUp();
  const {id} = await c.json('POST', '/api/conversations'), path = `/api/conversations/${id}`;
  assert.deepEqual(await c.json('PUT', path, {title: '  My\n plan '}), {status: 200, title: 'My plan'});
  assert.equal((await c.chat(id)).last.title, 'My plan');
  assert.equal((await other.json('PUT', path, {title: 'Mine'})).status, 404);
  for (const title of ['', ' ', 'x'.repeat(201), null]) assert.equal((await c.json('PUT', path, {title})).status, 400);
  assert.equal((await c.json('GET', path)).title, 'My plan');
});

test('the newest question and answer can be replaced, and stay when that fails', async t => {
  const {client, behaviour} = await start(t, {plans: {free: {weeklyUnits: 20, monthlyUnits: 20, maxConcurrent: 2}}});
  const c = client();
  await c.signUp();
  const {id} = await c.json('POST', '/api/conversations'), path = `/api/conversations/${id}`;
  assert.equal((await c.chat(id, 'Hi', {replaceLast: true})).status, 400, 'nothing to replace yet');
  await c.chat(id, 'First');
  assert.equal((await c.chat(id, 'Better first', {replaceLast: true})).last.title, 'Better first');
  await c.chat(id, 'Second');
  await c.chat(id, 'Better second', {replaceLast: true});
  assert.deepEqual(behaviour.requests.at(-1).messages.slice(1).map(m => m.content), ['Better first', 'Hello', 'Better second']);
  const saved = async () => (await c.json('GET', path)).messages.map(m => m.content);
  assert.deepEqual(await saved(), ['Better first', 'Hello', 'Better second', 'Hello']);

  behaviour.reply = res => { res.write(sse(delta('Half'))); setTimeout(() => res.destroy(), 20); };
  assert.equal((await c.chat(id, 'Third try', {replaceLast: true})).last.type, 'error');
  behaviour.reply = res => { res.write(sse(delta('Half an answer'))); }; // the user stops it
  const requestId = randomUUID();
  const response = await c.call('POST', `${path}/messages`, {requestId, content: 'Fourth', model: 'tiny', replaceLast: true});
  await response.body.getReader().read();
  await c.call('DELETE', `/api/answers/${requestId}`);
  await new Promise(resolve => setTimeout(resolve, 150));
  assert.deepEqual(await saved(), ['Better first', 'Hello', 'Better second', 'Hello']);
  assert.equal((await c.json('GET', '/api/usage')).weekly.used, 4, 'failed and stopped tries are free');
  assert.equal((await c.chat(id, 'x', {replaceLast: 'yes'})).status, 400);

  behaviour.reply = res => res.end(sse(delta('New', 'stop'), '[DONE]'));
  await c.json('PUT', path, {title: 'Mine'});
  const only = await c.json('POST', '/api/conversations');
  await c.chat(only.id, 'One');
  await c.json('PUT', `/api/conversations/${only.id}`, {title: 'Mine'});
  assert.equal((await c.chat(only.id, 'Two', {replaceLast: true})).last.title, 'Mine', 'a name the user gave stays');
});

test('a wrong total of a local model is replaced while it writes', async t => {
  const {client, behaviour} = await start(t);
  const c = client();
  await c.signUp();
  const {id} = await c.json('POST', '/api/conversations');
  behaviour.continues = true;
  behaviour.reply = (res, body) => {
    const said = body.messages.at(-1);
    if (said.role === 'user') { res.write(sse(delta('Total: 50,000 + 53,000'))); res.write(sse(delta(' =')) + sse(delta(' 340,000')) + sse(delta(' yen. '))); } // and goes on until it is stopped
    else res.end(sse(delta(' yen.', 'stop'), '[DONE]'));
  };
  const {lines, last} = await c.chat(id, 'Add my trips: 50,000 and 53,000');
  assert.equal(last.type, 'done');
  assert.equal(lines.map(l => l.text ?? '').join(''), 'Total: 50,000 + 53,000 = 103,000 yen.');
  assert.equal((await c.json('GET', `/api/conversations/${id}`)).messages.at(-1).content, 'Total: 50,000 + 53,000 = 103,000 yen.');
  assert.equal(behaviour.requests.at(-1).messages.at(-1).content, 'Total: 50,000 + 53,000 = 103,000');
  assert.equal((await c.json('GET', '/api/usage')).weekly.used, 1, 'one message, however often the model was stopped');
});

test('an answer that was cut off can be continued', async t => {
  const {client, behaviour} = await start(t, {plans: {free: {weeklyUnits: 20, monthlyUnits: 20, maxConcurrent: 2}}});
  const c = client(), normal = behaviour.reply;
  await c.signUp();
  const {id} = await c.json('POST', '/api/conversations'), messages = async () => (await c.json('GET', `/api/conversations/${id}`)).messages;
  const goOn = extra => c.chat(id, undefined, {goOn: true, ...extra});
  behaviour.continues = true;
  assert.equal((await goOn()).status, 400, 'nothing to continue yet');
  await c.chat(id, 'Short');
  assert.equal((await goOn()).status, 400, 'a whole answer has no rest');
  behaviour.reply = res => res.end(sse(delta('One, two, th', 'length'), '[DONE]'));
  await c.chat(id, 'Count to five');
  assert.equal((await goOn({replaceLast: true})).status, 400);
  assert.equal((await goOn({goOn: 'yes'})).status, 400);

  behaviour.reply = res => { res.statusCode = 500; res.end(); };
  assert.equal((await goOn()).last.type, 'error');
  assert.equal((await messages()).at(-1).content, 'One, two, th', 'a failure leaves the answer as it was');

  behaviour.reply = res => res.end(sse(delta('ree, four', 'length'), '[DONE]'));
  const more = await goOn();
  assert.deepEqual(more.lines.map(l => l.text ?? l.truncated), ['ree, four', true]);
  const sent = behaviour.requests.at(-1).messages;
  assert.deepEqual(sent.slice(1).map(m => [m.role, m.content]), [['user', 'Short'], ['assistant', 'Hello'], ['user', 'Count to five'], ['assistant', 'One, two, th']]);
  behaviour.reply = res => res.end(sse(delta('', 'stop'), '[DONE]'));
  assert.equal((await goOn()).last.truncated, false, 'the model may say that it was finished');
  assert.deepEqual((await messages()).map(m => [m.content, m.truncated]), [['Short', false], ['Hello', false], ['Count to five', false], ['One, two, three, four', false]]);
  assert.equal((await goOn()).status, 400);
  assert.equal((await c.json('GET', '/api/usage')).weekly.used, 4, 'one message each time, none for a failure');
  behaviour.reply = normal;
});

test('a model that starts a new message is asked for the unfinished line, and only the new part is kept', async t => {
  const {client, behaviour} = await start(t, {plans: {free: {weeklyUnits: 20, monthlyUnits: 20, maxConcurrent: 2}}});
  const c = client();
  await c.signUp();
  const {id} = await c.json('POST', '/api/conversations'), last = async () => (await c.json('GET', `/api/conversations/${id}`)).messages.at(-1);
  behaviour.reply = res => res.end(sse(delta('1. **Soil**: use pots\n2. **Water**: every sec', 'length'), '[DONE]'));
  await c.chat(id, 'Balcony garden?');

  behaviour.reply = res => res.end(sse(delta("I'm sorry, but I cannot provide a translation.", 'stop'), '[DONE]'));
  assert.equal((await c.chat(id, undefined, {goOn: true})).last.error, 'model_failed');
  assert.deepEqual([(await last()).content, (await last()).truncated], ['1. **Soil**: use pots\n2. **Water**: every sec', true], 'a new message is not put behind the old one');
  assert.equal((await c.json('GET', '/api/usage')).weekly.used, 1);

  behaviour.reply = res => res.end(sse(delta('2. **Wat'), delta('er**: every second'), delta(' day\n3. Sun', 'stop'), '[DONE]'));
  const {lines} = await c.chat(id, undefined, {goOn: true});
  assert.equal(lines.map(l => l.text ?? '').join(''), 'ond day\n3. Sun');
  assert.equal((await last()).content, '1. **Soil**: use pots\n2. **Water**: every second day\n3. Sun');
  assert.match(behaviour.requests.at(-1).messages.at(-1).content, /in this line:\n2\. \*\*Water\*\*: every sec\n/);
});

test('a continued answer keeps its sources and numbers', async t => {
  const {client, behaviour} = await start(t, {plans: {free: {weeklyUnits: 20, monthlyUnits: 20, maxConcurrent: 2}}});
  const c = client();
  await c.signUp();
  const add = (name, body) => fetch(`${c.base}/api/files?name=${name}`, {method: 'POST', body, headers: {origin: c.base, cookie: c.cookie()}});
  await add('pump.txt', 'The pump must be cleaned every 14 days.');
  behaviour.continues = true;
  const {id} = await c.json('POST', '/api/conversations');
  behaviour.reply = res => res.end(sse(delta('Every 14 days [1], and', 'length'), '[DONE]'));
  await c.chat(id, 'How often must the pump be cleaned?', {useFiles: true});
  await add('new.txt', 'The pump must be cleaned, the pump must be cleaned often.');
  behaviour.reply = res => res.end(sse(delta(' well.', 'stop'), '[DONE]'));
  await c.chat(id, undefined, {goOn: true});
  const asked = behaviour.requests.at(-1).messages.at(-2).content;
  assert.match(asked, /\[1\] pump\.txt/);
  assert.doesNotMatch(asked, /new\.txt/, 'the numbers must mean the same as before');
  const answer = (await c.json('GET', `/api/conversations/${id}`)).messages.at(-1);
  assert.deepEqual([answer.content, answer.sources.map(s => s.name)], ['Every 14 days [1], and well.', ['pump.txt']]);

  behaviour.reply = res => res.end(sse(delta('Cut [1] he', 'length'), '[DONE]'));
  await c.chat(id, 'How often must the pump be cleaned?', {useFiles: true});
  for (const f of (await c.json('GET', '/api/files')).files) await c.call('DELETE', `/api/files/${f.id}`);
  assert.equal((await c.chat(id, undefined, {goOn: true})).status, 409, 'its file is gone');
});

test('only the end of a very long answer is sent to continue it', async t => {
  const {client, behaviour, db} = await start(t, {contextTokens: 600, maxAnswerTokens: 100});
  behaviour.continues = true;
  const c = client();
  await c.signUp();
  const {id} = await c.json('POST', '/api/conversations'), long = Array.from({length: 400}, (_, i) => `Line ${i}\n`).join('') + 'and th';
  behaviour.reply = res => res.end(sse(delta('x', 'length'), '[DONE]'));
  await c.chat(id, 'Many lines');
  db.prepare("UPDATE messages SET content=? WHERE role='assistant'").run(long);
  behaviour.reply = res => res.end(sse(delta('en', 'stop'), '[DONE]'));
  await c.chat(id, undefined, {goOn: true});
  const sent = behaviour.requests.at(-1).messages;
  assert.ok(sent.reduce((n, m) => n + estimateTokens(m.content), 0) <= 500);
  assert.match(sent.at(-1).content, /^Line \d+\n[^]*Line 399\nand th$/);
  assert.equal((await c.json('GET', `/api/conversations/${id}`)).messages[1].content, `${long}en`);
});

test('a recovery code replaces a forgotten password once', async t => {
  const {client, db} = await start(t, {authLimit: 100});
  const c = client(), stranger = client(), email = 'lost@example.com', next = 'another long password';
  await c.signUp(email);
  await stranger.signUp('other@example.com');
  assert.equal((await c.json('GET', '/api/me')).hasRecoveryCode, false);
  assert.equal((await c.json('POST', '/api/me/recovery', {password: 'not my password'})).status, 403);
  const make = async () => (await c.json('POST', '/api/me/recovery', {password: PASSWORD})).code;
  const old = await make(), code = await make();
  assert.match(code, /^([A-HJ-NP-Z2-9]{5}-){4}[A-HJ-NP-Z2-9]{5}$/);
  assert.equal((await c.json('GET', '/api/me')).hasRecoveryCode, true);
  assert.ok(!JSON.stringify(db.prepare('SELECT * FROM users').all()).includes(code.replaceAll('-', '')), 'only a hash is stored');

  const phone = client();
  const recover = (email, code, newPassword = next) => phone.json('POST', '/api/recover', {email, code, newPassword});
  for (const [mail, typed] of [[email, old], [email, ''], [email, null], ['other@example.com', code], ['other@example.com', ''], ['nobody@example.com', code], [null, code]]) {
    const {status, error} = await recover(mail, typed);
    assert.deepEqual([status, error], [401, 'invalid_recovery_code']);
  }
  assert.equal((await recover(email, code, 'short')).status, 400);
  assert.equal((await recover(' LOST@example.com', ` ${code.toLowerCase().replaceAll('-', ' ')} `)).status, 200);
  assert.equal((await phone.json('GET', '/api/me')).hasRecoveryCode, false);
  assert.equal((await c.json('GET', '/api/me')).status, 401, 'every other device is signed out');
  assert.equal((await recover(email, code)).status, 401, 'the code works once');
  assert.equal((await client().json('POST', '/api/login', {email, password: next})).status, 200);
  assert.equal((await client().json('POST', '/api/login', {email, password: PASSWORD})).status, 401);
});

test('guessing recovery codes is limited', async t => {
  const {client} = await start(t, {authLimit: 100});
  const c = client();
  const statuses = [];
  for (let i = 0; i < 11; i++) statuses.push((await c.json('POST', '/api/recover', {email: 'a@example.com', code: 'x', newPassword: PASSWORD})).status);
  assert.deepEqual([statuses[9], statuses[10]], [401, 429]);
});

test('behind a reverse proxy each visitor has an own sign-in limit that cannot be dodged', async t => {
  const {base} = await start(t, {authLimit: 3, publicOrigin: 'https://ai.example'});
  const tryFrom = forwarded => new Promise((resolve, reject) => {
    const body = JSON.stringify({email: `${randomUUID()}@example.com`, password: 'wrong wrong wrong'});
    const req = httpRequest(`${base}/api/login`, {method: 'POST', headers: {host: 'ai.example', origin: 'https://ai.example', 'content-type': 'application/json',
      'content-length': Buffer.byteLength(body), ...(forwarded && {'x-forwarded-for': forwarded})}}, res => { res.resume(); resolve(res.statusCode); });
    req.on('error', reject);
    req.end(body);
  });
  for (let i = 0; i < 3; i++) assert.equal(await tryFrom('203.0.113.7'), 401);
  assert.equal(await tryFrom('203.0.113.7'), 429);
  assert.equal(await tryFrom('198.51.100.1, 203.0.113.7'), 429, 'an invented address in front changes nothing');
  assert.equal(await tryFrom('203.0.113.8'), 401, 'other visitors are not affected');
  for (let i = 0; i < 3; i++) assert.equal(await tryFrom(`2001:db8:1:2::${i + 1}`), 401);
  assert.equal(await tryFrom('2001:db8:1:2:ffff::1'), 429, 'the same network');
  assert.equal(await tryFrom('not an address'), 401);
  assert.equal(await tryFrom(null), 401);
});

test('without a proxy the header is ignored, and addresses are grouped', async t => {
  const {base} = await start(t, {authLimit: 1});
  const login = i => fetch(`${base}/api/login`, {method: 'POST', headers: {origin: base, 'content-type': 'application/json', 'x-forwarded-for': `203.0.113.${i}`},
    body: JSON.stringify({email: 'a@example.com', password: 'wrong wrong wrong'})}).then(r => r.status);
  assert.deepEqual([await login(1), await login(2)], [401, 429]);
  assert.deepEqual(['203.0.113.7', '::ffff:203.0.113.7', '::1', '2001:0DB8:0:1::5', '2001:db8:0:1:2:3:4:5', 'fe80::1%eth0', undefined].map(addressGroup),
    ['203.0.113.7', '203.0.113.7', '0:0:0:0::/64', '2001:db8:0:1::/64', '2001:db8:0:1::/64', 'fe80:0:0:0::/64', undefined]);
});

test('a chat goes on from any answer in a copy, and the other one stays as it is', async t => {
  const {db, client} = await start(t, {plans: {free: {weeklyUnits: 50, monthlyUnits: 50, maxConcurrent: 2}}}), c = client(), stranger = client();
  await c.signUp(); await stranger.signUp();
  const project = (await c.json('POST', '/api/projects', {name: 'Trip'})).id;
  const {id: chat} = await c.json('POST', `/api/conversations?project=${project}`), path = `/api/conversations/${chat}`;
  for (const content of ['One', 'Two', 'Three']) await c.chat(chat, content);
  db.prepare("UPDATE messages SET sources='[{\"name\":\"a.md\",\"web\":true,\"url\":\"https://a.example/\",\"content\":\"x\"}]', skill='Mine', truncated=1, checked='{\"model\":\"b\",\"text\":\"No.\",\"truncated\":false}' WHERE content<>'Two' AND role='assistant'").run();
  const rows = id => db.prepare('SELECT * FROM messages WHERE conversation_id=? ORDER BY seq').all(id).map(({seq, conversation_id, ...rest}) => ({...rest}));
  const before = rows(chat), titles = async () => (await c.json('GET', `/api/conversations?project=${project}`)).conversations.map(x => x.title).sort();
  const copy = body => c.json('POST', `${path}/copy`, {id: randomUUID(), messages: 4, ...body});

  const id = randomUUID(), [made, again] = await Promise.all([copy({id}), copy({id})]);
  assert.deepEqual([made.status, made.id, again.status, again.id], [201, id, 201, id]);
  assert.deepEqual(rows(id), before.slice(0, 4)); // every column, also one that is added later
  assert.deepEqual([rows(chat), await titles()], [before, ['One', 'One (2)']]);
  assert.equal((await c.json('GET', `/api/conversations/${id}`)).project, project);
  // Both go on by themselves.
  await c.chat(id, 'Four');
  assert.deepEqual([rows(chat).length, rows(id).map(m => m.content).filter((_, i) => i % 2 === 0)], [6, ['One', 'Two', 'Four']]);
  await c.json('POST', `/api/conversations/${id}/copy`, {id: randomUUID(), messages: 2});
  assert.deepEqual(await titles(), ['One', 'One (2)', 'One (3)']);
  await c.json('DELETE', path);
  assert.equal(rows(id).length, 6);

  // Not a question, not more than there is, not with somebody else's id or chat.
  const last = `/api/conversations/${id}/copy`, count = () => db.prepare('SELECT count(*) AS n FROM conversations').get().n, had = count();
  for (const messages of [0, 1, 3, 8, -2, 2.5, '2', null]) assert.deepEqual([(await c.json('POST', last, {id: randomUUID(), messages})).status, messages], [400, messages]);
  for (const wrong of ['x', null, 7]) assert.equal((await c.json('POST', last, {id: wrong, messages: 2})).status, 400);
  assert.equal((await stranger.json('POST', last, {id: randomUUID(), messages: 2})).status, 404);
  const theirs = await stranger.json('POST', last, {id, messages: 2});
  assert.deepEqual([theirs.status, theirs.id], [400, undefined]);
  // What was said in a temporary chat does not come into one that is kept.
  const secret = await c.json('POST', '/api/conversations?temporary=1');
  await c.chat(secret.id, 'Secret');
  assert.equal((await c.json('POST', `/api/conversations/${secret.id}/copy`, {id: randomUUID(), messages: 2})).status, 404);
  assert.equal(count(), had + 1);
});

test('a page can take back a chat it could not begin, but never one with messages', async t => {
  const {client} = await start(t), c = client();
  await c.signUp();
  const begin = async () => (await c.json('POST', '/api/conversations')).id, drop = id => c.json('DELETE', `/api/conversations/${id}?empty=1`);
  const empty = await begin(), used = await begin();
  await c.chat(used, 'Keep this');
  assert.deepEqual([(await drop(empty)).status, (await drop(used)).error], [200, 'not_empty']);
  assert.deepEqual((await c.json('GET', '/api/conversations')).conversations.map(x => x.title), ['Keep this']);
  assert.equal((await c.json('DELETE', `/api/conversations/${used}`)).status, 200);
});

test('everything a person has kept can be reached and saved, however much it is', async t => {
  const {client, db} = await start(t), c = client(), other = client();
  await c.signUp(); await other.signUp();
  const [mine, theirs] = db.prepare('SELECT id FROM users ORDER BY rowid').all().map(u => u.id);
  const add = db.prepare('INSERT INTO conversations (id,user_id,title,created_at,updated_at) VALUES (?,?,?,?,?)');
  const report = db.prepare("INSERT INTO reports (id,user_id,topic,model,state,result,created_at,finished_at) VALUES (?,?,?,'tiny','done',?,?,?)");
  for (let i = 1; i <= 230; i++) add.run(randomUUID(), mine, `Chat ${i}`, i, i);
  for (let i = 1; i <= 120; i++) report.run(randomUUID(), mine, `Report ${i}`, JSON.stringify({title: `Report ${i}`, sections: [], sources: [], stats: {modelCalls: 1}}), i, i);
  add.run(randomUUID(), theirs, 'Chat of somebody else', 999, 999);

  const list = async (path, name) => { const r = await c.json('GET', path); return [r[name].length, r[name][0].title ?? r[name][0].topic, r.more]; };
  assert.deepEqual(await list('/api/conversations', 'conversations'), [200, 'Chat 230', true]);
  assert.deepEqual(await list('/api/conversations?count=229', 'conversations'), [229, 'Chat 230', true]);
  assert.deepEqual(await list('/api/conversations?count=230', 'conversations'), [230, 'Chat 230', false]);
  assert.deepEqual(await list('/api/reports?count=5', 'reports'), [5, 'Report 120', true]);
  assert.deepEqual(await list('/api/reports?count=120', 'reports'), [120, 'Report 120', false]);
  for (const count of ['0', '-1', '1.5', 'x', '1e9']) assert.equal((await c.json('GET', `/api/reports?count=${count}`)).status, 400, count);

  const saved = await c.json('GET', '/api/export');
  assert.deepEqual([saved.conversations.length, saved.reports.length], [230, 120]);

  // A search says when it does not show all it found.
  const search = async query => { const r = await c.json('POST', '/api/conversations/search', {query}); return [r.conversations.length, r.more]; };
  assert.deepEqual(await search('chat'), [50, true]);
  assert.deepEqual(await search('chat 23'), [4, false]); // 23, 123, 223 and 230
  db.prepare("UPDATE conversations SET title='Walrus' WHERE user_id=? AND created_at<=50").run(mine);
  assert.deepEqual(await search('walrus'), [50, false], 'exactly as many as are shown');
});

test('a search finds reports by their request, title, headings and sentences, and only the own ones', async t => {
  const {client, db} = await start(t), c = client(), other = client();
  await c.signUp(); await other.signUp();
  const [mine, theirs] = db.prepare('SELECT id FROM users ORDER BY rowid').all().map(u => u.id);
  const {id: project} = await c.json('POST', '/api/projects', {name: 'House'});
  let at = 0;
  const add = (user, topic, result, inProject = null, state = 'done') => db.prepare('INSERT INTO reports (id,user_id,topic,model,state,result,created_at,project_id) VALUES (?,?,?,?,?,?,?,?)')
    .run(randomUUID(), user, topic, 'tiny', state, result && JSON.stringify(result), ++at, inProject);
  const result = {title: 'Care of the machine', sections: [{heading: 'Descaling', claims: [{text: `${'Use soft water. '.repeat(9)}The kettle needs vinegar every spring.`, sources: [1]}], rejected: ['Unicorns live here.'], replaced: []}],
    sources: [{name: 'secretfile.md'}], stats: {modelCalls: 1}};
  add(mine, 'How do I look after it?', result, project);
  add(mine, 'ＡＢＣホテル', null, null, 'failed');
  add(theirs, 'How do I look after the kettle?', result);
  const search = async (query, who = c) => { const r = await who.json('POST', '/api/conversations/search', {query}); return [r.reports.map(x => [x.topic, x.excerpt]), r.moreReports, r.conversations.length]; };

  assert.deepEqual(await search('look after'), [[['How do I look after it?', null]], false, 0]);
  const [[[topic, excerpt]]] = await search('vinegar KETTLE');
  assert.equal(topic, 'How do I look after it?');
  assert.match(excerpt, /^….*The kettle needs vinegar every spring\.$/);
  for (const query of ['care machine', 'descaling', 'look vinegar']) assert.equal((await search(query))[0].length, 1, query);
  assert.deepEqual((await search('abcホテル'))[0], [['ＡＢＣホテル', null]], 'also one without a result');
  // What the report does not say, or says about itself, is not found.
  for (const query of ['unicorns', 'secretfile', 'modelCalls', 'claims']) assert.deepEqual((await search(query))[0], [], query);
  assert.equal((await search('kettle', other))[0].length, 1);
  const found = (await c.json('POST', '/api/conversations/search', {query: 'kettle'})).reports[0];
  assert.deepEqual([found.project, found.state, 'result' in found], [project, 'done', false]);

  for (let i = 0; i < 51; i++) add(mine, `Heron ${i}`, null, null, 'failed');
  const [reports, more] = await search('heron');
  assert.deepEqual([reports.length, reports[0][0], more], [50, 'Heron 50', true]);
});

test('the files of the page are sent packed, and once for as long as they do not change', async t => {
  const {base} = await start(t), get = (path, encoding) => fetch(base + path, {headers: {'accept-encoding': encoding}});
  const page = await get('/', 'gzip, deflate, br'), html = await page.text();
  assert.deepEqual([page.headers.get('content-encoding'), page.headers.get('cache-control')], ['br', 'no-store'], 'the page itself is always asked for');
  const named = [...new Set([...html.matchAll(/(?:href|src)="(\/[^"]+\.(?:js|css|svg)[^"]*)"/g)].map(m => m[1]))], version = named[0].split('?v=')[1];
  assert.equal(named.length, 7);
  let sent = Number(page.headers.get('content-length'));
  for (const path of named) {
    assert.ok(path.endsWith(`?v=${version}`), path);
    const packed = await get(path, 'gzip, deflate, br'), plain = await get(path, 'identity'), older = await get(path, 'gzip'), text = await packed.text();
    assert.deepEqual([packed.status, packed.headers.get('cache-control'), packed.headers.get('vary'), packed.headers.get('x-content-type-options')], [200, 'public, max-age=31536000, immutable', 'accept-encoding', 'nosniff'], path);
    assert.deepEqual([packed, older, plain].map(r => r.headers.get('content-encoding')), ['br', 'gzip', null]);
    assert.ok(text === await plain.text() && text === await older.text(), path);
    for (const [, from] of text.matchAll(/^import .* from '\.(.+?)'/gm)) assert.ok(named.includes(from), `${path} loads ${from}, which is another file for the browser`);
    sent += Number(packed.headers.get('content-length'));
  }
  assert.ok(sent < 90_000, `${sent} bytes`);
  // A page from before an update must not fix the new files under the old name.
  assert.equal((await get('/app.js?v=older', 'br')).headers.get('cache-control'), 'no-store');
  assert.equal((await get('/app.js', 'br')).headers.get('cache-control'), 'no-store');
});

test('a long list is sent packed, and never kept by the browser', async t => {
  const {client} = await start(t), user = client();
  await user.signUp('packed@example.com');
  for (let i = 0; i < 20; i++) await user.json('POST', '/api/conversations', {});
  const list = await user.call('GET', '/api/conversations', undefined, {headers: {'accept-encoding': 'gzip'}});
  assert.deepEqual([list.headers.get('content-encoding'), list.headers.get('cache-control'), (await list.json()).conversations.length], ['gzip', 'no-store', 20]);
  assert.equal((await user.call('GET', '/api/conversations', undefined, {headers: {'accept-encoding': 'identity'}})).headers.get('content-encoding'), null);
});

test('a file may take long over a slow line while more of it arrives, and nothing else may', async t => {
  const {client, base} = await start(t, {bodyTimeoutMs: 200}), user = client();
  await user.signUp('slow@example.com');
  const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
  const send = (path, size, parts, pause, type = 'text/plain') => new Promise(resolve => {
    const asked = Date.now(), req = httpRequest(base + path, {method: 'POST', headers: {origin: base, cookie: user.cookie(), 'content-type': type, 'content-length': size}}, async res => { let text = ''; for await (const part of res) text += part; resolve({status: res.statusCode, text}); });
    req.on('error', () => resolve({status: 'closed', ms: Date.now() - asked}));
    (async () => { for (const part of parts) { if (req.destroyed) return; req.write(part); await sleep(pause); } if (parts.join('').length === size) req.end(); })();
  });
  const parts = Array(12).fill('water\n');
  assert.equal((await send('/api/files?name=slow.md', 72, parts, 60)).status, 201, 'it took 0.7 seconds');
  assert.equal((await send('/api/files?name=stopped.md', 72, parts.slice(0, 3), 10)).status, 'closed');
  const words = JSON.stringify({query: 'x'.repeat(58)});
  assert.equal((await send('/api/conversations/search', words.length, [...words].slice(0, -1), 20, 'application/json')).status, 'closed');
  // Each file is held in memory until it is there.
  const three = [1, 2, 3].map(i => send(`/api/files?name=many${i}.md`, 72, parts, 60));
  await sleep(100);
  const fourth = await send('/api/files?name=many4.md', 6, ['water\n'], 0);
  assert.deepEqual([fourth.status, JSON.parse(fourth.text).error], [429, 'too_many_uploads']);
  assert.deepEqual((await Promise.all(three)).map(r => r.status), [201, 201, 201]);
  assert.equal((await send('/api/files?name=many5.md', 6, ['water\n'], 0)).status, 201);
});
