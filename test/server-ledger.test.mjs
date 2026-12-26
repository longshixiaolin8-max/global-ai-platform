import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {openDatabase} from '../server/db.mjs';
import {Ledger} from '../server/ledger.mjs';

const T = Date.parse('2026-12-16T12:00:00Z'); // Wednesday
const plan = {weeklyUnits: 3, monthlyUnits: 5, maxConcurrent: 10};
const setup = () => { const db = openDatabase(); return {db, ledger: new Ledger(db)}; };
const hold = (ledger, requestId, extra = {}) =>
  ledger.reserve({accountId: 'a', requestId, maxCostMicroUsd: 0, plan, ttlMs: 1000, now: T, ...extra});
const funded = (credit = 100, limit = 1000) => {
  const s = setup();
  s.ledger.credit('a', 'pay-1', credit, T);
  s.ledger.setSpendControl({paidEnabled: true, monthlyLimitMicroUsd: limit});
  return s;
};

test('weekly and monthly quotas both apply, and windows reset independently', () => {
  const {ledger} = setup();
  for (const r of ['1', '2', '3']) {
    assert.equal(hold(ledger, r).ok, true);
    ledger.settle('a', r, {actualCostMicroUsd: 0, now: T});
  }
  assert.deepEqual(hold(ledger, '4'), {ok: false, reason: 'weekly_quota_exceeded', resetsAt: '2026-12-21T00:00:00.000Z'});
  const nextWeek = Date.parse('2026-12-21T00:00:00Z');
  for (const r of ['5', '6']) assert.equal(hold(ledger, r, {now: nextWeek}).ok, true);
  assert.equal(hold(ledger, '7', {now: nextWeek}).reason, 'monthly_quota_exceeded');
});

test('cancelled requests return quota; other accounts are unaffected', () => {
  const {ledger} = setup();
  hold(ledger, '1');
  assert.equal(ledger.usage('a', plan, T).weekly.used, 1);
  assert.equal(ledger.usage('b', plan, T).weekly.used, 0);
  ledger.cancel('a', '1', T);
  assert.equal(ledger.usage('a', plan, T).weekly.used, 0);
});

test('a repeated request id is never authorised twice, whatever its state', () => {
  const {ledger} = setup();
  hold(ledger, '1');
  assert.equal(hold(ledger, '1').reason, 'duplicate_request');
  ledger.settle('a', '1', {actualCostMicroUsd: 0, now: T});
  assert.equal(hold(ledger, '1').state, 'settled');
  assert.equal(hold(ledger, '1', {accountId: 'b'}).ok, true);
});

test('concurrency limit', () => {
  const {ledger} = setup();
  const one = {plan: {...plan, maxConcurrent: 1}};
  assert.equal(hold(ledger, '1', one).ok, true);
  assert.equal(hold(ledger, '2', one).reason, 'too_many_active_requests');
  ledger.settle('a', '1', {actualCostMicroUsd: 0, now: T});
  assert.equal(hold(ledger, '2', one).ok, true);
});

test('paid usage is off by default even with a balance', () => {
  const {ledger} = setup();
  ledger.credit('a', 'pay-1', 1000, T);
  assert.equal(hold(ledger, '1', {maxCostMicroUsd: 1}).reason, 'paid_usage_disabled');
});

test('paid holds reduce the balance, and settlement returns the unused part', () => {
  const {ledger} = funded();
  assert.equal(hold(ledger, '1', {maxCostMicroUsd: 80}).ok, true);
  assert.equal(hold(ledger, '2', {maxCostMicroUsd: 21}).reason, 'insufficient_credit');
  assert.equal(ledger.settle('a', '1', {actualCostMicroUsd: 30, now: T}).ok, true);
  assert.deepEqual(ledger.balance('a'), {settledMicroUsd: 70, heldMicroUsd: 0, availableMicroUsd: 70});
  assert.equal(ledger.settle('a', '1', {actualCostMicroUsd: 30, now: T}).reason, 'already_settled');
  assert.equal(ledger.settle('a', '1', {actualCostMicroUsd: 31, now: T}).reason, 'conflicting_settlement');
  assert.equal(ledger.balance('a').settledMicroUsd, 70);
});

test('platform cap covers all accounts, including open holds', () => {
  const {ledger} = funded(100, 100);
  ledger.credit('b', 'pay-2', 100, T);
  assert.equal(hold(ledger, '1', {maxCostMicroUsd: 60}).ok, true);
  assert.equal(hold(ledger, '1', {accountId: 'b', maxCostMicroUsd: 41}).reason, 'platform_limit');
  assert.equal(hold(ledger, '1', {accountId: 'b', maxCostMicroUsd: 40}).ok, true);
});

test('a charge above the ceiling is recorded and stops paid usage', () => {
  const {ledger} = funded();
  hold(ledger, '1', {maxCostMicroUsd: 50});
  assert.equal(ledger.settle('a', '1', {actualCostMicroUsd: 130, now: T}).overrun, true);
  assert.equal(ledger.balance('a').availableMicroUsd, -30);
  assert.equal(ledger.spendControl().paidEnabled, false);
});

test('expired holds: undispatched are released, dispatched paid ones are charged in full', () => {
  const {ledger} = funded();
  hold(ledger, 'never-sent', {maxCostMicroUsd: 40});
  hold(ledger, 'sent', {maxCostMicroUsd: 25});
  assert.equal(ledger.markDispatched('a', 'sent'), true);
  assert.equal(ledger.cancel('a', 'sent', T).reason, 'cost_may_exist');
  assert.equal(ledger.recoverExpired(T + 999), 0);
  assert.equal(ledger.recoverExpired(T + 1000), 2);
  assert.deepEqual(ledger.balance('a'), {settledMicroUsd: 75, heldMicroUsd: 0, availableMicroUsd: 75});
});

test('payment events are idempotent, refunds claw back, entries are immutable', () => {
  const {db, ledger} = funded();
  assert.equal(ledger.credit('a', 'pay-1', 100, T).reason, 'already_recorded');
  assert.equal(ledger.credit('a', 'pay-1', 999, T).reason, 'conflicting_entry');
  ledger.clawback('a', 'refund-1', 150, T);
  assert.equal(ledger.balance('a').availableMicroUsd, -50);
  assert.equal(hold(ledger, '1', {maxCostMicroUsd: 1}).reason, 'insufficient_credit');
  assert.throws(() => db.exec('UPDATE ledger_entries SET amount_micro_usd=1'), /immutable/);
  assert.throws(() => db.exec('DELETE FROM ledger_entries'), /immutable/);
});

test('only paying customers can use paid AI, and profit is set aside before it', () => {
  const {ledger} = setup();
  ledger.setSpendControl({paidEnabled: true, monthlyLimitMicroUsd: 1_000_000_000});
  const big = {weeklyUnits: 1e6, monthlyUnits: 1e6, maxConcurrent: 1e6};
  // Nobody has a free allowance for paid AI: not the operator, not a user on the free plan.
  assert.equal(hold(ledger, 'free', {accountId: 'operator', maxCostMicroUsd: 1, plan: big}).reason, 'insufficient_credit');

  const payment = {collectedMinor: 20_000_000, paymentFeeMinor: 900_000, taxReserveMinor: 2_000_000, refundReserveMinor: 1_000_000,
    fixedCostAllocationMinor: 1_200_000, supportReserveMinor: 1_000_000, targetProfitMinor: 0, targetMarginBps: 3000};
  const {creditMicroUsd, protectedProfitMicroUsd} = ledger.creditPayment('a', 'evt-1', payment, T);
  assert.deepEqual([creditMicroUsd, protectedProfitMicroUsd], [7_900_000, 6_000_000]);
  assert.equal(ledger.creditPayment('a', 'evt-1', payment, T).reason, 'already_recorded');
  let spent = 0;
  for (let i = 0; ; i++) {
    const ceiling = 1 + (i * 7919) % 90_000;
    if (!hold(ledger, `r${i}`, {maxCostMicroUsd: ceiling, plan: big}).ok) break;
    ledger.markDispatched('a', `r${i}`);
    ledger.settle('a', `r${i}`, {actualCostMicroUsd: Math.ceil(ceiling * 0.7), now: T});
    spent += Math.ceil(ceiling * 0.7);
  }
  assert.ok(spent > 7_000_000 && spent <= creditMicroUsd, String(spent));

  // A payment that cannot cover its own costs buys no paid AI at all.
  assert.equal(ledger.creditPayment('b', 'evt-2', {...payment, collectedMinor: 5_000_000}, T).reason, 'nonviable_plan');
  assert.equal(ledger.creditPayment('b', 'evt-3', {...payment, taxReserveMinor: undefined}, T).reason, 'invalid_financial_inputs');
  assert.equal(ledger.balance('b').availableMicroUsd, 0);
});

test('invalid input fails closed', () => {
  const {ledger} = setup();
  for (const bad of [{units: 0}, {units: 1.5}, {maxCostMicroUsd: -1}, {maxCostMicroUsd: NaN}, {maxCostMicroUsd: undefined},
    {plan: undefined}, {plan: {}}, {ttlMs: 0}, {accountId: ''}, {requestId: null}])
    assert.equal(hold(ledger, 'x', bad).reason, 'invalid_reservation');
  assert.equal(ledger.credit('a', 'r', -5).ok, false);
});

test('separate processes cannot oversubscribe quota or balance, and state survives reopening', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ledger-'));
  try {
    const path = join(dir, 'test.sqlite');
    const db = openDatabase(path), ledger = new Ledger(db);
    ledger.credit('a', 'pay-1', 100, T);
    ledger.setSpendControl({paidEnabled: true, monthlyLimitMicroUsd: 1000});
    const worker = `
      const {openDatabase} = await import(process.argv[1] + 'db.mjs');
      const {Ledger} = await import(process.argv[1] + 'ledger.mjs');
      const ledger = new Ledger(openDatabase(process.argv[2]));
      let ok = 0;
      for (let i = 0; i < 40; i++) if (ledger.reserve({accountId: 'a', requestId: process.argv[3] + '-' + i, maxCostMicroUsd: 10,
        plan: {weeklyUnits: 500, monthlyUnits: 500, maxConcurrent: 500}, ttlMs: 60000, now: ${T}}).ok) ok++;
      console.log(ok);`;
    const base = new URL('../server/', import.meta.url).href;
    const runs = await Promise.all([1, 2, 3, 4].map(n => promisify(execFile)(process.execPath,
      ['--no-warnings', '--input-type=module', '-e', worker, base, path, String(n)])));
    assert.equal(runs.reduce((sum, r) => sum + Number(r.stdout), 0), 10); // 100 credit / 10 each
    db.close();
    const reopened = new Ledger(openDatabase(path));
    assert.deepEqual(reopened.balance('a'), {settledMicroUsd: 100, heldMicroUsd: 100, availableMicroUsd: 0});
  } finally { rmSync(dir, {recursive: true, force: true}); }
});
