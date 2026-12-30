import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {DatabaseSync} from 'node:sqlite';
import {MIGRATIONS, openDatabase, tx} from '../server/db.mjs';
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

// The sums kept in the database, and the same from every entry since the start.
const kept = (ledger, now, accounts) => [ledger.platformCommitted(now), ledger.unusedCredit(), ledger.earned({}, now), ...accounts.map(a => ledger.balance(a).availableMicroUsd)];
function added(db, now, accounts) {
  const at = new Date(now), entries = db.prepare('SELECT * FROM ledger_entries').all(), requests = db.prepare('SELECT * FROM reservations').all(), sum = (list, value) => list.reduce((n, x) => n + value(x), 0);
  const of = a => sum(entries.filter(e => e.account_id === a), e => e.amount_micro_usd), all = [...new Set(entries.map(e => e.account_id))].map(of), held = requests.filter(r => r.state === 'reserved');
  const month = requests.filter(r => r.state === 'settled' && r.created_at >= Date.UTC(at.getUTCFullYear(), at.getUTCMonth()) && r.created_at < Date.UTC(at.getUTCFullYear(), at.getUTCMonth() + 1));
  return [sum(month, r => r.actual_cost_micro_usd) + sum(held, r => r.max_cost_micro_usd), sum(all, n => Math.max(n, 0)), sum(all, n => Math.min(n, 0)),
    ...accounts.map(a => of(a) - sum(held.filter(r => r.account_id === a), r => r.max_cost_micro_usd))];
}

test('the sums that are kept are those of all entries, whatever happens', () => {
  const {db, ledger} = setup(), accounts = ['a', 'b', 'c', 'nobody'], open = [];
  ledger.setSpendControl({paidEnabled: true, monthlyLimitMicroUsd: 1e9});
  let seed = 7, now = Date.parse('2026-11-29T00:00:00Z');
  const random = n => (seed = seed * 16807 % 2147483647) % n;
  for (let i = 0; i < 1000; i++) {
    const a = accounts[random(3)], what = random(8);
    now += random(4) * 2 * 3_600_000; // over several months
    if (what === 0) ledger.credit(a, `pay-${i}`, 1 + random(500), now);
    else if (what === 1) ledger.clawback(a, `refund-${i}`, 1 + random(300), now);
    else if (what < 5) { if (ledger.reserve({accountId: a, requestId: `r${i}`, maxCostMicroUsd: 1 + random(60), plan: {...plan, maxConcurrent: 50}, ttlMs: 40 * 3_600_000, now}).ok) { open.push([a, `r${i}`]); if (random(2)) ledger.markDispatched(a, `r${i}`); } }
    else if (what === 5 && open.length) { const r = open.splice(random(open.length), 1)[0], cost = random(80); for (const again of [1, 2]) ledger.settle(...r, {actualCostMicroUsd: cost, now}); ledger.setSpendControl({paidEnabled: true, monthlyLimitMicroUsd: 1e9}); }
    else if (what === 6 && open.length) ledger.cancel(...open[random(open.length)], now);
    else if (what === 7) assert.throws(() => tx(db, () => { ledger.credit(a, `lost-${i}`, 1000, now); throw new Error('undone'); }), /undone/);
    assert.deepEqual(kept(ledger, now, accounts), added(db, now, accounts), `after step ${i}`);
  }
  assert.ok(db.prepare('SELECT COUNT(*) AS n FROM month_costs').get().n > 2);
  assert.ok(db.prepare("SELECT COUNT(*) AS n FROM ledger_entries WHERE kind='usage'").get().n > 80);
});

test('the sums of an older database are taken over', () => {
  const dir = mkdtempSync(join(tmpdir(), 'migrate-'));
  try {
    const path = join(dir, 'old.sqlite'), old = new DatabaseSync(path), n = MIGRATIONS.findIndex(m => m.includes('CREATE TABLE account_totals'));
    for (const m of MIGRATIONS.slice(0, n)) old.exec(m);
    old.exec(`PRAGMA user_version=${n}`);
    const request = old.prepare(`INSERT INTO reservations (account_id,request_id,units,max_cost_micro_usd,actual_cost_micro_usd,state,created_at,expires_at) VALUES (?,?,1,90,?,?,?,${T + 1e9})`);
    const entry = old.prepare('INSERT INTO ledger_entries (account_id,kind,reference,amount_micro_usd,created_at) VALUES (?,?,?,?,1)');
    for (const [a, id, cost, state, at] of [['a', '1', 30, 'settled', '2026-11-30T23:59:59.999Z'], ['a', '2', 40, 'settled', '2026-12-01T00:00:00Z'], ['b', '3', 25, 'settled', '2026-12-16T00:00:00Z'], ['b', '4', null, 'reserved', '2026-12-16T00:00:00Z'], ['b', '5', null, 'cancelled', '2026-12-16T00:00:00Z']])
      request.run(a, id, cost, state, Date.parse(at));
    for (const e of [['a', 'credit', 'pay', 500], ['a', 'usage', '1', -30], ['a', 'usage', '2', -40], ['b', 'credit', 'pay', 20], ['b', 'usage', '3', -25]]) entry.run(...e);
    old.close();
    const db = openDatabase(path), ledger = new Ledger(db);
    assert.deepEqual(kept(ledger, T, ['a', 'b']), [40 + 25 + 90, 430, -5, 430, -95]);
    assert.equal(ledger.platformCommitted(Date.parse('2026-11-30T12:00:00Z')), 30 + 90);
    ledger.settle('b', '4', {actualCostMicroUsd: 10, now: T});
    db.exec(`INSERT INTO reservations (account_id,request_id,units,max_cost_micro_usd,actual_cost_micro_usd,state,created_at,expires_at) VALUES ('a','moved',1,9,7,'settled',${T},${T})`);
    assert.deepEqual(kept(ledger, T, ['a', 'b']), added(db, T, ['a', 'b']));
    db.close();
  } finally { rmSync(dir, {recursive: true}); }
});

test('nothing that a customer does reads the entries of everybody', () => {
  const {db, ledger} = funded(), prepare = db.prepare.bind(db), asked = new Set();
  db.prepare = sql => { asked.add(sql); return prepare(sql); };
  hold(ledger, '1', {maxCostMicroUsd: 40}); ledger.settle('a', '1', {actualCostMicroUsd: 30, now: T});
  hold(ledger, '2'); ledger.cancel('a', '2', T);
  ledger.trialOpen('new', {creditMicroUsd: 1, profitShareBps: 1000, costs: {}}, T); ledger.trialOf('a');
  ledger.room(T); ledger.balance('a'); ledger.costOf('a', '1'); ledger.usage('a', plan, T); ledger.history('a', 5);
  delete db.prepare;
  assert.ok(asked.size > 15);
  assert.match(prepare("EXPLAIN QUERY PLAN SELECT 1 FROM reservations WHERE account_id=? AND state='reserved'").get('a').detail, /reservations_held/); // not all requests of this customer
  for (const sql of asked) for (const {detail} of prepare(`EXPLAIN QUERY PLAN ${sql}`).all(...Array(sql.split('?').length - 1).fill(1)))
    assert.ok(!/^SCAN (e|r|ledger_entries|reservations)\b(?!.*reservations_open)/.test(detail), `${detail}: ${sql}`); // open requests are few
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
