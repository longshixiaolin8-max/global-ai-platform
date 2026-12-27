import test from 'node:test';
import assert from 'node:assert/strict';
import {createHmac, randomUUID} from 'node:crypto';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {openDatabase} from '../server/db.mjs';
import {Ledger} from '../server/ledger.mjs';
import {CloudAI} from '../server/cloud-ai.mjs';
import {Billing, paidPlans, validSignature} from '../server/billing.mjs';
import {createApp} from '../server/app.mjs';
import {LocalAI} from '../server/local-ai.mjs';

// Everything here is a stand-in on this machine: no real payment and no real cloud AI is used.
const SECRET = 'whsec_test', KEY = 'test-key';
const CONFIG = {testMode: true, priceCents: 2000, paymentLink: 'https://buy.example/abc', portalLink: 'https://billing.example/p',
  topUp: {priceCents: 1000, paymentLink: 'https://buy.example/more'}, feeBps: 400, feeFixedCents: 30, taxReserveBps: 1000, refundReserveBps: 500, fixedCostCents: 100, supportCents: 100, marginBps: 3000};
const MODEL = {id: 'big', name: 'Big model', inputUsdPerMillion: 1, outputUsdPerMillion: 10, contextTokens: 8000, maxAnswerTokens: 1000};
const listen = async server => { server.listen(0, '127.0.0.1'); await once(server, 'listening'); return `http://127.0.0.1:${server.address().port}`; };
const sse = (...chunks) => chunks.map(c => `data: ${typeof c === 'string' ? c : JSON.stringify(c)}\n\n`).join('');
const delta = (content, finish_reason = null) => ({choices: [{delta: {content}, finish_reason}]});
const usage = (prompt_tokens, completion_tokens) => ({choices: [], usage: {prompt_tokens, completion_tokens}});
const sign = (body, time = Math.floor(Date.now() / 1000), secret = SECRET) =>
  `t=${time},v1=${createHmac('sha256', secret).update(`${time}.${body}`).digest('hex')}`;
const event = (type, object, livemode = false) => JSON.stringify({id: `evt_${randomUUID()}`, type, livemode, data: {object}});
const checkout = (userId, extra = {}) => event('checkout.session.completed', {client_reference_id: userId, customer: 'cus_1', mode: 'subscription', ...extra});
const charge = (extra = {}, type = 'charge.succeeded') => event(type,
  {id: 'ch_1', customer: 'cus_1', status: 'succeeded', currency: 'usd', amount: 2000, amount_captured: 2000, amount_refunded: 0, ...extra});

async function start(t, {cloudReply, config = CONFIG, ...options} = {}) {
  const calls = {cloud: [], local: 0}, logged = [];
  const behaviour = {cloud: cloudReply ?? (res => res.end(sse(delta('Hel'), delta('lo', 'stop'), usage(100, 20), '[DONE]')))};
  const cloudServer = createServer(async (req, res) => {
    let raw = ''; for await (const part of req) raw += part;
    calls.cloud.push({url: req.url, key: req.headers.authorization, body: JSON.parse(raw)});
    behaviour.cloud(res);
  });
  const localServer = createServer((req, res) => {
    if (req.url === '/v1/models') return res.end(JSON.stringify({data: [{id: 'tiny'}]}));
    calls.local++;
    res.end(sse(delta('local', 'stop'), '[DONE]'));
  });
  const db = openDatabase(), ledger = new Ledger(db);
  const app = createApp({db, ai: new LocalAI({url: await listen(localServer), maxTokens: 100}), log: e => logged.push(e.message),
    cloud: new CloudAI({url: `${await listen(cloudServer)}/v1`, models: [MODEL]}, KEY), billing: {config, secret: SECRET},
    plans: {free: {weeklyUnits: 2, monthlyUnits: 5, maxConcurrent: 2}}, ...options});
  const base = await listen(app);
  t.after(() => { for (const s of [app, cloudServer, localServer]) { s.closeAllConnections(); s.close(); } });
  let cookie = '';
  const call = async (method, path, body, signal) => {
    const r = await fetch(base + path, {method, signal, body: body && JSON.stringify(body),
      headers: {origin: base, cookie, ...(body && {'content-type': 'application/json'})}});
    cookie = r.headers.get('set-cookie')?.split(';')[0] ?? cookie;
    return r;
  };
  const json = async (...args) => { const r = await call(...args); return {status: r.status, ...await r.json()}; };
  const hook = async (body, header = sign(body)) => (await fetch(`${base}/api/webhooks/stripe`, {method: 'POST', body, headers: {'stripe-signature': header}})).status;
  await json('POST', '/api/register', {email: 'a@example.com', password: 'correct horse battery'});
  const userId = db.prepare('SELECT id FROM users').get().id;
  const {id} = await json('POST', '/api/conversations');
  const chat = async (extra = {}, signal) => {
    const r = await call('POST', `/api/conversations/${id}/messages`, {requestId: randomUUID(), content: 'Hi', model: 'cloud:big', ...extra}, signal);
    return {status: r.status, last: JSON.parse((await r.text()).trim().split('\n').at(-1))};
  };
  const enable = (dollars = 1000) => ledger.setSpendControl({paidEnabled: true, monthlyLimitMicroUsd: dollars * 1e6});
  const pay = async () => { for (const body of [checkout(userId), charge()]) assert.equal(await hook(body), 200); };
  return {db, ledger, calls, behaviour, logged, call, json, hook, chat, enable, pay, userId, conversation: id, base,
    balance: () => ledger.balance(userId).availableMicroUsd};
}

test('cloud AI is called only after a customer has paid, and costs exactly what was used', async t => {
  const s = await start(t);
  assert.equal((await s.chat()).last.error, 'paid_usage_disabled');
  assert.deepEqual((await s.json('GET', '/api/models')).cloud, []);
  s.enable();
  assert.deepEqual((await s.json('GET', '/api/models')).cloud, [{id: 'cloud:big', name: 'Big model'}]);
  const refused = await s.chat();
  assert.deepEqual([refused.status, refused.last.error], [402, 'insufficient_credit']);
  assert.equal(s.calls.cloud.length, 0);

  await s.pay();
  const {creditMicroUsd, paymentLink, canBuy} = await s.json('GET', '/api/billing');
  assert.equal(s.balance(), creditMicroUsd);
  assert.equal(new URL(paymentLink).searchParams.get('client_reference_id'), s.userId);
  assert.equal(canBuy, false); // a second subscription by mistake is not possible
  // $20: 1.10 fees, 2.00 tax, 1.00 refunds, 1.00 hosting, 1.00 support and 6.00 profit leave 7.90.
  assert.equal(creditMicroUsd, 7_900_000);

  const {last} = await s.chat();
  assert.deepEqual([last.type, last.costMicroUsd], ['done', 100 * 1 + 20 * 10]);
  assert.equal(s.balance(), creditMicroUsd - 300);
  assert.equal(s.calls.cloud.length, 1);
  const [{url, key, body}] = s.calls.cloud;
  assert.deepEqual([url, key, body.model, body.max_tokens], ['/v1/chat/completions', `Bearer ${KEY}`, 'big', 1000]);
  assert.equal(s.calls.local, 0);
  // Paid messages do not use up the free message quota, and the saved answer names the model.
  assert.equal((await s.json('GET', '/api/usage')).weekly.used, 0);
  assert.equal((await s.json('GET', `/api/conversations/${s.conversation}`)).messages[1].model, 'Big model');
  // The key never reaches the browser.
  for (const path of ['/api/models', '/api/billing', '/api/export']) assert.ok(!(await (await s.call('GET', path)).text()).includes(KEY));
});

test('a subscription brings the paid plan, and it ends with the refund or the paid month', async t => {
  const plans = {free: {weeklyUnits: 2, monthlyUnits: 5, maxConcurrent: 2}, paid: {weeklyUnits: 50, monthlyUnits: 200, maxConcurrent: 2}};
  const s = await start(t, {plans}), billing = () => s.json('GET', '/api/billing'), local = () => s.chat({model: 'tiny'});
  const limit = async () => (await s.json('GET', '/api/usage')).weekly.limit, day = 86_400_000;
  s.enable();
  for (let i = 0; i < 2; i++) assert.equal((await local()).status, 200);
  assert.deepEqual((({status, last}) => [status, last.error])(await local()), [429, 'weekly_quota_exceeded']);
  const free = await billing();
  assert.deepEqual([free.paidUntil, free.isCustomer, free.canBuy, free.topUp, free.messages],
    [null, false, true, null, {free: {weekly: 2, monthly: 5}, paid: {weekly: 50, monthly: 200}}]);

  await s.pay();
  assert.equal((await local()).status, 200);
  const paid = await billing(), left = Date.parse(paid.paidUntil) - Date.now();
  assert.ok(left > 33 * day && left <= 34 * day, String(left));
  assert.deepEqual([await limit(), paid.isCustomer, paid.canBuy], [50, true, false]);
  // $10: 0.70 fees, 1.00 tax, 0.50 refunds, 1.00 support and 3.00 profit leave 3.80. The subscription pays the hosting.
  assert.equal(paid.topUp.creditMicroUsd, 3_800_000);
  assert.equal(new URL(paid.topUp.paymentLink).searchParams.get('client_reference_id'), s.userId);

  // Extra credit is a payment too, but not for the plan.
  await s.hook(charge({id: 'ch_more', customer: 'cus_2', amount: 1000, amount_captured: 1000}));
  await s.hook(checkout(s.userId, {customer: 'cus_2', mode: 'payment'}));
  assert.equal(s.balance(), 7_900_000 + 3_800_000);
  s.db.prepare("UPDATE payments SET created_at=created_at-? WHERE charge_id='ch_1'").run(35 * day);
  assert.deepEqual([await limit(), (await billing()).paidUntil, (await billing()).canBuy, (await billing()).topUp], [2, null, true, null]);
  assert.equal((await local()).last.error, 'weekly_quota_exceeded');
  assert.equal((await s.chat()).status, 200); // credit that was paid for stays usable

  await s.hook(checkout(s.userId, {customer: 'cus_2'})); // the same customer subscribes later
  assert.equal(await limit(), 50);
  s.db.prepare("UPDATE payments SET created_at=created_at-? WHERE charge_id='ch_more'").run(35 * day);
  assert.equal(await limit(), 2);

  await s.hook(charge({id: 'ch_2'})); // the next month
  assert.equal(await limit(), 50);
  await s.hook(charge({id: 'ch_2', amount_refunded: 1000}, 'charge.refunded'));
  assert.equal(await limit(), 50);
  await s.hook(charge({id: 'ch_2', amount_refunded: 2000}, 'charge.refunded'));
  assert.equal(await limit(), 2);
});

test('the limits of both plans must be given, and the paid plan must be the larger one', () => {
  const free = {weeklyMessages: 20, monthlyMessages: 60}, paid = {weeklyMessages: 500, monthlyMessages: 2000};
  assert.deepEqual(paidPlans({free, paid}).free, {weeklyUnits: 20, monthlyUnits: 60, maxConcurrent: 2});
  assert.throws(() => paidPlans(undefined), /plans.free/);
  assert.throws(() => paidPlans({free, paid: {weeklyMessages: 500}}), /plans.paid/);
  assert.throws(() => paidPlans({free: {weeklyMessages: 20, monthlyMessages: 10}, paid}), /plans.free/);
  assert.throws(() => paidPlans({free, paid: free}), /more messages/);
});

test('payment events: order, repeats, refunds and disputes', async t => {
  const s = await start(t);
  assert.equal(await s.hook(charge()), 200); // before the checkout: remembered, not credited
  assert.equal(s.balance(), 0);
  assert.equal(await s.hook(checkout(s.userId)), 200);
  assert.equal(s.balance(), 7_900_000);
  await s.pay();
  assert.equal(s.balance(), 7_900_000);
  const refund = cents => s.hook(charge({amount_refunded: cents}, 'charge.refunded'));
  await refund(1000); await refund(1000);
  assert.equal(s.balance(), 3_950_000);
  await refund(500); // an older event that arrives late
  assert.equal(s.balance(), 3_950_000);
  const dispute = id => s.hook(event('charge.dispute.created', {id: 'dp_1', charge: id, amount: 2000}));
  assert.equal(await dispute('ch_1'), 200);
  assert.equal(await dispute('ch_1'), 200);
  assert.equal(s.balance(), 0);
  assert.equal(await dispute('ch_unknown'), 503); // Stripe will send it again
  assert.equal(await s.hook(charge({id: 'ch_2'})), 200); // next month
  assert.equal(s.balance(), 7_900_000);
  const {receivedMicroUsd, refundedMicroUsd, unusedCreditMicroUsd} = s.ledger.money();
  assert.deepEqual([receivedMicroUsd, refundedMicroUsd, unusedCreditMicroUsd], [40_000_000, 20_000_000, 7_900_000]);
});

test('forged, old, wrong-mode and unusable payment events give no credit', async t => {
  const s = await start(t);
  await s.hook(checkout(s.userId));
  const body = charge(), now = Math.floor(Date.now() / 1000);
  for (const header of ['', 't=1', sign(body, now, 'whsec_other'), sign(body, now - 400), sign(body, now + 400), sign(charge({amount: 9})), sign(body).replace('v1=', 'v0=')])
    assert.equal(await s.hook(body, header), 400, header);
  assert.ok(validSignature(`${sign(body, now, 'whsec_old')},${sign(body, now).split(',')[1]}`, Buffer.from(body), SECRET)); // rotated secret
  await s.hook(JSON.stringify({...JSON.parse(body), livemode: true}));
  await s.hook(charge({currency: 'jpy'}));
  await s.hook(charge({status: 'failed'}));
  await s.hook(charge({customer: null}));
  await s.hook(charge({id: 'ch_small', amount: 100, amount_captured: 100}));
  assert.equal(s.balance(), 0);
  assert.match(s.logged.join('\n'), /other mode[\s\S]*only US dollar[\s\S]*does not create a customer[\s\S]*nonviable_plan/);
  assert.equal(await s.hook('{', sign('{')), 400);
});

test('a request that could cost more than the balance or the monthly limit is not sent', async t => {
  const s = await start(t);
  await s.pay();
  s.enable(0.005);
  assert.deepEqual((({status, last}) => [status, last.error])(await s.chat()), [503, 'platform_limit']);
  assert.equal((await s.json('GET', '/api/billing')).canBuy, false);
  s.enable();
  s.ledger.clawback(s.userId, 'test', s.balance() - 9000);
  assert.equal((await s.chat()).last.error, 'insufficient_credit'); // 1,000 answer tokens could cost 10,000
  assert.equal(s.calls.cloud.length, 0);
});

test('failures: a refusal is free, an unknown cost is charged in full and reported', async t => {
  const s = await start(t);
  s.enable(); await s.pay();
  const before = s.balance();
  s.behaviour.cloud = res => { res.writeHead(500); res.end(); };
  assert.equal((await s.chat()).last.error, 'cloud_failed');
  assert.equal(s.balance(), before);

  s.behaviour.cloud = res => { res.write(sse(delta('par'))); setTimeout(() => res.destroy(), 20); };
  assert.equal((await s.chat()).last.error, 'cloud_failed_charged');
  const ceiling = before - s.balance();
  assert.ok(ceiling > 10_000 && ceiling < 12_000, String(ceiling));

  s.behaviour.cloud = res => res.end(sse(delta('no usage', 'stop'), '[DONE]'));
  assert.equal((await s.chat()).last.costMicroUsd > 10_000, true);

  // Stopped by the customer: the partial answer is kept, and the hold is closed.
  s.behaviour.cloud = res => res.write(sse(delta('partial')));
  const stop = new AbortController();
  const r = await s.call('POST', `/api/conversations/${s.conversation}/messages`, {requestId: randomUUID(), content: 'Hi', model: 'cloud:big'}, stop.signal);
  await r.body.getReader().read();
  stop.abort();
  for (let i = 0; i < 100 && s.ledger.balance(s.userId).heldMicroUsd; i++) await new Promise(resolve => setTimeout(resolve, 20));
  assert.equal(s.ledger.balance(s.userId).heldMicroUsd, 0);
  assert.equal((await s.json('GET', `/api/conversations/${s.conversation}`)).messages.at(-1).content, 'partial');
  assert.equal(s.ledger.spendControl().paidEnabled, true);
});

test('customers cannot spend more than their credit, even with many requests at once', async t => {
  const s = await start(t, {cloudReply: res => setTimeout(() => res.end(sse(delta('x', 'stop'), usage(50, 1000), '[DONE]')), 10),
    plans: {free: {weeklyUnits: 2, monthlyUnits: 5, maxConcurrent: 50}}});
  s.enable(); await s.pay();
  s.ledger.clawback(s.userId, 'test', s.balance() - 35_000);
  const ids = await Promise.all(Array.from({length: 12}, async () => (await s.json('POST', '/api/conversations')).id));
  const results = await Promise.all(ids.map(async id => (await s.call('POST', `/api/conversations/${id}/messages`,
    {requestId: randomUUID(), content: 'Hi', model: 'cloud:big'})).status));
  const sent = results.filter(status => status === 200).length;
  assert.equal(sent, s.calls.cloud.length);
  assert.equal(sent, 3);
  assert.ok(s.balance() >= 0);
});

test('the held cost covers any text, and unsafe settings stop the start', async () => {
  const cloud = new CloudAI({url: 'https://ai.example/v1/', models: [MODEL]}, KEY);
  const model = cloud.model('cloud:big');
  // One token per byte is the most any byte-based tokenizer can produce.
  assert.ok(cloud.maxCost(model, [{role: 'user', content: '漢'.repeat(100)}]) >= 300 + 10_000);
  assert.equal(cloud.cost(model, {inputTokens: null, outputTokens: 5}), null);
  const ai = (extra, key = KEY) => () => new CloudAI({url: 'https://ai.example/v1', models: [MODEL], ...extra}, key);
  assert.throws(ai({url: 'http://ai.example/v1'}), /https/);
  assert.throws(ai({}, ''), /key/);
  assert.throws(ai({models: []}), /prices/);
  for (const bad of [{inputUsdPerMillion: 0}, {outputUsdPerMillion: undefined}, {contextTokens: 1100}])
    assert.throws(ai({models: [{...MODEL, ...bad}]}), /prices/);
  const db = openDatabase(), ledger = new Ledger(db);
  const billing = (extra, secret = SECRET) => () => new Billing({db, ledger, secret, config: {...CONFIG, ...extra}});
  assert.throws(billing({priceCents: 400}), /leaves nothing for AI/);
  assert.throws(billing({taxReserveBps: undefined}), /taxReserveBps/);
  assert.throws(billing({testMode: undefined}), /testMode/);
  assert.throws(billing({paymentLink: 'http://buy.example'}), /https/);
  assert.throws(billing({topUp: {priceCents: 100, paymentLink: 'https://buy.example/more'}}), /leaves nothing for AI/);
  assert.throws(billing({topUp: {priceCents: 1000, paymentLink: 'http://buy.example'}}), /topUp.paymentLink must use https/);
  assert.throws(billing({}, ''), /secret/);
  assert.throws(() => createApp({db, ai: {}, cloud, plans: {}}), /both/);
});

test('without the paid setup there is no webhook, no cloud model and nothing to buy', async t => {
  const s = await start(t, {cloud: null, billing: null});
  assert.equal(await s.hook(charge()), 403);
  assert.deepEqual((await s.json('GET', '/api/billing')).available, false);
  assert.deepEqual((await s.json('GET', '/api/models')).cloud, []);
  assert.equal((await s.chat()).last.error, 'model_unavailable');
});

test('a cut off answer of a cloud model can be finished on this computer, never at a cost', async t => {
  const s = await start(t, {cloudReply: res => res.end(sse(delta('Hal', 'length'), usage(100, 20), '[DONE]'))});
  s.enable();
  await s.pay();
  assert.equal((await s.chat()).last.truncated, true);
  const before = s.balance();
  assert.deepEqual([(await s.chat({goOn: true})).last.error, s.calls.cloud.length, s.balance()], ['local_only', 1, before]);
  assert.equal((await s.chat({goOn: true, model: 'tiny'})).last.type, 'done');
  const {messages} = await s.json('GET', `/api/conversations/${s.conversation}`);
  assert.deepEqual([messages.at(-1).content, messages.at(-1).model, s.calls.cloud.length, s.balance()], ['Hallocal', 'Big model + tiny', 1, before]);
});
