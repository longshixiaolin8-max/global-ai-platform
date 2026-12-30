// Checks what a service on sale adds, in a real browser: terms to accept, letters, a forgotten password, the pages about the seller.
// The mail service is a stand-in; no letter is sent. Usage: node server/e2e/service.mjs [screenshot folder]
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {createServer} from 'node:http';
import {createRequire} from 'node:module';
import {openDatabase} from '../db.mjs';
import {createApp} from '../app.mjs';
import {Mailer} from '../mail.mjs';

const {chromium} = createRequire(import.meta.url)('playwright');
const folder = process.argv[2], step = name => console.log(`ok - ${name}`), letters = [];
const listen = async (s, port = 0) => { s.listen(port, '127.0.0.1'); await once(s, 'listening'); return s.address().port; };
const post = createServer(async (req, res) => { let body = ''; for await (const part of req) body += part; letters.push(JSON.parse(body)); res.end('{}'); });
const free = createServer(), port = await listen(free);
free.close();
await once(free, 'close');
const origin = `http://service.localhost:${port}`; // not "localhost", so that the page speaks as it does to customers
const service = {name: 'Global AI Platform', operator: 'Example Seller', email: 'help@seller.test', country: 'Japan', serverCountry: 'Japan', termsDate: '2026-12-01', refundDays: 14, backupDays: 30,
  providers: [{name: 'Example Models', does: 'writes the answers of cloud models', doesJa: 'クラウドモデルの回答を作成', country: 'USA'}]};
const db = openDatabase(), ai = {models: async () => ['stand-in'], embeddingModel: async () => null, continues: async () => false, async *chat() { yield {text: 'Hello.'}; yield {done: true, finishReason: 'stop'}; }};
const app = createApp({db, ai, service, publicOrigin: origin, plans: {free: {weeklyUnits: 50, monthlyUnits: 50, maxConcurrent: 2}},
  mailer: new Mailer({url: `http://127.0.0.1:${await listen(post)}`, from: 'no-reply@seller.test', perDay: 50}, 'k')});
await listen(app, port);
const browser = await chromium.launch({args: ['--host-resolver-rules=MAP service.localhost 127.0.0.1']});
const link = async (count, kind) => {
  for (let i = 0; i < 100 && letters.length < count; i++) await new Promise(r => setTimeout(r, 50));
  assert.equal(letters.length, count);
  return new RegExp(`http://\\S+/#${kind}=\\S+`).exec(letters.at(-1).text)[0];
};
try {
  const problems = [], open = async (options = {}) => {
    const page = await (await browser.newContext({viewport: {width: 1100, height: 800}, ...options})).newPage();
    page.on('pageerror', e => problems.push(e.message));
    return page;
  };
  const shot = async (page, name) => { if (folder) await page.screenshot({path: `${folder}/${name}.png`}); };
  const page = await open(), text = id => page.locator(id).innerText();
  await page.goto(origin);
  await page.locator('#agree').waitFor();
  await shot(page, 'sign-up');
  await page.fill('[name=email]', 'a@person.test');
  await page.fill('#auth-form [name=password]', 'correct horse battery');
  await page.click('#auth-submit');
  assert.equal(await page.evaluate(() => document.querySelector('[name=agree]').validity.valueMissing), true);
  assert.equal(db.prepare('SELECT count(*) AS n FROM users').get().n, 0);
  const [terms] = await Promise.all([page.waitForEvent('popup'), page.click('#auth-form [data-page=terms]')]);
  await terms.locator('h1', {hasText: 'Terms of service'}).waitFor();
  await terms.close();
  await page.check('[name=agree]');
  await page.click('#auth-submit');
  await page.locator('#workspace').waitFor();
  step('an account only for who accepts the terms, which can be read before');

  await page.locator('#confirm-note', {hasText: 'a@person.test'}).waitFor();
  assert.match(await text('#ai-note'), /You are writing with an AI/);
  await shot(page, 'confirm-note');
  await page.click('#confirm-note button');
  await page.locator('#news', {hasText: 'Sent'}).waitFor();
  const elsewhere = await open(); // the letter is read on another device
  await elsewhere.goto(await link(2, 'confirm'));
  await elsewhere.locator('#auth-note', {hasText: 'confirmed'}).waitFor();
  assert.equal(new URL(elsewhere.url()).hash, '');
  await page.reload();
  await page.locator('#workspace').waitFor();
  await page.locator('#empty-title').waitFor();
  assert.equal(await page.locator('#confirm-note').isVisible(), false);
  step('the address is confirmed by the link of the newest letter, also on another device');

  await elsewhere.goto(origin);
  await elsewhere.locator('#auth-switch').waitFor();
  if (await elsewhere.locator('#auth-forgot').isHidden()) await elsewhere.click('#auth-switch');
  await elsewhere.click('#auth-forgot');
  await shot(elsewhere, 'forgot');
  await elsewhere.fill('[name=email]', 'a@person.test');
  await elsewhere.click('#auth-submit');
  await elsewhere.locator('#auth-note', {hasText: 'If there is an account'}).waitFor();
  await elsewhere.evaluate(href => { location.href = href; }, await link(3, 'reset')); // in the page that is already open
  await elsewhere.locator('#auth-title', {hasText: 'Set a new password'}).waitFor();
  assert.equal(await elsewhere.locator('[name=email]').isVisible(), false);
  await shot(elsewhere, 'reset');
  assert.equal(new URL(elsewhere.url()).hash, '');
  await elsewhere.fill('#auth-form [name=password]', 'a brand new password');
  await elsewhere.click('#auth-submit');
  await elsewhere.locator('#news', {hasText: 'Your new password is set'}).waitFor();
  await page.evaluate(() => fetch('/api/me')).catch(() => {});
  await page.reload();
  await page.locator('#auth').waitFor();
  step('a forgotten password is set by letter, and other devices are signed out');

  db.prepare("UPDATE users SET terms_date='2026-01-01'").run();
  await elsewhere.reload();
  await elsewhere.locator('#new-terms', {hasText: 'changed on December 1, 2026'}).waitFor();
  await shot(elsewhere, 'new-terms');
  await elsewhere.click('#new-terms button');
  await elsewhere.locator('#new-terms').waitFor({state: 'hidden'});
  assert.equal(db.prepare('SELECT terms_date AS d FROM users').get().d, '2026-12-01');
  step('new terms are said until they are accepted');

  for (const [name, options] of [['wide', {}], ['phone', {viewport: {width: 375, height: 700}}]]) for (const locale of ['en-US', 'ja-JP']) {
    const p = await open({...options, locale}), ja = locale === 'ja-JP' ? '/ja' : '';
    const fits = async what => assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${what} is wider than the screen`);
    await p.goto(origin);
    await p.locator('#agree').waitFor();
    await fits('sign-up');
    if (locale === 'ja-JP') assert.match(await p.locator('#auth').innerText(), /利用規約に同意します[^]*プライバシーポリシー/);
    if (locale === 'ja-JP') await p.screenshot({path: folder ? `${folder}/sign-up-ja-${name}.png` : undefined, fullPage: true});
    for (const legal of ['terms', 'privacy', 'seller']) {
      await p.goto(`${origin}/${legal}${ja}`);
      await fits(legal);
      if (folder) await p.screenshot({path: `${folder}/${legal}${locale.slice(0, 2)}-${name}.png`, fullPage: true});
    }
  }
  step('the pages fit a wide screen and a phone in both languages');
  assert.deepEqual(problems, []);
} finally { await browser.close(); for (const s of [app, post]) { s.closeAllConnections(); s.close(); } }
process.exit(0);
