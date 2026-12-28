import test from 'node:test';
import assert from 'node:assert/strict';
import {createHmac, randomUUID} from 'node:crypto';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {openDatabase} from '../server/db.mjs';
import {Ledger} from '../server/ledger.mjs';
import {CloudAI} from '../server/cloud-ai.mjs';
import {Billing, costsAfterwards, freeTrial, messagePlans, refundable, validSignature} from '../server/billing.mjs';
import {paidCalls, reportLimit} from '../server/paid-calls.mjs';
import {paymentStatus} from '../server/subscriptions.mjs';
import {createApp} from '../server/app.mjs';
import {LocalAI} from '../server/local-ai.mjs';

// Everything here is a stand-in on this machine: no real payment and no real cloud AI is used.
const SECRET = 'whsec_test', KEY = 'test-key';
const PLANS = [{id: 'light', name: 'Light', priceCents: 1000, marginBps: 3000, paymentLink: 'https://buy.example/light'},
  {id: 'standard', name: 'Standard', priceCents: 2000, marginBps: 3000, paymentLink: 'https://buy.example/standard'},
  {id: 'pro', name: 'Pro', priceCents: 5000, marginBps: 2000, paymentLink: 'https://buy.example/pro'}];
const CONFIG = {testMode: true, plans: PLANS, portalLink: 'https://billing.example/p',
  topUp: {priceCents: 1000, marginBps: 3000, paymentLink: 'https://buy.example/more'}, feeBps: 400, feeFixedCents: 30, taxReserveBps: 1000, refundReserveBps: 500, fixedCostCents: 100, supportCents: 100, monthlyCostsCents: 0, disputeFeeCents: 0};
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

async function start(t, {cloudReply, config = CONFIG, model = MODEL, ...options} = {}) {
  const calls = {cloud: [], local: 0}, logged = [];
  const behaviour = {cloud: cloudReply ?? (res => res.end(sse(delta('Hel'), delta('lo', 'stop'), usage(100, 20), '[DONE]')))};
  const cloudServer = createServer(async (req, res) => {
    let raw = ''; for await (const part of req) raw += part;
    const body = JSON.parse(raw);
    calls.cloud.push({url: req.url, key: req.headers.authorization, body});
    behaviour.cloud(res, body);
  });
  const localServer = createServer(async (req, res) => {
    if (req.url === '/v1/models') return res.end(JSON.stringify({data: [{id: 'tiny'}]}));
    let raw = ''; for await (const part of req) raw += part;
    if (raw.includes('"Count to five."')) return res.end(sse(delta('ree', 'stop'), '[DONE]')); // it goes on from its own text
    calls.local++;
    res.end(sse(delta('local', 'stop'), '[DONE]'));
  });
  const db = openDatabase(), ledger = new Ledger(db);
  const app = createApp({db, ai: new LocalAI({url: await listen(localServer), maxTokens: 100}), log: e => logged.push(e.message),
    cloud: new CloudAI({url: `${await listen(cloudServer)}/v1`, models: [model]}, KEY), billing: {config, secret: SECRET},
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
    cookie: () => cookie, balance: () => ledger.balance(userId).availableMicroUsd};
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
  const {canBuy, plan, plans} = await s.json('GET', '/api/billing'), {creditMicroUsd, enoughFor} = plans[1];
  assert.deepEqual(plan, {id: 'standard', name: 'Standard'});
  assert.deepEqual(enoughFor, [{name: 'Big model', short: 1300, longest: 460, reports: 0}]);
  assert.equal(s.balance(), creditMicroUsd);
  assert.deepEqual([canBuy, ...plans.map(p => p.paymentLink)], [false, null, null, null]); // a second subscription by mistake is not possible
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
  const plans = {free: {weeklyUnits: 2, monthlyUnits: 5, maxConcurrent: 2}, light: {weeklyUnits: 20, monthlyUnits: 100, maxConcurrent: 2}, standard: {weeklyUnits: 50, monthlyUnits: 200, maxConcurrent: 2}, pro: {weeklyUnits: 90, monthlyUnits: 900, maxConcurrent: 2}};
  const s = await start(t, {plans}), billing = () => s.json('GET', '/api/billing'), local = () => s.chat({model: 'tiny'});
  const limit = async () => (await s.json('GET', '/api/usage')).weekly.limit, day = 86_400_000;
  s.enable();
  for (let i = 0; i < 2; i++) assert.equal((await local()).status, 200);
  assert.deepEqual((({status, last}) => [status, last.error])(await local()), [429, 'weekly_quota_exceeded']);
  const free = await billing();
  assert.deepEqual([free.paidUntil, free.isCustomer, free.canBuy, free.topUp, free.freeMessages, free.plans[1].messages],
    [null, false, true, null, {weekly: 2, monthly: 5}, {weekly: 50, monthly: 200}]);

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
  assert.equal(await limit(), 20); // which plan is known from the next payment
  s.db.prepare("UPDATE payments SET created_at=created_at-? WHERE charge_id='ch_more'").run(35 * day);
  assert.equal(await limit(), 2);

  await s.hook(charge({id: 'ch_2'})); // the next month
  assert.equal(await limit(), 50);
  await s.hook(charge({id: 'ch_2', amount_refunded: 1000}, 'charge.refunded'));
  assert.equal(await limit(), 50);
  await s.hook(charge({id: 'ch_2', amount_refunded: 2000}, 'charge.refunded'));
  assert.equal(await limit(), 2);
});

test('the limits of every plan must be given, and each plan must be larger than the one before', () => {
  const free = {weeklyMessages: 20, monthlyMessages: 60}, light = {id: 'light', weeklyMessages: 200, monthlyMessages: 800}, pro = {id: 'pro', weeklyMessages: 500, monthlyMessages: 2000};
  assert.deepEqual(messagePlans({free, paid: [light, pro]}).light, {weeklyUnits: 200, monthlyUnits: 800, maxConcurrent: 2});
  assert.throws(() => messagePlans(undefined), /"free"/);
  assert.throws(() => messagePlans({free, paid: [{...light, monthlyMessages: undefined}]}), /"light"/);
  assert.throws(() => messagePlans({free: {weeklyMessages: 20, monthlyMessages: 10}, paid: [light]}), /"free"/);
  assert.throws(() => messagePlans({free, paid: [pro, light]}), /"light" must allow more/);
});

test('three plans: each keeps its own share of profit, and the amount of a payment tells which one it is', async t => {
  const plans = {free: {weeklyUnits: 2, monthlyUnits: 5, maxConcurrent: 2}, light: {weeklyUnits: 10, monthlyUnits: 50, maxConcurrent: 2},
    standard: {weeklyUnits: 50, monthlyUnits: 200, maxConcurrent: 2}, pro: {weeklyUnits: 90, monthlyUnits: 900, maxConcurrent: 2}};
  const s = await start(t, {plans}), state = () => s.json('GET', '/api/billing'), day = 86_400_000;
  s.enable();
  const offers = (await state()).plans;
  // Light: $10 - 0.70 fees - 1.00 tax - 0.50 refunds - 1.00 hosting - 1.00 support - 3.00 profit. Pro: $50 - 2.30 - 5.00 - 2.50 - 1.00 - 1.00 - 10.00.
  assert.deepEqual(offers.map(p => [p.id, p.name, p.priceCents, p.creditMicroUsd]),
    [['light', 'Light', 1000, 2_800_000], ['standard', 'Standard', 2000, 7_900_000], ['pro', 'Pro', 5000, 28_200_000]]);
  for (const {paymentLink} of offers) assert.equal(new URL(paymentLink).searchParams.get('client_reference_id'), s.userId);
  assert.ok(!JSON.stringify(await state()).toLowerCase().includes('margin')); // customers are not told the margin
  s.enable(10); // a plan whose credit the monthly limit would not cover is not sold
  assert.deepEqual((await state()).plans.map(p => p.paymentLink !== null), [true, true, false]);
  s.enable();

  const weekly = async () => (await s.json('GET', '/api/usage')).weekly.limit;
  await s.hook(checkout(s.userId));
  let paid = 0;
  for (const [id, amount, plan, credit, profit] of [['a', 1000, 'light', 2_800_000, 3_000_000], ['b', 5000, 'pro', 28_200_000, 10_000_000],
    ['c', 2000, 'standard', 7_900_000, 6_000_000], ['d', 900, 'light', 2_290_000, 2_700_000], ['e', 5500, 'pro', 31_250_000, 11_000_000]]) {
    const before = s.balance();
    await s.hook(charge({id: `ch_${id}`, amount, amount_captured: amount}));
    assert.deepEqual([s.balance() - before, s.db.prepare('SELECT plan FROM payments WHERE charge_id=?').get(`ch_${id}`).plan], [credit, plan], `${amount}`);
    assert.equal(s.ledger.profit(), paid += profit);
  }
  // The dearest plan counts until its month is over.
  assert.deepEqual([(await state()).plan.id, await weekly()], ['pro', 90]);
  const age = (id, days) => s.db.prepare('UPDATE payments SET created_at=created_at-? WHERE charge_id=?').run(days * day, `ch_${id}`);
  age('b', 35); age('e', 35);
  assert.deepEqual([(await state()).plan.id, await weekly()], ['standard', 50]);
  await s.hook(charge({id: 'ch_c', amount: 2000, amount_captured: 2000, amount_refunded: 2000}, 'charge.refunded'));
  assert.deepEqual([(await state()).plan.id, await weekly(), s.ledger.profit()], ['light', 10, paid - 6_000_000]);
  age('a', 35); age('d', 35);
  assert.deepEqual([(await state()).plan, await weekly()], [null, 2]);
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

test('a provider that cannot be reached costs nothing', async () => {
  const gone = createServer(), url = await listen(gone);
  gone.close(); await once(gone, 'close');
  const cloud = new CloudAI({url: `${url}/v1`, models: [MODEL]}, KEY);
  await assert.rejects(cloud.chat({model: cloud.model('cloud:big'), messages: []}).next(), {refused: true});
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

test('the number of messages a credit is enough for is never more than can be sent', () => {
  for (const [input, output, contextTokens, maxAnswerTokens] of [[1, 10, 8000, 1000], [0.05, 0.4, 128_000, 4000], [15, 75, 200_000, 8000], [3, 15, 32_000, 2000]]) for (const credit of [7_900_000, 1_000_000, 50_000, 10]) {
    const settings = {id: 'x', name: 'X', inputUsdPerMillion: input, outputUsdPerMillion: output, contextTokens, maxAnswerTokens};
    const cloud = new CloudAI({url: 'https://ai.example/v1', models: [settings]}, KEY), {short, longest} = cloud.messagesFor(settings, credit);
    const cost = cloud.cost(settings, {inputTokens: contextTokens - maxAnswerTokens, outputTokens: maxAnswerTokens});
    let sent = 0;
    for (let left = credit; left >= cloud.highestCost(settings) && sent < longest; left -= cost) sent++;
    assert.equal(sent, longest);
    assert.ok(short * cloud.cost(settings, {inputTokens: 1000, outputTokens: 500}) <= credit);
    assert.match(String(short), /^\d{1,2}0*$/);
  }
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
  const first = extra => ({plans: [{...PLANS[0], ...extra}, PLANS[1]]});
  assert.throws(billing(first({priceCents: 400})), /leaves nothing for AI/);
  assert.throws(billing(first({marginBps: 6000})), /leaves nothing for AI/);
  for (const bad of [{marginBps: undefined}, {priceCents: 9.5}]) assert.throws(billing(first(bad)), /light: priceCents and marginBps/);
  for (const bad of [{id: 'free'}, {id: 'standard'}, {id: 'A 1'}, {name: ''}]) assert.throws(billing(first(bad)), /billing.plans needs/);
  assert.throws(billing({plans: []}), /billing.plans needs/);
  for (const bad of [{priceCents: 2000}, {priceCents: 3000}, {marginBps: 0, priceCents: 1999}]) assert.throws(billing(first(bad)), /cost more and bring more credit/);
  assert.throws(billing({taxReserveBps: undefined}), /taxReserveBps/);
  assert.throws(billing({testMode: undefined}), /testMode/);
  assert.throws(billing(first({paymentLink: 'http://buy.example'})), /light: paymentLink must use https/);
  assert.throws(billing({portalLink: 'http://buy.example'}), /portalLink must use https/);
  assert.throws(billing({topUp: {priceCents: 100, marginBps: 3000, paymentLink: 'https://buy.example/more'}}), /leaves nothing for AI/);
  assert.throws(billing({topUp: {priceCents: 1000, marginBps: 3000, paymentLink: 'http://buy.example'}}), /topUp: paymentLink must use https/);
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

test('the rest of a cut off answer: by the cloud model at its real cost, or free on this computer', async t => {
  const s = await start(t, {cloudReply: res => res.end(sse(delta('1. Soil\n2. **Water** every sec', 'length'), usage(100, 20), '[DONE]'))});
  s.enable();
  await s.pay();
  const last = async () => (await s.json('GET', `/api/conversations/${s.conversation}`)).messages.at(-1);
  assert.equal((await s.chat()).last.truncated, true);
  let before = s.balance(), held;
  s.behaviour.cloud = res => { held = before - s.balance(); res.end(sse(delta('2. **Water** ev'), delta('ery second day\n3. S', 'length'), usage(200, 30), '[DONE]')); };
  const {last: done} = await s.chat({goOn: true});
  assert.deepEqual([done.type, done.truncated, done.costMicroUsd, before - s.balance(), done.shortened], ['done', true, 500, 500, undefined]);
  assert.deepEqual([(await last()).content, (await last()).model], ['1. Soil\n2. **Water** every second day\n3. S', 'Big model']);
  const {messages} = s.calls.cloud[1].body;
  assert.deepEqual(messages.slice(1).map(m => m.role), ['user', 'assistant', 'user']);
  assert.match(messages.at(-1).content, /in this line:\n2\. \*\*Water\*\* every sec\n/);
  assert.equal(held, new CloudAI({url: 'https://x.example', models: [MODEL]}, 'k').maxCost(MODEL, messages), 'everything that is sent was held before');

  // The customer pays for every reply of the cloud model, so one that does not repeat the line is kept too.
  s.behaviour.cloud = res => res.end(sse(delta('Use much sun.', 'stop'), usage(200, 10), '[DONE]'));
  assert.equal((await s.chat({goOn: true})).last.truncated, false);
  assert.equal((await last()).content, '1. Soil\n2. **Water** every second day\n3. S\n\nUse much sun.');

  s.behaviour.cloud = res => res.end(sse(delta('Hal', 'length'), usage(100, 20), '[DONE]'));
  await s.chat();
  before = s.balance();
  s.behaviour.cloud = res => { res.statusCode = 503; res.end(); };
  assert.deepEqual([(await s.chat({goOn: true})).last.error, s.balance(), (await last()).truncated], ['cloud_failed', before, true]);
  const calls = s.calls.cloud.length;
  assert.equal((await s.chat({goOn: true, model: 'tiny'})).last.type, 'done');
  assert.deepEqual([(await last()).content, (await last()).model, s.calls.cloud.length, s.balance()], ['Hallocal', 'Big model + tiny', calls, before]);
});

test('without credit the rest is not asked for', async t => {
  const s = await start(t, {cloudReply: res => res.end(sse(delta('Half of', 'length'), usage(100, 20), '[DONE]'))});
  s.enable();
  await s.pay();
  await s.chat();
  s.ledger.clawback(s.userId, 'test:gone', s.balance());
  assert.deepEqual([(await s.chat({goOn: true})).last.error, s.calls.cloud.length], ['insufficient_credit', 1]);
});

const REPORTS = {...MODEL, reports: true};
// A cloud model that writes a report about the file below. Every call uses 100 tokens in and 20 out: $0.0003.
const writer = (res, {messages}) => {
  const prompt = messages[0].content;
  const text = prompt.startsWith('Plan a') ? JSON.stringify({title: 'Coffee', sections: [{heading: 'Care', materials: [1], question: 'descale days'}]})
    : /yes or no\.$/.test(prompt) ? 'Yes' : prompt.includes('Which language is') ? 'English' : 'Descale every 60 days. [1]';
  res.end(sse(delta(text, 'stop'), usage(100, 20), '[DONE]'));
};
async function startReports(t, options) {
  const s = await start(t, {cloudReply: writer, model: REPORTS, ...options});
  s.enable();
  s.report = (extra = {}) => s.json('POST', '/api/reports', {topic: 'Coffee care', model: 'cloud:big', ...extra});
  s.finished = async id => { for (;;) { const r = await s.json('GET', `/api/reports/${id}`); if (r.state !== 'running') return r; await new Promise(resolve => setTimeout(resolve, 10)); } };
  const r = await fetch(`${s.base}/api/files?name=coffee.md`, {method: 'POST', body: '# Coffee\nDescale every 60 days.\n', headers: {origin: s.base, cookie: s.cookie()}});
  assert.equal(r.status, 201);
  return s;
}

test('a customer pays a report by a cloud model with exactly what its calls cost', async t => {
  const s = await startReports(t), limit = reportLimit(REPORTS);
  assert.equal((await s.json('GET', '/api/models')).cloud[0].reportLimitMicroUsd, limit);
  const refused = await s.report();
  assert.deepEqual([refused.status, refused.error, s.calls.cloud.length], [402, 'insufficient_credit', 0]);
  await s.pay();
  const before = s.balance(), report = await s.finished((await s.report()).id), calls = s.calls.cloud.length;
  assert.equal(report.state, 'done', report.error);
  assert.deepEqual(report.result.sections[0].claims.map(c => c.text), ['Descale every 60 days.']);
  assert.deepEqual([report.model, report.cloud, report.costMicroUsd, before - s.balance()], ['Big model', true, calls * 300, calls * 300]);
  assert.ok(calls >= 5 && report.costMicroUsd < limit);
  assert.deepEqual([s.calls.local, s.ledger.balance(s.userId).heldMicroUsd, (await s.json('GET', '/api/usage')).weekly.used], [0, 0, 0]);
  assert.match(await (await s.call('GET', `/api/reports/${report.id}.md`)).text(), /by Big model, a cloud model\./);
  // Only what every provider understands is sent: no format, temperature or likelihoods.
  for (const {body} of s.calls.cloud) assert.deepEqual(Object.keys(body).sort(), ['max_tokens', 'messages', 'model', 'stream', 'stream_options']);
  assert.match(s.calls.cloud.find(c => c.body.messages[0].content.startsWith('Plan a')).body.messages[1].content, /JSON schema/);
});

test('a cloud report that stops takes only what was used, and says so', async t => {
  const s = await startReports(t);
  await s.pay();
  const run = async (reply, during) => {
    const before = s.balance(), from = s.calls.cloud.length;
    s.behaviour.cloud = (res, body) => reply(res, body, s.calls.cloud.length - from);
    const {id} = await s.report();
    await during?.(id, from);
    const report = await s.finished(id);
    assert.equal(report.costMicroUsd, before - s.balance());
    assert.equal(s.ledger.balance(s.userId).heldMicroUsd, 0);
    return report;
  };
  // The connection breaks in the third call: its cost is unknown, so its ceiling is taken.
  const broken = await run((res, body, n) => n < 3 ? writer(res, body) : (res.write(sse(delta('par'))), setTimeout(() => res.destroy(), 20)));
  assert.equal(broken.error, 'cloud_stopped');
  assert.ok(broken.costMicroUsd > 600 && broken.costMicroUsd < 600 + 10_000, String(broken.costMicroUsd));
  // The operator switches paid AI off while the report runs.
  const off = await run((res, body, n) => { if (n === 2) s.ledger.setSpendControl({paidEnabled: false, monthlyLimitMicroUsd: 1e9}); writer(res, body); });
  assert.deepEqual([off.error, off.costMicroUsd], ['paid_usage_disabled', 600]);
  s.enable();
  // The customer cancels while the model writes.
  const cancelled = await run((res, body, n) => n < 2 ? writer(res, body) : res.write(sse(delta('par'))),
    async (id, from) => { while (s.calls.cloud.length < from + 2) await new Promise(r => setTimeout(r, 5)); await s.call('DELETE', `/api/reports/${id}`); });
  assert.equal(cancelled.error, 'cancelled');
  assert.ok(cancelled.costMicroUsd > 300);
});

test('a cloud model writes reports only if the operator allows it', async t => {
  const s = await startReports(t, {model: MODEL});
  await s.pay();
  assert.equal((await s.json('GET', '/api/models')).cloud[0].reportLimitMicroUsd, undefined);
  assert.equal((await s.report()).error, 'model_unavailable');
  assert.equal(s.calls.cloud.length, 0);
});

test('paid calls: a busy provider is asked again for free, and the limit of a report holds', async () => {
  const db = openDatabase(), ledger = new Ledger(db), plan = {weeklyUnits: 1, monthlyUnits: 1, maxConcurrent: 1};
  ledger.setSpendControl({paidEnabled: true, monthlyLimitMicroUsd: 1e9});
  ledger.credit('u', 'test', 1e6);
  let busy = 2, sent = 0;
  const cloud = {maxCost: () => 1000, cost: () => 400, async *chat() {
    sent++;
    if (busy-- > 0) throw Object.assign(new Error('429'), {refused: true});
    yield {text: 'x'}; yield {done: true, inputTokens: 1, outputTokens: 1};
  }};
  const ai = paidCalls({cloud, ledger, accountId: 'u', id: 'r', model: REPORTS, plan, limitMicroUsd: 1900, pausesMs: [1, 1]});
  const ask = async () => { for await (const part of ai.chat({messages: [], signal: new AbortController().signal, maxTokens: 4})) void part; };
  await ask();
  assert.deepEqual([sent, ledger.costOf('u', 'r')], [3, 400]);
  busy = 3;
  await assert.rejects(ask(), /429/);
  assert.deepEqual([sent, ledger.costOf('u', 'r')], [6, 400]);
  await ask(); await ask();
  await assert.rejects(ask(), {code: 'report_cost_limit'}); // 1,200 spent, and a call could cost 1,000
  assert.deepEqual([sent, ledger.costOf('u', 'r'), ledger.balance('u').availableMicroUsd], [8, 1200, 1e6 - 1200]);
});

test('customers see when, on what and how much credit was used, and it adds up to the balance', async t => {
  const s = await startReports(t), history = async () => (await s.json('GET', '/api/billing/history')).entries;
  assert.deepEqual(await history(), []);
  await s.pay();
  await s.chat();
  await s.chat({model: 'tiny'}); // costs nothing, so it is not listed
  const report = await s.finished((await s.report()).id);
  // The connection breaks: the real cost is not known, and the list says so.
  s.behaviour.cloud = res => { res.write(sse(delta('par'))); setTimeout(() => res.destroy(), 20); };
  await s.chat();
  await s.hook(charge({amount_refunded: 500}, 'charge.refunded'));
  const entries = await history(), sum = entries.reduce((n, e) => n + e.amountMicroUsd, 0);
  assert.deepEqual(entries.map(e => [e.kind, e.model, e.highest]), [['refund', null, false], ['chat', 'Big model', true],
    ['report', 'Big model', false], ['chat', 'Big model', false], ['credit', null, false]]);
  assert.deepEqual([entries[2].amountMicroUsd, entries[3].amountMicroUsd, entries[4].amountMicroUsd], [-report.costMicroUsd, -300, 7_900_000]);
  assert.equal(sum, s.balance());
  assert.ok(entries.every((e, i) => Math.abs(Date.parse(e.at) - Date.now()) < 60_000 && (!i || e.at <= entries[i - 1].at)));
  // The same list in the export, and it stays when the report is deleted. Payment numbers are not shown.
  await s.call('DELETE', `/api/reports/${report.id}`);
  const text = await (await s.call('GET', '/api/export')).text();
  assert.deepEqual(JSON.parse(text).credit, entries);
  assert.doesNotMatch(text, /ch_1|stripe/);

  // Nobody sees the list of another account, and without a session there is none.
  await s.call('POST', '/api/logout');
  assert.equal((await s.json('GET', '/api/billing/history')).status, 401);
  await s.json('POST', '/api/register', {email: 'b@example.com', password: 'correct horse battery'});
  assert.deepEqual(await history(), []);
  assert.deepEqual((await s.json('GET', '/api/export')).credit, []);
});

test('the list of credit shows the newest part and says when there is more', async t => {
  const s = await start(t);
  for (let i = 1; i <= 51; i++) s.ledger.credit(s.userId, `gift:${i}`, i);
  const {entries, more} = await s.json('GET', '/api/billing/history');
  assert.deepEqual([entries.length, entries[0].amountMicroUsd, entries[49].amountMicroUsd, more], [50, 51, 2, true]);
  assert.equal((await s.json('GET', '/api/export')).credit.length, 51);
});

test('customers learn that their credit is low before it is used up, and what a refused message could cost', async t => {
  const s = await start(t), low = async () => (await s.json('GET', '/api/billing')).creditLow;
  s.enable();
  assert.equal(await low(), false); // never paid: there is nothing to run out of
  await s.pay();
  s.ledger.clawback(s.userId, 'test:1', 7_900_000 - 790_000);
  assert.equal(await low(), false); // a tenth of a month's credit is left
  await s.chat();
  assert.equal(await low(), true);
  s.ledger.clawback(s.userId, 'test:2', s.balance() - 5_000);
  const calls = s.calls.cloud.length, {status, last} = await s.chat();
  assert.deepEqual([status, last.error, s.calls.cloud.length], [402, 'insufficient_credit', calls]);
  assert.equal(last.balanceMicroUsd, 5_000);
  assert.ok(last.maxCostMicroUsd > 10_000 && last.maxCostMicroUsd < 20_000, String(last.maxCostMicroUsd));
  s.ledger.clawback(s.userId, 'test:3', 5_000);
  assert.equal(await low(), true);
});

test('an account with a running subscription is deleted only after the customer says it is cancelled', async t => {
  const s = await start(t), password = 'correct horse battery', remove = extra => s.json('DELETE', '/api/me', {password, ...extra});
  await s.pay();
  for (const extra of [{}, {subscriptionCancelled: 'yes'}, {subscriptionCancelled: false}]) {
    const refused = await remove(extra);
    assert.deepEqual([refused.status, refused.error], [409, 'subscription_running']);
  }
  assert.equal((await s.json('GET', '/api/me')).status, 200);
  assert.equal((await remove({subscriptionCancelled: true})).status, 200);
  assert.equal((await s.json('GET', '/api/me')).status, 401);
});

const LARGE = {id: 'big', name: 'Large model', inputUsdPerMillion: 5, outputUsdPerMillion: 25, contextTokens: 200_000, maxAnswerTokens: 4000};
test('a long chat with an expensive model can use up the credit instead of being refused early', async t => {
  const said = [], s = await start(t, {model: LARGE, log: text => said.push(String(text))});
  s.enable();
  await s.pay();
  const add = s.db.prepare('INSERT INTO messages (conversation_id,role,content,created_at) VALUES (?,?,?,1)');
  for (let i = 0; i < 60; i++) for (const role of ['user', 'assistant']) add.run(s.conversation, role, `${i} ${'新しい機械の納品は来週です。'.repeat(100)}`);
  const sent = () => s.calls.cloud.at(-1).body.messages, leave = amount => s.ledger.clawback(s.userId, `test:${amount}`, s.balance() - amount);
  const all = (await s.chat()).last;
  assert.equal(all.type, 'done');
  assert.ok(!all.shortened && sent().length > 120);

  leave(500_000); // the whole chat could cost more than $2
  const some = (await s.chat()).last;
  assert.deepEqual([some.type, some.shortened], ['done', true]);
  assert.ok(sent().length > 4 && sent().length < 60, String(sent().length)); // the newest part is still there
  assert.match(sent().at(-3).content, /^Hi/);
  assert.equal(sent().at(-1).content.includes('Hi'), true);

  // A long question counts first, and what is too little for a useful answer is refused as before.
  assert.equal((await s.chat({content: 'word '.repeat(12_000)})).last.type, 'done');
  leave(130_000);
  const calls = s.calls.cloud.length, refused = await s.chat({content: 'word '.repeat(12_000)});
  assert.deepEqual([refused.status, refused.last.error, s.calls.cloud.length], [402, 'insufficient_credit', calls]);
  assert.equal((await s.chat()).last.type, 'done'); // a short one still fits
  leave(100_500); // the longest answer alone holds 100,000
  assert.equal((await s.chat()).last.error, 'insufficient_credit');
  assert.ok(s.balance() >= 0);
  // The operator is told that one message can take a large part of a month's credit.
  assert.match(said.join('\n'), /Large model: one message can hold up to \$4\.02 of credit, 144% of what the smallest plan brings a month\. Set a lower contextTokens/);
});

test('a cancelled subscription is shown as such, and running ones cannot be forgotten', async t => {
  const s = await start(t), now = Math.floor(Date.now() / 1000), day = 86_400;
  const told = async (type, fields, created = now) => s.hook(JSON.stringify({type: `customer.subscription.${type}`, livemode: false, created,
    data: {object: {id: 'sub_1', customer: 'cus_1', status: 'active', cancel_at: null, cancel_at_period_end: false, ...fields}}}));
  const state = async () => { const b = await s.json('GET', '/api/billing'); return [b.subscription, Boolean(b.paidUntil), b.canBuy]; };
  s.enable();
  assert.deepEqual(await state(), [null, false, true]);
  assert.equal(await told('created', {}, now - 60), 200); // may arrive before the checkout that names the account
  await s.pay();
  assert.deepEqual(await state(), ['running', true, false]);

  // Both ways in which Stripe announces the end. What was paid stays usable.
  assert.equal(await told('updated', {cancel_at_period_end: true, cancel_at: now + 30 * day}, now + 10), 200);
  assert.deepEqual(await state(), ['cancelled', true, false]);
  assert.equal(await told('updated', {}, now + 5), 200); // an older event arrives late
  assert.deepEqual(await state(), ['cancelled', true, false]);
  await told('updated', {}, now + 20); // the customer changed their mind
  assert.deepEqual(await state(), ['running', true, false]);
  await told('updated', {cancel_at: now + 30 * day}, now + 30);
  assert.deepEqual(await state(), ['cancelled', true, false]);
  await told('deleted', {status: 'canceled', ended_at: now + 40}, now + 40);
  await told('updated', {}, now + 40); // in the same second: an ended subscription never comes back
  assert.deepEqual(await state(), ['cancelled', true, false]);
  assert.equal((await s.chat()).last.type, 'done');

  // A second subscription that Stripe has only told of by its payment counts as running.
  s.db.prepare("UPDATE payments SET created_at=created_at-? WHERE charge_id='ch_1'").run(40 * day * 1000);
  assert.deepEqual(await state(), [null, false, true]);
  await s.hook(checkout(s.userId, {customer: 'cus_2'}));
  await s.hook(charge({id: 'ch_2', customer: 'cus_2'}));
  assert.deepEqual(await state(), ['running', true, false]);
  await told('updated', {id: 'sub_2', customer: 'cus_2'}, now + 50);
  // Refunded, but it would charge again next month: not to be bought twice, nor forgotten when the account is deleted.
  await s.hook(charge({id: 'ch_2', customer: 'cus_2', amount_refunded: 2000}, 'charge.refunded'));
  assert.deepEqual(await state(), ['running', false, false]);
  const remove = () => s.json('DELETE', '/api/me', {password: 'correct horse battery'});
  assert.equal((await remove()).error, 'subscription_running');
  await told('updated', {id: 'sub_2', customer: 'cus_2', cancel_at_period_end: true}, now + 60);
  assert.equal((await remove()).status, 200); // no tick needed: Stripe said so

  for (const broken of [{id: null}, {customer: {}}, {id: 'x'.repeat(300)}]) assert.equal(await told('updated', broken, now + 70), 200);
  assert.equal(await told('updated', {status: 'active'}, 'soon'), 200);
});

test('the operator sees who pays and which payments need a refund or a look', async t => {
  const s = await start(t), later = Date.now() + 2 * 3_600_000;
  const status = now => paymentStatus(s.db, now);
  let created = Math.floor(Date.now() / 1000) + 10;
  const plan = (id, customer, extra = {}) => s.hook(JSON.stringify({type: 'customer.subscription.updated', livemode: false, created: created++,
    data: {object: {id, customer, status: 'active', cancel_at: null, cancel_at_period_end: false, ...extra}}}));
  assert.deepEqual(status(), {running: 0, cancelled: 0, attention: []});
  await s.pay();
  assert.deepEqual(status(later), {running: 1, cancelled: 0, attention: []});

  // The checkout may follow the charge by a moment, so a payment without an account is reported after an hour.
  await s.hook(charge({id: 'ch_lost', customer: 'cus_lost'}));
  assert.deepEqual(status().attention, []);
  assert.match(status(later).attention.join('\n'), /^Payment ch_lost of \S+, \$20\.00: no account/);
  await s.hook(charge({id: 'ch_lost', customer: 'cus_lost', amount_refunded: 500}, 'charge.refunded'));
  assert.match(status(later).attention.join('\n'), /^Payment ch_lost of \S+, \$15\.00: no account/);
  await s.hook(charge({id: 'ch_lost', customer: 'cus_lost', amount_refunded: 2000}, 'charge.refunded'));
  assert.deepEqual(status(later).attention, []);

  await plan('sub_1', 'cus_1');
  await s.hook(checkout(s.userId, {customer: 'cus_2'}));
  await plan('sub_2', 'cus_2');
  assert.match(status().attention.join('\n'), /^One account has 2 running subscriptions: sub_1, sub_2\./);
  await plan('sub_2', 'cus_2', {cancel_at_period_end: true});
  assert.deepEqual(status(), {running: 1, cancelled: 0, attention: []});
  await plan('sub_1', 'cus_1', {cancel_at_period_end: true});
  assert.deepEqual(status(), {running: 0, cancelled: 1, attention: []});

  await s.hook(charge({id: 'ch_tiny', amount: 50, amount_captured: 50}));
  assert.match(status().attention.join('\n'), /^Payment ch_tiny of \S+, \$0\.50: it left no credit/);
  await s.hook(charge({id: 'ch_tiny', amount: 50, amount_captured: 50, amount_refunded: 50}, 'charge.refunded'));

  // The account is deleted, but Stripe still has a subscription and charges again.
  await plan('sub_3', 'cus_1');
  assert.equal((await s.json('DELETE', '/api/me', {password: 'correct horse battery', subscriptionCancelled: true})).status, 200);
  assert.match(status().attention.join('\n'), /^Subscription sub_3 still runs for a deleted account\. Cancel it in Stripe\.$/);
  await s.hook(charge({id: 'ch_after'}));
  const {running, cancelled, attention} = status();
  assert.deepEqual([running, cancelled, attention.length], [0, 0, 2]); // the payment from before the deletion is settled
  assert.match(attention[0], /^Payment ch_after of \S+, \$20\.00: charged for a deleted account/);
});

const TRIAL = {creditCents: 5, profitShareBps: 1000};
/** A payment of somebody else that brought this much profit. A tenth of it may go to trials once Stripe has paid it out. */
const earn = (s, dollars, days = 15) => s.db.prepare(`INSERT INTO payments (charge_id,customer_id,amount_cents,refunded_cents,credit_micro_usd,created_at,profit_micro_usd)
  VALUES (?,'cus_other',10000,0,1,?,?)`).run(randomUUID(), Date.now() - days * 86_400_000, dollars * 1e6);
/** Signs up another person and sends messages as them. */
async function join(s, email) {
  const {status} = await s.json('POST', '/api/register', {email, password: 'correct horse battery'});
  assert.equal(status, 201);
  const {id} = await s.json('POST', '/api/conversations');
  return async (extra = {}) => {
    const r = await s.call('POST', `/api/conversations/${id}/messages`, {requestId: randomUUID(), content: 'Hi', model: 'cloud:big', ...extra});
    return {status: r.status, last: JSON.parse((await r.text()).trim().split('\n').at(-1))};
  };
}

test('a free trial starts with the first message, once, and never costs more than its credit', async t => {
  const s = await start(t, {trial: TRIAL}), trial = async () => (await s.json('GET', '/api/billing')).trial;
  assert.equal((await s.chat()).last.error, 'paid_usage_disabled');
  earn(s, 100);
  assert.equal(await trial(), null); // nothing is promised while paid AI is off
  s.enable();
  assert.deepEqual(await trial(), {started: false, creditMicroUsd: 50_000, messages: 7});
  assert.equal(s.balance(), 0); // an account that is only opened uses nothing up
  s.behaviour.cloud = res => res.end(sse(delta('Hello', 'stop'), usage(1000, 500), '[DONE]')); // what a short message is assumed to use
  let sent = 0, answer;
  while ((answer = await s.chat()).status === 200) { sent++; assert.equal((await trial()).started, true); }
  assert.deepEqual([answer.status, answer.last.error], [402, 'insufficient_credit']);
  assert.ok(sent >= 7, `${sent} messages`); // at least what was promised
  assert.equal(s.calls.cloud.length, sent);
  assert.equal(s.balance(), 50_000 - sent * 6000);
  assert.deepEqual(await trial(), {started: true, creditMicroUsd: s.balance(), messages: 0});
  const {entries} = await s.json('GET', '/api/billing/history');
  assert.deepEqual([entries.at(-1).kind, entries.at(-1).amountMicroUsd], ['trial', 50_000]);
  assert.equal(entries.reduce((n, e) => n + e.amountMicroUsd, 0), s.balance());

  await s.pay(); // a customer has no trial any more, but keeps what is left of it
  assert.equal(await trial(), null);
  assert.equal(s.balance(), 7_900_000 + 50_000 - sent * 6000);
  assert.equal((await s.chat()).status, 200);
});

test('free trials are paid only from profit that customers have brought', async t => {
  const s = await start(t, {trial: TRIAL}), offered = async () => Boolean((await s.json('GET', '/api/billing')).trial);
  s.enable();
  assert.equal(await offered(), false); // no customer, no trial
  assert.deepEqual((({status, last}) => [status, last.error])(await s.chat()), [402, 'insufficient_credit']);
  earn(s, 1, 13);
  assert.equal(await offered(), false); // Stripe has not paid it out yet
  earn(s, 1); // $0.10 for trials: two of them
  assert.equal(await offered(), true);
  assert.equal((await s.chat()).status, 200);
  assert.equal((await s.json('DELETE', '/api/me', {password: 'correct horse battery'})).status, 200);
  const again = await join(s, 'a@example.com');
  assert.equal((await again()).status, 200); // a deleted account gives nothing back
  const third = await join(s, 'c@example.com');
  assert.equal(await offered(), false);
  assert.deepEqual((({status, last}) => [status, last.error])(await third()), [402, 'insufficient_credit']);
  assert.equal(s.calls.cloud.length, 2);
  earn(s, 1);
  assert.equal(await offered(), true);
  s.db.prepare('UPDATE payments SET refunded_cents=5000').run(); // half of everything was refunded
  assert.equal(await offered(), false);
});

test('costs that no payment sets aside are taken from the profit before trials', async t => {
  const config = {...CONFIG, monthlyCostsCents: 200, disputeFeeCents: 1200}, costs = costsAfterwards(config);
  const s = await start(t, {trial: TRIAL, config}), offered = async () => Boolean((await s.json('GET', '/api/billing')).trial);
  s.enable();
  assert.equal(s.ledger.earned(costs), 0); // nothing is counted before the first payment
  earn(s, 2);
  assert.deepEqual([s.ledger.earned(costs), await offered()], [0, false]); // the domain took all of it
  earn(s, 1);
  assert.deepEqual([s.ledger.earned(costs), await offered()], [1_000_000, true]);
  assert.equal(s.ledger.earned(costs, Date.now() + 30 * 86_400_000), -1_000_000); // the next month has begun

  // A dispute costs the profit of the payment, its fee, Stripe's fee for the dispute and the AI that was used.
  await s.pay();
  const before = s.ledger.earned(costs), {profit_micro_usd: profit, credit_micro_usd: credit} = s.db.prepare("SELECT * FROM payments WHERE charge_id='ch_1'").get();
  assert.equal((await s.chat()).status, 200);
  const used = credit - s.balance();
  assert.ok(used > 0);
  assert.equal(await s.hook(event('charge.dispute.created', {charge: 'ch_1'})), 200);
  assert.equal(await s.hook(event('charge.dispute.created', {charge: 'ch_1'})), 200); // told twice, counted once
  assert.equal(s.ledger.earned(costs), before - profit - 1_100_000 - 12_000_000 - used);
  assert.equal(await offered(), false);
  // A plain refund has no dispute fee.
  s.db.exec("UPDATE payments SET disputed=0 WHERE charge_id='ch_1'");
  assert.equal(s.ledger.earned(costs), before - profit - 1_100_000 - used);
});

test('a refund of the amount the operator is told never costs AI that was used', async t => {
  const s = await start(t);
  s.enable(); await s.pay();
  const can = () => refundable(s.db, s.ledger, 'ch_1');
  assert.equal(refundable(s.db, s.ledger, 'ch_none'), null);
  assert.deepEqual([can().cents, can().usedShare], [2000, 0]); // nothing used: all of it
  const {id} = await s.json('POST', '/api/conversations');
  for (let i = 0; i < 3; i++) assert.equal((await s.call('POST', `/api/conversations/${id}/messages`, {requestId: randomUUID(), content: 'Hi', model: 'cloud:big'}).then(r => r.text())).includes('done'), true);
  const {cents} = can();
  assert.ok(cents < 2000 && cents > 1980, String(cents));
  assert.equal(await s.hook(charge({amount_refunded: 500}, 'charge.refunded')), 200);
  assert.equal(can().cents, cents - 500);
  assert.equal(await s.hook(charge({amount_refunded: cents}, 'charge.refunded')), 200);
  assert.ok(s.balance() >= 0 && s.balance() < 10_000, String(s.balance())); // less than the credit of one cent is left
  assert.equal(can().cents, 0);
});

test('two first messages at once start one trial, and its rules hold in the ledger', async t => {
  const s = await start(t, {trial: TRIAL}), offer = {creditMicroUsd: 50_000, profitShareBps: 1000};
  s.enable(); earn(s, 1);
  const {id} = await s.json('POST', '/api/conversations');
  const other = s.call('POST', `/api/conversations/${id}/messages`, {requestId: randomUUID(), content: 'Hi', model: 'cloud:big'});
  assert.deepEqual([(await s.chat()).status, (await other).status], [200, 200]);
  assert.equal(s.ledger.history(s.userId).filter(e => e.kind === 'trial').length, 1);

  const given = who => s.ledger.startTrial(who, offer);
  assert.deepEqual([given('p1'), given('p1'), given('p2')], [true, false, false]);
  earn(s, 100);
  assert.deepEqual([given('p2'), given('p1')], [true, false]);
  s.ledger.credit('customer', 'stripe:ch_9', 1000);
  assert.equal(given('customer'), false); // who has paid needs none
  // What customers have paid for comes first: trials get no room that is needed for it.
  s.enable(7); s.ledger.credit('customer', 'stripe:ch_10', 6_900_000);
  assert.equal(given('p4'), false);
  s.enable(1000);
  s.ledger.setSpendControl({...s.ledger.spendControl(), paidEnabled: false});
  assert.equal(given('p4'), false);
});

test('one address can start only a few trials a day, and is told so', async t => {
  const s = await start(t, {trial: TRIAL});
  s.enable(); earn(s, 100);
  for (let i = 0; i < 5; i++) assert.equal((await (await join(s, `p${i}@example.com`))()).status, 200);
  const sixth = await join(s, 'p5@example.com');
  assert.deepEqual((({status, last}) => [status, last.error])(await sixth()), [402, 'trial_unavailable']);
  assert.equal(s.calls.cloud.length, 5);
  await s.json('POST', '/api/login', {email: 'p0@example.com', password: 'correct horse battery'}); // a trial that has started goes on
  const {id} = await s.json('POST', '/api/conversations');
  assert.equal((await s.call('POST', `/api/conversations/${id}/messages`, {requestId: randomUUID(), content: 'Hi', model: 'cloud:big'})).status, 200);
});

test('settings of the free trial that make no sense stop the start', async () => {
  const cloud = new CloudAI({url: 'https://ai.example/v1', models: [MODEL]}, KEY);
  assert.deepEqual(freeTrial(TRIAL, cloud, CONFIG), {creditMicroUsd: 50_000, profitShareBps: 1000, costs: {monthlyMicroUsd: 0, disputeMicroUsd: 0, feeBps: 400, feeFixedMicroUsd: 300_000}});
  assert.equal(freeTrial(undefined, cloud), null);
  for (const bad of [{creditCents: 5}, {creditCents: 0, profitShareBps: 1000}, {creditCents: 1.5, profitShareBps: 1000}, {creditCents: 5, profitShareBps: 10_001},
    {creditCents: 5, profitShareBps: 0}, {creditCents: 1, profitShareBps: 1000}]) assert.throws(() => freeTrial(bad, cloud, CONFIG), /trial/); // the last is not enough for one message
});
