// Operator commands, run where the server's database is:
//   node server/operator.mjs status        money in, AI cost, credit owed, payments that need attention
//   node server/operator.mjs on <dollars>  allow paid AI up to this much per month, for all customers together
//   node server/operator.mjs off           stop paid AI at once
//   node server/operator.mjs backup <file> copy the whole database while the server runs
import {existsSync, mkdirSync, statfsSync, statSync} from 'node:fs';
import {dirname} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {openDatabase} from './db.mjs';
import {Ledger} from './ledger.mjs';
import {paymentStatus} from './subscriptions.mjs';

const path = process.env.DATABASE_PATH ?? 'data/platform.sqlite';
const [command = 'status', limit] = process.argv.slice(2);
if (!existsSync(path)) fail(`No database at ${path}. Start the server once first.`);
if (command === 'backup') backup(limit);
const db = openDatabase(path), ledger = new Ledger(db);
if (command === 'on') {
  if (!/^\d{1,7}(\.\d{1,2})?$/.test(limit ?? '') || Number(limit) <= 0) fail('Give the monthly limit in US dollars, for example: on 50');
  ledger.setSpendControl({paidEnabled: true, monthlyLimitMicroUsd: Math.round(Number(limit) * 1e6)});
} else if (command === 'off') ledger.setSpendControl({...ledger.spendControl(), paidEnabled: false});
else if (command !== 'status') fail('Use: status, on <dollars>, off or backup <file>');

const usd = micro => `$${(micro / 1e6).toFixed(2)}`;
const {paidEnabled, monthlyLimitMicroUsd} = ledger.spendControl(), m = ledger.money(), trials = ledger.trials();
const {running, cancelled, attention} = paymentStatus(db);
const {bavail, bsize} = statfsSync(dirname(path)), size = statSync(path).size, free = bavail * bsize, space = bytes => bytes < 1e9 ? `${(bytes / 1e6).toFixed(1)} MB` : `${(bytes / 1e9).toFixed(1)} GB`;
// A backup needs as much space again. Without space no chat can be saved.
if (free < 2 * size + 1e9) attention.unshift(`The disk is nearly full: ${space(free)} left. Move to a larger server or disk before it is used up`);
console.log(`Paid AI:                    ${paidEnabled ? `on, up to ${usd(monthlyLimitMicroUsd)} a month` : 'off'}
AI cost this month:         ${usd(ledger.platformCommitted())} (including requests in progress)
Paying customers:           ${running + cancelled}${cancelled ? `, ${cancelled} of them cancelled` : ''}
Database:                   ${space(size)}, ${space(free)} left on its disk

Since the start
Received from customers:    ${usd(m.receivedMicroUsd)}
Refunded or disputed:       ${usd(m.refundedMicroUsd)}
AI cost:                    ${usd(m.aiCostMicroUsd)}
Unused credit of customers: ${usd(m.unusedCreditMicroUsd)}
Profit set aside:           ${usd(ledger.profit())}
Free trials, paid from it:  ${trials.count}, ${usd(trials.totalMicroUsd)} (part of the AI cost and the unused credit)
Left if all credit is used: ${usd(m.receivedMicroUsd - m.refundedMicroUsd - m.aiCostMicroUsd - m.unusedCreditMicroUsd)}, before payment fees, tax, hosting and support
`);
console.log(attention.length ? [`Needs your attention (${attention.length})`, ...attention.map(line => `- ${line}`)].join('\n')
  : 'No payment needs your attention.');

// One consistent copy, also while people are chatting. It is opened and checked before it counts as a backup.
function backup(file) {
  if (!file) fail('Give a file for the copy, for example: backup backups/2027-01-31.sqlite');
  if (existsSync(file)) fail(`${file} already exists. Choose another name, so that no older backup is lost.`);
  process.umask(0o077); // the copy holds everybody's chats
  const db = new DatabaseSync(path);
  try {
    mkdirSync(dirname(file), {recursive: true, mode: 0o700});
    db.exec('PRAGMA busy_timeout=10000');
    db.prepare('VACUUM INTO ?').run(file);
  } catch (error) { fail(`The backup failed: ${error.message}`); } finally { db.close(); }
  const copy = new DatabaseSync(file, {readOnly: true});
  if (copy.prepare('PRAGMA integrity_check').get().integrity_check !== 'ok') fail('The copy is damaged. Do not rely on it.');
  const {accounts} = copy.prepare('SELECT count(*) AS accounts FROM users').get();
  copy.close();
  console.log(`Saved ${file}: ${accounts} accounts, ${(statSync(file).size / 1e6).toFixed(1)} MB, checked.`);
  process.exit(0);
}

function fail(text) { console.error(text); process.exit(1); }
