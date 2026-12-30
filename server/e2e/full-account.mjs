// How long everybody else waits while the owner of a very full account does something: the app is one process, so whatever it does
// in one piece holds up all others. A stand-in for the cloud model, costs nothing. Linux only, takes about four minutes and 600 MB of disk.
// Usage: node server/e2e/full-account.mjs <empty folder for the test database> [names of steps]
import {spawn} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {once} from 'node:events';
import {readFileSync, writeFileSync} from 'node:fs';
import {Agent, createServer, request} from 'node:http';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {Auth, hashPassword} from '../auth.mjs';
import {openDatabase} from '../db.mjs';
import {Knowledge} from '../knowledge.mjs';
import {Ledger} from '../ledger.mjs';
import {Skills} from '../skills.mjs';
import {node} from './small-machine.mjs';

const [folder, ...only] = process.argv.slice(2), root = fileURLToPath(new URL('../../', import.meta.url)), PORT = 3987, PASSWORD = 'correct horse battery';
if (!folder) { console.error('Give an empty folder for the test database.'); process.exit(1); }
const wait = ms => new Promise(done => setTimeout(done, ms)), now = Date.now(), file = join(folder, `full-${now}.sqlite`);

// ---- 99 files of 200,000 characters, 3,000 chats and one with 1,000 questions, 500 reports, 33 pictures, 50,000 charges, 45 skills; and 40 smaller accounts
const db = openDatabase(file), ledger = new Ledger(db), knowledge = new Knowledge(db), run = (sql, ...values) => db.prepare(sql).run(...values);
const words = [...readFileSync(join(root, 'docs/EXPERIMENTS.md'), 'utf8').match(/[A-Za-z]{2,}/g), ...Array.from({length: 4000}, (_, i) => `w${(i * 7919 % 99991).toString(36)}`)];
let seed = 7;
const any = n => (seed = (seed * 48271) % 2147483647) % n;
const text = length => { let s = ''; for (let n = 1; s.length < length; n++) s += words[any(words.length)] + (n % 14 ? ' ' : n % 98 ? '. ' : '.\n\n'); return s.slice(0, length); };
const hash = await hashPassword(PASSWORD);
const account = email => { const id = randomUUID(); run("INSERT INTO users (id,email,password_hash,plan,created_at) VALUES (?,?,?,'free',?)", id, email, hash, now); return id; };
const addChats = (user, chats, questions, length) => {
  let id;
  db.exec('BEGIN');
  for (let i = 0; i < chats; i++) {
    id = randomUUID();
    run('INSERT INTO conversations (id,user_id,title,created_at,updated_at) VALUES (?,?,?,?,?)', id, user, text(40), now - i, now - i);
    for (let n = 0; n < questions; n++) for (const [role, size] of [['user', 120], ['assistant', length]])
      run('INSERT INTO messages (conversation_id,role,content,created_at) VALUES (?,?,?,?)', id, role, text(size), now);
  }
  db.exec('COMMIT');
  return id;
};
ledger.setSpendControl({paidEnabled: true, monthlyLimitMicroUsd: 1e10});
const full = account('full@example.com');
ledger.credit(full, 'start', 50_000_000);
for (let i = 0; i < 99; i++) knowledge.add(full, `file ${i}.md`, Buffer.from(`# File ${i}\n${text(199_900)}`));
addChats(full, 3000, 5, 1500);
const long = addChats(full, 1, 1000, 2500);
db.exec('BEGIN');
const claims = () => Array.from({length: 12}, () => ({text: text(250), sources: [1]}));
const result = JSON.stringify({title: 'T', sections: Array.from({length: 5}, () => ({heading: 'H', claims: claims(), rejected: []})), sources: [{id: 1, name: 'file 1.md', startLine: 1, endLine: 2, content: text(500)}], stats: {}});
for (let i = 0; i < 500; i++) run("INSERT INTO reports (id,user_id,topic,model,state,result,created_at,finished_at,cloud) VALUES (?,?,?,'m','done',?,?,?,1)", randomUUID(), full, text(60), result, now, now);
for (let i = 0; i < 33; i++) run("INSERT INTO pictures (id,user_id,prompt,shape,model,state,type,size,cost_micro_usd,created_at,finished_at,data) VALUES (?,?,'kite','square','m','done','image/png',1500000,1,?,?,?)", randomUUID(), full, now, now, Buffer.alloc(1_500_000, 7));
for (let i = 0; i < 50_000; i++) {
  run("INSERT INTO reservations (account_id,request_id,units,max_cost_micro_usd,actual_cost_micro_usd,state,dispatched,created_at,expires_at,closed_at,model) VALUES (?,?,1,100,50,'settled',1,?,?,?,'m')", full, `r${i}`, now - i * 1e4, now, now);
  run("INSERT INTO ledger_entries (account_id,kind,reference,amount_micro_usd,created_at) VALUES (?,'usage',?,-50,?)", full, `r${i}`, now - i * 1e4);
}
db.exec('COMMIT');
for (let i = 0; i < 40; i++) { const user = account(`u${i}@example.com`); addChats(user, 300, 5, 800); for (let n = 0; n < 5; n++) knowledge.add(user, `f${n}.md`, Buffer.from(text(100_000))); }
for (let i = 0; i < 45; i++) new Skills(db).save(full, {name: `Skill ${i}`, description: text(150), instructions: text(1500)});
const {token} = new Auth(db).createSession(full);

// ---- The app, with a model that finds nothing
const event = value => `data: ${JSON.stringify(value)}\n\n`;
const provider = createServer(async (req, res) => {
  for await (const _ of req);
  res.end(event({choices: [{delta: {content: 'none'}, finish_reason: 'stop'}]}) + event({choices: [], usage: {prompt_tokens: 100, completion_tokens: 5}}) + 'data: [DONE]\n\n');
});
provider.listen(0, '127.0.0.1');
await once(provider, 'listening');
const config = JSON.parse(readFileSync(join(root, 'docs/paid-config.example.json'), 'utf8')), model = `cloud:${config.ai.models[0].id}`;
delete config.service; delete config.mail; // no terms to accept and no letters here
config.ai.url = `http://127.0.0.1:${provider.address().port}/v1`;
delete config.trial;
writeFileSync(`${file}.json`, JSON.stringify(config));
const app = spawn(...node('server/main.mjs'), {cwd: root, stdio: ['ignore', 'ignore', 'ignore'], env: {PATH: process.env.PATH, PORT, DATABASE_PATH: file,
  PAID_CONFIG: `${file}.json`, PAID_AI_KEY: 'k', IMAGE_AI_KEY: 'k', WEB_SEARCH_KEY: 'k', STRIPE_WEBHOOK_SECRET: 'whsec_x', LOCAL_AI_URL: 'http://127.0.0.1:9'}});
const cookie = /const COOKIE = '([^']+)'/.exec(readFileSync(join(root, 'server/app.mjs'), 'utf8'))[1], agents = {owner: new Agent({keepAlive: true}), other: new Agent({keepAlive: true})};
const call = (agent, method, path, body) => new Promise((resolve, reject) => {
  const data = body && (Buffer.isBuffer(body) ? body : Buffer.from(JSON.stringify(body))), origin = `localhost:${PORT}`;
  const req = request({host: '127.0.0.1', port: PORT, method, path, agent: agents[agent], headers: {host: origin, origin: `http://${origin}`, ...(agent === 'owner' && {cookie: `${cookie}=${token}`}),
    ...(data && {'content-length': data.length, ...(data !== body && {'content-type': 'application/json'})})}}, res => {
    const parts = []; let size = 0;
    res.on('data', part => { size += part.length; if (size < 3e6) parts.push(part); });
    res.on('end', () => resolve({status: res.statusCode, text: Buffer.concat(parts).toString()}));
    res.on('error', reject);
  });
  req.on('error', reject);
  req.end(data);
});
for (;;) { try { await call('other', 'GET', '/healthz'); break; } catch { await wait(50); } }

let longest = 0;
(async () => { for (;;) { const asked = performance.now(); await call('other', 'GET', '/healthz').catch(() => {}); longest = Math.max(longest, performance.now() - asked); await wait(5); } })();
const json = async path => JSON.parse((await call('owner', 'GET', path)).text);
const {files} = await json('/api/files'), {reports} = await json('/api/reports');
const message = (chat, extra) => ['POST', `/api/conversations/${chat}/messages`, {requestId: randomUUID(), content: 'Which words are about the coffee machine and the reports?', model, ...extra}];
const steps = {
  files: () => ['GET', '/api/files'], chats: () => ['GET', '/api/conversations'], 'all chats': () => ['GET', '/api/conversations?count=100000'], 'long chat': () => ['GET', `/api/conversations/${long}`],
  search: () => ['POST', '/api/conversations/search', {query: 'zzzqqq'}], reports: () => ['GET', '/api/reports'], 'one report': () => ['GET', `/api/reports/${reports[0].id}`],
  pictures: () => ['GET', '/api/pictures'], 'all pictures': () => ['GET', '/api/pictures.zip'], usage: () => ['GET', '/api/usage'], credit: () => ['GET', '/api/billing'], history: () => ['GET', '/api/billing/history'],
  'question about files': async () => message(JSON.parse((await call('owner', 'POST', '/api/conversations')).text).id, {useFiles: true}),
  'message in the long chat': () => message(long), 'both together': () => message(long, {useFiles: true}), 'both, with a skill chosen': () => message(long, {useFiles: true, skill: 'auto'}),
  'copy of the long chat': () => ['POST', `/api/conversations/${long}/copy`, {id: randomUUID(), messages: 2000}],
  report: () => ['POST', '/api/reports', {id: randomUUID(), topic: 'The coffee machine', model}],
  'delete a file': () => ['DELETE', `/api/files/${files[3].id}`], 'add a file': () => ['POST', '/api/files?name=new.md', Buffer.from(text(190_000))],
  'delete the long chat': () => ['DELETE', `/api/conversations/${long}`], 'save everything': () => ['GET', '/api/export'],
  'delete the account': () => ['DELETE', '/api/me', {password: PASSWORD, subscriptionCancelled: true}],
};
console.log('others wait at most | it takes | step');
for (const [name, make] of Object.entries(steps)) {
  if (only.length && !only.includes(name)) continue;
  const asked = await make();
  await wait(150);
  longest = 0;
  const started = performance.now(), {status} = await call('owner', ...asked), took = performance.now() - started;
  await wait(name === 'report' ? 3000 : 100); // a report goes on after the answer
  console.log(`${Math.round(longest)} ms | ${Math.round(took)} ms | ${name}${status < 300 ? '' : ` FAILED ${status}`}`);
}
if (!only.length || only.includes('delete the account')) {
  const started = performance.now(), left = db.prepare('SELECT COUNT(*) AS n FROM unindexed');
  longest = 0;
  while (left.get().n) await wait(1000);
  console.log(`${Math.round(longest)} ms | ${Math.round((performance.now() - started) / 1000)} s | the words of the deleted files leave the search index`);
}
app.kill();
process.exit(0);
