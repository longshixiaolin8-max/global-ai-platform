// What one visitor or customer makes all others wait for after the service has run for a long time:
//   node server/e2e/after-a-year.mjs <empty folder> [customers] [paid requests a month] [months]
// Every paid request leaves two rows that are never deleted. A stand-in for the cloud model, costs nothing. Linux only.
import {spawn} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {once} from 'node:events';
import {readFileSync, statSync, writeFileSync} from 'node:fs';
import {Agent, createServer, request} from 'node:http';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {Auth} from '../auth.mjs';
import {openDatabase} from '../db.mjs';
import {Ledger} from '../ledger.mjs';
import {node} from './small-machine.mjs';

const [folder, customers = 130, perMonth = 100_000, months = 12] = process.argv.slice(2).map((v, i) => i ? Number(v) : v), root = fileURLToPath(new URL('../../', import.meta.url)), PORT = 3986;
const file = join(folder, 'year.sqlite'), db = openDatabase(file), ledger = new Ledger(db), now = Date.now(), wait = ms => new Promise(resolve => setTimeout(resolve, ms));
db.exec('PRAGMA synchronous=OFF');
ledger.setSpendControl({paidEnabled: true, monthlyLimitMicroUsd: 1e12});
const users = Array.from({length: customers}, () => randomUUID());
for (const [i, id] of users.entries()) {
  db.prepare("INSERT INTO users (id,email,password_hash,plan,created_at) VALUES (?,?,'x','free',?)").run(id, `u${i}@example.com`, now);
  ledger.credit(id, 'start', 1e9);
}
const reserved = db.prepare(`INSERT INTO reservations (account_id,request_id,units,max_cost_micro_usd,state,dispatched,created_at,expires_at,model) VALUES (?,?,1,9000,'reserved',1,?,?,'m')`);
const settled = db.prepare("UPDATE reservations SET state='settled', actual_cost_micro_usd=3000, input_tokens=900, output_tokens=300, closed_at=? WHERE account_id=? AND request_id=?");
const entry = db.prepare("INSERT INTO ledger_entries (account_id,kind,reference,amount_micro_usd,created_at) VALUES (?,'usage',?,-3000,?)");
const month = new Date(now).setUTCHours(0, 0, 0, 0) - (new Date(now).getUTCDate() - 1) * 86_400_000;
db.exec('BEGIN');
for (let m = months - 1; m >= 0; m--) for (let i = 0; i < perMonth; i++) {
  const at = m ? month - m * 30 * 86_400_000 + i : month + Math.floor((now - month) * i / perMonth), user = users[i % customers], id = randomUUID();
  reserved.run(user, id, at, at + 1000);
  settled.run(at, user, id);
  entry.run(user, id, at);
}
db.exec('COMMIT; PRAGMA wal_checkpoint(TRUNCATE)');
console.log(`${customers} customers, ${(months * perMonth).toLocaleString('en')} paid requests, database of ${Math.round(statSync(file).size / 1e6)} MB`);
const {token} = new Auth(db).createSession(users[0]);

const event = value => `data: ${JSON.stringify(value)}\n\n`;
const provider = createServer(async (req, res) => {
  for await (const _ of req);
  res.end(event({choices: [{delta: {content: 'Yes.'}, finish_reason: 'stop'}]}) + event({choices: [], usage: {prompt_tokens: 100, completion_tokens: 5}}) + 'data: [DONE]\n\n');
});
provider.listen(0, '127.0.0.1');
await once(provider, 'listening');
const config = JSON.parse(readFileSync(join(root, 'docs/paid-config.example.json'), 'utf8')), model = `cloud:${config.ai.models[0].id}`;
delete config.service; delete config.mail; // no terms to accept and no letters here
config.ai.url = `http://127.0.0.1:${provider.address().port}/v1`;
writeFileSync(`${file}.json`, JSON.stringify(config));
const app = spawn(...node('server/main.mjs'), {cwd: root, stdio: ['ignore', 'ignore', 'ignore'], env: {PATH: process.env.PATH, PORT, DATABASE_PATH: file,
  PAID_CONFIG: `${file}.json`, PAID_AI_KEY: 'k', IMAGE_AI_KEY: 'k', WEB_SEARCH_KEY: 'k', STRIPE_WEBHOOK_SECRET: 'whsec_x', LOCAL_AI_URL: 'http://127.0.0.1:9'}});
const cookie = /const COOKIE = '([^']+)'/.exec(readFileSync(join(root, 'server/app.mjs'), 'utf8'))[1], agents = {owner: new Agent({keepAlive: true}), other: new Agent({keepAlive: true})};
const call = (agent, method, path, body) => new Promise((resolve, reject) => {
  const data = body && JSON.stringify(body), origin = `localhost:${PORT}`;
  const req = request({host: '127.0.0.1', port: PORT, method, path, agent: agents[agent], headers: {host: origin, origin: `http://${origin}`, ...(agent === 'owner' && {cookie: `${cookie}=${token}`}),
    ...(data && {'content-type': 'application/json', 'content-length': Buffer.byteLength(data)})}}, async res => {
    let text = '';
    for await (const part of res) text += part;
    resolve({status: res.statusCode, text});
  });
  req.on('error', reject);
  req.end(data);
});
for (;;) { try { await call('other', 'GET', '/healthz'); break; } catch { await wait(50); } }

let longest = 0;
(async () => { for (;;) { const asked = performance.now(); await call('other', 'GET', '/healthz').catch(() => {}); longest = Math.max(longest, performance.now() - asked); await wait(5); } })();
const {id} = JSON.parse((await call('owner', 'POST', '/api/conversations')).text);
const steps = {
  'a visitor sees the first page': () => ['GET', '/api/welcome'],
  'a customer opens the app, or gets an answer: credit and plans': () => ['GET', '/api/billing'],
  'a customer writes a message': () => ['POST', `/api/conversations/${id}/messages`, {requestId: randomUUID(), content: 'Is the kettle on?', model}],
  'a customer opens the list of costs': () => ['GET', '/api/billing/history'],
};
console.log('others wait at most | it takes (middle of 5) | step');
for (const [name, make] of Object.entries(steps)) {
  const runs = [];
  for (let i = 0; i < 5; i++) {
    await wait(150);
    longest = 0;
    const started = performance.now(), {status, text} = await call('owner', ...make()), took = performance.now() - started;
    if (status !== 200 || text.includes('"type":"error"')) throw new Error(`${name}: ${status} ${text.slice(0, 200)}`);
    await wait(50);
    runs.push([longest, took]);
  }
  const middle = at => Math.round(runs.map(r => r[at]).sort((a, b) => a - b)[2]);
  console.log(`${middle(0)} ms | ${middle(1)} ms | ${name}`);
}
app.kill();
process.exit(0);
