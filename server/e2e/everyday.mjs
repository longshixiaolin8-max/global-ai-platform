// How long ordinary use takes, and how long everybody else waits meanwhile: signing in, opening a chat, a message, files of a
// usual size, a report. Mostly of interest on a small server, see small-machine.mjs. Beside it six other people are always getting an answer.
// A stand-in for the cloud model, costs nothing. Linux only.
// Usage: node server/e2e/everyday.mjs <empty folder for the test database> [names of steps]
import {spawn} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {once} from 'node:events';
import {readFileSync, writeFileSync} from 'node:fs';
import {Agent, createServer, request} from 'node:http';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {Auth} from '../auth.mjs';
import {openDatabase} from '../db.mjs';
import {Ledger} from '../ledger.mjs';
import {zip} from '../../test/fixtures/zip.mjs';
import {node} from './small-machine.mjs';

const [folder, ...only] = process.argv.slice(2), root = fileURLToPath(new URL('../../', import.meta.url)), PORT = 3991, PASSWORD = 'correct horse battery';
if (!folder) { console.error('Give an empty folder for the test database.'); process.exit(1); }
const wait = ms => new Promise(done => setTimeout(done, ms)), now = Date.now(), file = join(folder, `day-${now}.sqlite`);
const db = openDatabase(file), ledger = new Ledger(db), auth = new Auth(db);
ledger.setSpendControl({paidEnabled: true, monthlyLimitMicroUsd: 1e10});
const words = readFileSync(join(root, 'docs/EXPERIMENTS.md'), 'utf8').match(/[A-Za-z]{2,}/g);
const text = (length, from = 0) => { let s = ''; for (let i = from; s.length < length; i++) s += words[(i * 31) % words.length] + (i % 14 ? ' ' : i % 98 ? '. ' : '.\n\n'); return s.slice(0, length); };
const account = email => {
  const id = randomUUID();
  db.prepare("INSERT INTO users (id,email,password_hash,plan,created_at) VALUES (?,?,'x','free',?)").run(id, email, now);
  ledger.credit(id, 'start', 50_000_000);
  return {id, token: auth.createSession(id).token};
};
const owner = account('day@example.com'), others = Array.from({length: 20}, (_, i) => account(`other${i}@example.com`)), chatId = randomUUID();
db.prepare('INSERT INTO conversations (id,user_id,title,created_at,updated_at) VALUES (?,?,?,?,?)').run(chatId, owner.id, 'Trip', now, now);
for (let i = 0; i < 40; i++) db.prepare('INSERT INTO messages (conversation_id,role,content,created_at) VALUES (?,?,?,?)').run(chatId, i % 2 ? 'assistant' : 'user', text(i % 2 ? 1500 : 150, i), now);

// ---- Files of a usual and of a large size
const link = (type, target) => `<Relationships><Relationship Id="r1" Type="http://x/${type}" Target="${target}"/></Relationships>`;
const word = length => zip({'_rels/.rels': link('officeDocument', 'word/document.xml'),
  'word/document.xml': `<w:document><w:body>${text(length).split('\n\n').map(p => `<w:p><w:r><w:t>${p}</w:t></w:r></w:p>`).join('')}</w:body></w:document>`});
const sheet = rows => zip({'_rels/.rels': link('officeDocument', 'xl/workbook.xml'), 'xl/_rels/workbook.xml.rels': link('worksheet', 'worksheets/sheet1.xml'),
  'xl/workbook.xml': '<workbook><sheets><sheet name="S" sheetId="1" r:id="r1"/></sheets></workbook>',
  'xl/worksheets/sheet1.xml': `<worksheet><sheetData>${Array.from({length: rows}, (_, r) => `<row r="${r + 1}">${[...'ABCDEFGHIJ'].map((c, i) => r ? `<c r="${c}${r + 1}"><v>${r * i}.5</v></c>`
    : `<c r="${c}1" t="inlineStr"><is><t>Column ${c}</t></is></c>`).join('')}</row>`).join('')}</sheetData></worksheet>`});
const pdf = count => {
  const parts = ['%PDF-1.4\n'], places = [];
  let size = parts[0].length;
  const put = body => { places.push(size); const part = `${places.length} 0 obj\n${body}\nendobj\n`; parts.push(part); size += part.length; };
  put('<</Type/Catalog/Pages 2 0 R>>');
  put(`<</Type/Pages/Count ${count}/Kids[${Array.from({length: count}, (_, i) => `${4 + i * 2} 0 R`).join(' ')}]>>`);
  put('<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>');
  for (let i = 0; i < count; i++) {
    const lines = text(3000, i * 500).replace(/\n+/g, ' ').match(/.{1,90}/g).map(l => `(${l.replace(/[()\\]/g, '')}) Tj T*`).join('\n'), stream = `BT /F1 10 Tf 50 780 Td 14 TL\n${lines}\nET`;
    put(`<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Resources<</Font<</F1 3 0 R>>>>/Contents ${5 + i * 2} 0 R>>`);
    put(`<</Length ${stream.length}>>\nstream\n${stream}\nendstream`);
  }
  parts.push(`xref\n0 ${places.length + 1}\n0000000000 65535 f \n${places.map(p => `${String(p).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<</Size ${places.length + 1}/Root 1 0 R>>\nstartxref\n${size}\n%%EOF`);
  return Buffer.from(parts.join(''), 'latin1');
};

// ---- The app, with a model that writes 300 tokens in 6 seconds
const event = value => `data: ${JSON.stringify(value)}\n\n`;
const provider = createServer(async (req, res) => {
  let body = '';
  for await (const part of req) body += part;
  const plan = body.includes('JSON') ? '{"title":"T","sections":[{"heading":"A","question":"What?","materials":[1,2]}]}' : null, short = plan || JSON.parse(body).max_tokens < 500;
  if (short) res.write(event({choices: [{delta: {content: plan ?? '1'}, finish_reason: null}]}));
  else for (let i = 0; i < 60; i++) { res.write(event({choices: [{delta: {content: 'word '}, finish_reason: null}]}).repeat(5)); await wait(100); }
  res.end(event({choices: [{delta: {content: ''}, finish_reason: 'stop'}]}) + event({choices: [], usage: {prompt_tokens: 100, completion_tokens: short ? 20 : 300}}) + 'data: [DONE]\n\n');
});
provider.listen(0, '127.0.0.1');
await once(provider, 'listening');
const config = JSON.parse(readFileSync(join(root, 'docs/paid-config.example.json'), 'utf8')), model = `cloud:${config.ai.models[0].id}`;
delete config.service; delete config.mail; // no terms to accept and no letters here
config.ai.url = `http://127.0.0.1:${provider.address().port}/v1`;
delete config.trial;
writeFileSync(`${file}.json`, JSON.stringify(config));
const app = spawn(...node('server/main.mjs'), {cwd: root, stdio: ['ignore', 'ignore', 'inherit'], env: {PATH: process.env.PATH, PORT, DATABASE_PATH: file,
  PAID_CONFIG: `${file}.json`, PAID_AI_KEY: 'k', IMAGE_AI_KEY: 'k', WEB_SEARCH_KEY: 'k', STRIPE_WEBHOOK_SECRET: 'whsec_x', LOCAL_AI_URL: 'http://127.0.0.1:9'}});
app.on('exit', () => { console.error('The app has ended.'); process.exit(1); });
const cookie = /const COOKIE = '([^']+)'/.exec(readFileSync(join(root, 'server/app.mjs'), 'utf8'))[1], agent = new Agent({keepAlive: true}), probe = new Agent({keepAlive: true});
const call = (token, method, path, body, by = agent) => new Promise((resolve, reject) => {
  const data = body && (Buffer.isBuffer(body) ? body : Buffer.from(JSON.stringify(body))), origin = `localhost:${PORT}`, began = performance.now();
  const req = request({host: '127.0.0.1', port: PORT, method, path, agent: by, headers: {host: origin, origin: `http://${origin}`, ...(token && {cookie: `${cookie}=${token}`}),
    ...(data && {'content-length': data.length, ...(data !== body && {'content-type': 'application/json'})})}}, res => {
    let text = '', first = 0;
    res.on('data', part => { text += part; if (!first && path.endsWith('/messages') && text.includes('word word')) first = performance.now() - began; });
    res.on('end', () => resolve({status: res.statusCode, text, first}));
    res.on('error', reject);
  });
  req.on('error', reject);
  req.end(data);
});
const started = performance.now();
for (;;) { try { await call('', 'GET', '/healthz'); break; } catch { await wait(50); } }
console.log(`started in ${Math.round(performance.now() - started)} ms${process.env.SMALL_MACHINE ? ` on ${process.env.SMALL_MACHINE} (cores, MB)` : ''}`);

let longest = 0, waits = [];
(async () => { for (;;) { const asked = performance.now(); await call('', 'GET', '/healthz', null, probe).catch(() => {}); const ms = performance.now() - asked; longest = Math.max(longest, ms); waits.push(ms); await wait(5); } })();
const send = async (token, chat, extra) => call(token, 'POST', `/api/conversations/${chat}/messages`, {requestId: randomUUID(), content: 'Which words are about the coffee machine?', model, ...extra});
const newChat = async token => JSON.parse((await call(token, 'POST', '/api/conversations')).text).id;
// Six of the others are always waiting for or reading an answer, one after the other.
for (let lane = 0; lane < 6; lane++) (async () => { for (let i = lane; ; i += 6) { const {token} = others[i % 20]; await send(token, await newChat(token)); } })().catch(() => {});

const add = (name, content) => () => call(owner.token, 'POST', `/api/files?name=${encodeURIComponent(name)}`, content);
const signUp = email => call('', 'POST', '/api/register', {email, password: PASSWORD}), signIn = email => call('', 'POST', '/api/login', {email, password: PASSWORD});
const all = async calls => { const results = await Promise.all(calls); return results.find(r => r.status >= 300) ?? results[0]; };
const steps = {
  'sign up': () => signUp('new@example.com'), 'sign in': () => signIn('new@example.com'),
  '10 people sign up at once': () => all(Array.from({length: 10}, (_, i) => signUp(`crowd${i}@example.com`))),
  'open the app': () => all(['/', '/app.js', '/i18n.js', '/styles.css', '/markdown.js', '/api/me', '/api/conversations', '/api/files', '/api/projects', '/api/usage'].map(path => call(owner.token, 'GET', path))),
  'open a chat of 20 questions': () => call(owner.token, 'GET', `/api/conversations/${chatId}`), 'a message': () => send(owner.token, chatId),
  'text of 20 pages': add('notes.md', Buffer.from(text(60_000))), 'text of 300 pages': add('book.md', Buffer.from(text(900_000, 9))),
  'Word, 20 pages': add('offer.docx', word(60_000)), 'Word, 500 pages': add('thesis.docx', word(1_500_000)),
  'Excel, 1,000 rows': add('costs.xlsx', sheet(1000)), 'Excel, 20,000 rows': add('sales.xlsx', sheet(20_000)), 'Excel, 29,000 rows': add('most.xlsx', sheet(29_000)),
  'PDF, 10 pages': add('letter.pdf', pdf(10)), 'PDF, 300 pages': add('manual.pdf', pdf(300)), 'PDF, 1,000 pages': add('archive.pdf', pdf(1000)),
  'a photo of a page (read afterwards)': async () => {
    const result = await add('lease.jpg', readFileSync(join(root, 'test/fixtures/scans/lease-photo.jpg')))();
    for (let i = 0; i < 900 && JSON.parse((await call(owner.token, 'GET', '/api/files')).text).files.some(f => f.scan?.waiting); i++) await wait(200);
    return result;
  },
  'a question about the files': () => newChat(owner.token).then(chat => send(owner.token, chat, {useFiles: true})),
  'a report': async () => {
    const id = randomUUID(), result = await call(owner.token, 'POST', '/api/reports', {id, topic: 'The coffee machine', model});
    for (let i = 0; result.status < 300 && i < 600; i++) { if (!['waiting', 'running'].includes(JSON.parse((await call(owner.token, 'GET', `/api/reports/${id}`)).text).state)) break; await wait(200); }
    return result;
  },
};
const at = (list, share) => list.sort((a, b) => a - b)[Math.floor((list.length - 1) * share)] ?? 0;
console.log('others wait at most | 95% within | it takes | step');
await wait(3000);
for (const [name, run] of Object.entries(steps)) {
  if (only.length && !only.some(o => name.startsWith(o))) continue;
  await wait(1000);
  longest = 0; waits = [];
  const began = performance.now(), result = await run(), took = performance.now() - began;
  console.log(`${Math.round(longest)} ms | ${Math.round(at(waits, .95))} ms | ${result.first ? `first words ${Math.round(result.first)}` : Math.round(took)} ms | ${name}${result.status < 300 ? '' : ` -> ${result.status} ${result.text.slice(0, 80)}`}`);
}
app.removeAllListeners('exit');
app.kill();
process.exit(0);
