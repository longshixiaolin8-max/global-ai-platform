import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {once} from 'node:events';
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {createServer} from 'node:http';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createApp} from '../server/app.mjs';
import {Auth} from '../server/auth.mjs';
import {openDatabase} from '../server/db.mjs';
import {CONFIRMED, launchChecks} from '../server/launch.mjs';
import {legalPages, serviceSettings, unfilled} from '../server/legal.mjs';
import {Ledger} from '../server/ledger.mjs';
import {letter, Mailer} from '../server/mail.mjs';

// No letter is sent: the mail service is a stand-in on this machine.
const SERVICE = {name: 'Test AI', operator: 'Example & Sons <Ltd>', email: 'help@seller.test', country: 'Japan', serverCountry: 'Japan', termsDate: '2027-01-31', refundDays: 14, backupDays: 30,
  providers: [{name: 'Model maker', does: 'writes answers', doesJa: '回答を作成', country: 'USA'}]};
const OFFER = {plans: [{name: 'Light', priceCents: 1000}, {name: 'Pro', priceCents: 5000}], topUp: {priceCents: 700}};
const PASSWORD = 'correct horse battery', plans = {free: {weeklyUnits: 5, monthlyUnits: 9, maxConcurrent: 2}};
const ai = {models: async () => [], embeddingModel: async () => null};
const listen = async s => { s.listen(0, '127.0.0.1'); await once(s, 'listening'); return `http://127.0.0.1:${s.address().port}`; };

async function start(t, {service = SERVICE, perDay = 50} = {}) {
  const letters = [], mail = {status: 200}, logged = [], db = openDatabase();
  const post = createServer(async (req, res) => {
    let body = ''; for await (const part of req) body += part;
    if (mail.status === 200) letters.push({key: req.headers.authorization, ...JSON.parse(body)});
    res.statusCode = mail.status; res.end('{}');
  });
  const app = createApp({db, ai, plans, service, publicOrigin: 'https://ai.test', log: e => logged.push(e.message),
    mailer: new Mailer({url: await listen(post), from: 'Test AI <no-reply@seller.test>', perDay}, 'mail-key', {replyTo: SERVICE.email})});
  const base = await listen(app);
  t.after(() => { for (const s of [app, post]) { s.closeAllConnections(); s.close(); } });
  const visitor = () => {
    let cookie = '';
    return async (method, path, body) => {
      const r = await fetch(base + path, {method, body: body && JSON.stringify(body), headers: {origin: base, cookie, ...(body && {'content-type': 'application/json'})}});
      cookie = r.headers.get('set-cookie')?.split(';')[0] ?? cookie;
      const text = await r.text();
      return {status: r.status, text, ...(text.startsWith('{') && JSON.parse(text))};
    };
  };
  const arrived = async count => { for (let i = 0; i < 100 && letters.length < count; i++) await new Promise(r => setTimeout(r, 20)); assert.equal(letters.length, count); return letters.at(-1); };
  const token = (l, kind) => new RegExp(`https://ai\\.test/#${kind}=([\\w-]{43})\\n`).exec(l.text)[1];
  const signUp = (call, email = 'a@person.test') => call('POST', '/api/register', {email, password: PASSWORD, terms: SERVICE.termsDate, language: 'en'});
  return {db, base, letters, mail, logged, visitor, arrived, token, signUp};
}

test('the pages about the service hold the seller, the prices and nothing that the settings could slip in', () => {
  const pages = legalPages(SERVICE, OFFER);
  assert.deepEqual([...pages.keys()].sort(), ['/privacy', '/privacy/ja', '/seller', '/seller/ja', '/terms', '/terms/ja']);
  for (const [path, html] of pages) {
    assert.match(html, new RegExp(`^<!doctype html>\\n<html lang="${path.endsWith('ja') ? 'ja' : 'en'}">`));
    assert.ok(html.includes('Example &amp; Sons &lt;Ltd&gt;'), path);
    assert.doesNotMatch(html, /<Ltd>|undefined|null|NaN|\[object|<script|style=/, path);
    assert.ok(html.includes('2027-01-31'), path);
    for (const [, href] of html.matchAll(/<nav>[^]*<\/nav>/g).next().value[0].matchAll(/href="([^"]+)"/g)) assert.ok(href === '/' || pages.has(href), href);
  }
  for (const path of ['/terms', '/terms/ja', '/seller', '/seller/ja']) assert.match(pages.get(path), /US\$10\.00[^]*US\$50\.00/, path);
  assert.match(pages.get('/seller'), /US\$7\.00/);
  for (const path of ['/privacy', '/privacy/ja']) assert.match(pages.get(path), /Model maker[^]*USA[^]*30/, path);
  // Address and telephone may stay out in Japan only if they are given on request.
  assert.match(pages.get('/seller/ja'), /所在地<\/h2>\n<p>ご請求があれば遅滞なく/);
  assert.match(legalPages({...SERVICE, address: '1 Test Street'}, OFFER).get('/seller/ja'), /所在地<\/h2>\n<p>1 Test Street/);
  // Both languages say the same number of things.
  const shape = html => [...html.matchAll(/<(h2|p|li)>/g)].length;
  assert.equal(shape(pages.get('/terms')), shape(pages.get('/terms/ja')));
  assert.equal(shape(pages.get('/privacy')), shape(pages.get('/privacy/ja')));
  assert.equal(legalPages(null, OFFER).size, 0);
  assert.doesNotMatch(legalPages(SERVICE, {plans: []}).get('/terms'), /US\$|Refunds/);
});

test('settings about the seller that are missing or wrong are refused', () => {
  assert.equal(serviceSettings(null), null);
  for (const change of [{operator: ''}, {email: 'nobody'}, {email: 'a@b.c"><x'}, {termsDate: 'soon'}, {termsDate: '2027-13-01'}, {refundDays: 0}, {backupDays: 1.5}, {providers: []}, {providers: [{name: 'X'}]}, {address: 5}])
    assert.throws(() => serviceSettings({...SERVICE, ...change}), /service\./, JSON.stringify(change));
});

test('nobody gets an account without accepting the terms, and new terms are shown until they are accepted', async t => {
  const s = await start(t), call = s.visitor();
  const {terms, contact, mail} = await call('GET', '/api/welcome');
  assert.deepEqual([terms, contact, mail], [SERVICE.termsDate, SERVICE.email, true]);
  for (const wrong of [undefined, true, '2020-01-01']) {
    const r = await call('POST', '/api/register', {email: 'a@person.test', password: PASSWORD, terms: wrong});
    assert.deepEqual([r.status, r.error], [400, 'terms_required']);
  }
  assert.equal((await s.signUp(call)).status, 201);
  const row = () => s.db.prepare('SELECT terms_date, terms_at FROM users').get();
  assert.equal(row().terms_date, SERVICE.termsDate);
  assert.ok(Math.abs(row().terms_at - Date.now()) < 10_000);
  assert.equal((await call('GET', '/api/me')).newTerms, null);
  s.db.prepare("UPDATE users SET terms_date='2026-01-01'").run();
  assert.equal((await call('GET', '/api/me')).newTerms, SERVICE.termsDate);
  assert.equal((await call('POST', '/api/me/terms', {terms: '2026-01-01'})).status, 409);
  assert.equal((await call('POST', '/api/me/terms', {terms: SERVICE.termsDate})).status, 200);
  assert.equal((await call('GET', '/api/me')).newTerms, null);
  const page = await fetch(`${s.base}/terms/ja`);
  assert.deepEqual([page.status, page.headers.get('content-type')], [200, 'text/html; charset=utf-8']);
  assert.match(page.headers.get('content-security-policy'), /default-src 'none'/);
});

test('a letter confirms the address, once', async t => {
  const s = await start(t), call = s.visitor();
  await s.signUp(call);
  const first = await s.arrived(1);
  assert.deepEqual([first.key, first.to, first.from, first.reply_to], ['Bearer mail-key', ['a@person.test'], 'Test AI <no-reply@seller.test>', SERVICE.email]);
  assert.equal((await call('GET', '/api/me')).unconfirmed, true);
  assert.equal((await call('POST', '/api/me/confirm', {language: 'ja'})).status, 200);
  const second = await s.arrived(2);
  assert.match(second.subject, /確認/);
  const other = s.visitor(); // the link may be opened on another device, without signing in
  assert.equal((await other('POST', '/api/confirm', {token: s.token(first, 'confirm')})).error, 'link_expired'); // a newer letter replaced it
  assert.equal((await other('POST', '/api/reset', {token: s.token(second, 'confirm'), newPassword: 'another long password'})).status, 410); // not for a password
  assert.equal((await other('POST', '/api/confirm', {token: s.token(second, 'confirm')})).status, 200);
  assert.equal((await call('GET', '/api/me')).unconfirmed, false);
  assert.equal((await other('POST', '/api/confirm', {token: s.token(second, 'confirm')})).status, 410);
  assert.equal(s.db.prepare('SELECT count(*) AS n FROM mail_links').get().n, 0);
  assert.ok(!JSON.stringify(s.db.prepare('SELECT * FROM users').all()).includes(s.token(second, 'confirm')));
});

test('a mail service that fails keeps nobody from signing up, and asking again is limited', async t => {
  const s = await start(t), call = s.visitor();
  s.mail.status = 500;
  assert.equal((await s.signUp(call)).status, 201);
  assert.deepEqual([(await call('POST', '/api/me/confirm', {})).error, s.logged.at(-1)], ['mail_failed', 'The mail service answered 500']);
  s.mail.status = 200;
  assert.equal((await call('POST', '/api/me/confirm', {})).status, 200);
  assert.equal((await call('POST', '/api/me/confirm', {})).status, 200);
  assert.equal((await call('POST', '/api/me/confirm', {})).error, 'too_many_letters');
  assert.equal(s.letters.length, 2);
});

test('a forgotten password is set by letter, and whoever used the address before loses every way in', async t => {
  const s = await start(t), thief = s.visitor(), owner = s.visitor();
  await s.signUp(thief, 'owner@person.test'); // somebody signs up with an address that is not theirs
  const {code} = await thief('POST', '/api/me/recovery', {password: PASSWORD});
  await s.arrived(1);
  const unknown = await owner('POST', '/api/forgot', {email: 'nobody@person.test'}), known = await owner('POST', '/api/forgot', {email: ' Owner@person.test ', language: 'en'});
  assert.deepEqual([unknown.status, unknown.text], [known.status, known.text]); // nobody learns who has an account
  const l = await s.arrived(2), token = s.token(l, 'reset');
  assert.deepEqual(l.to, ['owner@person.test']);
  assert.equal((await owner('POST', '/api/confirm', {token})).status, 410);
  assert.equal((await owner('POST', '/api/reset', {token, newPassword: 'short'})).error, 'invalid_password');
  assert.equal((await owner('POST', '/api/reset', {token, newPassword: 'a brand new password'})).status, 200);
  assert.equal((await owner('GET', '/api/me')).unconfirmed, false);
  assert.equal((await thief('GET', '/api/me')).status, 401);
  assert.equal((await thief('POST', '/api/login', {email: 'owner@person.test', password: PASSWORD})).status, 401);
  assert.equal((await thief('POST', '/api/recover', {email: 'owner@person.test', code, newPassword: 'the thief is back'})).status, 401);
  assert.equal((await thief('POST', '/api/reset', {token, newPassword: 'the thief is back'})).error, 'link_expired');
  for (let i = 0; i < 4; i++) await owner('POST', '/api/forgot', {email: 'owner@person.test'});
  await new Promise(r => setTimeout(r, 100));
  assert.equal(s.letters.length, 4); // three an hour, so that nobody fills the inbox of another
});

test('links from letters end by themselves, and with a changed password', async () => {
  const db = openDatabase(), auth = new Auth(db), {userId} = await auth.register('a@person.test', PASSWORD), now = Date.now(), DAY = 86_400_000;
  assert.equal(auth.confirm(auth.createLink(userId, 'confirm', now), now + 3 * DAY + 1), false);
  assert.equal(auth.confirm(auth.createLink(userId, 'confirm', now), now + 3 * DAY - 1), true);
  assert.equal((await auth.resetByMail(auth.createLink(userId, 'reset', now), 'a brand new password', now + 3_600_001)).reason, 'link_expired');
  const token = auth.createLink(userId, 'reset', now);
  assert.equal((await auth.changePassword(userId, PASSWORD, 'changed in the app')).ok, true);
  assert.equal((await auth.resetByMail(token, 'a brand new password', now)).reason, 'link_expired');
  const twice = auth.createLink(userId, 'reset', now), results = await Promise.all([auth.resetByMail(twice, 'first new password', now), auth.resetByMail(twice, 'second new password', now)]);
  assert.deepEqual(results.map(r => r.ok).sort(), [false, true]);
  for (const odd of [undefined, null, '', 5, {}, 'x'.repeat(1000)]) assert.equal(auth.confirm(odd), false);
});

test('letters go to one plain address, stay within the plan of the mail service and end in a link', async t => {
  const got = [], server = createServer((req, res) => { got.push(1); res.end('{}'); }), url = await listen(server);
  t.after(() => { server.closeAllConnections(); server.close(); });
  const mail = new Mailer({url, from: 'no-reply@seller.test', perDay: 2}, 'k'), to = 'a@person.test', now = Date.UTC(2027, 0, 1);
  for (const odd of ['a@person.test,b@person.test', 'X <a@person.test>', 'a@person.test;b@x.test', 'a"b@person.test', 'a', '']) await assert.rejects(mail.send({to: odd, subject: 's', text: 't'}, now), /cannot be written/);
  await mail.send({to, subject: 's', text: 't'}, now);
  await mail.send({to, subject: 's', text: 't'}, now);
  await assert.rejects(mail.send({to, subject: 's', text: 't'}, now), /perDay/);
  await mail.send({to, subject: 's', text: 't'}, now + 86_400_000);
  assert.equal(got.length, 3);
  const busy = new Mailer({url, from: 'no-reply@seller.test', perDay: 4}, 'k'), waits = {to, subject: 's', text: 't', canWait: true};
  for (let i = 0; i < 3; i++) await busy.send(waits, now);
  await assert.rejects(busy.send(waits, now), /perDay/); // many false accounts cannot use up the letters for a forgotten password
  await busy.send({...waits, canWait: false}, now);
  for (const change of [{url: 'http://mail.test/x'}, {from: 'nobody'}, {from: 'a@b.c\r\nBcc: x@y.z'}, {perDay: 0}]) assert.throws(() => new Mailer({url, from: 'no-reply@seller.test', perDay: 2, ...change}, 'k'), /mail\./);
  assert.throws(() => new Mailer({url, from: 'no-reply@seller.test', perDay: 2}, ''), /MAIL_KEY/);
  for (const kind of ['confirm', 'reset']) for (const language of ['en', 'ja', 'fr', undefined]) {
    const {subject, text} = letter(kind, {origin: 'https://ai.test', token: 'T0KEN', name: 'Test AI', language});
    assert.ok(subject.includes('Test AI') && text.includes(`https://ai.test/#${kind}=T0KEN\n`));
  }
});

// ---- Before real customers
const root = fileURLToPath(new URL('../', import.meta.url)), example = () => JSON.parse(readFileSync(join(root, 'docs/paid-config.example.json'), 'utf8'));
const ENV = {PUBLIC_ORIGIN: 'https://ai.shop.test', PAID_AI_KEY: 'k', STRIPE_WEBHOOK_SECRET: 'whsec_x', MAIL_KEY: 'k', WEB_SEARCH_KEY: 'k', IMAGE_AI_KEY: 'k'};
function filled() {
  const c = example();
  Object.assign(c.service, {operator: 'Shop', email: 'help@shop.test', serverCountry: 'Japan', name: 'Shop AI'});
  c.service.providers[0].name = 'Model maker';
  c.mail.from = 'Shop <no-reply@shop.test>';
  Object.assign(c.ai, {url: 'https://models.shop.test/v1'});
  c.ai.models.forEach((m, i) => { m.id = `model-${i}`; });
  c.billing.testMode = false;
  c.billing.portalLink = 'https://billing.stripe.com/p/login/live';
  for (const p of [c.billing.topUp, ...c.plans.paid]) p.paymentLink = 'https://buy.stripe.com/live';
  c.confirmed = Object.fromEntries(Object.keys(CONFIRMED).map(name => [name, '2026-12-01']));
  return c;
}

test('the check before the launch finds what is missing, one thing at a time', t => {
  const folder = mkdtempSync(join(tmpdir(), 'launch-'));
  t.after(() => rmSync(folder, {recursive: true}));
  writeFileSync(join(folder, '2026-12-30.sqlite'), '');
  const given = {settings: filled(), env: ENV, control: {paidEnabled: true, monthlyLimitMicroUsd: 1e7}, backups: folder, freeBytes: 9e9};
  const missing = change => launchChecks({...given, ...change}).filter(c => !c.ok).map(c => c.text);
  assert.deepEqual(missing({}), []);
  const changed = edit => { const c = filled(); edit(c); return {settings: c}; };
  for (const [change, says] of [
    [{settings: null}, /settings file/], [changed(c => { c.service.operator = 'REPLACE with your name'; }), /words of the example: service\.operator/], [changed(c => { c.mail = null; }), /Letters/],
    [changed(c => { c.billing.testMode = true; }), /Real payments/], [changed(c => { c.plans.paid[1].paymentLink = 'https://buy.stripe.com/test_abc'; }), /test mode/],
    [changed(c => { c.confirmed.providerAllowsIt = null; }), /provider of the AI allows/], [changed(c => { c.confirmed.termsReviewed = '2999-01-01'; }), /lawyer/],
    [changed(c => { c.plans.paid[2].priceCents = 100; }), /accepts the settings and keys: /], [{env: {...ENV, MAIL_KEY: ''}}, /MAIL_KEY/],
    [{control: {paidEnabled: false, monthlyLimitMicroUsd: 0}}, /Paid AI is on/], [{backups: join(folder, 'none')}, /backup/], [{freeBytes: 1e9}, /5 GB/]]) {
    const texts = missing(change);
    assert.equal(texts.length, 1, `${says}: ${texts}`);
    assert.match(texts[0], says);
  }
  assert.ok(missing({env: {...ENV, PUBLIC_ORIGIN: 'http://ai.shop.test/'}}).some(text => /PUBLIC_ORIGIN is/.test(text)));
  const words = unfilled(example());
  for (const path of ['service.operator', 'service.email', 'mail.from', 'ai.url', 'ai.models.0.id', 'plans.paid.0.paymentLink', 'billing.portalLink']) assert.ok(words.includes(path), path);
});

test('real payments are refused without a named seller and an address of the service', () => {
  const c = filled(), options = {db: openDatabase(), ai, plans, log() {}, cloud: {models: () => []}, billing: {config: {...c.billing, plans: c.plans.paid}, secret: 'whsec_x'}};
  for (const missing of [{}, {service: c.service}, {publicOrigin: 'https://ai.shop.test'}]) assert.throws(() => createApp({...options, ...missing}), /Real payments need/);
  assert.doesNotThrow(() => createApp({...options, service: c.service, publicOrigin: 'https://ai.shop.test'}));
});

test('the operator writes to all customers whose address is known, to each only once', async t => {
  const got = [], folder = mkdtempSync(join(tmpdir(), 'tell-')), path = join(folder, 'p.sqlite'), db = openDatabase(path), auth = new Auth(db);
  let most = 1;
  const server = createServer(async (req, res) => { let b = ''; for await (const p of req) b += p; if (got.length >= most) res.statusCode = 429; else got.push(JSON.parse(b)); res.end('{}'); }), url = await listen(server);
  t.after(() => { server.closeAllConnections(); server.close(); db.close(); rmSync(folder, {recursive: true}); });
  for (const [i, email] of ['confirmed@x.test', 'paid@x.test', 'stranger@x.test'].entries()) db.prepare("INSERT INTO users (id,email,password_hash,plan,created_at,confirmed_at) VALUES (?,?,'x','free',?,?)").run(`u${i}`, email, i, i ? null : 1);
  db.prepare("INSERT INTO payment_customers (customer_id,user_id) VALUES ('cus','u1')").run();
  const settings = filled();
  settings.mail.url = url;
  writeFileSync(join(folder, 's.json'), JSON.stringify(settings));
  writeFileSync(join(folder, 'letter.txt'), 'New prices\n\nFrom March on …\n');
  const {spawn} = await import('node:child_process'); // the stand-in lives in this process, so waiting must not block it
  const run = async (command, file, env) => {
    const child = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', join(root, 'server/operator.mjs'), command, file ?? ''], {env: {...process.env, ...ENV, ...env, DATABASE_PATH: path, PAID_CONFIG: join(folder, 's.json')}});
    let output = ''; for (const s of [child.stdout, child.stderr]) s.on('data', d => { output += d; });
    const [code] = await once(child, 'close');
    return {code, output};
  };
  assert.match((await run('tell', join(folder, 'letter.txt'))).output, /answered 429\n[^]*Sent to 1 of 2\. Run the same command again tomorrow/);
  most = 9;
  assert.match((await run('tell', join(folder, 'letter.txt'))).output, /Sent to 1 of 1\./);
  assert.match((await run('tell', join(folder, 'letter.txt'))).output, /Sent to 0 of 0\./);
  assert.deepEqual(got.map(l => [l.to[0], l.subject, l.text]), [['confirmed@x.test', 'New prices', 'From March on …'], ['paid@x.test', 'New prices', 'From March on …']]);
  // Something that needs attention goes to the operator, and nothing otherwise.
  assert.match((await run('alert')).output, /Nothing needs your attention/);
  assert.match((await run('alert', '', {BACKUP_FOLDER: join(folder, 'none')})).output, /Sent: 1/);
  assert.match(got.at(-1).text, /newest backup/);
  db.prepare("INSERT INTO payments (charge_id,customer_id,amount_cents,refunded_cents,created_at) VALUES ('ch_lost','cus_unknown',1000,0,1)").run();
  assert.match((await run('alert')).output, /Sent: 1/);
  assert.deepEqual([got.at(-1).to, /ch_lost/.test(got.at(-1).text)], [['help@shop.test'], true]);
  assert.equal(new Ledger(db).spendControl().paidEnabled, false);
  assert.equal(spawnSync(process.execPath, ['--disable-warning=ExperimentalWarning', join(root, 'server/operator.mjs'), 'ready'], {env: {...process.env, ...ENV, DATABASE_PATH: path, PAID_CONFIG: join(folder, 's.json')}}).status, 1);
});

test('the files for the server fit together', () => {
  const file = path => readFileSync(join(root, path), 'utf8');
  for (const script of ['deploy/install.sh', 'deploy/global-ai', 'deploy/try.sh']) assert.equal(spawnSync('bash', ['-n', join(root, script)]).status, 0, script);
  // Every key the server reads can be filled in, and the installer finds its block for Caddy.
  for (const [, name] of (file('server/settings.mjs') + file('server/launch.mjs')).matchAll(/env\.([A-Z_]+)/g)) assert.match(file('deploy/keys.env'), new RegExp(`^${name}=$`, 'm'), name);
  assert.match(file('docs/PUBLISHING.md'), /^```caddyfile\nai\.example\.com \{\n[^]*?reverse_proxy 127\.0\.0\.1:3000[^]*?\n```$/m);
  assert.match(file('deploy/global-ai.service'), /PORT=3000\n/);
  assert.doesNotMatch(file('deploy/keys.env'), /^(?!PUBLIC_ORIGIN)[A-Z_]+=./m);
});
