// How long everybody else waits while somebody sends strange input: a file, message or answer made of one repeated sign, a table with
// 290,000 cells, a small file that unpacks to 38 MB. The app is one process, so one slow pattern holds up all others.
// A stand-in for the cloud model, costs nothing. Linux only, takes about a minute.
// Usage: node server/e2e/odd-input.mjs <empty folder for the test database> [names of steps]
import {spawn} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {once} from 'node:events';
import {readFileSync, writeFileSync} from 'node:fs';
import {Agent, createServer, request} from 'node:http';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {deflateRawSync} from 'node:zlib';
import {Auth} from '../auth.mjs';
import {openDatabase} from '../db.mjs';
import {Ledger} from '../ledger.mjs';
import {node} from './small-machine.mjs';

const [folder, ...only] = process.argv.slice(2), root = fileURLToPath(new URL('../../', import.meta.url)), PORT = 3989, GIVE_UP = 20_000;
if (!folder) { console.error('Give an empty folder for the test database.'); process.exit(1); }
const wait = ms => new Promise(done => setTimeout(done, ms)), now = Date.now(), file = join(folder, `odd-${now}.sqlite`);
const db = openDatabase(file), ledger = new Ledger(db), owner = randomUUID();
db.prepare("INSERT INTO users (id,email,password_hash,plan,created_at) VALUES (?,'odd@example.com','x','free',?)").run(owner, now);
ledger.setSpendControl({paidEnabled: true, monthlyLimitMicroUsd: 1e10});
ledger.credit(owner, 'start', 50_000_000);
const {token} = new Auth(db).createSession(owner);

// ---- Files
const zip = files => {
  const parts = [], directory = [];
  let at = 0;
  for (const [name, text] of files) {
    const raw = Buffer.from(text), packed = deflateRawSync(raw), id = Buffer.from(name), head = Buffer.alloc(30), entry = Buffer.alloc(46);
    head.writeUInt32LE(0x04034b50); head.writeUInt16LE(8, 8); head.writeUInt32LE(packed.length, 18); head.writeUInt32LE(raw.length, 22); head.writeUInt16LE(id.length, 26);
    entry.writeUInt32LE(0x02014b50); entry.writeUInt16LE(8, 10); entry.writeUInt32LE(packed.length, 20); entry.writeUInt32LE(raw.length, 24); entry.writeUInt16LE(id.length, 28); entry.writeUInt32LE(at, 42);
    parts.push(head, id, packed); directory.push(entry, id);
    at += 30 + id.length + packed.length;
  }
  const list = Buffer.concat(directory), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(list.length, 12); end.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, list, end]);
};
const link = (type, target) => `<Relationships><Relationship Id="r1" Type="http://x/${type}" Target="${target}"/></Relationships>`;
const word = body => zip([['_rels/.rels', link('officeDocument', 'word/document.xml')], ['word/document.xml', `<w:document><w:body>${body}</w:body></w:document>`]]);
const paragraph = text => `<w:p><w:r><w:t>${text}</w:t></w:r></w:p>`;
const words = readFileSync(join(root, 'docs/EXPERIMENTS.md'), 'utf8').match(/[A-Za-z]{2,}/g);
const lines = (count, each) => Array.from({length: count}, (_, i) => each(i)).join('\n');
const sentence = i => Array.from({length: 14}, (_, n) => words[(i * 31 + n * 7) % words.length]).join(' ');
const sheet = rows => zip([['_rels/.rels', link('officeDocument', 'xl/workbook.xml')], ['xl/workbook.xml', '<workbook><sheets><sheet name="S" sheetId="1" r:id="r1"/></sheets></workbook>'],
  ['xl/_rels/workbook.xml.rels', link('worksheet', 'worksheets/sheet1.xml')],
  ['xl/worksheets/sheet1.xml', `<worksheet><sheetData>${lines(rows, r => `<row r="${r + 1}">${[...'ABCDEFGHIJ'].map((c, i) => r ? `<c r="${c}${r + 1}"><v>${r * i}.5</v></c>` : `<c r="${c}1" t="inlineStr"><is><t>Column ${c}</t></is></c>`).join('')}</row>`)}</sheetData></worksheet>`]]);

// ---- The app, with a model that answers what the question names
const answers = {newlines: '\n'.repeat(100_000), dates: '28 December '.repeat(8000), sums: `5 + 3 = ${' '.repeat(100_000)}x`, 'cut in a table': `${'|'.repeat(100)}\n`.repeat(900), backticks: '`'.repeat(100_000)};
const event = value => `data: ${JSON.stringify(value)}\n\n`;
const provider = createServer(async (req, res) => {
  let body = '';
  for await (const part of req) body += part;
  const text = answers[/ANSWER (.+?)[!"\\]/.exec(body)?.[1]] ?? 'none', plan = body.includes('JSON') ? '{"title":"T","sections":[{"heading":"A","question":"What?","materials":[1,2]}]}' : null;
  res.end(event({choices: [{delta: {content: plan ?? text}, finish_reason: text.startsWith('|') ? 'length' : 'stop'}]}) + event({choices: [], usage: {prompt_tokens: 100, completion_tokens: 5}}) + 'data: [DONE]\n\n');
});
provider.listen(0, '127.0.0.1');
await once(provider, 'listening');
const config = JSON.parse(readFileSync(join(root, 'docs/paid-config.example.json'), 'utf8')), model = `cloud:${config.ai.models[0].id}`;
delete config.service; delete config.mail; // no terms to accept and no letters here
config.ai.url = `http://127.0.0.1:${provider.address().port}/v1`;
delete config.trial;
writeFileSync(`${file}.json`, JSON.stringify(config));
const cookie = /const COOKIE = '([^']+)'/.exec(readFileSync(join(root, 'server/app.mjs'), 'utf8'))[1];
let app, agents;
const call = (agent, method, path, body) => new Promise((resolve, reject) => {
  const data = body && (Buffer.isBuffer(body) ? body : Buffer.from(JSON.stringify(body))), origin = `localhost:${PORT}`;
  const req = request({host: '127.0.0.1', port: PORT, method, path, agent: agents[agent], headers: {host: origin, origin: `http://${origin}`, ...(agent === 'owner' && {cookie: `${cookie}=${token}`}),
    ...(data && {'content-length': data.length, ...(data !== body && {'content-type': 'application/json'})})}}, res => {
    const parts = [];
    res.on('data', part => parts.push(part));
    res.on('end', () => resolve({status: res.statusCode, text: Buffer.concat(parts).toString()}));
    res.on('error', reject);
  });
  req.on('error', reject);
  req.end(data);
});
const start = async () => {
  agents = {owner: new Agent({keepAlive: true}), other: new Agent({keepAlive: true})};
  app = spawn(...node('server/main.mjs'), {cwd: root, stdio: ['ignore', 'ignore', 'inherit'], env: {PATH: process.env.PATH, PORT, DATABASE_PATH: file,
    PAID_CONFIG: `${file}.json`, PAID_AI_KEY: 'k', IMAGE_AI_KEY: 'k', WEB_SEARCH_KEY: 'k', STRIPE_WEBHOOK_SECRET: 'whsec_x', LOCAL_AI_URL: 'http://127.0.0.1:9'}});
  for (;;) { try { await call('other', 'GET', '/healthz'); break; } catch { await wait(50); } }
};
await start();

let longest = 0, asked = performance.now();
(async () => { for (;;) { asked = performance.now(); await call('other', 'GET', '/healthz').catch(() => {}); longest = Math.max(longest, performance.now() - asked); await wait(5); } })();
const chat = async () => JSON.parse((await call('owner', 'POST', '/api/conversations')).text).id;
const say = async (content, extra) => ['POST', `/api/conversations/${await chat()}/messages`, {requestId: randomUUID(), content, model, ...extra}];
const add = (name, content) => () => ['POST', `/api/files?name=${encodeURIComponent(name)}`, Buffer.from(content)];
const million = unit => unit.repeat(1_000_000 / Buffer.byteLength(unit)), hundred = unit => unit.repeat(100_000 / unit.length);
const report = topic => () => ['POST', '/api/reports', {id: randomUUID(), topic, model}];
const steps = {
  'file: 1 MB of empty lines': add('newlines.txt', `a${million('\n').slice(2)}b`), 'file: 1 MB of spaces': add('spaces.txt', `a${million(' ').slice(2)}b`),
  'file: 1 MB of one Arabic sign': add('sign.txt', million('ﷺ')), 'file: 1 MB of dots': add('dots.txt', million('.')), 'file: 1 MB of "1,1"': add('ones.txt', million('1,1\n')),
  'table: CSV of 1 MB': add('table.csv', `day;name;amount;price\n${lines(33_000, i => `2026-12-${10 + i % 20};item ${i};${i % 97};${i % 13},50`)}`),
  'table: Excel, 290,000 cells': add('sheet.xlsx', sheet(29_000)), 'Word: 13 million characters': add('long.docx', word(lines(140_000, i => paragraph(sentence(i))))),
  'Word: 40 KB that unpack to 38 MB': add('bomb.docx', word(paragraph('a '.repeat(19_000_000)))),
  'message: 50,000 empty lines': () => say(`a${'\n'.repeat(50_000)}b`), 'message: 100,000 spaces': () => say(`a${hundred(' ')}b`), 'message: 8,000 dates': () => say(hundred('28 December ')),
  'message: 40,000 short lines': () => say('a\n'.repeat(40_000)), 'skill without an end': () => ['POST', '/api/skills', {markdown: `---\n${'\n'.repeat(60_000)}a`}],
  ...Object.fromEntries(Object.keys(answers).map(name => [`answer: ${name}`, () => say(`ANSWER ${name}!`)])),
  'report about all these files': report('What happened?'), 'report about last month': report('What happened last month?'),
};
console.log('others wait at most | it takes | step');
for (const [name, make] of Object.entries(steps)) {
  if (only.length && !only.some(o => name.startsWith(o))) continue;
  const args = await make();
  await wait(150);
  longest = 0;
  const started = performance.now(), answer = call('owner', ...args).catch(() => ({status: 'none'}));
  const result = await Promise.race([answer, (async () => { while (performance.now() - started < GIVE_UP) await wait(200); return null; })()]);
  const took = performance.now() - started, stuck = !result && performance.now() - asked > 1000;
  if (result) await wait(name.startsWith('report') ? 8000 : 200); // a report goes on after the answer
  console.log(`${stuck ? `more than ${GIVE_UP}` : Math.round(Math.max(longest, performance.now() - asked > 1000 ? performance.now() - asked : 0))} ms | ${Math.round(took)} ms | ${name}${result?.status < 300 ? '' : ` -> ${result ? `${result.status} ${result.text?.slice(0, 80)}` : 'no answer'}`}`);
  if (stuck) { app.kill('SIGKILL'); await once(app, 'exit'); await start(); }
}
app.kill();
process.exit(0);
