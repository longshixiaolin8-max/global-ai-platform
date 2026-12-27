// Checks the app behind a real HTTPS reverse proxy (Caddy), all on this computer. Answers come from a stand-in.
// Usage: node server/e2e/proxy.mjs <path to the caddy program>
import {createRequire} from 'node:module';
import {once} from 'node:events';
import {spawn} from 'node:child_process';
import {strict as assert} from 'node:assert';
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {openDatabase} from '../db.mjs';
import {createApp} from '../app.mjs';
const {chromium} = createRequire(import.meta.url)('playwright');
if (!process.argv[2]) throw new Error('Give the path to caddy');

const dir = mkdtempSync(join(tmpdir(), 'proxy-')), origin = 'https://ai.localhost:8443' /* a name other than localhost, as for customers */, step = name => console.log(`ok - ${name}`);
let stopped = false, models = ['stand-in'];
const ai = {models: async () => models, embeddingModel: async () => null, continues: async () => false,
  async *chat({signal, schema}) {
    try {
      for (let i = 0; i < (schema ? 1 : 40); i++) { yield {text: schema ? '{}' : `part${i} `}; await new Promise(r => setTimeout(r, 100)); signal?.throwIfAborted(); }
      yield {done: true, finishReason: 'stop'};
    } finally { stopped ||= Boolean(signal?.aborted); }
  }};
const app = createApp({db: openDatabase(), ai, publicOrigin: origin, authLimit: 3, plans: {free: {weeklyUnits: 50, monthlyUnits: 50, maxConcurrent: 2}}});
app.listen(0, '127.0.0.1');
await once(app, 'listening');
// The same site block as in docs/PUBLISHING.md, with a local certificate instead of a public one.
const site = /```caddyfile\n([^]*?)```/.exec(readFileSync(new URL('../../docs/PUBLISHING.md', import.meta.url), 'utf8'))[1]
  .replace('ai.example.com {', 'ai.localhost:8443 {\n\ttls internal').replace('127.0.0.1:3000', `127.0.0.1:${app.address().port}`);
writeFileSync(join(dir, 'Caddyfile'), `{\n\tadmin off\n\tskip_install_trust\n\tauto_https disable_redirects\n}\n${site}`);
const caddy = spawn(process.argv[2], ['run', '--config', join(dir, 'Caddyfile')], {env: {...process.env, HOME: dir, XDG_DATA_HOME: dir, XDG_CONFIG_HOME: dir}, stdio: ['ignore', 'ignore', 'pipe']});
let output = '';
caddy.stderr.on('data', d => { output += d; });
const browser = await chromium.launch();
try {
  const context = await browser.newContext({ignoreHTTPSErrors: true}), page = await context.newPage(), problems = [];
  page.on('pageerror', e => problems.push(e.message));
  for (let i = 0; ; i++) {
    const response = await page.goto(origin).catch(() => null);
    if (response) { assert.match(response.headers()['strict-transport-security'] ?? '', /max-age=\d+/); break; }
    if (i > 40) throw new Error(`Caddy did not start: ${output}`);
    await new Promise(r => setTimeout(r, 250));
  }
  await page.locator('#auth-switch').click();
  await page.locator('[name=email]').fill('a@example.com');
  await page.locator('#auth-form [name=password]').fill('correct horse battery');
  await page.locator('#auth-submit').click();
  await page.locator('#workspace').waitFor();
  const [cookie] = await context.cookies();
  assert.deepEqual([cookie.secure, cookie.httpOnly, cookie.sameSite], [true, true, 'Strict']);
  step('sign up over HTTPS with a protected cookie');

  // A customer has no access to the server: no text may speak of "this computer" or ask them to install something.
  const texts = async lang => {
    await page.evaluate(lang => localStorage.setItem('language', lang), lang);
    await page.reload();
    await page.locator('#email', {hasText: 'a@example.com'}).waitFor();
    await page.locator('#files').evaluate(async dialog => { document.querySelector('#open-files').click(); await new Promise(r => setTimeout(r, 300)); dialog.close(); });
    const text = await page.evaluate(() => document.body.innerText + [...document.querySelectorAll('dialog, dialog *, #empty *')].filter(e => !e.closest('[hidden]') && !e.children.length).map(e => e.textContent).join('\n'));
    assert.doesNotMatch(text, /this computer|the computer|ollama|local model|installed|このパソコン|動いているパソコン|ローカル/i);
    if (process.argv[3]) await page.screenshot({path: join(process.argv[3], `hosted-${lang}-${models.length}.png`)});
    return text;
  };
  assert.match(await texts('ja'), /このサービスのサーバー/);
  assert.match(await texts('en'), /server of this service/);
  models = [];
  assert.match(await texts('ja'), /現在、使えるモデルがありません/);
  assert.match(await texts('en'), /No model is available right now/);
  models = ['stand-in'];
  await page.reload();
  await page.locator('#model option').first().waitFor({state: 'attached'});
  step('the texts fit a service on the internet, also without a model');

  await page.locator('#input').fill('Hello');
  await page.locator('#send').click();
  await page.locator('.assistant', {hasText: 'part2'}).waitFor();
  assert.ok(!(await page.locator('.assistant').innerText()).includes('part30'), 'the proxy passes each part on at once');
  await page.locator('#stop').click();
  await page.locator('.assistant .meta').waitFor();
  await new Promise(r => setTimeout(r, 500));
  assert.equal(stopped, true);
  step('answers arrive bit by bit, and stopping reaches the model');

  const status = headers => page.evaluate(async headers => (await fetch('/api/login', {method: 'POST', headers: {'content-type': 'application/json', ...headers},
    body: JSON.stringify({email: `${Math.random()}@example.com`, password: 'wrong wrong wrong'})})).status, headers);
  const seen = [];
  for (let i = 0; i < 4; i++) seen.push(await status({'x-forwarded-for': `203.0.113.${i}`}));
  assert.equal(seen.at(-1), 429, 'invented addresses do not help');
  step('the sign-in limit cannot be dodged through the proxy');
  assert.deepEqual(problems, []);
} finally {
  await browser.close();
  caddy.kill();
  app.close();
  app.closeAllConnections();
  rmSync(dir, {recursive: true, force: true});
}
