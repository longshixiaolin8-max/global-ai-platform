import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {openDatabase} from '../server/db.mjs';
import {Auth} from '../server/auth.mjs';
import {ChatStore} from '../server/chat-store.mjs';
import {Ledger} from '../server/ledger.mjs';
import {Schedules, within} from '../server/schedules.mjs';
import {nextRun, valid} from '../server/schedule-times.mjs';

const EVERY_DAY = '0123456', at = text => Date.parse(text), HOUR = 3_600_000;
const next = (task, after) => new Date(nextRun(task, at(after))).toISOString().slice(0, 16);

test('the next time: in the time zone of the person, on the chosen days', () => {
  const tokyo = {days: EVERY_DAY, minutes: 8 * 60, timeZone: 'Asia/Tokyo'};
  assert.equal(next(tokyo, '2026-12-29T22:59:59Z'), '2026-12-29T23:00', '8:00 on the 30th in Tokyo');
  assert.equal(next(tokyo, '2026-12-29T23:00:00Z'), '2026-12-30T23:00', 'the time itself is over');
  assert.equal(next({...tokyo, days: '1'}, '2026-12-29T00:00:00Z'), '2027-01-03T23:00', 'Monday in Tokyo is still Sunday in London');
  assert.equal(next({days: '12345', minutes: 0, timeZone: 'America/New_York'}, '2027-01-01T05:00:00Z'), '2027-01-04T05:00', 'from Friday to Monday');
  assert.equal(next({days: '2', minutes: 600, timeZone: 'UTC'}, '2026-12-29T10:00:00Z'), '2027-01-05T10:00', 'the same day a week later');
  assert.equal(next({days: EVERY_DAY, minutes: 30, timeZone: 'Asia/Kathmandu'}, '2026-12-29T00:00:00Z'), '2026-12-29T18:45', '5 hours and 45 minutes');
});

test('when the clocks change, each date still has exactly one time', () => {
  const newYork = {days: EVERY_DAY, minutes: 150, timeZone: 'America/New_York'}; // 2:30
  assert.equal(next(newYork, '2027-03-13T12:00:00Z'), '2027-03-14T07:30', 'there is no 2:30, so 3:30 summer time');
  assert.equal(next(newYork, '2027-03-14T07:30:00Z'), '2027-03-15T06:30');
  const twice = {...newYork, minutes: 90}; // 1:30 comes twice on November 7
  assert.equal(next(twice, '2027-11-06T12:00:00Z'), '2027-11-07T05:30', 'the first of the two');
  assert.equal(next(twice, '2027-11-07T05:30:00Z'), '2027-11-08T06:30', 'not the second');
  // Every date once, in a zone that changes at midnight and one that changes by half an hour.
  for (const timeZone of ['America/Santiago', 'Australia/Lord_Howe', 'Europe/London']) for (const minutes of [0, 30, 90, 125, 1439]) {
    let time = at('2027-01-01T12:00:00Z');
    const dates = new Set();
    for (let i = 0; i < 365; i++) {
      const then = nextRun({days: EVERY_DAY, minutes, timeZone}, time);
      assert.ok(then - time <= 37 * HOUR && then > time, `${timeZone} ${minutes} ${new Date(then).toISOString()}`);
      dates.add(new Intl.DateTimeFormat('en-CA', {timeZone, dateStyle: 'short'}).format(then));
      time = then;
    }
    assert.equal(dates.size, 365, `${timeZone} ${minutes}`);
  }
});

test('only real days, times and zones are taken', () => {
  const good = {days: '06', minutes: 1439, timeZone: 'Europe/Berlin'};
  assert.ok(valid(good));
  for (const bad of [{days: ''}, {days: '7'}, {days: '10'}, {days: '11'}, {days: 1}, {minutes: 1440}, {minutes: -1}, {minutes: 1.5}, {minutes: '8'}, {timeZone: 'Mars/Base'}, {timeZone: ''}, {timeZone: undefined}])
    assert.equal(valid({...good, ...bad}), false, JSON.stringify(bad));
});

test('one run holds and spends no more than its limit, however many calls it makes', () => {
  const db = openDatabase(), ledger = new Ledger(db), plan = {weeklyUnits: 1, monthlyUnits: 1, maxConcurrent: 5};
  ledger.setSpendControl({paidEnabled: true, monthlyLimitMicroUsd: 1e6});
  ledger.credit('a', 'pay', 1000);
  const money = within(ledger, 100), hold = (requestId, maxCostMicroUsd) => money.reserve({accountId: 'a', requestId, maxCostMicroUsd, plan, ttlMs: 1000}).ok;
  assert.equal(money.balance('a').availableMicroUsd, 100);
  assert.ok(hold('one', 60));
  assert.equal(money.reached, false);
  assert.equal(hold('two', 41), false);
  assert.equal(money.reached, true);
  money.markDispatched('a', 'one');
  money.settle('a', 'one', {actualCostMicroUsd: 10});
  assert.equal(money.balance('a').availableMicroUsd, 90);
  assert.ok(hold('three', 90));
  assert.equal(hold('four', 1), false);
  assert.ok(money.cancel('a', 'three').ok);
  assert.ok(hold('five', 90));
  ledger.reserve({accountId: 'a', requestId: 'other', maxCostMicroUsd: 880, plan, ttlMs: 1000});
  assert.equal(within(ledger, 100).balance('a').availableMicroUsd, 20, 'and never more than there is');
});

async function start(t, run) {
  const db = openDatabase(), auth = new Auth(db), chats = new ChatStore(db), logged = [];
  const people = [];
  for (const name of ['a', 'b', 'c', 'd', 'e']) people.push((await auth.register(`${name}@example.com`, 'correct horse battery')).userId);
  const schedules = new Schedules({db, run, log: e => logged.push(e.message)});
  t.after(() => schedules.stop());
  const add = (user = people[0], task = {}) => schedules.add(user, {id: randomUUID(), content: 'News', model: 'm', useWeb: false, days: EVERY_DAY, minutes: 480, timeZone: 'UTC', ...task}, 100).id;
  const due = (id, ago = 1) => db.prepare('UPDATE schedules SET next_at=? WHERE id=?').run(Date.now() - ago, id);
  const get = id => people.flatMap(p => schedules.list(p)).find(s => s.id === id);
  return {db, chats, schedules, people, add, due, get, logged};
}
const until = async done => { for (let i = 0; i < 300 && !done(); i++) await new Promise(resolve => setTimeout(resolve, 10)); assert.ok(done()); };

test('a task runs once when its time has come, also if the server was off for days', async t => {
  const runs = [], s = await start(t, async task => { runs.push(task.id); return {ok: true}; });
  const id = s.add(), other = s.add();
  s.due(id, 5 * 24 * HOUR);
  s.schedules.start(5);
  await until(() => s.get(id).lastResult === 'done');
  await new Promise(resolve => setTimeout(resolve, 60));
  assert.deepEqual(runs, [id]);
  assert.ok(Date.parse(s.get(id).nextAt) > Date.now());
  assert.equal(s.get(other).lastAt, null);
});

test('the next time is saved before the work, and a run cut off by the end of the server is not repeated', async t => {
  let finish;
  const s = await start(t, () => new Promise(resolve => { finish = resolve; })), id = s.add();
  s.due(id);
  s.schedules.start(5);
  await until(() => finish);
  assert.equal(s.get(id).lastResult, 'running');
  assert.ok(Date.parse(s.get(id).nextAt) > Date.now());
  const [left, kept] = [0, 1].map(() => s.chats.create(s.people[0], {schedule: id}).id);
  s.chats.addTurn(s.people[0], kept, {question: 'q', answer: 'a', model: 'm', truncated: false});
  const after = new Schedules({db: s.db, run: () => assert.fail('repeated'), log: assert.fail});
  after.start(5);
  assert.equal(s.get(id).lastResult, 'interrupted');
  assert.deepEqual(s.chats.list(s.people[0]).map(c => c.id), [kept], 'the empty chat of that run is gone');
  await new Promise(resolve => setTimeout(resolve, 40));
  await after.stop();
  finish({ok: true});
});

test('at most three run at once, and one of each person', async t => {
  let most = 0; const now = new Map(), order = [];
  const s = await start(t, async ({id, userId}) => {
    assert.ok(!now.has(userId), 'two of one person');
    now.set(userId, id); most = Math.max(most, now.size); order.push(userId);
    await new Promise(resolve => setTimeout(resolve, 20));
    now.delete(userId);
    return {ok: true};
  });
  for (const [i, person] of s.people.entries()) for (const more of [0, 1]) s.due(s.add(person), 100 - i - more);
  s.schedules.start(5);
  await until(() => order.length === 10 && !now.size);
  assert.equal(most, 3);
  assert.deepEqual(s.logged, []);
});

test('no credit or a limit that is too low pauses a task at once, other failures after three in a row', async t => {
  let result = {ok: false, reason: 'insufficient_credit'}, runs = 0;
  const s = await start(t, async () => { runs++; if (result === 'throw') throw new Error('broken'); return result; }), id = s.add();
  s.schedules.start(5);
  const once = async () => { const before = runs; s.due(id); await until(() => runs > before && s.get(id).lastResult !== 'running'); return s.get(id); };
  for (const reason of ['insufficient_credit', 'over_limit']) {
    result = {ok: false, reason};
    const {paused, nextAt, lastResult} = await once();
    assert.deepEqual([paused, nextAt, lastResult], [reason, null, reason]);
    assert.ok(s.schedules.pause(s.people[0], id, false));
    assert.equal(s.get(id).paused, null);
  }
  result = {ok: false, reason: 'cloud_failed'};
  assert.equal((await once()).paused, null);
  assert.equal((await once()).paused, null);
  result = {ok: true};
  await once();
  result = {ok: false, reason: 'cloud_failed'};
  assert.equal((await once()).paused, null, 'a success starts the count again');
  result = 'throw';
  assert.equal((await once()).paused, null);
  assert.equal((await once()).paused, 'failed');
  assert.deepEqual(s.logged, ['broken', 'broken']);
});

test('what nobody reads is no longer paid for', async t => {
  let runs = 0;
  const s = await start(t, async ({id, userId}) => { runs++; s.chats.arrived(s.chats.create(userId, {schedule: id}).id, ''); return {ok: true}; }), id = s.add();
  s.schedules.start(5);
  for (let i = 1; i <= 7; i++) { s.due(id); await until(() => runs === i && s.get(id).lastResult === 'done'); }
  s.due(id);
  await until(() => s.get(id).paused === 'unread');
  assert.equal(runs, 7);
  await new Promise(resolve => setTimeout(resolve, 5));
  s.schedules.pause(s.people[0], id, false);
  s.due(id);
  await until(() => runs === 8);
  assert.equal(s.get(id).paused, null, 'who goes on is not stopped by the old ones');
});

test('pausing during a run stays, and tasks of others cannot be touched', async t => {
  let finish;
  const s = await start(t, () => new Promise(resolve => { finish = resolve; })), id = s.add(), [me, other] = s.people;
  s.due(id);
  s.schedules.start(5);
  await until(() => finish);
  assert.ok(s.schedules.pause(me, id, true));
  finish({ok: false, reason: 'over_limit'});
  await until(() => s.get(id).lastResult === 'over_limit');
  assert.equal(s.get(id).paused, 'user');
  assert.equal(s.schedules.pause(other, id, false), false);
  assert.equal(s.schedules.remove(other, id), false);
  assert.deepEqual(s.schedules.list(other), []);
  assert.ok(s.schedules.remove(me, id));
  for (let i = 0; i < 10; i++) assert.ok(s.add());
  assert.deepEqual(s.schedules.add(me, {id: randomUUID(), content: 'x', model: 'm', useWeb: false, days: '1', minutes: 0, timeZone: 'UTC'}, 1), {ok: false, reason: 'too_many_tasks'});
  assert.ok(s.add(other));
});
