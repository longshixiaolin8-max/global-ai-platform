// How much the server sends to one customer, counted where it leaves the HTTPS proxy: opening the app, an answer that is written bit
// by bit, an older chat. Many free servers have a limit for it. A real browser, a stand-in for the cloud model, costs nothing.
// Usage: node server/e2e/traffic.mjs <path to the caddy program> <empty folder for the test database>
import {strict as assert} from 'node:assert';
import {spawn} from 'node:child_process';
import {createHash, randomUUID, X509Certificate} from 'node:crypto';
import {once} from 'node:events';
import {existsSync, readFileSync, writeFileSync} from 'node:fs';
import {createServer} from 'node:http';
import {createRequire} from 'node:module';
import {connect, createServer as createRelay} from 'node:net';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {Auth} from '../auth.mjs';
import {openDatabase} from '../db.mjs';
import {Ledger} from '../ledger.mjs';
const {chromium} = createRequire(import.meta.url)('playwright');

const [caddyPath, folder] = process.argv.slice(2), root = fileURLToPath(new URL('../../', import.meta.url)), PORT = 3989, PUBLIC = 8445, INNER = 8446;
if (!folder) { console.error('Give the path to caddy and an empty folder.'); process.exit(1); }
const wait = ms => new Promise(done => setTimeout(done, ms)), now = Date.now(), TOKENS = 500, PER_SECOND = 100;
const words = readFileSync(join(root, 'docs/EXPERIMENTS.md'), 'utf8').match(/[A-Za-z]{2,}/g);
let seed = 7;
const any = n => (seed = (seed * 48271) % 2147483647) % n, text = n => Array.from({length: n}, (_, i) => words[any(words.length)] + (i % 14 ? '' : '.') + (i % 60 ? '' : '\n\n')).join(' ');

const event = value => `data: ${JSON.stringify(value)}\n\n`;
let asked = 0;
const provider = createServer(async (req, res) => {
  for await (const _ of req);
  asked += req.socket.bytesRead;
  const started = performance.now(), pieces = text(TOKENS).match(/\S+\s*/g);
  for (const [i, content] of pieces.entries()) {
    res.write(event({choices: [{delta: {content}, finish_reason: null}]}));
    await wait(started + (i + 1) * 1000 / PER_SECOND - performance.now());
  }
  res.end(event({choices: [{delta: {content: '.'}, finish_reason: 'stop'}]}) + event({choices: [], usage: {prompt_tokens: 1000, completion_tokens: TOKENS}}) + 'data: [DONE]\n\n');
});
provider.listen(0, '127.0.0.1');
await once(provider, 'listening');

const config = JSON.parse(readFileSync(join(root, 'docs/paid-config.example.json'), 'utf8')), file = join(folder, 'traffic.sqlite'), settings = join(folder, 'traffic.json');
delete config.service; delete config.mail; // no terms to accept and no letters here
config.ai.url = `http://127.0.0.1:${provider.address().port}/v1`;
delete config.trial;
writeFileSync(settings, JSON.stringify(config));
const db = openDatabase(file), ledger = new Ledger(db), id = randomUUID(), run = (sql, ...values) => db.prepare(sql).run(...values);
run("INSERT INTO users (id,email,password_hash,plan,created_at) VALUES (?,'a@example.com','x','free',?)", id, now);
ledger.setSpendControl({paidEnabled: true, monthlyLimitMicroUsd: 1e9});
ledger.credit(id, `traffic:${id}`, 3_800_000);
for (let i = 0; i < 100; i++) {
  const chat = randomUUID();
  run('INSERT INTO conversations (id,user_id,title,created_at,updated_at) VALUES (?,?,?,?,?)', chat, id, text(5), now - i * 1e6, now - i * 1e6);
  for (let n = 0; n < 5; n++) for (const [role, size] of [['user', 20], ['assistant', 400]])
    run('INSERT INTO messages (conversation_id,role,content,created_at) VALUES (?,?,?,?)', chat, role, text(size), now - i * 1e6);
}
const {token} = new Auth(db).createSession(id), cookie = /const COOKIE = '([^']+)'/.exec(readFileSync(join(root, 'server/app.mjs'), 'utf8'))[1];

const app = spawn(process.execPath, ['--no-warnings', 'server/main.mjs'], {cwd: root, stdio: ['ignore', 'ignore', 'inherit'], env: {PATH: process.env.PATH, PORT, DATABASE_PATH: file, PAID_CONFIG: settings,
  PAID_AI_KEY: 'k', IMAGE_AI_KEY: 'k', WEB_SEARCH_KEY: 'k', STRIPE_WEBHOOK_SECRET: 'whsec_x', LOCAL_AI_URL: 'http://127.0.0.1:9', PUBLIC_ORIGIN: `https://ai.localhost:${PUBLIC}`}});
// The site block of docs/PUBLISHING.md, with a local certificate. Without HTTP/3, which would go around the counter.
const site = /```caddyfile\n([^]*?)```/.exec(readFileSync(join(root, 'docs/PUBLISHING.md'), 'utf8'))[1]
  .replace('ai.example.com {', `ai.localhost:${INNER} {\n\ttls internal`).replace('127.0.0.1:3000', `127.0.0.1:${PORT}`);
writeFileSync(join(folder, 'Caddyfile'), `{\n\tadmin off\n\tskip_install_trust\n\tauto_https disable_redirects\n\tservers {\n\t\tprotocols h1 h2\n\t}\n}\n${site}`);
const caddy = spawn(caddyPath, ['run', '--config', join(folder, 'Caddyfile')], {env: {...process.env, HOME: folder, XDG_DATA_HOME: folder, XDG_CONFIG_HOME: folder}, stdio: 'ignore'});

let bytes = 0, packets = 0;
const relay = createRelay({noDelay: true}, near => {
  const far = connect({port: INNER, host: '127.0.0.1', noDelay: true});
  far.on('data', part => { bytes += part.length; packets += Math.ceil(part.length / 1400); near.write(part); });
  near.on('data', part => far.write(part));
  for (const [one, other] of [[near, far], [far, near]]) { one.on('close', () => other.destroy()); one.on('error', () => other.destroy()); }
}).listen(PUBLIC, '127.0.0.1');

// The browser must trust the local certificate: it keeps no file from a server that it only puts up with.
const authority = join(folder, 'caddy/pki/authorities/local/intermediate.crt');
for (let i = 0; !existsSync(authority); i++) { assert.ok(i < 40, 'caddy did not start'); await wait(250); }
await wait(500);
const key = createHash('sha256').update(new X509Certificate(readFileSync(authority)).publicKey.export({type: 'spki', format: 'der'})).digest('base64');
const browser = await chromium.launch({args: [`--ignore-certificate-errors-spki-list=${key}`]}), origin = `https://ai.localhost:${PUBLIC}`;
const measure = async (name, action) => {
  await wait(500);
  bytes = packets = asked = 0;
  const result = await action();
  await wait(1000);
  // Each packet also has about 52 bytes of its own, which the owner of a server pays for as well.
  console.log(`${name}: ${(bytes / 1000).toFixed(1)} KB in ${packets} packets, with their own bytes ${((bytes + packets * 52) / 1000).toFixed(1)} KB${asked ? `; and to the provider of the model ${(asked / 1000).toFixed(1)} KB` : ''}`);
  return result;
};
try {
  const visitor = await browser.newContext(), stranger = await visitor.newPage();
  for (let i = 0; !(await stranger.goto(`${origin}/healthz`).catch(() => null))?.ok(); i++) { assert.ok(i < 40, 'the app or caddy did not start'); await wait(250); }
  await measure('first visit, until the form is seen', async () => { await stranger.goto(origin); await stranger.locator('#auth-form').waitFor(); });
  await visitor.close();
  const context = await browser.newContext(), opened = async page => { await page.goto(origin); await page.locator('#conversations li').first().waitFor(); };
  await context.addCookies([{name: cookie, value: token, url: origin, httpOnly: true, secure: true, sameSite: 'Strict'}]);
  let page = await context.newPage();
  await measure('own page with 100 chats, nothing kept', () => opened(page));
  for (const time of ['second', 'third']) {
    await page.close();
    page = await context.newPage();
    await measure(`own page for the ${time} time`, () => opened(page));
  }
  await measure('an older chat with 5 answers of 400 words', async () => { await page.locator('#conversations li button, #conversations li a').first().click(); await page.locator('.assistant').nth(4).waitFor(); });
  await page.locator('#new-chat').click();
  for (const which of ['first', 'second', 'third', 'fourth', 'fifth']) {
    await page.locator('#input').fill('Please help me with this.');
    const before = await page.locator('.assistant .meta').count();
    await measure(`an answer of ${TOKENS} tokens in ${TOKENS / PER_SECOND} s, the ${which}`, async () => { await page.locator('#send').click(); await page.locator('.assistant .meta').nth(before).waitFor(); });
  }
} finally { await browser.close(); relay.close(); caddy.kill(); app.kill(); provider.closeAllConnections(); provider.close(); }
process.exit(0);
