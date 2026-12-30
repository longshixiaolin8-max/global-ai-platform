// How many people a small server can answer at the same time. The app is held on one processor core; a stand-in writes
// answers of 500 tokens in 10 seconds, bit by bit. Costs nothing. Linux only, takes about 45 seconds.
// Usage: node server/e2e/load.mjs <folder for the test database>
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {once} from 'node:events';
import {readFileSync, statSync, writeFileSync} from 'node:fs';
import {createServer, request} from 'node:http';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {Auth} from '../auth.mjs';
import {openDatabase} from '../db.mjs';
import {Ledger} from '../ledger.mjs';
import {node} from './small-machine.mjs';

const folder = process.argv[2], root = fileURLToPath(new URL('../../', import.meta.url)), PORT = 3979, WRITING_MS = 10_000, PARTS = 100;
if (!folder) { console.error('Give a folder for the test database.'); process.exit(1); }
const wait = ms => new Promise(done => setTimeout(done, ms));
const event = value => `data: ${JSON.stringify(value)}\n\n`;

const provider = createServer(async (req, res) => {
  for await (const _ of req);
  for (let i = 0; i < PARTS; i++) {
    res.write(event({choices: [{delta: {content: 'word '}, finish_reason: null}]}).repeat(5));
    await wait(WRITING_MS / PARTS);
  }
  res.end(event({choices: [{delta: {content: '.'}, finish_reason: 'stop'}]}) + event({choices: [], usage: {prompt_tokens: 1000, completion_tokens: 500}}) + 'data: [DONE]\n\n');
});
provider.listen(0, '127.0.0.1', 4096);
await once(provider, 'listening');

const config = JSON.parse(readFileSync(join(root, 'docs/paid-config.example.json'), 'utf8')), [model] = config.ai.models;
config.ai.url = `http://127.0.0.1:${provider.address().port}/v1`;
delete config.trial;
const settings = join(folder, 'load.json'), file = join(folder, `load-${Date.now()}.sqlite`);
writeFileSync(settings, JSON.stringify(config));
const db = openDatabase(file), ledger = new Ledger(db), auth = new Auth(db), CREDIT = 3_800_000;
const cost = Math.ceil(1000 * model.inputUsdPerMillion + 500 * model.outputUsdPerMillion);
ledger.setSpendControl({paidEnabled: true, monthlyLimitMicroUsd: 1e9});
const people = Array.from({length: 400}, (_, i) => {
  const id = randomUUID();
  db.prepare("INSERT INTO users (id,email,password_hash,plan,created_at) VALUES (?,?,'x','free',?)").run(id, `l${i}@example.com`, Date.now());
  ledger.credit(id, `load:${id}`, CREDIT);
  return {id, token: auth.createSession(id).token, answers: 0};
});

const app = spawn('taskset', ['-c', '0', ...node('server/main.mjs').flat()], {cwd: root, stdio: ['ignore', 'ignore', 'inherit'],
  env: {PATH: process.env.PATH, PORT, DATABASE_PATH: file, PAID_CONFIG: settings, PAID_AI_KEY: 'k', IMAGE_AI_KEY: 'k', WEB_SEARCH_KEY: 'k', STRIPE_WEBHOOK_SECRET: 'whsec_x', LOCAL_AI_URL: 'http://127.0.0.1:9'}});
const ended = () => { console.error('The app has ended.'); process.exit(1); };
app.on('exit', ended);
const cookie = /const COOKIE = '([^']+)'/.exec(readFileSync(join(root, 'server/app.mjs'), 'utf8'))[1];
const call = (token, method, path, body) => new Promise((resolve, reject) => {
  const started = Date.now(), req = request({host: '127.0.0.1', port: PORT, method, path, headers: {host: `localhost:${PORT}`, origin: `http://localhost:${PORT}`,
    cookie: `${cookie}=${token}`, ...body && {'content-type': 'application/json'}}}, res => {
    let text = '', first = 0;
    res.on('data', part => { first ||= Date.now() - started; text += part; });
    res.on('end', () => resolve({status: res.statusCode, text, first, bytes: req.socket.bytesRead}));
  });
  req.on('error', reject);
  req.end(body && JSON.stringify(body));
});
const processorMs = () => { const f = readFileSync(`/proc/${app.pid}/stat`, 'utf8').split(') ')[1].split(' '); return (Number(f[11]) + Number(f[12])) * 10; };
const megabytes = () => Number(/VmRSS:\s+(\d+)/.exec(readFileSync(`/proc/${app.pid}/status`, 'utf8'))[1]) / 1024;
const stored = () => { db.exec('PRAGMA wal_checkpoint(TRUNCATE)'); return statSync(file).size; };
const at = (list, share) => list.sort((a, b) => a - b)[Math.floor((list.length - 1) * share)];

try {
  for (;;) { try { await call('', 'GET', '/healthz'); break; } catch { await wait(100); } }
  for (const n of [50, 150, 400]) {
    const now = people.slice(0, n), chats = [];
    for (const {token} of now) chats.push(JSON.parse((await call(token, 'POST', '/api/conversations')).text).id);
    const size = stored(), used = processorMs(), pages = [];
    let peak = 0;
    const timer = setInterval(() => { peak = Math.max(peak, megabytes()); }, 200);
    const reading = (async () => { for (let i = 0; i < 15; i++) { const s = Date.now(); await call(people[0].token, 'GET', '/api/conversations'); pages.push(Date.now() - s); await wait(500); } })();
    const answers = await Promise.all(now.map(({token}, i) => call(token, 'POST', `/api/conversations/${chats[i]}/messages`,
      {requestId: randomUUID(), content: 'Hello, please help me with this. '.repeat(10), model: `cloud:${model.id}`})));
    await reading;
    clearInterval(timer);
    for (const [i, person] of now.entries()) {
      person.answers++;
      assert.match(answers[i].text.trim().split('\n').at(-1), /"type":"done"/);
      assert.equal(db.prepare("SELECT length(content) AS n FROM messages WHERE conversation_id=? AND role='assistant'").get(chats[i])?.n, 2501, 'the whole answer is stored');
      assert.equal(ledger.balance(person.id).availableMicroUsd, CREDIT - person.answers * cost, 'each answer is charged once');
    }
    const first = answers.map(a => a.first);
    console.log(`ok - ${n} at once: all stored and charged once; first words after ${at(first, .5)} ms, for 95% within ${at(first, .95)} ms; another page at most ${Math.max(...pages)} ms;`,
      `processor ${((processorMs() - used) / n).toFixed(0)} ms, sent ${(answers.reduce((t, a) => t + a.bytes, 0) / n / 1024).toFixed(0)} KB, disk ${((stored() - size) / n / 1024).toFixed(1)} KB for each; memory ${peak.toFixed(0)} MB`);
  }
  let page = 0;
  for (const path of ['/', '/app.js', '/i18n.js', '/styles.css', '/markdown.js', '/icon.svg']) page += Buffer.byteLength((await call('', 'GET', path)).text);
  console.log(`opening the app sends ${(page / 1024).toFixed(0)} KB`);
} finally { app.off('exit', ended); app.kill(); provider.closeAllConnections(); provider.close(); }
