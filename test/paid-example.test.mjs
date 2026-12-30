// The example settings are what an operator copies, and docs/PAID_AI.md explains them with numbers. Both must stay true.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {Billing, freeTrial, messagePlans} from '../server/billing.mjs';
import {ImageAI} from '../server/images.mjs';
import {CloudAI} from '../server/cloud-ai.mjs';
import {openDatabase} from '../server/db.mjs';
import {Ledger} from '../server/ledger.mjs';
import {reportLimit} from '../server/paid-calls.mjs';
import {WebSearch} from '../server/web-search.mjs';

const read = file => readFileSync(new URL(`../docs/${file}`, import.meta.url), 'utf8');

test('the example for Claude models starts, and the documented hold follows from it', () => {
  const text = read('PAID_AI.md'), ai = JSON.parse(/```json\n(\{\n  "api": "anthropic"[^]*?)```/.exec(text)[1]), cloud = new CloudAI(ai, 'key');
  assert.ok(text.includes(`up to $${(cloud.highestCost(ai.models[0]) / 1e6).toFixed(2)} for a message in the longest chat`));
});

test('the example settings start, and the documented credit, profit and messages follow from them', () => {
  const config = JSON.parse(read('paid-config.example.json')), db = openDatabase(':memory:');
  const cloud = new CloudAI(config.ai, 'key'), models = cloud.models().map(({id}) => cloud.model(id));
  messagePlans(config.plans);
  const {plans, creditPerTopUp} = new Billing({db, ledger: new Ledger(db), secret: 'whsec_x', config: {...config.billing, plans: config.plans.paid}});
  const trial = freeTrial(config.trial, cloud, config.billing), lines = read('PAID_AI.md').replaceAll('*', '').split('\n');
  const row = name => lines.find(line => line.startsWith(`| ${name} |`))?.split('|').slice(2, -1).map(cell => cell.trim());
  const dollars = micro => `$${(micro / 1e6).toFixed(2)}`, n = value => value.toLocaleString('en-US');

  assert.deepEqual(row('AI credit for the customer')?.map(cell => cell.split(' ')[0]), plans.map(p => dollars(p.creditMicroUsd)));
  assert.deepEqual(row('Profit'), config.plans.paid.map(p => `${dollars(p.priceCents * p.marginBps)} (${p.marginBps / 100}%)`));
  for (const [i, name] of ['everyday', 'strong'].entries()) {
    assert.deepEqual(row(`Short messages, only the ${name} model`), plans.map(p => n(cloud.messagesFor(models[i], p.creditMicroUsd).short)));
    assert.deepEqual(row(`Reports at their highest cost, only the ${name} model`), plans.map(p => n(Math.floor(p.creditMicroUsd / reportLimit(models[i])))));
  }
  assert.ok(lines.some(line => line.includes(`${config.trial.creditCents} cents, is about ${cloud.shortMessages(models[0], trial.creditMicroUsd)} short messages`)));
  assert.equal(dollars(creditPerTopUp), '$2.37');
  // The trial is enough for a report about a short file, at the most it can cost.
  const tokens = Number(/about ([\d,]+) tokens of text/.exec(lines.join('\n'))[1].replace(',', ''));
  assert.ok(reportLimit(models[0], tokens) <= trial.creditMicroUsd && reportLimit(models[0], tokens + 100) > trial.creditMicroUsd);
  assert.ok(reportLimit(models[0]) > trial.creditMicroUsd, 'not about a long one');
  // An answer from the web: the search, 1,500 more tokens to read, and an ordinary short message.
  const search = new WebSearch(config.search, 'key').costMicroUsd, round = v => Math.floor(v / 10) * 10;
  for (const [i, name] of ['everyday', 'strong'].entries()) {
    const {inputUsdPerMillion: input, outputUsdPerMillion: output} = models[i];
    assert.deepEqual(row(`Answers from the web, only the ${name} model`), plans.map(p => n(round(p.creditMicroUsd / (search + 2500 * input + 500 * output)))));
  }

  const images = new ImageAI(config.images, 'key');
  assert.deepEqual(row('Pictures at their highest cost'), plans.map(p => n(Math.floor(p.creditMicroUsd / images.highestMicroUsd))));

  // Profit and loss: what is left after the trials, the customers a server needs, refunds and disputes after all credit was used.
  const {feeBps, refundReserveBps, taxReserveBps, monthlyCostsCents, disputeFeeCents} = config.billing, SERVER = 10e6;
  assert.ok(taxReserveBps >= 10_000 * 27 / 127, 'the highest tax in the EU, 27% on top of the net price, is covered');
  const left = config.plans.paid.map(p => p.priceCents * p.marginBps * (1 - config.trial.profitShareBps / 10_000));
  const loss = config.plans.paid.map((p, i) => plans[i].creditMicroUsd + p.priceCents * feeBps);
  assert.deepEqual(row('Left for each customer after trials'), left.map(dollars));
  assert.deepEqual(row('Customers that pay for $12 a month: a server for $10 and other costs of $2'), left.map(micro => String(Math.ceil((SERVER + monthlyCostsCents * 1e4) / micro))));
  assert.deepEqual(row('Loss from one full refund after all credit was used'), loss.map(dollars));
  const kept = config.plans.paid.map((p, i) => left[i] + p.priceCents * refundReserveBps); // without a refund the reserve is kept, too
  assert.deepEqual(row('Such refunds that turn the profit into a loss, of all payments'), kept.map((k, i) => `${Math.floor(100 * k / (k + loss[i]))}%`));
  const disputed = loss.map(micro => micro + disputeFeeCents * 1e4);
  assert.deepEqual(row('Loss from one dispute after all credit was used'), disputed.map(dollars));
  assert.deepEqual(row('Other customers that make up for one such dispute'), kept.map((k, i) => String(Math.ceil(disputed[i] / k))));
});
