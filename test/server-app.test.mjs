import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer, request as httpRequest} from 'node:http';
import {once} from 'node:events';
import {randomUUID} from 'node:crypto';
import {openDatabase} from '../server/db.mjs';
import {createApp} from '../server/app.mjs';
import {LocalAI, buildContext, estimateTokens} from '../server/local-ai.mjs';

const PASSWORD = 'correct horse battery';
const listen = async server => { server.listen(0, '127.0.0.1'); await once(server, 'listening'); return `http://127.0.0.1:${server.address().port}`; };
const sse = (...chunks) => chunks.map(c => `data: ${typeof c === 'string' ? c : JSON.stringify(c)}\n\n`).join('');
const delta = (content, finish_reason = null) => ({choices: [{delta: {content}, finish_reason}]});

// A stand-in for Ollama. `behaviour.reply(res, body)` controls each answer.
async function start(t, options = {}) {
  const behaviour = {requests: [], reply: res => res.end(sse(delta('Hel'), delta('lo', 'stop'),
    {choices: [], usage: {prompt_tokens: 7, completion_tokens: 2}}, '[DONE]'))};
  const model = createServer(async (req, res) => {
    if (req.url === '/v1/models') return res.end(JSON.stringify({data: [{id: 'tiny'}, {id: 'big:120b-cloud'}]}));
    let raw = ''; for await (const part of req) raw += part;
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
    return {call, json, signUp, chat, cookie: () => cookie};
  };
  return {base, db, behaviour, client};
}

test('sign up, chat, history, usage and export work end to end', async t => {
  const {client, behaviour} = await start(t);
  const c = client();
  assert.equal((await c.signUp('User@Example.com')).status, 201);
  assert.equal((await c.json('GET', '/api/me')).email, 'user@example.com');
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
  const abort = new AbortController();
  const response = await c.call('POST', `/api/conversations/${id}/messages`,
    {requestId: randomUUID(), content: 'Long one', model: 'tiny'}, {signal: abort.signal});
  await response.body.getReader().read();
  assert.equal((await c.chat(id)).last.error, 'conversation_busy');
  assert.equal((await c.json('DELETE', `/api/conversations/${id}`)).status, 409);
  abort.abort();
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

test('context keeps the newest whole turns within budget', () => {
  const history = ['old question', 'old answer', 'new question', 'new answer'].map((content, i) => ({role: i % 2 ? 'assistant' : 'user', content}));
  const cost = texts => texts.reduce((n, x) => n + estimateTokens(x), 0);
  const maxTokens = cost(['s', 'q', 'new question', 'new answer']);
  assert.deepEqual(buildContext({system: 's', history, question: 'q', maxTokens}).map(m => m.content), ['s', 'new question', 'new answer', 'q']);
});
