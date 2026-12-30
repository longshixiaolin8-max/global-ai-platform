// Checks the paid flow in a real browser with stand-ins for Stripe and the cloud AI.
// Nothing is paid and no cloud service is contacted. Usage: node server/e2e/paid.mjs [screenshot folder]
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {createRequire} from 'node:module';
import {openDatabase} from '../db.mjs';
import {Ledger} from '../ledger.mjs';
import {CloudAI} from '../cloud-ai.mjs';
import {WebSearch} from '../web-search.mjs';
import {ImageAI} from '../images.mjs';
import {messagePlans} from '../billing.mjs';
import {LocalAI} from '../local-ai.mjs';
import {createApp} from '../app.mjs';

const {chromium} = createRequire(import.meta.url)('playwright');
const folder = process.argv[2], SECRET = 'whsec_test';
const listen = async s => { s.listen(0, '127.0.0.1'); await once(s, 'listening'); return `http://127.0.0.1:${s.address().port}`; };
const events = (...e) => e.map(x => `data: ${typeof x === 'string' ? x : JSON.stringify(x)}\n\n`).join('');
let calls = 0; // to the cloud model; suggestions for the memory go to the local one
let down = false; // the stand-in for the cloud model
const fake = createServer(async (req, res) => {
  if (down) { res.statusCode = 503; return res.end(); }
  if (req.url === '/v1/models') return res.end('{"data":[{"id":"local-model"}]}');
  let body = '';
  for await (const part of req) body += part;
  const {model, messages, max_tokens: most} = JSON.parse(body), prompt = messages[0].content;
  assert.ok(['m', 'small', 'local-model'].includes(model));
  if (model === 'small' && prompt.startsWith('Check an answer')) {
    await new Promise(resolve => setTimeout(resolve, 1200)); // so that the waiting can be seen
    return res.end(events({choices: [{delta: {content: '- The answer says **Monday**, but the shop is closed on Mondays.\n- Not sure: the price may be from last year.'}, finish_reason: 'stop'}]}, {choices: [], usage: {prompt_tokens: 300, completion_tokens: 30}}, '[DONE]'));
  }
  if (model === 'small') {
    if (prompt.includes('slow') || prompt.includes('snake')) await new Promise(resolve => setTimeout(resolve, 2500));
    const text = prompt.startsWith('A person asks') ? JSON.stringify({questions: [{question: 'Who is the card for?', replies: ['A friend', 'My boss']}, {question: 'How should it sound?', replies: ['Warm', 'Funny', 'Formal']}]})
      : prompt.startsWith('A person wrote this') ? '1' : prompt.startsWith('Passages from the files') ? 'lease.md [1]' : prompt.startsWith('Instructions for') ? JSON.stringify({name: 'Card writing', description: 'Write a card for an occasion the user names.'}) : prompt.includes('Which language is') ? 'English' : 'Explain simply';
    return res.end(events({choices: [{delta: {content: text}, finish_reason: 'stop'}]}, {choices: [], usage: {prompt_tokens: text === 'English' ? 50 : 300, completion_tokens: 4}}, '[DONE]'));
  }
  if (model === 'm') calls++;
  const asked = messages.at(-1).content;
  if (req.url === '/v1/messages') {
    const declined = asked.includes('declined');
    return res.end(events({type: 'message_start', message: {usage: {input_tokens: 900, output_tokens: 1}}}, ...(declined ? [] : [{type: 'content_block_delta', index: 0, delta: {type: 'text_delta', text: 'An answer from the stand-in.'}}]),
      {type: 'message_delta', delta: declined ? {stop_reason: 'refusal', stop_details: {type: 'refusal', category: null}} : {stop_reason: 'end_turn'}, usage: {output_tokens: declined ? 0 : 400}}, {type: 'message_stop'}));
  }
  if (/^Tell/.test(asked)) {
    res.write(events({choices: [{delta: {content: 'Once upon a time there was'}, finish_reason: null}]}));
    await new Promise(resolve => setTimeout(resolve, 2500)); // it goes on after the person has stopped it
    return res.end(events({choices: [{delta: {content: ' a dragon.'}, finish_reason: 'stop'}]}, {choices: [], usage: {prompt_tokens: 100, completion_tokens: 200}}, '[DONE]'));
  }
  if (/^List/.test(asked)) return res.end(events({choices: [{delta: {content: '1. Fill the **water tank**\n2. Press the st'}, finish_reason: 'length'}]}, {choices: [], usage: {prompt_tokens: 100, completion_tokens: 2000}}, '[DONE]'));
  if (/cut off in this line:\n2\. Press the st\n/.test(asked)) return res.end(events({choices: [{delta: {content: '2. Press the start button\n3. Wait'}, finish_reason: 'stop'}]}, {choices: [], usage: {prompt_tokens: 200, completion_tokens: 20}}, '[DONE]'));
  const answer = prompt.startsWith('A program can calculate') ? JSON.stringify({calculation: 'sum', column: 'Price', filters: [], forEach: '(none)'}) : prompt.startsWith('Plan a') ? JSON.stringify({title: 'Caring for the machine', sections: [{heading: 'Descaling', materials: [1], question: 'descale days'}]})
    : /yes or no\.$/.test(prompt) ? 'Yes' : prompt.includes('Which language is') ? 'English' : prompt.includes('Report request:') ? 'Descale every 60 days. [1]' : 'An answer from the stand-in.';
  res.end(events({choices: [{delta: {content: answer}, finish_reason: 'stop'}]}, {choices: [], usage: {prompt_tokens: most < 2000 ? 100 : 900, completion_tokens: Math.min(400, most)}}, '[DONE]'));
});
let searched = null, searches = 0, empty = false;
const search = createServer(async (req, res) => {
  let body = '';
  for await (const part of req) body += part;
  searched = JSON.parse(body).query;
  searches++;
  await new Promise(resolve => setTimeout(resolve, 600)); // so that the search can be seen
  if (empty) return res.end('{"results": []}');
  res.end(JSON.stringify({results: [{title: 'Opening hours of the museum', url: 'https://www.museum.example/visit/opening_hours', content: 'The museum opens at 10:00 on Sundays.'}, {title: 'City news', url: 'https://news.example/a', content: 'A new exhibition starts in January.'}]}));
});
let drawing = null, drawn = null; // the stand-in for the picture service sends a photo of a page
const painter = createServer(async (req, res) => {
  let body = '';
  for await (const part of req) body += part;
  drawn = JSON.parse(body);
  await new Promise(resolve => setTimeout(resolve, 1500)); // so that the waiting can be seen
  if (drawn.prompt.includes('forbidden')) { res.statusCode = 400; return res.end('{"error":{"code":"moderation_blocked"}}'); }
  res.end(JSON.stringify({data: [{b64_json: drawing.toString('base64')}], usage: {input_tokens: 20, output_tokens: 1700}}));
});
const EXAMPLE = {id: 'm', name: 'Example cloud model', inputUsdPerMillion: 1, outputUsdPerMillion: 5, contextTokens: 32000, maxAnswerTokens: 2000, reports: true, tables: true};
const url = await listen(fake), db = openDatabase(), ledger = new Ledger(db);
ledger.setSpendControl({paidEnabled: true, monthlyLimitMicroUsd: 100_000_000});
const options = {web: new WebSearch({url: `${await listen(search)}/search`, usdPerSearch: 0.008}, 'key'), images: new ImageAI({url: await listen(painter), model: 'painter', name: 'Example painter', quality: 'medium', maxUsdPerImage: 0.12, inputUsdPerMillion: 8, outputUsdPerMillion: 30}, 'key'), plans: messagePlans({free: {weeklyMessages: 1, monthlyMessages: 60}, paid: [{id: 'light', weeklyMessages: 200, monthlyMessages: 800}, {id: 'standard', weeklyMessages: 500, monthlyMessages: 2000}, {id: 'pro', weeklyMessages: 1500, monthlyMessages: 6000}]}),
  cloud: new CloudAI({url: `${url}/v1`, models: [EXAMPLE, {...EXAMPLE, id: 'small', name: 'Small cloud model', inputUsdPerMillion: 0.1, outputUsdPerMillion: 0.5, tables: false, reports: false, helper: true}]}, 'key'),
  billing: {secret: SECRET, config: {testMode: true, planChanges: true, portalLink: 'https://billing.example/p',
    plans: [{id: 'light', name: 'Light', priceCents: 1000, marginBps: 3000, paymentLink: 'https://buy.example/light'}, {id: 'standard', name: 'Standard', priceCents: 2000, marginBps: 2500, paymentLink: 'https://buy.example/standard'},
      {id: 'pro', name: 'Pro', priceCents: 5000, marginBps: 2000, paymentLink: 'https://buy.example/pro'}], topUp: {priceCents: 1000, marginBps: 3000, paymentLink: 'https://buy.example/more'},
    feeBps: 700, feeFixedCents: 0, taxReserveBps: 1000, refundReserveBps: 500, fixedCostCents: 100, supportCents: 100, monthlyCostsCents: 100, disputeFeeCents: 1200}}};
const app = createApp({...options, db, ai: new LocalAI({url, maxTokens: 100})});
// As it is meant to be run for customers: no local model at all.
const hostedDb = openDatabase();
new Ledger(hostedDb).setSpendControl({paidEnabled: true, monthlyLimitMicroUsd: 100_000_000});
const hosted = createApp({...options, scheduleMs: 100, db: hostedDb, ai: new LocalAI({url: 'http://127.0.0.1:9', maxTokens: 100})});
const trialDb = openDatabase();
new Ledger(trialDb).setSpendControl({paidEnabled: true, monthlyLimitMicroUsd: 100_000_000});
// This one uses the Messages API of Anthropic.
// The page shows other texts to customers than on the computer that runs the app, so it is opened by a name (browsers send *.localhost to this computer).
const free = createServer(), port = Number(new URL(await listen(free)).port);
await new Promise(resolve => free.close(resolve));
const service = `http://app.localhost:${port}`;
const withTrial = createApp({...options, publicOrigin: service, cloud: new CloudAI({api: 'anthropic', url: `${url}/v1`, models: [{...EXAMPLE, thinking: false}]}, 'key'), db: trialDb, ai: new LocalAI({url: 'http://127.0.0.1:9', maxTokens: 100}), trial: {creditCents: 2, profitShareBps: 1000}});
// Trials are paid from the profit that somebody else's payment brought, once Stripe has paid it out.
trialDb.prepare("INSERT INTO payments (charge_id,customer_id,amount_cents,refunded_cents,credit_micro_usd,created_at,profit_micro_usd) VALUES ('ch_0','cus_0',1000,0,1,?,3000000)").run(Date.now() - 15 * 86_400_000);
const base = await listen(app);
const browser = await chromium.launch();
try {
  const page = await browser.newPage({viewport: {width: 1280, height: 800}});
  const problems = [];
  page.on('pageerror', e => problems.push(e.message));
  page.on('console', m => m.type() === 'error' && !/40[12]|429/.test(m.text()) && problems.push(m.text()));
  const shot = name => folder && page.screenshot({path: `${folder}/${name}.png`});
  await page.goto(base);
  await page.getByLabel('Email').fill('paid@example.com');
  await page.locator('#auth-form').getByLabel('Password').fill('correct horse battery');
  await page.getByRole('button', {name: 'Create account'}).click();
  const model = page.locator('#model'), ask = async () => { await page.getByLabel('Message', {exact: true}).fill('Hello'); await page.keyboard.press('Enter'); };
  await model.waitFor();
  assert.equal(await model.inputValue(), 'local-model'); // a cloud model is never the default
  assert.equal(await page.locator('#cloud-note').isVisible(), false);
  const offer = page.locator('#notice-plan button'), dialog = page.locator('#billing'), close = () => dialog.getByRole('button', {name: 'Close'}).click();
  await page.locator('#plan').getByText('Free plan').waitFor();
  await ask();
  await page.getByText('An answer from the stand-in.').waitFor();
  await page.getByText('1 / 1 messages').waitFor();
  assert.equal(await offer.isVisible(), false);
  await ask();
  await page.getByText('You have used all your messages for this week').waitFor();
  await offer.click();
  await dialog.getByText('You have the free plan.').waitFor();
  const cards = dialog.locator('#plans li');
  assert.deepEqual(await cards.locator('h3').allTextContents(), ['Free (your plan)', 'Light', 'Standard', 'Pro']);
  assert.deepEqual(await cards.locator('.price').allTextContents(), ['$0 a month', '$10 a month', '$20 a month', '$50 a month']);
  // What a day holds is said at once, the rest on request.
  assert.deepEqual((await cards.nth(2).innerText()).split(/\n+/).slice(2, 4), ['About 77 short messages a day, or 6 in very long chats', '$8.60 of credit for cloud models a month']);
  await dialog.getByText('Messages a day: estimated for Example cloud model.').waitFor();
  await cards.nth(2).locator('summary').click();
  assert.deepEqual((await cards.nth(2).innerText()).split(/\n+/).slice(4), ['Example cloud model: about 2,400 short messages, or about 210 messages in very long chats, or at least 32 reports',
    'Small cloud model: about 24,000 short messages, or about 2,100 messages in very long chats', 'Pictures: at least 59', 'Models without credit: 500 messages a week, 2,000 a month', 'Subscribe to Standard']);
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); // such as back from another window: what was opened stays open
  await page.waitForTimeout(500);
  assert.equal(await cards.nth(2).locator('details').getAttribute('open'), '');
  assert.equal(await cards.nth(1).locator('details').getAttribute('open'), null);
  // The numbers follow the model that the person has chosen.
  await close();
  await model.selectOption({label: 'Small cloud model'});
  await offer.click();
  await cards.nth(2).getByText('About 774 short messages a day, or 67 in very long chats').waitFor();
  await close();
  await model.selectOption('local-model');
  await offer.click();
  await cards.nth(2).getByText('About 77 short messages a day').waitFor();
  // Dear models: less than two a day is said for a month, and nothing is made up where a day holds nothing.
  await cards.nth(2).locator('summary').click(); // closed again
  for (const [short, longest, line, open] of [[620, 40, 'About 20 short messages a day, or 40 a month in very long chats', false], [620, 0, 'About 20 short messages a day', false], [30, 0, '', true]]) {
    await close();
    await page.route('**/api/billing', async route => {
      const response = await route.fetch(), told = await response.json();
      for (const p of told.plans) Object.assign(p.enoughFor[0], {short, longest});
      await route.fulfill({response, json: told});
    }, {times: 1});
    await offer.click();
    await dialog.locator('#billing-title').waitFor();
    assert.deepEqual([await cards.nth(2).locator('p').first().textContent(), await cards.nth(2).locator('details').evaluate(d => d.open), await dialog.locator('#plans-model').isVisible()], [line, open, !open]);
  }
  await close();
  await cards.nth(2).locator('details').evaluate(d => { d.open = false; });
  await offer.click();
  await dialog.locator('#billing-title').waitFor();
  assert.deepEqual(await dialog.locator('a.primary:visible').allTextContents(), ['Subscribe to Light', 'Subscribe to Standard', 'Subscribe to Pro']);
  await shot('21-free-plan-used-up');
  await close();
  console.log('ok - the free plan is small, and its end leads to the paid plan');

  await model.selectOption({label: 'Example cloud model'});
  await page.getByText('are sent to the provider of this model. Each message uses credit.').waitFor(); // in full before the first message
  await ask();
  await page.locator('#cloud-note:not([open])').waitFor();
  await page.locator('#notice').getByText('Cloud models are part of the paid plans').waitFor();
  assert.equal(calls, 0);
  await shot('22-no-credit');
  await page.locator('#open-pictures').click();
  await page.locator('#pictures').getByText('Pictures are part of the paid plans.').waitFor();
  assert.equal(await page.locator('#picture-form').isVisible(), false);
  await shot('63-picture-free');
  await page.locator('#pictures').getByRole('button', {name: 'See the paid plans'}).click();
  await dialog.getByText('You have the free plan.').waitFor();
  await close();
  console.log('ok - without a payment the cloud model is not called');

  await offer.click();
  const link = new URL(await page.getByRole('link', {name: 'Subscribe to Standard'}).getAttribute('href'));
  await shot('23-credit');
  // To Stripe's page and back, before Stripe has reported anything; the phone has loaded the page again meanwhile.
  await page.context().route('https://buy.example/**', route => route.fulfill({contentType: 'text/html', body: 'A stand-in for the page of Stripe'}));
  const reported = dialog.getByText('Stripe has not reported a payment yet.'), seen = () => page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await seen();
  await page.waitForTimeout(300);
  assert.equal(await dialog.locator('#billing-paying').isVisible(), false); // nobody went to pay
  const [stripePage] = await Promise.all([page.context().waitForEvent('page'), page.getByRole('link', {name: 'Subscribe to Standard'}).click()]);
  await stripePage.close();
  await seen();
  await reported.waitFor();
  await shot('68-payment-awaited');
  await page.reload();
  await page.locator('#plan-open').click();
  await reported.waitFor();
  const stripe = async (type, object, created = Math.floor(Date.now() / 1000)) => {
    const body = JSON.stringify({type, livemode: false, created, data: {object}}), time = Math.floor(Date.now() / 1000);
    const {status} = await fetch(`${base}/api/webhooks/stripe`, {method: 'POST', body,
      headers: {'stripe-signature': `t=${time},v1=${createHmac('sha256', SECRET).update(`${time}.${body}`).digest('hex')}`}});
    assert.equal(status, 200);
  };
  for (const event of [
    ['charge.succeeded', {id: 'ch_1', customer: 'cus_1', status: 'succeeded', currency: 'usd', amount: 2000, amount_refunded: 0}],
    ['checkout.session.completed', {client_reference_id: link.searchParams.get('client_reference_id'), customer: 'cus_1', mode: 'subscription'}]]) {
    await stripe(...event);
  }
  await dialog.getByText('Your payment has arrived. Your credit is now $8.60.').waitFor();
  assert.deepEqual([await dialog.locator('#plans a').count(), await reported.count(), await page.locator('#notice').textContent()], [0, 0, '']);
  await shot('69-payment-arrived');
  await close();
  await page.locator('#open-billing').click();
  await dialog.getByText('You have the Standard plan').waitFor();
  assert.equal(await dialog.locator('#billing-paying').isVisible(), false); // said once
  await close();
  // The next person at the same computer is not told of it.
  const shared = await (await browser.newContext()).newPage();
  await shared.context().route('https://buy.example/**', route => route.fulfill({contentType: 'text/html', body: 'A stand-in for the page of Stripe'}));
  for (const email of ['one@example.com', 'two@example.com']) {
    if (email.startsWith('one')) await shared.goto(base);
    else await shared.locator('#auth-switch').click(); // somebody was here before
    await shared.getByLabel('Email').fill(email);
    await shared.locator('#auth-form [name=password]').fill('correct horse battery');
    await shared.locator('#auth-submit').click();
    await shared.locator('#plan-open').click();
    if (email.startsWith('one')) {
      const [paid] = await Promise.all([shared.context().waitForEvent('page'), shared.locator('#plans a').first().click()]);
      await paid.close();
      await shared.locator('#billing [data-close]').click();
      await shared.locator('#sign-out').click();
      await shared.locator('#auth-form').waitFor();
    } else {
      await shared.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
      await shared.waitForTimeout(500);
      assert.equal(await shared.locator('#billing-paying').isVisible(), false);
    }
  }
  await shared.context().close();
  db.prepare("DELETE FROM users WHERE email IN ('one@example.com','two@example.com')").run(); // the checks below expect one account
  console.log('ok - who comes back from Stripe is told that no payment is reported yet, and then that it has arrived');
  await ask();
  await page.locator('.meta').getByText('Example cloud model').waitFor();
  assert.equal(calls, 1);
  await page.waitForTimeout(500);
  assert.equal(calls, 1); // the suggestion after the answer did not use the cloud
  await page.locator('#plan').getByText('Standard plan, credit $8.5971').waitFor();
  assert.equal(await page.locator('#plan-open').isVisible(), false);
  await page.getByRole('button', {name: 'Plan', exact: true}).click();
  await page.locator('#billing-balance').getByText('$8.5971').waitFor(); // 8.60 - 900 x $1/M - 400 x $5/M
  await dialog.getByText('You have the Standard plan until').waitFor();
  assert.deepEqual([await cards.locator('h3').allTextContents(), await cards.getByRole('link').count()], [['Free', 'Light', 'Standard (your plan)', 'Pro'], 0]);
  assert.deepEqual(await dialog.locator('.actions > :visible').allTextContents(), ['Add credit', 'Manage or cancel', 'Close']); // no second subscription
  await shot('24-after-payment');
  // Extra credit: what it does not do is said next to its price, and what only subscribers-to-be need is gone.
  for (const text of ['$10.00 once adds $', 'does not extend your plan', 'It adds no messages a week or a month for models without credit.']) assert.equal(await dialog.locator('#billing-topup').getByText(text).isVisible(), true, text);
  assert.equal(await dialog.locator('#billing-before').isVisible(), false);
  await dialog.locator('#billing-topup').scrollIntoViewIfNeeded();
  await shot('24b-extra-credit');
  assert.equal(await dialog.getByText('Credit that you have used is not refunded').locator('visible=true').count(), 1);
  console.log('ok - after a payment it answers and its real cost is taken from the credit');

  await close();
  await page.getByRole('button', {name: 'Files', exact: true}).click();
  await page.locator('#files input[type=file]').setInputFiles({name: 'coffee.md', mimeType: 'text/markdown', buffer: Buffer.from('# Coffee\nDescale every 60 days.\n')});
  await page.locator('#files').getByText('coffee.md').first().waitFor();
  await page.locator('#files').getByRole('button', {name: 'Close'}).click();
  await page.getByRole('button', {name: 'New report'}).click();
  const form = page.locator('#report-form');
  await form.locator('[name=topic]').fill('How do I care for the coffee machine?');
  assert.equal(await form.locator('[name=writer]').inputValue(), 'cloud:m'); // the model chosen for the chat
  await form.getByText('are sent to the provider').waitFor();
  assert.equal(await page.locator('#report-units').isVisible(), false);
  assert.equal(await page.locator('#report-short').isVisible(), false);
  await form.getByText(/^This report costs at most \$0\.\d\d of your credit\.$/).waitFor(); // on its own line: in the list a phone cut it off
  await shot('27-cloud-report-start');
  // A file that another device adds meanwhile raises the highest cost: it is read again before anything starts.
  {
    const cost = page.locator('#report-cost'), read = await cost.textContent(), called = calls;
    const kettle = await page.evaluate(async () => (await (await fetch('/api/files?name=extra.md', {method: 'POST', body: '# Kettle\n' + 'Clean the kettle with vinegar every second week.\n'.repeat(30)})).json()).id);
    await form.getByRole('button', {name: 'Start report'}).click();
    await page.locator('#report-error').getByText('Your files have changed').waitFor();
    assert.notEqual(await cost.textContent(), read);
    assert.deepEqual([calls, await form.locator('[name=topic]').inputValue()], [called, 'How do I care for the coffee machine?']);
    await shot('27b-report-cost-changed');
    await page.evaluate(id => fetch(`/api/files/${id}`, {method: 'DELETE'}), kettle);
    assert.match(problems.pop(), /409 \(Conflict\)/); // the browser notes the refusal
  }
  await form.getByRole('button', {name: 'Start report'}).click();
  await page.locator('#report').getByText('Descale every 60 days.').waitFor();
  await page.locator('#report').getByText('AI cost taken from your credit: $0.0').waitFor();
  await page.locator('#new-chat').click();
  await page.locator('#cloud-note').waitFor();
  await page.locator('#reports button').first().click();
  await page.locator('#report').getByText('Descale every 60 days.').waitFor();
  assert.equal(await page.locator('#cloud-note').isVisible(), false); // it is about the chat
  await shot('28-cloud-report');
  await page.getByText('1 / 500 messages').waitFor(); // paid from the credit, not from the messages
  console.log('ok - a report by the cloud model shows its limit before and its cost after');

  await page.getByRole('button', {name: 'Plan', exact: true}).click();
  const rows = page.locator('#billing-history tbody tr');
  assert.equal(await rows.first().isVisible(), false);
  await dialog.getByText('Where your credit went').click();
  await rows.nth(2).waitFor();
  assert.deepEqual((await rows.allInnerTexts()).map(row => row.split('\t').slice(1).map(s => s.trim().replace(/\s*\n\s*/g, ', '))),
    [['Report, Example cloud model', '-$0.00474'], ['Chat, Example cloud model', '-$0.0029'], ['Credit from a payment', '+$8.60']]);
  await shot('29-history');
  await close();
  console.log('ok - the plan lists what the credit was used for');

  await page.getByRole('button', {name: 'New chat', exact: true}).click();
  await page.getByLabel('Message', {exact: true}).fill('List the steps');
  await page.keyboard.press('Enter');
  await page.getByRole('button', {name: 'Write the rest'}).waitFor();
  const credit = ledger.balance(db.prepare('SELECT id FROM users').get().id).availableMicroUsd;
  await page.getByRole('button', {name: 'Write the rest'}).click();
  await page.locator('.assistant li').getByText('Wait', {exact: true}).waitFor();
  assert.deepEqual(await page.locator('.assistant li').allTextContents(), ['Fill the water tank', 'Press the start button', 'Wait']);
  await page.locator('.meta').getByText('Example cloud model', {exact: false}).waitFor();
  assert.equal(await page.getByRole('button', {name: 'Write the rest'}).count(), 0);
  assert.equal(credit - ledger.balance(db.prepare('SELECT id FROM users').get().id).availableMicroUsd, 300); // 200 x $1/M + 20 x $5/M
  await shot('34-cloud-rest');
  console.log('ok - a cut off answer of the cloud model goes on at its real cost');

  await page.getByRole('button', {name: 'New chat', exact: true}).click();
  const shown = usd => page.locator('#plan').getByText(`credit $${usd.toFixed(4).replace(/0{1,2}$/, '')}`).waitFor();
  const left = ledger.balance(db.prepare('SELECT id FROM users').get().id).availableMicroUsd / 1e6;
  await shown(left);
  await page.getByLabel('Message', {exact: true}).fill('Tell me a story');
  await page.keyboard.press('Enter');
  await page.getByText('Once upon a time there was').waitFor();
  await page.getByRole('button', {name: 'Stop'}).click();
  await page.getByRole('button', {name: 'Write the rest'}).waitFor();
  await shown(left - 0.0011); // by itself, once the model has finished: 100 x $1/M + 200 x $5/M
  assert.equal(await page.getByText('dragon').count(), 0);
  await page.getByRole('button', {name: 'Plan', exact: true}).click();
  await dialog.getByText('If you stop an answer, the model finishes it unseen').scrollIntoViewIfNeeded();
  await shot('35-stopped');
  await close();
  console.log('ok - a stopped answer costs what the model really used, and the credit shown follows by itself');

  // The connection is lost in the middle of an answer, as on a phone that is put away.
  const input = page.getByLabel('Message', {exact: true}), paidBefore = ledger.balance(db.prepare('SELECT id FROM users').get().id).availableMicroUsd;
  const said = page.locator('#messages');
  await page.getByRole('button', {name: 'New chat', exact: true}).click();
  await input.fill('Tell me a long story');
  await page.keyboard.press('Enter');
  await page.getByText('Once upon a time there was').waitFor();
  await page.context().setOffline(true);
  app.closeAllConnections();
  await said.getByText('Connection lost. The answer goes on').waitFor();
  assert.equal(await page.getByText('Once upon a time there was').count(), 1, 'what was written stays on the screen');
  await shot('36-connection-lost');
  await page.context().setOffline(false);
  await page.getByText('Once upon a time there was a dragon.').waitFor();
  await page.getByRole('button', {name: 'Try again'}).waitFor();
  assert.deepEqual([await page.locator('.user').count(), await input.inputValue(), await said.getByText('Connection lost').count()], [1, '', 0]);
  // The page is closed and opened again.
  await page.getByRole('button', {name: 'New chat', exact: true}).click();
  await input.fill('Tell me about the sea');
  await page.keyboard.press('Enter');
  await page.getByText('Once upon a time there was').waitFor();
  await page.reload();
  await page.locator('#conversations').getByText('New chat').first().click();
  await page.locator('.user', {hasText: 'Tell me about the sea'}).waitFor();
  await said.getByText('The answer is still being written').waitFor();
  await shot('37-still-writing');
  await page.getByText('Once upon a time there was a dragon.').waitFor();
  assert.deepEqual([await page.locator('.user').count(), await page.locator('.assistant').count(), await page.locator('#title').innerText()], [1, 1, 'Tell me about the sea']);
  // A connection that is dead without anybody saying so, as after a change of the network.
  let streaming; const watch = (req, res) => { if (req.url.endsWith('/messages')) streaming = res; };
  app.prependListener('request', watch);
  await page.clock.install();
  await page.route('**/api/models', async route => { await new Promise(resolve => setTimeout(resolve, 700)); await route.continue(); }, {times: 1}); // the message is sent before the models are known
  await page.reload();
  await input.fill('Tell me about the hills');
  await page.keyboard.press('Enter');
  await page.getByText('Once upon a time there was').waitFor();
  streaming.write = () => true; streaming.end = () => streaming;
  await new Promise(resolve => setTimeout(resolve, 2700)); // the answer is finished, and the page knows nothing of it
  assert.equal(await page.getByText('dragon').count(), 0);
  await page.clock.fastForward(21_000);
  await page.getByText('Once upon a time there was a dragon.').waitFor();
  app.off('request', watch);
  await page.clock.resume();
  assert.equal(paidBefore - ledger.balance(db.prepare('SELECT id FROM users').get().id).availableMicroUsd, 3 * 1100, 'each is paid for once');
  // A message that never arrived is given back.
  await page.context().setOffline(true);
  await input.fill('Never sent');
  await page.keyboard.press('Enter');
  await said.getByText('Connection lost. If your message arrived').waitFor();
  await page.context().setOffline(false);
  await page.getByText('The connection was lost before your message arrived.').waitFor();
  assert.equal(await input.inputValue(), 'Never sent');
  await input.fill('');
  problems.splice(0, problems.length, ...problems.filter(p => !/ERR_INTERNET_DISCONNECTED|ERR_INCOMPLETE_CHUNKED_ENCODING|404/.test(p)));
  console.log('ok - an answer survives a lost connection and a closed page, and is paid for once');

  await page.getByRole('button', {name: 'Files', exact: true}).click();
  await page.locator('#files input[type=file]').setInputFiles({name: 'orders.csv', mimeType: 'text/csv', buffer: Buffer.from(`Order,Price\n${Array.from({length: 40}, (_, i) => `${i + 1},${i + 0.5}`).join('\n')}\n`)});
  await page.locator('#files').getByText('orders.csv').first().waitFor();
  await page.locator('#files').getByRole('button', {name: 'Close'}).click();
  await page.getByRole('button', {name: 'New chat', exact: true}).click();
  await page.getByLabel('Message', {exact: true}).fill('What is the total price of all orders?');
  await page.keyboard.press('Enter');
  assert.equal(await page.locator('.calculation .result').textContent(), '800');
  await page.locator('.meta').getByText('Example cloud model').waitFor();
  await shot('43-cloud-total');
  await page.getByRole('button', {name: 'Plan', exact: true}).click();
  await dialog.getByText('Where your credit went').click();
  await rows.first().getByText('-$0.00425').waitFor(); // the choice 100 x $1/M + 250 x $5/M, the answer 900 x $1/M + 400 x $5/M
  assert.match(await rows.first().innerText(), /Chat\s+Example cloud model/);
  await close();
  console.log('ok - without a suitable local model the cloud model prepares an exact total, and both calls are one line in the list');

  await page.getByRole('button', {name: 'New chat', exact: true}).click();
  await page.locator('#use-files').uncheck();
  assert.equal(await page.locator('#skill-note').isVisible(), false);
  await page.locator('#skill').selectOption('auto');
  const cloud = page.locator('#cloud-note'), extra = page.locator('#cloud-extra'), told = page.getByText(/A small cloud model chooses the skill first\. That costs at most \$0\.000\d more\./);
  assert.match(await extra.innerText(), /^Extra: skill choice at most \$0\.000\d\.$/);
  assert.equal(await told.isVisible(), false); // one line since the first message
  await cloud.locator('summary').focus();
  await page.keyboard.press('Enter');
  await told.waitFor();
  assert.equal(await extra.isVisible(), false); // not said twice
  await cloud.locator('summary').click();
  await page.getByLabel('Message', {exact: true}).fill('What is inflation? I am new to this.');
  await page.keyboard.press('Enter');
  await page.locator('.meta').getByText('Skill: Explain simply').waitFor();
  await shot('45-skill-chosen');
  await page.getByRole('button', {name: 'Plan', exact: true}).click();
  await dialog.getByText('Where your credit went').click();
  await rows.first().getByText('-$0.002932').waitFor(); // the choice 300 x $0.1/M + 4 x $0.5/M, the answer 900 x $1/M + 400 x $5/M
  assert.match(await rows.first().innerText(), /Chat\s+Example cloud model/);
  await close();
  await page.locator('#skill').selectOption('');
  await page.locator('#use-files').check();
  console.log('ok - a small cloud model chooses the skill, and the message says before what that costs at most');

  await page.getByRole('button', {name: 'New chat', exact: true}).click();
  await page.locator('#use-files').uncheck();
  assert.equal(await page.locator('#use-web').isChecked(), false); // it costs more, so the person decides
  assert.equal(await page.locator('#web-note').isVisible(), false);
  await page.locator('#use-web').check();
  await page.locator('#cloud-extra').getByText('web search $0.008').waitFor();
  await page.getByLabel('Message', {exact: true}).fill('When does the museum open on Sunday?');
  await page.keyboard.press('Enter');
  await page.getByText('Searching the web for “When does the museum open on Sunday?”…').waitFor();
  const found = page.getByRole('link', {name: '[1] Opening hours of the museum, www.museum.example'});
  await page.locator('.meta').getByText('Example cloud model').waitFor();
  assert.deepEqual([await found.getAttribute('href'), await found.getAttribute('rel'), searched], ['https://www.museum.example/visit/opening_hours', 'noopener noreferrer nofollow', 'When does the museum open on Sunday?']);
  await shot('44-web-answer');
  await model.selectOption('local-model');
  assert.equal(await page.locator('#use-web').isVisible(), false);
  await model.selectOption({label: 'Example cloud model'});
  await page.locator('#use-web').uncheck();
  await page.locator('#use-files').check();
  console.log('ok - an answer from the web is asked for by the person, says its price before, and links its sources');

  {
    // A search that finds nothing is not the end: one button leads on, and what was paid for is not paid for twice.
    const message = page.getByLabel('Message', {exact: true}), without = page.locator('#notice-web button'), said = page.locator('#notice'), answers = page.locator('#messages > li.assistant');
    const count = await answers.count();
    await page.locator('#use-web').check();
    empty = true;
    await message.fill('Is there a night at the museum?');
    await page.keyboard.press('Enter');
    await said.getByText('The web search for “An answer from the stand-in.” found nothing, so no answer was written.').waitFor(); // the words were written by the model
    assert.deepEqual([await message.inputValue(), await answers.count()], ['Is there a night at the museum?', count]);
    await shot('44a-web-nothing');
    await without.click();
    await page.waitForFunction(n => document.querySelectorAll('#messages > li.assistant .meta').length === n, count + 1);
    assert.deepEqual([await page.locator('#use-web').isChecked(), await without.isVisible(), await said.textContent(), await message.inputValue()], [false, false, '', '']);
    // The same for an answer that is made again: it takes the place of the old one.
    await page.locator('#use-web').check();
    await answers.last().getByRole('button', {name: 'Try again'}).click();
    await without.waitFor();
    assert.equal(await message.inputValue(), '');
    await without.click();
    await without.waitFor({state: 'hidden'});
    await page.waitForFunction(n => document.querySelectorAll('#messages > li.assistant .meta').length === n, count + 1);
    assert.equal(await page.locator('#messages > li.user').count(), count + 1);
    // The answer fails after the search.
    empty = false; down = true;
    await page.locator('#use-web').check();
    await message.fill('When does it open on Sunday?');
    await page.keyboard.press('Enter');
    await said.getByText('If you send the same message again within 10 minutes, the web search is not paid for twice.').waitFor();
    assert.equal(await without.isVisible(), false);
    down = false;
    const before = searches;
    await page.keyboard.press('Enter');
    await page.waitForFunction(n => document.querySelectorAll('#messages > li.assistant .meta').length === n, count + 2);
    await answers.last().getByRole('link', {name: '[1] Opening hours of the museum, www.museum.example'}).waitFor();
    assert.equal(searches, before);
    // On a phone, in Japanese.
    const phones = await browser.newContext({storageState: await page.context().storageState(), viewport: {width: 375, height: 740}}), phone = await phones.newPage();
    phone.on('pageerror', e => problems.push(e.message));
    await phone.addInitScript(() => localStorage.setItem('language', 'ja'));
    await phone.goto(base);
    await phone.locator('#model').selectOption({label: 'Example cloud model'});
    await phone.locator('#use-web').check();
    empty = true;
    await phone.locator('#input').fill('美術館の夜間開館はありますか');
    await phone.locator('#send').click();
    await phone.getByRole('button', {name: 'Webを使わずに回答する'}).waitFor();
    assert.match(await phone.locator('#notice').textContent(), /「美術館の夜間開館はありますか」をWebで調べましたが、何も見つからなかった/);
    assert.equal(await phone.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    if (folder) await phone.screenshot({path: `${folder}/44b-web-nothing-ja-phone.png`});
    await phones.close();
    empty = false;
    problems.splice(0, problems.length, ...problems.filter(p => !/503/.test(p)));
    console.log('ok - a web search that finds nothing leads on with one button, and a failed answer does not pay for its search twice');
  }

  assert.equal(await page.locator('#credit-low').isVisible(), false);
  const {id: user} = db.prepare('SELECT id FROM users').get();
  ledger.clawback(user, 'test:low', ledger.balance(user).availableMicroUsd - 500_000);
  await ask();
  await page.locator('#credit-low').getByText('Your credit is low: $0.49').waitFor();
  await shot('31-credit-low');
  await page.locator('#credit-low').getByRole('button', {name: 'Add credit'}).click();
  await dialog.getByRole('link', {name: 'Add credit'}).waitFor();
  await close();
  ledger.clawback(user, 'test:lower', ledger.balance(user).availableMicroUsd - 5_000);
  await ask();
  await page.locator('#notice').getByText(/This message can cost up to \$0\.01\d*, but your credit is \$0\.005\./).waitFor();
  assert.equal(await page.getByRole('button', {name: 'Add credit'}).count(), 1);
  await shot('32-too-little-credit');
  const formShort = page.locator('#report-short'), pictureShort = page.locator('#picture-short');
  await page.getByRole('button', {name: 'New report'}).click();
  await formShort.getByText(/^This report can cost up to \$0\.\d\d, but your credit is \$0\.005\.$/).waitFor();
  await form.locator('[name=topic]').fill('What I have already written');
  await form.locator('[name=writer]').selectOption(''); // the model on this computer needs no credit
  assert.equal(await formShort.isVisible(), false);
  await form.locator('[name=writer]').selectOption('cloud:m');
  const asked = page.waitForResponse(r => r.url().endsWith('/api/billing')); // before the click, or a quick answer is missed
  await form.getByRole('button', {name: 'Start report'}).click();
  await asked;
  assert.deepEqual([await formShort.isVisible(), await page.locator('#report-error').textContent(), await page.locator('#report-cost').isVisible()], [true, 'Not started yet. The reason is above.', false]);
  await shot('64-report-short');
  await page.setViewportSize({width: 375, height: 420});
  await page.evaluate(() => { document.querySelector('#report-dialog').scrollTop = 9999; });
  assert.equal(await formShort.evaluate(e => e.getBoundingClientRect().bottom < e.closest('dialog').getBoundingClientRect().top), true); // out of sight
  await form.getByRole('button', {name: 'Start report'}).press('Enter'); // the keys return to the button, but the reason stays in sight
  await page.waitForFunction(() => !document.querySelector('#report-form .primary').disabled);
  await page.waitForFunction(() => { const e = document.querySelector('#report-short'); return e.getBoundingClientRect().top >= e.closest('dialog').getBoundingClientRect().top; });
  await page.setViewportSize({width: 1280, height: 800});
  await formShort.getByRole('button', {name: 'Add credit'}).click();
  await dialog.getByRole('link', {name: 'Add credit'}).waitFor();
  // Paid on Stripe's page meanwhile; coming back is enough.
  ledger.credit(user, 'test:more', 1_000_000);
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await formShort.waitFor({state: 'hidden'});
  assert.equal(await page.locator('#report-error').textContent(), '');
  await close();
  assert.equal(await form.locator('[name=topic]').inputValue(), 'What I have already written');
  ledger.clawback(user, 'test:again', ledger.balance(user).availableMicroUsd - 5_000);
  await page.locator('#report-dialog').getByRole('button', {name: 'Close'}).click();
  await page.locator('#open-pictures').click();
  await page.locator('#pictures textarea').fill('A red kite');
  assert.equal(await pictureShort.isVisible(), false); // the page still believes in the credit from before
  await page.locator('#make-picture').click();
  await pictureShort.getByText(/^This picture can cost up to \$0\.12\d+, but your credit is \$0\.005\.$/).waitFor();
  assert.deepEqual([await page.locator('#picture-error').textContent(), await page.locator('#picture-cost').isVisible(), await page.locator('#pictures textarea').inputValue()], ['Not started yet. The reason is above.', false, 'A red kite']);
  await shot('65-picture-short');
  await pictureShort.getByRole('button', {name: 'Add credit'}).click();
  await dialog.getByRole('link', {name: 'Add credit'}).waitFor();
  await close();
  await page.locator('#pictures').getByRole('button', {name: 'Close'}).first().click();
  console.log('ok - low credit is said in time, also before a report or a picture is asked for, and what was written stays');

  await page.getByRole('button', {name: 'Account', exact: true}).click();
  const account = page.locator('#delete-account'), cancelled = account.getByLabel('I have cancelled my subscription');
  await account.getByLabel('Password').fill('correct horse battery');
  await account.getByRole('button', {name: 'Delete account'}).click();
  assert.equal(await cancelled.evaluate(box => box.validity.valueMissing), true); // the browser asks for the tick
  assert.equal(db.prepare('SELECT count(*) AS n FROM users').get().n, 1);
  await shot('33-delete-with-subscription');
  await page.getByLabel('Language').selectOption('ja');
  await page.setViewportSize({width: 375, height: 740});
  await page.locator('#cloud-note').waitFor();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await page.locator('#skill').selectOption('auto');
  await page.getByText('スキル選び 最大$0.000').waitFor();
  assert.ok((await page.locator('#cloud-note').boundingBox()).height < 80); // most of a phone is for the chat
  await shot('25-cloud-ja-mobile');
  await page.locator('#menu').click();
  await page.getByRole('button', {name: 'プラン', exact: true}).click();
  await page.locator('#billing[open]').waitFor();
  await shot('26-credit-ja-mobile');
  assert.equal(await dialog.getByRole('link', {name: '契約の確認・解約'}).isVisible(), true); // the name that the text about deleting uses
  await dialog.getByText('クレジットの使い道').click();
  await rows.nth(2).scrollIntoViewIfNeeded();
  assert.equal(await dialog.evaluate(d => d.scrollWidth <= d.clientWidth), true);
  await shot('30-history-ja-mobile');
  assert.equal(await dialog.evaluate(d => { d.scrollTop = 0; return d.scrollWidth <= d.clientWidth; }), true);
  await shot('42-plans-ja-mobile');
  // Stripe's page is not part of this: only what it reports.
  const price = unit_amount => ({id: 'sub_1', customer: 'cus_1', status: 'active', cancel_at: null, cancel_at_period_end: false, items: {data: [{current_period_end: soon, price: {currency: 'usd', unit_amount}}]}});
  const time = Math.floor(Date.now() / 1000), soon = time + 5 * 86_400;
  await stripe('customer.subscription.created', price(2000), time - 600);
  await dialog.getByText('プランは「契約の確認・解約」から変更できます。').scrollIntoViewIfNeeded();
  await shot('57-change-ja-mobile');
  await stripe('customer.subscription.updated', price(5000), time);
  await stripe('charge.succeeded', {id: 'ch_up', customer: 'cus_1', status: 'succeeded', currency: 'usd', amount: 3600, amount_captured: 3600, amount_refunded: 0, created: time});
  await page.evaluate(() => localStorage.setItem('language', 'en'));
  await page.setViewportSize({width: 1280, height: 800});
  await page.reload();
  // A week before the next payment the chat names its day and amount, until that was read.
  const day = new Intl.DateTimeFormat('en', {dateStyle: 'medium'}).format(soon * 1000), renewal = page.locator('#renewal');
  await renewal.getByText(`Your next payment of $50.00 is on ${day}.`).waitFor();
  await shot('73-renewal');
  await renewal.getByRole('button', {name: 'See your plan'}).click();
  await dialog.getByText('You have the Pro plan.', {exact: true}).waitFor();
  await dialog.getByText(`Your next payment of $50.00 is on ${day}. If you do not want it, cancel before that day under “Manage or cancel”.`).waitFor();
  await shot('74-next-payment');
  await dialog.getByRole('button', {name: 'Close'}).click();
  await page.evaluate(() => localStorage.setItem('language', 'ja'));
  await page.setViewportSize({width: 375, height: 740});
  await page.reload();
  await renewal.getByText('$50.00です。').waitFor();
  await shot('75-renewal-ja-mobile');
  await renewal.getByRole('button', {name: 'OK'}).click();
  await renewal.waitFor({state: 'hidden'});
  await page.evaluate(() => localStorage.setItem('language', 'en'));
  await page.setViewportSize({width: 1280, height: 800});
  await page.reload();
  await page.getByRole('button', {name: 'Plan', exact: true}).click();
  await dialog.getByText('Pro (your plan)').waitFor();
  assert.equal(await renewal.isVisible(), false);
  await dialog.getByText('Change your plan under “Manage or cancel”.').scrollIntoViewIfNeeded();
  await shot('58-changed');
  await page.evaluate(() => localStorage.setItem('language', 'ja'));
  await page.setViewportSize({width: 375, height: 740});
  await page.reload();
  await page.locator('#menu').click();
  await page.getByRole('button', {name: 'プラン', exact: true}).click();
  console.log('ok - a change to a larger plan reported by Stripe is shown, with what it costs said before');

  await dialog.getByRole('button', {name: '閉じる'}).click();
  await page.setViewportSize({width: 1280, height: 800});
  const pictures = page.locator('#pictures'), studio = await browser.newPage({viewport: {width: 900, height: 600}});
  await studio.setContent('<body style="margin:0;height:100vh;background:linear-gradient(#7cc5f0,#e8f6ff 60%,#6aa84f 60%)"><div style="position:absolute;left:380px;top:120px;width:130px;height:130px;background:#d33;transform:rotate(45deg)">');
  drawing = await studio.screenshot({type: 'jpeg'});
  await studio.close();
  for (const [language, width, prompt] of [['en', 1280, 'A red kite over a green field, in the style of a children’s book'], ['ja', 375, '緑の草原の上を飛ぶ赤い凧']]) {
    await page.evaluate(value => localStorage.setItem('language', value), language);
    await page.setViewportSize({width, height: 800});
    await page.reload();
    if (width < 600) await page.locator('#menu').click();
    await page.locator('#open-pictures').click();
    await pictures.locator('textarea').fill(prompt);
    const cost = 0.12 + Buffer.byteLength(prompt) * 8e-6;
    await pictures.getByText(`$${(Math.ceil(cost * 1e4) / 1e4).toFixed(4)}`).waitFor();
    await pictures.locator('select').selectOption('wide');
    await shot(`59-picture-${language}`);
    await pictures.locator('#make-picture').click();
    await pictures.getByText(language === 'en' ? 'Your picture is being made.' : '画像を作成中です。').waitFor();
    await shot(`60-picture-making-${language}`);
    const image = pictures.getByRole('img', {name: prompt});
    await image.waitFor();
    await page.waitForFunction(() => document.querySelector('#picture-list img').naturalWidth === 900);
    assert.deepEqual([drawn.prompt, drawn.size], [prompt, '1536x1024']);
    assert.match(await pictures.locator('#picture-list li').first().innerText(), /Example painter · \$0\.0512/);
    assert.equal(await pictures.locator('#make-picture').isEnabled(), true);
    await image.scrollIntoViewIfNeeded();
    await shot(`61-picture-made-${language}`);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && document.querySelector('#pictures').scrollWidth <= document.querySelector('#pictures').clientWidth), true);
  }
  const download = page.waitForEvent('download');
  await pictures.getByRole('link', {name: 'すべての画像をダウンロード（.zip）'}).click();
  const saved = await download, zip = readFileSync(await saved.path());
  assert.deepEqual([saved.suggestedFilename(), zip.subarray(0, 2).toString(), zip.includes('002 緑の草原の上を飛ぶ赤い凧.jpg'), zip.includes(drawing)], ['global-ai-platform-pictures.zip', 'PK', true, true]);
  await pictures.locator('#pictures-save').scrollIntoViewIfNeeded();
  await shot('66-pictures-save-ja');
  await pictures.locator('textarea').fill('forbidden');
  await pictures.locator('#make-picture').click();
  await pictures.getByText('提供元がこの説明文を断りました。クレジットは使っていません。').waitFor();
  await shot('62-picture-declined');
  page.once('dialog', d => d.accept());
  await pictures.getByRole('button', {name: '削除 forbidden'}).click();
  await pictures.getByText('提供元がこの説明文を断りました。').waitFor({state: 'detached'});
  assert.equal(await pictures.locator('#picture-list li').count(), 2);
  await pictures.getByRole('button', {name: '閉じる'}).first().click();
  await page.locator('#menu').click();
  await page.getByRole('button', {name: 'プラン', exact: true}).click();
  console.log('ok - a picture says before what it costs at most, appears when it is made, a declined one is free, and all can be downloaded');

  await stripe('customer.subscription.updated', {id: 'sub_1', customer: 'cus_1', status: 'active', cancel_at: null, cancel_at_period_end: true}, time + 1);
  await dialog.getByRole('button', {name: '閉じる'}).click();
  await page.reload();
  await page.locator('#menu').click();
  await page.getByRole('button', {name: 'プラン', exact: true}).click();
  await dialog.getByText('解約済みです').waitFor();
  assert.equal(await dialog.locator('#billing-next').isVisible(), false);
  await shot('34-cancelled-ja-mobile');
  await dialog.getByRole('button', {name: '閉じる'}).click();
  assert.equal(await page.locator('#cancel-first').getAttribute('hidden'), ''); // nothing to confirm any more
  assert.equal(await page.locator('#delete-account [name=cancelled]').evaluate(box => box.required), false);
  console.log('ok - a cancellation told by Stripe is shown, and no longer asked for');
  const first = await (await browser.newContext({viewport: {width: 1280, height: 800}})).newPage();
  first.setDefaultTimeout(5000);
  first.on('pageerror', e => problems.push(e.message));
  await first.goto(await listen(hosted));
  await first.getByLabel('Email').fill('hosted@example.com');
  await first.locator('#auth-form').getByLabel('Password').fill('correct horse battery');
  await first.getByRole('button', {name: 'Create account'}).click();
  await first.getByText('Answers come from a cloud model, which is part of the paid plans.').waitFor();
  assert.equal(await first.locator('#weekly-text').isVisible(), false); // no messages are promised that no model could answer
  if (folder) await first.screenshot({path: `${folder}/35-hosted-free.png`});
  await first.getByLabel('Message', {exact: true}).fill('Hello');
  await first.keyboard.press('Enter');
  await first.locator('#notice').getByText('Cloud models are part of the paid plans.', {exact: true}).waitFor();
  await first.locator('#empty-plan').click();
  await first.locator('#billing').getByText('$2.80 of credit for cloud models a month').waitFor();
  assert.equal(await first.locator('#billing').getByText('Models without credit').first().isVisible(), false);
  if (folder) await first.screenshot({path: `${folder}/36-hosted-plan.png`});
  {
    // Before anything can be bought: the monthly payment, what becomes of unused credit, and that used credit is not refunded.
    const before = first.locator('#billing-before'), texts = await before.locator('li').allInnerTexts();
    assert.deepEqual([texts.length, /until you cancel/.test(texts[0]), /stays usable, also after you cancel/.test(texts[1]), /not refunded/.test(texts[2])], [3, true, true, true]);
    assert.ok((await before.boundingBox()).y + (await before.boundingBox()).height <= (await first.locator('#plans a').first().boundingBox()).y);
    assert.equal(await first.getByText('Credit that you have used is not refunded').locator('visible=true').count(), 1);
  }
  await first.locator('#billing').getByRole('button', {name: 'Close'}).click();
  await first.evaluate(() => localStorage.setItem('language', 'ja'));
  await first.setViewportSize({width: 375, height: 740});
  await first.reload();
  await first.getByText('ご利用には有料プランが必要です').waitFor();
  assert.equal(await first.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  if (folder) await first.screenshot({path: `${folder}/37-hosted-ja-mobile.png`});
  await first.getByRole('button', {name: '有料プランを見る'}).click();
  await first.locator('#billing-before').getByText('解約するまで、毎月のお支払いが続きます').waitFor();
  assert.equal(await first.locator('#billing').evaluate(d => d.scrollWidth <= d.clientWidth), true);
  if (folder) await first.screenshot({path: `${folder}/37b-before-ja-mobile.png`});
  await first.locator('#billing').getByRole('button', {name: '閉じる'}).click();
  console.log('ok - without a local model the app says that it needs the paid plan, and promises no free messages');

  new Ledger(hostedDb).credit(hostedDb.prepare('SELECT id FROM users').get().id, 'stripe:ch_h', 1_000_000);
  await first.reload();
  await first.getByText(/先に質問 最大\$0\.00\d+/).waitFor();
  await first.getByLabel('メッセージ', {exact: true}).fill('Write a birthday card');
  await first.getByRole('button', {name: '先に質問してもらう'}).click();
  await first.getByText('クレジットを$0.000039使いました。').waitFor(); // 350 x $0.1/M + 8 x $0.5/M in two calls
  assert.equal(await first.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  if (folder) await first.screenshot({path: `${folder}/46-questions-ja-mobile.png`});
  await first.evaluate(() => localStorage.setItem('language', 'en'));
  await first.setViewportSize({width: 1280, height: 800});
  await first.reload();
  await first.getByText(/“Ask me first” at most \$0\.00\d+/).waitFor();
  if (folder) await first.screenshot({path: `${folder}/47-questions-before.png`});
  await first.getByLabel('Message', {exact: true}).fill('Write a birthday card');
  await first.getByRole('button', {name: 'Ask me first'}).click();
  await first.getByText('This took $0.000039 of your credit.').waitFor();
  await first.getByLabel('A friend').check();
  if (folder) await first.screenshot({path: `${folder}/48-questions.png`});
  await first.getByRole('button', {name: 'Send with my answers'}).click();
  await first.locator('.assistant .meta').getByText('Example cloud model').waitFor();
  assert.equal(await first.locator('.user').innerText(), 'Write a birthday card\n\n- Who is the card for? A friend');
  assert.deepEqual([await first.locator('#ask-first').isVisible(), await first.locator('#ask-note').isVisible()], [false, false]);
  // Closed before the questions are there: the credit shown follows by itself.
  await first.locator('#new-chat').click();
  const hostedCredit = () => new Ledger(hostedDb).balance(hostedDb.prepare('SELECT id FROM users').get().id), had = hostedCredit().availableMicroUsd;
  await first.getByLabel('Message', {exact: true}).fill('Write a slow card');
  await first.getByRole('button', {name: 'Ask me first'}).click();
  await first.waitForTimeout(500);
  const followed = first.waitForResponse(async r => r.url().endsWith('/api/billing') && (await r.json()).balanceMicroUsd === hostedCredit().availableMicroUsd && !hostedCredit().heldMicroUsd);
  await first.locator('#ask').getByRole('button', {name: 'Close'}).click();
  await followed;
  assert.ok(hostedCredit().availableMicroUsd < had);
  // The connection breaks while the questions are written: they appear once it is back, and are paid for once.
  const beforeLoss = hostedCredit().availableMicroUsd;
  await first.route('**/api/assist/questions', async route => {
    route.fetch().catch(() => {}); // it arrives, and nobody hears the answer
    await new Promise(resolve => setTimeout(resolve, 300));
    await first.context().setOffline(true);
    await route.abort('connectionreset');
  }, {times: 1});
  await first.getByRole('button', {name: 'Ask me first'}).click();
  await first.locator('#ask').getByText('Connection lost. This goes on as soon as you are connected again.').waitFor();
  if (folder) await first.screenshot({path: `${folder}/70-questions-lost.png`});
  await first.waitForTimeout(3000); // they are finished meanwhile
  await first.context().setOffline(false);
  await first.getByLabel('A friend').waitFor();
  await first.locator('#ask-status').getByText('This took $0.000039 of your credit.').waitFor();
  assert.equal(beforeLoss - hostedCredit().availableMicroUsd, 39);
  await first.locator('#ask').getByRole('button', {name: 'Close'}).click();
  // Chromium sends a request again by itself when the connection it was sent on is closed.
  await first.getByRole('button', {name: 'Ask me first'}).click();
  await first.waitForTimeout(500);
  hosted.closeAllConnections();
  await first.locator('#ask-status').getByText('This took $0.000039 of your credit.').waitFor();
  assert.equal(beforeLoss - hostedCredit().availableMicroUsd, 2 * 39);
  await first.locator('#ask').getByRole('button', {name: 'Close'}).click();
  problems.splice(0, problems.length, ...problems.filter(p => !/ERR_INTERNET_DISCONNECTED|ERR_CONNECTION_RESET|ERR_EMPTY_RESPONSE/.test(p)));
  await first.getByRole('button', {name: 'Skills', exact: true}).click();
  await first.getByRole('button', {name: 'New skill'}).click();
  await first.getByText(/A small cloud model reads your instructions for this\. That costs at most \$0\.00/).waitFor();
  await first.getByLabel('Instructions, in your own words').fill('Write cards in my style');
  await first.getByRole('button', {name: 'Fill in the rest for me'}).click();
  await first.getByText(/Done\. Check both fields, then save\. This took \$0\.0000\d+ of your credit\./).waitFor();
  assert.equal(await first.locator('#skill-form [name=name]').inputValue(), 'Card writing');
  if (folder) await first.screenshot({path: `${folder}/49-describe.png`});
  console.log('ok - without a local model a small cloud model asks the questions and names a skill, says what that costs, and is paid once if the connection breaks');

  await first.locator('#cancel-skill').click();
  await first.locator('#skills').getByRole('button', {name: 'Close'}).click();
  const say = async text => { await first.locator('#new-chat').click(); await first.getByLabel('Message', {exact: true}).fill(text); await first.keyboard.press('Enter'); await first.locator('.assistant .meta').waitFor(); };
  await say('I am vegan. What is tofu?');
  await first.waitForTimeout(500);
  assert.equal(await first.locator('.suggestion').count(), 0); // nobody has asked for it
  {
    // Another model looks for mistakes in an answer: its highest cost is named before, and its opinion stays with the answer.
    const dialog = first.locator('#check'), had = hostedCredit().availableMicroUsd;
    await first.getByRole('button', {name: 'Check with another model'}).click();
    await dialog.getByText(/^This check costs at most \$0\.00\d+ of your credit\.$/).waitFor();
    assert.deepEqual(await dialog.getByRole('option').allInnerTexts(), ['Small cloud model']); // not the one that wrote it
    if (folder) await first.screenshot({path: `${folder}/90-check.png`});
    await dialog.getByRole('button', {name: 'Check the answer'}).click();
    await dialog.getByText('The other model is reading the answer…').waitFor();
    const box = first.locator('.assistant .checked');
    await box.getByText('but the shop is closed on Mondays.').waitFor();
    await box.getByText('This took $0.000045 of your credit.').waitFor();
    assert.deepEqual([await dialog.isVisible(), had - hostedCredit().availableMicroUsd], [false, 45]);
    if (folder) await first.screenshot({path: `${folder}/91-checked.png`});
    await first.evaluate(() => localStorage.setItem('language', 'ja'));
    await first.setViewportSize({width: 375, height: 740});
    await first.reload();
    await first.locator('#menu').click();
    await first.locator('#conversations button').first().click();
    await box.getByText('別のモデルによる確認：Small cloud model').waitFor();
    await box.scrollIntoViewIfNeeded();
    await first.waitForTimeout(400); // the list slides away
    assert.equal(await first.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    if (folder) await first.screenshot({path: `${folder}/92-checked-ja-mobile.png`});
    await first.getByRole('button', {name: '別のAIに確かめてもらう'}).click();
    await dialog.getByText('この確認に使うクレジットは最大').waitFor();
    if (folder) await first.screenshot({path: `${folder}/93-check-ja-mobile.png`});
    // Closed while the other model reads: nothing changes on the page, and what was used is paid.
    const before = hostedCredit().availableMicroUsd;
    await dialog.getByRole('button', {name: '答えを確かめる'}).click();
    await first.waitForTimeout(300);
    await dialog.getByRole('button', {name: '閉じる'}).click();
    await first.waitForTimeout(1500);
    assert.equal(await box.locator('.hint').count(), 2); // no third line with a cost: the new opinion was not put there
    assert.deepEqual([await box.count(), hostedCredit().heldMicroUsd, hostedCredit().availableMicroUsd < before], [1, 0, true]);
    await first.evaluate(() => localStorage.setItem('language', 'en'));
    await first.setViewportSize({width: 1280, height: 800});
    await first.reload();
    await first.locator('#model').waitFor();
    console.log('ok - another model checks an answer: the highest cost is named before, the real one after, and the opinion stays with the answer');
  }
  await first.getByRole('button', {name: 'Memory', exact: true}).click();
  const chosen = first.getByLabel(/After an answer, a small cloud model suggests what to remember\. This costs at most \$0\.00\d+ each time\./);
  assert.deepEqual([await chosen.isChecked(), await first.locator('#suggest-memory').isVisible()], [false, false]);
  await chosen.check();
  await first.waitForFunction(() => !document.querySelector('#suggest-paid').disabled);
  if (folder) await first.screenshot({path: `${folder}/50-suggest-switch.png`});
  await first.locator('#memory').getByRole('button', {name: 'Close'}).click();
  await say('I am vegan. What is tempeh?');
  await first.locator('.suggestion q').getByText('I am vegan.').waitFor();
  if (folder) await first.screenshot({path: `${folder}/51-suggested.png`});
  await first.getByRole('button', {name: 'Try again'}).click();
  await first.locator('.suggestion').waitFor({state: 'detached'});
  await first.locator('.assistant .meta').waitFor();
  await first.waitForTimeout(500);
  assert.equal(await first.locator('.suggestion').count(), 0); // the same message is not read, and paid for, twice
  await first.evaluate(() => localStorage.setItem('language', 'ja'));
  await first.setViewportSize({width: 375, height: 740});
  await first.reload();
  await first.locator('#menu').click();
  await first.getByRole('button', {name: '記憶', exact: true}).click();
  await first.getByText(/小さなクラウドAIが覚える内容を提案する。費用は1回最大/).waitFor();
  assert.equal(await first.locator('#suggest-paid').isChecked(), true); // kept in the account
  if (folder) await first.screenshot({path: `${folder}/52-suggest-ja-mobile.png`});
  console.log('ok - a small cloud model suggests what to remember only after the customer has switched that on');
  await first.evaluate(() => localStorage.setItem('language', 'en'));
  await first.setViewportSize({width: 1280, height: 800});
  await first.reload();
  await first.getByRole('button', {name: 'Files', exact: true}).click();
  await first.locator('#files input[type=file]').setInputFiles({name: 'lease.md', mimeType: 'text/markdown', buffer: Buffer.from('# Lease\nReptiles and other exotic animals are forbidden.\n')});
  await first.locator('#files').getByText('Files are searched by their words and, with a cloud model, by meaning and across languages.').waitFor();
  assert.equal(await first.locator('#meaning-command').isVisible(), false);
  if (folder) await first.screenshot({path: `${folder}/53-files-meaning.png`});
  await first.locator('#files').getByRole('button', {name: 'Close'}).click();
  await first.locator('#new-chat').click();
  await first.locator('#cloud-extra').getByText(/files at most \$0\.00\d+/).waitFor();
  await first.getByLabel('Use my files').uncheck();
  assert.doesNotMatch(await first.locator('#cloud-extra').innerText(), /files/);
  await first.getByLabel('Use my files').check();
  await first.getByLabel('Message', {exact: true}).fill('Can I keep a snake?');
  await first.keyboard.press('Enter');
  await first.getByText('Looking through your files…').waitFor();
  if (folder) await first.screenshot({path: `${folder}/54-finding.png`});
  await first.locator('.assistant').getByText('lease.md').first().waitFor();
  if (folder) await first.screenshot({path: `${folder}/55-found.png`});
  await first.evaluate(() => localStorage.setItem('language', 'ja'));
  await first.setViewportSize({width: 375, height: 740});
  await first.reload();
  await first.getByText('ファイル 最大').waitFor();
  assert.equal(await first.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  if (folder) await first.screenshot({path: `${folder}/56-find-ja-mobile.png`});
  {
    // On a phone the choices around a message are open while the chat is empty, and one line that names them afterwards.
    const line = first.locator('#options-toggle'), model = first.locator('#model'), answers = first.locator('.assistant .meta');
    const told = async (open, text) => {
      await line.getByText(text, {exact: true}).waitFor();
      assert.deepEqual([await line.getAttribute('aria-expanded'), await model.isVisible(), await line.locator('span').evaluate(s => s.scrollWidth <= s.clientWidth)], [String(open), open, true]);
    };
    const say = async text => { const n = await answers.count(); await first.locator('#input').fill(text); await first.locator('#send').click(); await answers.nth(n).waitFor(); };
    await told(true, 'Example cloud model · ファイル');
    await line.click();
    await told(false, 'Example cloud model · ファイル');
    await say('Can I keep a snake?');
    await told(false, 'Example cloud model · ファイル');
    assert.ok((await first.locator('#composer').boundingBox()).height < 115);
    await line.click();
    await model.selectOption({label: 'Small cloud model'});
    await first.locator('#use-files').uncheck();
    await told(true, 'Small cloud model');
    if (folder) await first.screenshot({path: `${folder}/72-options-ja-mobile.png`});
    await say('And a cat?');
    await told(false, 'Small cloud model');
    await first.setViewportSize({width: 1280, height: 800});
    assert.deepEqual([await line.isVisible(), await model.isVisible()], [false, true]);
    await first.setViewportSize({width: 375, height: 740});
    await line.click(); await line.click(); // closed by hand, but only for this chat
    await first.locator('#menu').click();
    await first.locator('#new-chat').click();
    await told(true, 'Small cloud model');
  }
  console.log('ok - on a phone the choices around a message take one line that names them');
  {
    // The price rises while the page is open in the background.
    const dearer = first.locator('#dearer'), back = () => first.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    assert.equal(await dearer.isVisible(), false);
    hostedDb.prepare('UPDATE model_prices SET output=output/1.5, long_output=long_output/1.5').run();
    await back();
    await dearer.getByText('Small cloud modelは、前にお使いのときより値上がりしました。1回の費用が最大50%高くなります。').waitFor();
    assert.equal(await first.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    if (folder) await first.waitForTimeout(400); // the menu closes
    if (folder) await first.screenshot({path: `${folder}/76-dearer-ja-mobile.png`});
    await first.evaluate(() => localStorage.setItem('language', 'en'));
    await first.setViewportSize({width: 1280, height: 800});
    await first.reload();
    await dearer.getByText('Small cloud model has become dearer since you last used it: a message can cost up to 50% more.').waitFor();
    if (folder) await first.screenshot({path: `${folder}/77-dearer.png`});
    await dearer.getByRole('button', {name: 'OK'}).click();
    await dearer.waitFor({state: 'hidden'});
    await first.locator('#model').selectOption({label: 'Example cloud model'}); // used before, and not read of yet
    await dearer.getByText('Example cloud model has become dearer').waitFor();
    await first.locator('#model').selectOption({label: 'Small cloud model'});
    await dearer.waitFor({state: 'hidden'});
    await first.reload();
    await first.locator('#model').waitFor();
    assert.equal(await dearer.isVisible(), false);
  }
  {
    // Instructions of a project: what they cost is said while they are written, and then they are in every answer.
    const dialog = first.locator('#projects'), cost = first.locator('#project-cost');
    await first.locator('#model').selectOption({label: 'Example cloud model'});
    await first.locator('#open-projects').click();
    await dialog.getByLabel('Name of a new project').fill('Letters');
    assert.equal(await cost.innerText(), '');
    await dialog.getByLabel('Instructions for every answer (optional)').fill('Be polite and begin with the result. '.repeat(13).trim());
    await cost.getByText('Sent with every message in this project. With Example cloud model that adds about $0.0002 to each.').waitFor(); // 480 letters, $1/M
    if (folder) await first.screenshot({path: `${folder}/78-instructions.png`});
    await dialog.getByRole('button', {name: 'Create project'}).click();
    await first.getByText('Project: Letters. Its instructions apply to every answer.').waitFor();
    if (folder) await first.screenshot({path: `${folder}/79-instructions-chat.png`});
    await first.evaluate(() => localStorage.setItem('language', 'ja'));
    await first.setViewportSize({width: 375, height: 740});
    await first.reload();
    await first.getByText('プロジェクト：Letters（すべての回答に、その指示が効きます）').waitFor();
    await first.locator('#menu').click();
    await first.locator('#open-projects').click();
    await dialog.getByRole('button', {name: '編集 Letters'}).click();
    assert.match(await dialog.locator('[name=instructions]').inputValue(), /^Be polite/);
    await dialog.locator('[name=instructions]').fill('敬語で、結論から書いてください。');
    await cost.getByText('Example cloud modelでは、1回につき約').waitFor();
    assert.equal(await first.evaluate(() => document.documentElement.scrollWidth <= innerWidth && document.querySelector('#projects').scrollWidth <= document.querySelector('#projects').clientWidth), true);
    if (folder) await first.waitForTimeout(400);
    if (folder) await first.screenshot({path: `${folder}/80-instructions-ja-mobile.png`});
    await dialog.getByRole('button', {name: '保存', exact: true}).click();
    await dialog.locator('li small', {hasText: '敬語で、結論から'}).waitFor();
    assert.equal(await cost.innerText(), '');
    assert.equal(hostedDb.prepare('SELECT instructions FROM projects').get().instructions, '敬語で、結論から書いてください。');
    await dialog.locator('[data-close]:visible').click();
    await first.evaluate(() => localStorage.setItem('language', 'en'));
    await first.setViewportSize({width: 1280, height: 800});
    await first.reload();
    await first.locator('#project').selectOption({label: 'No project'});
    await first.getByText('Project: Letters').waitFor({state: 'hidden'});
    await first.locator('#model').selectOption({label: 'Small cloud model'});
    // A chat that is not kept: what stays elsewhere is said.
    await first.locator('#temporary').click();
    await first.locator('#temporary-note').getByText('Its cost stays in your list of costs, without the text. Messages still go to the provider of the cloud model').waitFor();
    // With everything that can be chosen, each button still takes one line.
    const oneLine = async language => { for (const width of [1280, 1071, 1070, 900, 800, 721]) {
      await first.setViewportSize({width, height: 800});
      assert.deepEqual(await first.evaluate(() => [document.querySelector('#use-web-label').hidden, document.querySelector('#ask-first').offsetHeight <= document.querySelector('#send').offsetHeight + 1,
        document.querySelector('#composer').scrollWidth <= document.querySelector('#composer').clientWidth, document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll('#composer select')].every(x => x.offsetWidth > 65),
        [...document.querySelectorAll('#composer :is(select, label:not(.model), button)')].filter(x => x.offsetWidth).map(x => x.getBoundingClientRect()).every((a, i, all) => all.slice(i + 1).every(b => a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top))]),
      [false, true, true, true, true], `${language} ${width}`);
      if (folder) await first.screenshot({path: `${folder}/81-temporary-cloud-${language}-${width}.png`});
    } };
    await oneLine('en');
    await first.evaluate(() => localStorage.setItem('language', 'ja'));
    await first.reload();
    await first.getByText('残さないチャットを始める').waitFor();
    await oneLine('ja');
    await first.evaluate(() => localStorage.setItem('language', 'en'));
    await first.setViewportSize({width: 1280, height: 800});
    await first.reload();
    await first.getByText('Start a temporary chat').waitFor();
  }
  {
    // A task at a set time: its highest cost is on the screen before it can be saved.
    const tasks = first.locator('#tasks'), form = tasks.locator('#task-form'), cost = form.locator('#task-cost'), error = tasks.locator('#task-error'), items = tasks.locator('#task-list li'), link = first.locator('#open-tasks');
    const rows = () => hostedDb.prepare('SELECT * FROM schedules ORDER BY created_at').all(), save = form.getByRole('button', {name: 'Save task'});
    const due = () => hostedDb.prepare('UPDATE schedules SET next_at=1, paused=NULL').run();
    const settled = async () => { for (let i = 0; i < 100 && !hostedDb.prepare("SELECT 1 FROM schedules WHERE next_at IS NOT 1 AND last_result<>'running'").get(); i++) await first.waitForTimeout(50); };
    await link.click(); // this account has credit, but has never paid
    await tasks.getByText('Tasks at a set time are part of the paid plans.').waitFor();
    assert.equal(await form.isVisible(), false);
    if (folder) await first.screenshot({path: `${folder}/90-task-no-plan.png`});
    await tasks.getByRole('button', {name: 'See the paid plans'}).click();
    await first.locator('#billing').getByRole('button', {name: 'Close'}).click();
    hostedDb.prepare("INSERT INTO payment_customers (customer_id,user_id) SELECT 'cus_first', id FROM users WHERE id=(SELECT user_id FROM projects LIMIT 1)").run();
    await first.reload();
    await first.getByText('Start a temporary chat').waitFor();
    await link.click();
    await form.getByText('Time zone: ').waitFor();
    if (folder) await first.screenshot({path: `${folder}/90-task-new.png`});
    await form.locator('[name=content]').fill('What is new at the museum?');
    await form.locator('[name=model]').selectOption({label: 'Example cloud model'});
    await cost.getByText('Each run costs at most $0.02 of your credit, so at most $0.62 a month.').waitFor();
    await form.getByLabel('Search the web').check();
    await cost.getByText('Each run costs at most $0.05 of your credit').waitFor();
    await form.locator('[name=when]').selectOption({label: 'Chosen days'});
    await save.click();
    await error.getByText('Choose at least one day.').waitFor();
    for (const day of ['Mon', 'Thu']) await form.getByRole('checkbox', {name: day}).check();
    await cost.getByText('so at most $0.50 a month').waitFor(); // each of the two comes at most five times
    await form.locator('[name=time]').fill('07:30');
    assert.equal(await error.textContent(), '');
    if (folder) await first.screenshot({path: `${folder}/91-task-form.png`});
    // Pressed before the new cost was seen: it is shown first.
    await form.locator('[name=content]').fill('What is new at the museum? Name the opening hours, too.');
    await save.click();
    await error.getByText('Check the cost above, then save.').waitFor();
    assert.deepEqual(rows(), []);
    await save.click();
    await tasks.locator('#task-saved').getByText('Saved. It runs next on ').waitFor();
    await items.getByText('Mon and Thu').or(items.getByText('Monday and Thursday at 7:30')).first().waitFor();
    assert.deepEqual(rows().map(r => [r.days, r.minutes, r.use_web, r.limit_micro_usd]), [['14', 450, 1, 50_000]]);
    await items.getByRole('button', {name: 'Pause: '}).click();
    await items.getByText('Paused.').waitFor();
    await items.getByRole('button', {name: 'Go on: '}).click();
    await items.getByText('Next run: ').waitFor();
    await items.getByRole('button', {name: 'Edit: '}).click();
    assert.deepEqual([await form.locator('[name=time]').inputValue(), await form.getByRole('checkbox', {name: 'Thu'}).isChecked(), await form.getByRole('checkbox', {name: 'Fri'}).isChecked()], ['07:30', true, false]);
    await form.locator('[name=when]').selectOption({label: 'Every day'});
    await cost.getByText('so at most $1.55 a month').waitFor();
    await save.click();
    await items.getByText('Every day at 7:30').waitFor();
    assert.deepEqual(rows().map(r => r.days), ['0123456']);
    await tasks.locator('[data-close]:visible').click();
    // It runs while the person does something else. The answer waits in the list until it is read.
    const had = await first.locator('#conversations li').count();
    due();
    await settled();
    await first.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await link.getByText('1', {exact: true}).waitFor();
    assert.equal(await link.getAttribute('aria-label'), 'Tasks, unread answers: 1');
    const chat = first.locator('#conversations .unread');
    await chat.waitFor();
    assert.equal(await first.locator('#conversations li').count(), had + 1);
    assert.match(await chat.innerText(), /^New:\sWhat is new at the museum\? Name the opening hours, too\.\s+[A-Z][a-z]{2} \d+, \d{4}$/);
    if (folder) await first.screenshot({path: `${folder}/92-task-unread.png`});
    await link.click();
    if (folder) await first.screenshot({path: `${folder}/93-task-list.png`});
    await items.getByRole('button', {name: 'Read the new answer: '}).click();
    await first.locator('#messages').getByText('An answer from the stand-in.').waitFor();
    await link.locator('.badge').waitFor({state: 'detached'});
    assert.equal(await chat.count(), 0);
    // It stops by itself: said until it was read, and the new limit is one click away.
    hostedDb.prepare('UPDATE schedules SET limit_micro_usd=10000').run();
    due();
    await settled();
    await first.reload();
    const stopped = first.locator('#tasks-paused');
    await stopped.getByText('no longer runs. Paused, because a run can now cost more than the limit you saved.').waitFor();
    if (folder) await first.screenshot({path: `${folder}/94-task-stopped.png`});
    await first.setViewportSize({width: 800, height: 800});
    if (folder) await first.screenshot({path: `${folder}/94-task-stopped-800.png`});
    await first.setViewportSize({width: 1280, height: 800});
    await stopped.getByRole('button', {name: 'See your tasks'}).click();
    assert.equal(await items.getByRole('button', {name: 'Go on: '}).count(), 0);
    await items.getByRole('button', {name: 'Edit: '}).click();
    await cost.getByText('Each run costs at most $0.05').waitFor();
    // Lost on the way: it is not saved twice.
    let lost = false;
    await first.route('**/api/tasks', async route => { if (route.request().method() !== 'POST' || lost) return route.continue(); lost = true; await route.fetch(); await route.abort(); });
    await save.click();
    await items.getByText('Next run: ').waitFor();
    await items.getByRole('button', {name: 'Open the last answer: '}).waitFor(); // also after the change
    await first.unroute('**/api/tasks');
    assert.equal(rows().length, 1);
    problems.splice(0, problems.length, ...problems.filter(p => !/ERR_FAILED/.test(p)));
    await tasks.locator('[data-close]:visible').click();
    assert.equal(await stopped.isVisible(), false);
    // Changed meanwhile in the price: the new one has to be read first.
    await link.click();
    await tasks.locator('#new-task').click();
    await form.locator('[name=content]').fill('News');
    await form.locator('[name=model]').selectOption({label: 'Example cloud model'});
    await cost.getByText('$0.62 a month').waitFor();
    await first.route('**/api/tasks', route => route.request().method() === 'POST' ? route.fulfill({status: 409, json: {error: 'price_changed', limitMicroUsd: 90_000}}) : route.continue());
    await save.click();
    await error.getByText('The cost has changed.').waitFor();
    await cost.getByText('at most $0.09 of your credit').waitFor();
    await first.unroute('**/api/tasks');
    await link.evaluate(() => localStorage.setItem('language', 'ja'));
    await first.setViewportSize({width: 375, height: 740});
    await first.reload();
    await first.locator('#menu').click();
    await link.click();
    await items.getByText('毎日 7:30').waitFor();
    if (folder) await first.screenshot({path: `${folder}/95-task-ja-mobile.png`});
    await tasks.locator('#new-task').click();
    await form.locator('[name=when]').selectOption({label: '曜日を選ぶ'});
    await form.locator('[name=content]').fill('今週の展覧会を教えて');
    await form.getByRole('checkbox', {name: '月'}).check();
    await cost.getByText('1回につき最大').waitFor();
    if (folder) await form.screenshot({path: `${folder}/96-task-ja-form.png`});
    assert.equal(await tasks.evaluate(node => node.scrollWidth <= node.clientWidth), true);
    await tasks.locator('#cancel-task').click();
    first.once('dialog', dialog => dialog.accept());
    await items.getByRole('button', {name: '削除: '}).click();
    await items.waitFor({state: 'detached'});
    assert.deepEqual(rows(), []);
    await tasks.getByRole('button', {name: '閉じる'}).first().click();
    await first.evaluate(() => localStorage.setItem('language', 'en'));
    await first.setViewportSize({width: 1280, height: 800});
    await first.reload();
    await first.getByText('Start a temporary chat').waitFor();
    // Where the credit went names it.
    await first.locator('#open-billing').click();
    await first.locator('#billing-history summary').click();
    await first.locator('#billing-history').getByText('Task at a set time').first().waitFor();
    await first.locator('#billing').getByRole('button', {name: 'Close'}).click();
  }
  console.log('ok - a task at a set time says its highest cost, runs unseen, waits to be read, and says why it stopped');
  console.log('ok - the instructions of a project say what they cost, and can be changed');
  console.log('ok - a model that has become dearer says so before the next message, until it was read');
  console.log('ok - without a local model a small cloud model finds a passage that shares no word with the question');
  const visitor = await (await browser.newContext({viewport: {width: 1280, height: 800}})).newPage(), before = calls;
  visitor.setDefaultTimeout(5000);
  visitor.on('pageerror', e => problems.push(e.message));
  const look = name => folder && visitor.screenshot({path: `${folder}/${name}.png`});
  withTrial.listen(port, '127.0.0.1');
  await once(withTrial, 'listening');
  await visitor.goto(service);
  const noOperatorTexts = async () => assert.doesNotMatch(await visitor.locator('body').innerText(), /ollama|npm |this computer|the computer that runs/i);
  // A visitor reads what can be tried and what it costs before giving an address; who comes back only signs in.
  await visitor.locator('#offer').getByText('Try it free: about 2 short messages, no card needed.').waitFor();
  await visitor.locator('#offer').getByText('Plans from $10 a month.').waitFor();
  await look('71-visitor');
  await visitor.getByRole('button', {name: 'I already have an account'}).click();
  assert.equal(await visitor.locator('#offer').isVisible(), false);
  await visitor.getByRole('button', {name: 'Create an account'}).click();
  assert.equal(await visitor.locator('#offer').isVisible(), true);
  await visitor.getByLabel('Email').fill('trial@example.com');
  await visitor.locator('#auth-form').getByLabel('Password').fill('correct horse battery');
  await visitor.getByRole('button', {name: 'Create account'}).click();
  await visitor.getByText('You can try it free, with about 2 short messages.').waitFor();
  assert.equal(await visitor.locator('#empty-plan').isVisible(), false);
  await look('38-trial');
  const plan = visitor.locator('#billing');
  await visitor.locator('#plan-open').click();
  await plan.getByText('You can try the cloud models free, once, with $0.02 of credit.').waitFor();
  await look('39-trial-plan');
  await plan.getByRole('button', {name: 'Close'}).click();
  await visitor.locator('#file-input').setInputFiles({name: 'coffee.md', mimeType: 'text/markdown', buffer: Buffer.from('# Coffee\nDescale every 60 days.\n')});
  await visitor.locator('#use-files-label').waitFor();
  await visitor.locator('#open-files').click();
  await visitor.locator('#files details').evaluate(d => { d.open = true; });
  await visitor.locator('#files').getByText('on the server of this service').waitFor();
  await noOperatorTexts();
  await visitor.locator('#files').getByRole('button', {name: 'Close'}).click();
  await visitor.locator('#new-report').click();
  await visitor.locator('#report-short').getByText(/^This report can cost up to \$0\.\d\d, but your free trial has \$0\.02 left\.$/).waitFor(); // before a word is written
  // Pressed all the same: the answer stands where the person looks.
  await visitor.locator('#report-form [name=topic]').fill('Coffee');
  await visitor.locator('#report-form').getByRole('button', {name: 'Start report'}).click();
  await visitor.locator('#report-error').getByText('Not started yet. The reason is above.').waitFor();
  await noOperatorTexts();
  await look('38b-trial-report');
  await visitor.locator('#report-short').getByRole('button', {name: 'See the paid plans'}).click();
  await plan.getByRole('link', {name: 'Subscribe to Light'}).waitFor();
  await plan.getByRole('button', {name: 'Close'}).click();
  await visitor.locator('#report-dialog').getByRole('button', {name: 'Close'}).click();
  await visitor.locator('#use-files').uncheck();
  await visitor.getByLabel('Message', {exact: true}).fill('Please have this declined');
  await visitor.keyboard.press('Enter');
  await visitor.getByText('declined this message, so there is no answer. No credit was used.').waitFor();
  assert.equal(await visitor.getByLabel('Message', {exact: true}).inputValue(), 'Please have this declined'); // to be changed and sent again
  await visitor.getByText('Free trial, credit $0.02').waitFor();
  assert.deepEqual([await visitor.locator('#conversations li').count(), await visitor.locator('#title').innerText(), await visitor.locator('#delete-chat').isVisible()], [0, 'New chat', false]); // no empty chat is left behind
  await look('39b-declined');
  await visitor.evaluate(() => localStorage.setItem('language', 'ja'));
  await visitor.reload();
  await visitor.getByLabel('メッセージ', {exact: true}).fill('Please have this declined');
  await visitor.keyboard.press('Enter');
  await visitor.getByText('クレジットは使っていません').waitFor();
  await look('39c-declined-ja');
  await visitor.evaluate(() => localStorage.setItem('language', 'en'));
  await visitor.reload();
  console.log('ok - a message that the provider declines costs nothing, says so and can be changed');
  for (let sent = 1; sent <= 4; sent++) {
    await visitor.getByLabel('Message', {exact: true}).fill('Hello');
    await visitor.keyboard.press('Enter');
    await visitor.getByText(`Free trial, credit $${(0.02 - sent * 0.0029).toFixed(4)}`).waitFor();
  }
  await visitor.getByLabel('Message', {exact: true}).fill('Hello');
  await visitor.keyboard.press('Enter');
  await visitor.getByText('What is left of your free trial is not enough for this.').waitFor();
  assert.equal(calls - before, 6); // two were declined, and the last was not sent
  await look('40-trial-used');
  await visitor.locator('#notice-plan button').click();
  await plan.getByText('Where your credit went').click();
  await plan.getByRole('cell', {name: 'Free trial', exact: true}).waitFor();
  await plan.getByRole('button', {name: 'Close'}).click();
  await visitor.evaluate(() => localStorage.setItem('language', 'ja'));
  await visitor.setViewportSize({width: 375, height: 740});
  await visitor.reload();
  await visitor.getByText('無料のお試しは終わりました').waitFor();
  assert.equal(await visitor.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await look('41-trial-ja-mobile');
  console.log('ok - a free trial says what it is enough for, starts by itself and ends at the paid plan');

  {
    // The connection breaks after a picture or a report was asked for: it is made once and paid for once.
    const payer = db.prepare('SELECT id FROM users').get().id, credit = () => ledger.balance(payer).availableMicroUsd, offline = value => page.context().setOffline(value);
    const made = table => db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n, hadPictures = made('pictures'), hadReports = made('reports');
    ledger.credit(payer, 'stripe:ch_more', 2_000_000);
    await page.evaluate(() => localStorage.setItem('language', 'en'));
    await page.setViewportSize({width: 1280, height: 800});
    await page.reload();
    await page.locator('#open-pictures').click();
    let late = null;
    /** The request arrives, or not, and its answer never does. */
    const cutOff = (path, arrives = true) => page.route(path, async route => {
      if (route.request().method() !== 'POST') return route.fallback();
      if (arrives) await route.fetch(); else late = route.request().postData();
      await offline(true);
      await route.abort('connectionreset');
    });
    const paintings = page.locator('#picture-list li'), full = credit();
    await cutOff('**/api/pictures', false);
    await pictures.locator('textarea').fill('A paper boat');
    await pictures.locator('#make-picture').click();
    await pictures.getByText('this page checks whether your request arrived').waitFor();
    await shot('67-picture-lost');
    await page.waitForTimeout(2500); // longer than until the first look
    await page.unrouteAll();
    await offline(false);
    await pictures.getByText('The connection was lost before your request arrived. Send it again.').waitFor();
    assert.deepEqual([made('pictures') - hadPictures, await pictures.locator('textarea').inputValue()], [0, 'A paper boat']);
    await page.evaluate(body => fetch('/api/pictures', {method: 'POST', body, headers: {'content-type': 'application/json'}}), late); // it was only slow
    await cutOff('**/api/pictures');
    await pictures.locator('#make-picture').click();
    await pictures.getByText('this page checks whether your request arrived').waitFor();
    await page.unrouteAll();
    await offline(false);
    await pictures.getByRole('img', {name: 'A paper boat'}).waitFor();
    assert.deepEqual([made('pictures') - hadPictures, full - credit(), await pictures.locator('textarea').inputValue(), await pictures.locator('#picture-error').textContent()], [1, 51_160, '', '']);
    // Lost while it is being made.
    await pictures.locator('textarea').fill('A paper plane');
    await pictures.locator('#make-picture').click();
    await paintings.first().getByText('Being made…').waitFor();
    await offline(true);
    await page.waitForTimeout(2500);
    await offline(false);
    await pictures.getByRole('img', {name: 'A paper plane'}).waitFor();
    await pictures.getByRole('button', {name: 'Close'}).first().click();
    await cutOff('**/api/reports');
    await page.locator('#new-report').click();
    await form.locator('[name=topic]').fill('Everything about the machine');
    await form.locator('[name=writer]').selectOption('cloud:m');
    await form.getByRole('button', {name: 'Start report'}).click();
    await form.getByText('this page checks whether your request arrived').waitFor();
    assert.equal(await form.getByRole('button', {name: 'Start report'}).isEnabled(), false);
    await page.unrouteAll();
    await offline(false);
    await page.locator('#report h2').first().waitFor();
    assert.deepEqual([made('reports') - hadReports, await form.isVisible()], [1, false]);
    problems.splice(0, problems.length, ...problems.filter(p => !/ERR_INTERNET_DISCONNECTED|ERR_CONNECTION_RESET/.test(p)));
    console.log('ok - a picture and a report are made and paid for once, however the connection breaks');
  }
  {
    // Somebody who has used the service for a long time.
    const {id: user} = db.prepare('SELECT id FROM users WHERE email=?').get(await page.locator('#email').textContent());
    const chat = db.prepare('INSERT INTO conversations (id,user_id,title,created_at,updated_at) VALUES (?,?,?,?,?)');
    const report = db.prepare("INSERT INTO reports (id,user_id,topic,model,state,error,created_at,finished_at) VALUES (?,?,?,'m','failed','cancelled',?,?)");
    for (let i = 1; i <= 230; i++) chat.run(crypto.randomUUID(), user, `Heron ${i}`, i, i);
    for (let i = 1; i <= 110; i++) report.run(crypto.randomUUID(), user, `Old report ${i}`, i, i);
    await page.setViewportSize({width: 1100, height: 800});
    await page.reload();
    const chats = page.locator('#conversations button'), reports = page.locator('#reports button'), focused = () => page.evaluate(() => document.activeElement.textContent);
    await chats.first().waitFor();
    assert.deepEqual([await reports.count(), await chats.count()], [3, 200]);
    assert.ok((await chats.first().boundingBox()).y < 500, 'the chats are not buried under the reports');
    await shot('64-long-used');
    await page.locator('#more-chats').waitFor();
    await page.locator('#search').fill('heron 230');
    await page.getByText('1 chat found').waitFor();
    assert.equal(await page.locator('#more-chats').isVisible(), false, 'not below what a search found');
    await page.locator('#search').fill('');
    await page.locator('#more-chats').waitFor();
    const next = page.locator('#conversations li').nth(200);
    await page.locator('#more-chats').click();
    await next.waitFor();
    assert.equal(await focused(), await next.textContent());
    assert.equal(await page.locator('#more-chats').isVisible(), false);
    await chats.getByText('Heron 1', {exact: true}).waitFor();
    await page.locator('#more-reports').click();
    await reports.nth(102).waitFor();
    assert.equal(await focused(), await reports.nth(3).textContent());
    await page.locator('#more-reports').click();
    await reports.getByText('Old report 1', {exact: true}).waitFor();
    assert.equal(await page.locator('#more-reports').isVisible(), false);
    await page.locator('#search').fill('heron');
    await page.locator('#search-status').getByText('Only the newest').waitFor();
    assert.equal(await page.locator('#search-status').textContent(), 'Only the newest are shown. Add a word to find older ones.');
    console.log('ok - every chat and report can be reached after years of use');

    // The search finds reports as well, by what they say.
    const say = text => JSON.stringify({title: 'Garden', sections: [{heading: 'Trees', claims: [{text, sources: [1]}], rejected: [], replaced: []}], sources: [{name: 'a.md', startLine: 1, endLine: 2}], stats: {modelCalls: 1}});
    for (let i = 1; i <= 5; i++) db.prepare("UPDATE reports SET state='done', error=NULL, result=? WHERE topic=?").run(say(`The walnut tree is ${i} metres high.`), `Old report ${i}`);
    db.prepare("INSERT INTO messages (conversation_id,role,content,created_at) SELECT id,'user','Can I eat a walnut?',1 FROM conversations WHERE title='Heron 7'").run();
    const nav = page.locator('#sidebar nav'), status = page.locator('#search-status');
    await nav.evaluate(x => { x.scrollTop = 2000; });
    await page.locator('#search').fill('walnut');
    await status.getByText('1 chat and 5 reports found').waitFor();
    assert.deepEqual([await reports.count(), await chats.count(), await nav.evaluate(x => x.scrollTop)], [3, 1, 0]);
    assert.match(await reports.first().textContent(), /^Old report 5.*The walnut tree is 5 metres high\.$/);
    await shot('65-search-reports');
    await page.locator('#more-reports').click();
    assert.equal(await reports.count(), 5);
    assert.equal(await page.locator('#more-reports').isVisible(), false);
    page.once('dialog', dialog => dialog.accept());
    await reports.first().click();
    await page.locator('#report').getByText('The walnut tree is 5 metres high.').waitFor();
    await page.locator('#delete-chat').click();
    await reports.nth(4).waitFor({state: 'detached'});
    assert.equal(await reports.getByText('Old report 5', {exact: true}).count(), 0, 'a deleted one leaves the list of the search');
    await page.locator('#search').fill('walnut 2');
    await status.getByText('1 report found').waitFor();
    await page.locator('#search').fill('walnut zebra');
    await status.getByText('No chat or report has all of these words.').waitFor();
    assert.equal(await reports.count(), 0);
    await page.locator('#search').fill('');
    await reports.nth(100).waitFor();

    // Many files are found by their name.
    await page.locator('#open-files').click();
    await page.locator('#file-list li').first().waitFor();
    const names = page.locator('#file-list li:visible'), wanted = page.locator('#file-search');
    assert.equal(await wanted.isVisible(), false, 'a few files need no search');
    const had = await names.count();
    await page.evaluate(async () => { for (let i = 1; i <= 12; i++) await fetch(`/api/files?name=Bill ${i} Heron.md`, {method: 'POST', body: `Bill ${i}`}); });
    await page.locator('#files').getByRole('button', {name: 'Close'}).click();
    await page.locator('#open-files').click();
    await wanted.fill('heron 12');
    await page.getByText(`1 of ${had + 12} files shown`).waitFor();
    assert.match(await names.first().textContent(), /Bill 12 Heron/);
    await shot('66-search-files');
    await page.locator('#file-input').setInputFiles({name: 'New one.md', mimeType: 'text/markdown', buffer: Buffer.from('New')});
    await page.locator('#file-list').getByText('New one.md').waitFor();
    assert.deepEqual([await wanted.inputValue(), await names.count()], ['', had + 13], 'an added file is not hidden');
    console.log('ok - reports are found by what they say, and files by their name');
  }
  {
    // Somebody who works with the keys keeps the place when a window, a line or the menu goes away.
    const at = () => page.evaluate(() => { const a = document.activeElement; return a.id || a.textContent.trim(); }), press = key => page.keyboard.press(key);
    const tabTo = async (selector, key = 'Tab') => {
      for (let i = 0; i < 90; i++) { if (await page.evaluate(s => document.activeElement.matches(s), selector)) return; await press(key); }
      assert.fail(`the keys do not reach ${selector}, they are at ${await at()}`);
    };
    const settled = async (wanted, why) => { await page.waitForFunction(w => { const a = document.activeElement; return (a.id || a.textContent.trim()) === w; }, wanted, {timeout: 3000}).catch(async () => assert.equal(await at(), wanted, why)); };
    await page.setViewportSize({width: 1280, height: 800});
    await page.reload();
    await page.locator('#conversations li').nth(20).waitFor();
    await page.locator('#new-chat').focus();
    await tabTo('#skip-list');
    await shot('67-skip-list');
    await press('Enter'); // not through 200 chats
    await tabTo('#open-files');
    await press('Enter');
    const lines = page.locator('#file-list li'), last = lines.last(), all = await lines.first().waitFor().then(() => lines.count());
    await tabTo('#file-list li:nth-child(2) button:last-of-type');
    const label = await at(), next = await lines.nth(2).getByRole('button').last().textContent();
    assert.match(label, /^Delete/);
    page.once('dialog', dialog => dialog.accept());
    await press('Enter');
    await lines.nth(all - 1).waitFor({state: 'detached'});
    await settled(next, 'the same button of the line that has taken the place');
    await press('Escape');
    await settled('open-files');
    await page.locator('#conversations button').first().focus();
    await press('Enter');
    await page.locator('#delete-chat').waitFor();
    await tabTo('#delete-chat', 'Shift+Tab');
    page.once('dialog', dialog => dialog.accept());
    await press('Enter');
    await settled('input', 'a deleted chat');
    // With a mouse nothing is moved: on a phone it would open the keyboard.
    await page.locator('#conversations button').first().click();
    page.once('dialog', dialog => dialog.accept());
    await page.locator('#delete-chat').click();
    await page.locator('#delete-chat').waitFor({state: 'hidden'});
    await page.setViewportSize({width: 375, height: 740});
    await page.locator('#menu').click();
    await page.locator('#open-memory').click();
    await page.locator('#memory').getByRole('button', {name: 'Close'}).click();
    assert.notEqual(await at(), 'menu', 'not after a tap');
    await page.locator('#menu').focus();
    for (const id of ['open-files', 'open-account', 'open-projects']) {
      await press('Enter');
      await tabTo('#skip-list');
      await press('Enter');
      await tabTo(`#${id}`);
      await press('Enter');
      await page.locator('dialog[open]').waitFor();
      await press('Escape');
      await settled('menu', `after ${id} on a phone`);
    }
    console.log('ok - the keys keep their place when a window closes or a line is deleted');

    // Enlarged to 200% or 400%, on a phone on its side, or with large letters set in the browser, everything can still be reached.
    const usable = async (page, name) => {
      const narrow = await page.locator('#menu').isVisible();
      if (narrow) { await page.locator('#menu').click(); await page.waitForTimeout(300); }
      const list = await page.locator('#sidebar nav').boundingBox();
      assert.ok(list.height >= 100, `${name}: the list of chats is ${list.height} px high`);
      const [height, wanted] = await page.locator('#search').evaluate(e => [e.offsetHeight, parseFloat(getComputedStyle(e).fontSize) * 1.9]);
      assert.ok(height >= wanted, `${name}: the search is ${height} px high`);
      for (const start of ['#new-chat', '#conversations button']) {
        if (await page.locator('#menu').isVisible() && !await page.locator('#new-chat').isVisible()) await page.locator('#menu').click();
        await page.locator(start).first().click({timeout: 3000});
        await page.waitForTimeout(300);
        const seen = await page.evaluate(() => {
          const box = id => document.getElementById(id).getBoundingClientRect(), chat = document.getElementById('chat');
          chat.scrollTop = chat.scrollHeight;
          const row = box('send'), field = box('input');
          return {messages: box('scroll').height, below: Math.round(row.bottom - innerHeight), covered: Math.round(Math.min(field.bottom - row.top, field.right - row.left)), cut: ['composer', 'cloud-note'].some(id => document.getElementById(id).scrollHeight > document.getElementById(id).clientHeight + 1), wide: document.documentElement.scrollWidth - innerWidth};
        });
        assert.ok(seen.messages >= 100 && seen.below <= 0 && seen.covered <= 0 && !seen.cut && seen.wide <= 0, `${name}: ${JSON.stringify(seen)}`);
      }
      if (folder) await page.screenshot({path: `${folder}/67-${name}.png`});
    };
    for (const [name, width, height] of [['zoom-200', 640, 360], ['zoom-400', 320, 256], ['phone-on-its-side', 844, 390]]) {
      await page.setViewportSize({width, height});
      await page.reload();
      await page.locator('#input').waitFor();
      await usable(page, name);
    }
    const large = await chromium.launch({args: ['--blink-settings=defaultFontSize=32']});
    try {
      const reader = await (await large.newContext({storageState: await page.context().storageState()})).newPage();
      for (const [name, width, height] of [['large-letters', 1280, 800], ['large-letters-phone', 375, 740]]) {
        await reader.setViewportSize({width, height});
        await reader.goto(base);
        await reader.locator('#input').waitFor();
        assert.equal(await reader.evaluate(() => getComputedStyle(document.body).fontSize), '32px', 'the size that the browser is set to');
        assert.equal(await reader.locator('#menu').isVisible(), true, 'the lines are too narrow next to the menu');
        await usable(reader, name);
      }
    } finally { await large.close(); }
    await page.setViewportSize({width: 1280, height: 800});
    console.log('ok - enlarged, on a low screen and with large letters, everything can be reached');
  }
  {
    // A phone on a slow line: something is seen at once, the program is loaded only once, and a file says how far it is.
    const phones = await browser.newContext({storageState: await page.context().storageState(), viewport: {width: 375, height: 740}}), phone = await phones.newPage(), line = await phones.newCDPSession(phone);
    phone.on('pageerror', e => problems.push(e.message));
    let answer;
    const held = new Promise(resolve => { answer = resolve; });
    await phone.route('**/api/me', async route => { await held; await route.continue(); });
    await phone.goto(base);
    await phone.getByText('Opening…').waitFor();
    assert.equal(await phone.getByText('This takes longer than usual.').isVisible(), false, 'not at once');
    if (folder) await phone.screenshot({path: `${folder}/68-opening.png`});
    answer();
    await phone.locator('#input').waitFor();
    assert.equal(await phone.getByText('Opening…').isVisible(), false);
    await phone.unroute('**/api/me');
    await phone.goto(base);
    await phone.goto(base);
    await phone.locator('#input').waitFor();
    const loaded = await phone.evaluate(() => performance.getEntriesByType('resource').filter(e => /\.(js|css)\?v=/.test(e.name)).map(e => e.transferSize));
    assert.deepEqual(loaded, [0, 0, 0, 0, 0, 0], 'the program comes from the memory of the browser');
    await line.send('Network.enable');
    await line.send('Network.emulateNetworkConditions', {offline: false, latency: 100, downloadThroughput: 200_000, uploadThroughput: 200_000});
    await phone.locator('#menu').click();
    await phone.locator('#open-files').click();
    await phone.locator('#file-input').setInputFiles({name: 'Long.md', mimeType: 'text/markdown', buffer: Buffer.from('The river is wide.\n'.repeat(40_000))});
    await phone.getByText(/^Sending “Long\.md”: [3-9]0%$/).waitFor();
    if (folder) await phone.screenshot({path: `${folder}/69-sending.png`});
    await phone.locator('#file-list').getByText('Long.md').waitFor();
    assert.equal(await phone.locator('#files-status').textContent(), '');
    await phone.close();
    console.log('ok - on a slow line the page says that it opens, is loaded once, and a file says how far it is');
  }
  {
    // Photos from a phone: made smaller and turned upright before they are sent, all with the same name, over a line that breaks.
    const phones = await browser.newContext({storageState: await page.context().storageState(), viewport: {width: 375, height: 740}}), phone = await phones.newPage(), sent = [];
    phone.on('pageerror', e => problems.push(e.message));
    phone.setDefaultTimeout(8000);
    const lines = phone.locator('#file-list li'), status = phone.locator('#files-status'), wrong = phone.locator('#files-error');
    let breaks = [];
    await phone.route('**/api/files?*', async route => {
      if (route.request().method() !== 'POST') return route.continue();
      sent.push(route.request().postDataBuffer());
      const how = breaks.shift();
      if (how === 'after it arrived') await route.fetch();
      return how ? route.abort() : route.continue();
    });
    await phone.goto(base);
    await phone.locator('#menu').click();
    await phone.locator('#open-files').click();
    await lines.first().waitFor();
    const before = await lines.count();
    const photo = async (text, width, height) => Buffer.from(await phone.evaluate(async ([text, width, height]) => {
      const canvas = Object.assign(document.createElement('canvas'), {width, height}), draw = canvas.getContext('2d');
      draw.fillStyle = 'white'; draw.fillRect(0, 0, width, height);
      draw.fillStyle = 'black'; draw.font = '90px sans-serif'; draw.fillText(text, 200, 400);
      return canvas.toDataURL('image/jpeg', 0.95).split(',')[1];
    }, [text, width, height]), 'base64');
    const onItsSide = jpeg => { // the note of a camera that was held upright (EXIF, orientation 6)
      const note = Buffer.from('457869660000' + '4d4d002a00000008' + '0001' + '0112000300000001' + '00060000' + '00000000', 'hex'), head = Buffer.from([0xff, 0xe1, 0, note.length + 2]);
      return Buffer.concat([jpeg.subarray(0, 2), head, note, jpeg.subarray(2)]);
    };
    const sizeOf = jpeg => phone.evaluate(async data => { const b = await createImageBitmap(new Blob([Uint8Array.from(atob(data), c => c.charCodeAt(0))])); return [b.width, b.height]; }, jpeg.toString('base64'));
    const choose = (name, buffer, mimeType = 'image/jpeg') => phone.locator('#file-input').setInputFiles({name, mimeType, buffer});
    const large = onItsSide(await photo('Rent 940', 4032, 3024));
    await choose('image.jpg', large);
    await lines.filter({hasText: 'image.jpg'}).waitFor();
    assert.ok(sent[0].length < large.length, `${sent[0].length} of ${large.length} bytes`);
    assert.deepEqual(await sizeOf(sent[0]), [2449, 3266], 'upright, and 8 million pixels');
    assert.equal(sent[0].includes('Exif'), false, 'nor where it was taken');
    const small = await photo('Rent 950', 1200, 900);
    await choose('image.jpg', small);
    await lines.filter({hasText: 'image (2).jpg'}).waitFor();
    assert.ok(sent[1].equals(small), 'a small one stays as it is');
    await choose('image.jpg', small);
    await wrong.getByText('image.jpg: a file with this name is already here.').waitFor();
    assert.equal(await lines.count(), before + 2, 'the same photo is not added twice');
    // The line breaks before the file has arrived, and then before the answer has.
    breaks = ['before', 'after it arrived'];
    await choose('image.jpg', await photo('Rent 960', 1200, 900));
    await status.getByText('Connection lost. “image.jpg” is sent again as soon as you are connected.').waitFor();
    const inSight = async line => assert.equal(await line.evaluate(e => { const r = e.getBoundingClientRect(); return document.elementFromPoint(r.left + 5, r.top + 5) === e; }), true, 'below a long list');
    await inSight(status);
    if (folder) await phone.screenshot({path: `${folder}/70-sent-again.png`});
    await lines.filter({hasText: 'image (3).jpg'}).waitFor();
    assert.deepEqual([sent.length, await lines.count(), await wrong.textContent()], [6, before + 3, '']);
    await choose('IMG_0001.HEIC', Buffer.alloc(3_000_000, 1), 'image/heic');
    await wrong.getByText('IMG_0001.HEIC: this browser cannot open photos in the format HEIC.').waitFor();
    await inSight(wrong);
    if (folder) await phone.screenshot({path: `${folder}/71-heic.png`});
    assert.equal(sent.length, 6);
    problems.splice(0, problems.length, ...problems.filter(p => !/ERR_FAILED|409/.test(p)));
    await phones.close();
    console.log('ok - photos of a phone are made smaller and upright, keep apart and survive a broken line');
  }
  {
    // Memory and skills after a long time: as many as an account can have, on a phone.
    const phones = await browser.newContext({storageState: await page.context().storageState(), viewport: {width: 375, height: 740}}), phone = await phones.newPage(), asked = [];
    phone.on('pageerror', e => problems.push(e.message));
    phone.on('dialog', d => { asked.push(d.message()); return answer ? d.accept() : d.dismiss(); });
    phone.setDefaultTimeout(8000);
    let answer = true;
    const inSight = async line => assert.equal(await line.evaluate(e => { const r = e.getBoundingClientRect(); return [r.top + 5, r.bottom - 5].every(y => document.elementFromPoint(r.left + 5, y)?.closest('li, p') === e); }), true, 'covered or outside the window');
    const open = async name => { await phone.locator('#menu').click(); await phone.locator(`#open-${name}`).click(); await phone.locator(`#${name}[open]`).waitFor(); };
    const fill = (path, bodies) => phone.evaluate(async ([path, bodies]) => {
      for (const body of bodies) { const r = await fetch(path, {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify(body)}); if (!r.ok) return (await r.json()).error; }
    }, [path, bodies]);
    await phone.goto(base);
    await open('memory');
    assert.equal(await phone.locator('#memory-search').isVisible(), false, 'nothing to search with a few notes');
    await phone.locator('#memory [data-close]').click();
    assert.equal(await fill('/api/memories', [{text: 'I am allergic to peanuts.'}, ...Array.from({length: 60}, (_, i) => ({text: `Client ${i + 1} prefers short mails.`}))]), 'memory_full');
    assert.equal(await fill('/api/skills', Array.from({length: 60}, (_, i) => ({name: `Letter kind ${i + 1}`, description: `Write letter number ${i + 1}.`, instructions: 'Be brief.'}))), 'too_many_skills');
    await phone.reload();

    await open('memory');
    const notes = phone.locator('#memory-list li:visible'), noteError = phone.locator('#memory-error'), all = await notes.count();
    await phone.route('**/api/memories/*', route => route.abort(), {times: 1});
    await notes.filter({hasText: /Client 1 /}).getByRole('button', {name: /^Delete/}).click();
    await noteError.getByText('Cannot reach the server.').waitFor();
    await inSight(noteError);
    await phone.locator('#memory-search').fill('ＰＥＡＮＵＴＳ allergic');
    await phone.getByText(`1 of ${all} shown`).waitFor();
    if (folder) await phone.screenshot({path: `${folder}/90-memory-search.png`});
    answer = false;
    await notes.getByRole('button', {name: /^Delete/}).click();
    assert.equal(asked.at(-1), 'Delete “I am allergic to peanuts.”? This cannot be undone.');
    assert.equal(await notes.count(), 1, 'kept');
    answer = true;
    await notes.getByRole('button', {name: /^Edit/}).click();
    await phone.locator('#memory textarea').fill('I am allergic to walnuts.');
    await phone.locator('#memory .primary').click();
    await notes.filter({hasText: 'walnuts'}).waitFor();
    assert.equal(await notes.count(), all, 'the search has ended');
    await inSight(notes.filter({hasText: 'walnuts'}));
    assert.equal(await noteError.textContent(), '');
    // With the keys, the place stays within what the search shows.
    await phone.locator('#memory-search').fill('client 1');
    const found = await notes.count();
    await notes.first().getByRole('button', {name: /^Delete/}).focus();
    await phone.keyboard.press('Enter');
    await phone.getByText(`${found - 1} of ${all - 1} shown`).waitFor();
    assert.match(await phone.evaluate(() => document.activeElement.getAttribute('aria-label')), /^Delete Client 1\d /);
    await phone.locator('#memory [data-close]').click();

    await open('skills');
    assert.equal(await phone.evaluate(() => document.activeElement.id), 'skills-title', 'not the search, which would open the keyboard of the phone');
    const own = phone.locator('#skill-list li:visible'), skillError = phone.locator('#skills-error');
    await phone.locator('#new-skill').click(); // without going to the end of the list
    await skillError.getByText('You have 50 skills. Delete one first.').waitFor();
    await inSight(skillError);
    assert.equal(await phone.locator('#skill-form').isVisible(), false, 'told before the work');
    await phone.locator('#skill-search').fill('letter number 37');
    await own.getByRole('button', {name: 'Delete Letter kind 37'}).click();
    await own.waitFor({state: 'detached'});
    assert.equal(await skillError.textContent(), '');
    await phone.locator('#new-skill').click();
    for (const [field, text] of [['instructions', 'Be kind.'], ['name', 'Zebra letters'], ['description', 'Write about zebras.']]) await phone.locator(`#skill-form [name=${field}]`).fill(text);
    await phone.locator('#skill-form .primary').click();
    await own.filter({hasText: 'Zebra letters'}).waitFor();
    await inSight(own.filter({hasText: 'Zebra letters'}));
    if (folder) await phone.screenshot({path: `${folder}/91-skill-saved.png`});
    problems.splice(0, problems.length, ...problems.filter(p => !/ERR_FAILED|409|400/.test(p)));
    await phones.close();
    console.log('ok - with as many notes and skills as an account can have, each is found, and what went wrong is seen');
  }
  {
    // Projects, pictures and tasks: as many as an account can have, on a phone.
    const phones = await browser.newContext({storageState: await page.context().storageState(), viewport: {width: 375, height: 740}}), phone = await phones.newPage();
    const {id: user} = db.prepare('SELECT id FROM users WHERE email=?').get(await page.locator('#email').textContent());
    phone.on('pageerror', e => problems.push(e.message));
    phone.on('dialog', d => d.accept());
    phone.setDefaultTimeout(8000);
    const inSight = async line => assert.equal(await line.evaluate(e => { const r = e.getBoundingClientRect(); return [r.top + 5, r.bottom - 5].every(y => document.elementFromPoint(r.left + 5, y)?.closest('li, p') === e); }), true, 'covered or outside the window');
    const open = async name => { await phone.locator('#menu').click(); await phone.locator(`#open-${name}`).click(); await phone.locator(`#${name}[open]`).waitFor(); };
    const close = name => phone.locator(`#${name} [data-close]:visible`).click();
    const lineOf = (name, text) => phone.locator(`#${name}-list > li`).filter({hasText: text});
    const breaksFor = async (name, act) => { // the connection fails, and that is seen; pictures are still loaded
      const path = `**/api/${name}/*`;
      await phone.route(path, route => route.request().method() === 'GET' ? route.continue() : route.abort());
      await act();
      const error = phone.locator({memories: '#memory-error', skills: '#skills-error', projects: '#projects-error', pictures: '#picture-error', tasks: '#task-error'}[name]);
      await error.getByText('Cannot reach the server.').waitFor();
      await inSight(error);
      await phone.unroute(path);
    };
    const now = Date.now(), run = (sql, ...values) => db.prepare(sql).run(...values);
    for (const table of ['projects', 'pictures', 'schedules']) run(`DELETE FROM ${table} WHERE user_id=?`, user);
    await phone.goto(base);
    await open('projects');
    await phone.locator('#project-form [name=name]').waitFor(); // without any, the form is there at once
    await close('projects');
    await open('tasks');
    assert.equal(await phone.locator('#tasks .foot').isVisible(), false, 'an empty one would cover the end of the form');
    await close('tasks');
    for (let i = 1; i <= 50; i++) run('INSERT INTO projects (id,user_id,name,created_at) VALUES (?,?,?,?)', crypto.randomUUID(), user, `Garden ${i}`, now);
    for (let i = 1; i <= 40; i++) run("INSERT INTO pictures (id,user_id,prompt,shape,model,state,type,size,cost_micro_usd,created_at,finished_at,data) VALUES (?,?,?,'wide','painter','done','image/jpeg',?,50000,?,?,?)", crypto.randomUUID(), user, `Red kite ${i}`, 1_400_000, now - i, now, drawing);
    for (let i = 1; i <= 10; i++) run('INSERT INTO schedules (id,user_id,content,model,use_web,days,minutes,time_zone,limit_micro_usd,created_at,next_at,paused) VALUES (?,?,?,?,0,?,480,?,20000,?,?,?)', crypto.randomUUID(), user, `News about topic ${i}.`, 'm', '12345', 'UTC', now + i, i === 8 ? null : now + 9e8, i === 8 ? 'failed' : null);
    await phone.reload();

    // What has stopped is shown by the page, and the way leads to it.
    await phone.locator('#tasks-paused').getByText('“News about topic 8.” no longer runs.').waitFor();
    await phone.locator('#tasks-paused').getByRole('button', {name: 'See your tasks'}).click();
    await phone.waitForFunction(() => document.querySelector('#tasks').scrollTop > 0);
    await inSight(lineOf('task', 'Paused after three failed runs.'));
    await phone.locator('#new-task').click();
    await phone.locator('#task-error').getByText('You have 10 tasks. Delete one first.').waitFor();
    assert.equal(await phone.locator('#task-form').isVisible(), false, 'told before the work');
    await breaksFor('tasks', () => lineOf('task', 'topic 2.').getByRole('button', {name: /^Pause/}).click());
    await lineOf('task', 'topic 9.').getByRole('button', {name: /^Edit/}).click();
    assert.deepEqual([await phone.locator('#task-form [name=content]').inputValue(), await phone.locator('#task-list').isVisible(), await phone.locator('#task-error').textContent()], ['News about topic 9.', false, '']);
    if (folder) await phone.screenshot({path: `${folder}/92-task-edit.png`});
    await phone.locator('#cancel-task').click();
    await inSight(lineOf('task', 'topic 9.').locator('p').first());
    await lineOf('task', 'topic 3.').getByRole('button', {name: /^Delete/}).click();
    await lineOf('task', 'topic 3.').waitFor({state: 'detached'});
    await phone.locator('#new-task').click();
    assert.equal(await phone.locator('#task-form [name=content]').inputValue(), '');
    await phone.locator('#task-form [name=content]').fill('News about the last topic.');
    await phone.locator('#task-cost').getByText('Each run costs at most').waitFor();
    await phone.locator('#save-task').click();
    await phone.locator('#task-saved').getByText('Saved. It runs next on ').waitFor();
    await inSight(phone.locator('#task-saved'));
    await inSight(lineOf('task', 'the last topic').locator('p').first());
    await close('tasks');

    await open('projects');
    await phone.locator('#new-project').click();
    await phone.locator('#projects-error').getByText('You have 50 projects. Delete one first.').waitFor();
    await breaksFor('projects', () => lineOf('project', /Garden 2(?!\d)/).getByRole('button', {name: /^Delete/}).click());
    await phone.locator('#project-search').fill('garden 41');
    await phone.getByText('1 of 50 shown').waitFor();
    await lineOf('project', 'Garden 41').getByRole('button', {name: /^Edit/}).click();
    await phone.locator('#project-form [name=name]').fill('Zoo');
    await phone.locator('#save-project').click();
    await lineOf('project', 'Zoo').waitFor();
    await inSight(lineOf('project', 'Zoo'));
    if (folder) await phone.screenshot({path: `${folder}/93-project-saved.png`});
    await close('projects');

    await open('pictures');
    await phone.locator('#picture-cost').getByText('Your space for pictures is full.').waitFor();
    assert.equal(await phone.locator('#make-picture').isDisabled(), true);
    await breaksFor('pictures', () => lineOf('picture', 'Red kite 30').getByRole('button', {name: /^Delete/}).click());
    await phone.locator('#picture-search').fill('kite 27');
    await phone.getByText('1 of 40 shown').waitFor();
    if (folder) await phone.screenshot({path: `${folder}/94-picture-search.png`});
    for (const text of ['kite 27', 'kite 28', 'kite 29']) {
      await phone.locator('#picture-search').fill(text);
      await lineOf('picture', text).getByRole('button', {name: /^Delete/}).click();
      await lineOf('picture', text).waitFor({state: 'detached'});
    }
    await phone.locator('#picture-cost').getByText('Costs at most').waitFor();
    assert.equal(await phone.locator('#make-picture').isEnabled(), true);
    await close('pictures');
    problems.splice(0, problems.length, ...problems.filter(p => !/ERR_FAILED/.test(p)));
    console.log('ok - with as many projects, pictures and tasks as an account can have, each is found, and what went wrong is seen');

    // The same phone on its side: there is room to read, and what went wrong is seen in every list.
    for (const [width, height] of [[740, 360], [667, 375], [844, 390]]) {
      await phone.setViewportSize({width, height});
      await phone.reload();
      const room = () => phone.evaluate(() => { const box = id => document.getElementById(id).getBoundingClientRect(); return {read: box('scroll').height / innerHeight, below: Math.round(Math.max(box('composer').bottom, box('send').bottom) - innerHeight), beside: document.documentElement.scrollWidth - innerWidth}; });
      const roomy = async (least, when) => { const now = await room(); assert.ok(now.read >= least && now.below <= 0 && now.beside <= 0, `${width}x${height}, ${when}: ${JSON.stringify(now)}`); };
      await phone.locator('#options-toggle').waitFor();
      await phone.locator('#cloud-note').evaluate(e => { e.open = false; });
      if (await phone.locator('#tasks-paused').isVisible()) await phone.locator('#tasks-paused').getByRole('button', {name: 'OK'}).click();
      await roomy(0.5, 'a new chat');
      await phone.locator('#input').fill(Array.from({length: 12}, (_, i) => `Line ${i + 1}`).join('\n'));
      await roomy(0.38, 'a long message');
      await phone.locator('#input').fill('');
      await phone.locator('#options-toggle').click();
      await phone.locator('#model').waitFor();
      await roomy(0.25, 'with the choices');
      if (folder) await phone.screenshot({path: `${folder}/95-side-chat-${width}.png`});
      for (const [name, list, path] of [['memory', 'memory', 'memories'], ['skills', 'skill', 'skills'], ['projects', 'project', 'projects'], ['pictures', 'picture', 'pictures'], ['tasks', 'task', 'tasks']]) {
        await open(name);
        await breaksFor(path, () => phone.locator(`#${list}-list > li`).nth(1).getByRole('button', {name: /^Delete/}).click());
        if (folder) await phone.screenshot({path: `${folder}/95-side-${name}-${width}.png`});
        await close(name);
      }
    }
    problems.splice(0, problems.length, ...problems.filter(p => !/ERR_FAILED/.test(p)));
    await phones.close();
    console.log('ok - on a phone on its side there is room to read, and what went wrong is seen in every list');
  }
  assert.deepEqual(problems, []);
  console.log('ok - Japanese, 375px, no browser errors');
} finally {
  await browser.close();
  for (const s of [app, hosted, withTrial, fake, search, painter]) { s.closeAllConnections(); s.close(); }
}
