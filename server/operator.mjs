// Operator commands, run where the server's database is:
//   node server/operator.mjs status        money in, AI cost, credit owed, payments that need attention
//   node server/operator.mjs on <dollars>  allow paid AI up to this much per month, for all customers together
//   node server/operator.mjs off           stop paid AI at once
//   node server/operator.mjs refund <charge> how much of a payment can be given back without paying for used AI
//   node server/operator.mjs backup <file> copy the whole database while the server runs
//   node server/operator.mjs ready         what is still missing before real customers can be served
//   node server/operator.mjs tell <file>   send a letter to all customers; its first line is the subject
//   node server/operator.mjs alert         send yourself a letter, only if something needs your attention
import {existsSync, mkdirSync, readFileSync, statfsSync, statSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {dirname, join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {costsAfterwards, refundable} from './billing.mjs';
import {openDatabase} from './db.mjs';
import {launchChecks, newestBackup} from './launch.mjs';
import {Ledger} from './ledger.mjs';
import {Mailer} from './mail.mjs';
import {paymentStatus} from './subscriptions.mjs';

const path = process.env.DATABASE_PATH ?? 'data/platform.sqlite';
const [command = 'status', limit] = process.argv.slice(2);
if (!existsSync(path)) fail(`No database at ${path}. Start the server once first.`);
if (command === 'backup') backup(limit);
const db = openDatabase(path), ledger = new Ledger(db), usd = micro => `${micro < 0 ? '-' : ''}$${(Math.abs(micro) / 1e6).toFixed(2)}`;
const paid = process.env.PAID_CONFIG ? JSON.parse(readFileSync(process.env.PAID_CONFIG, 'utf8')) : null;
if (command === 'refund') refund(limit);
if (command === 'ready') ready();
if (command === 'tell') await tell(limit);
if (command === 'on') {
  if (!/^\d{1,7}(\.\d{1,2})?$/.test(limit ?? '') || Number(limit) <= 0) fail('Give the monthly limit in US dollars, for example: on 50');
  ledger.setSpendControl({paidEnabled: true, monthlyLimitMicroUsd: Math.round(Number(limit) * 1e6)});
} else if (command === 'off') ledger.setSpendControl({...ledger.spendControl(), paidEnabled: false});
else if (command !== 'status' && command !== 'alert') fail('Use: status, on <dollars>, off, refund <charge>, backup <file>, ready, tell <file> or alert');

const {paidEnabled, monthlyLimitMicroUsd} = ledger.spendControl(), m = ledger.money(), trials = ledger.trials();
const {running, cancelled, attention} = paymentStatus(db);
const settings = paid?.billing ?? null;
const left = settings && ledger.earned(costsAfterwards(settings)) - trials.totalMicroUsd;
const {bavail, bsize} = statfsSync(dirname(path)), size = statSync(path).size, free = bavail * bsize, space = bytes => bytes < 1e9 ? `${(bytes / 1e6).toFixed(1)} MB` : `${(bytes / 1e9).toFixed(1)} GB`;
// A backup needs as much space again. Without space no chat can be saved.
if (free < 2 * size + 1e9) attention.unshift(`The disk is nearly full: ${space(free)} left. Move to a larger server or disk before it is used up`);
// In Japan, credit paid in advance has to be reported once more than 10 million yen of it are unused at the end of March or September.
if (m.unusedCreditMicroUsd > 40_000e6) attention.push(`Customers hold ${usd(m.unusedCreditMicroUsd)} of unused credit. Ask a lawyer whether it has to be reported under the Payment Services Act (more than 10 million yen on March 31 or September 30)`);
// Set where a daily backup is expected.
if (process.env.BACKUP_FOLDER && Date.now() - newestBackup(process.env.BACKUP_FOLDER) > 36 * 3_600_000) attention.unshift(`The newest backup in ${process.env.BACKUP_FOLDER} is older than a day and a half, or there is none`);
if (command === 'alert') await alert();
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
Left for you:               ${settings ? `${usd(left)}, after trials, refunds, disputes and the monthly costs` : 'set PAID_CONFIG to the settings file to see it'}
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
  const copy = new DatabaseSync(file);
  // Chats that are not kept must not live on in a copy.
  copy.exec('PRAGMA foreign_keys=ON; PRAGMA secure_delete=ON');
  if (copy.prepare("SELECT 1 FROM pragma_table_info('conversations') WHERE name='temporary'").get()) copy.exec('DELETE FROM conversations WHERE temporary=1');
  if (copy.prepare('PRAGMA integrity_check').get().integrity_check !== 'ok') fail('The copy is damaged. Do not rely on it.');
  const {accounts} = copy.prepare('SELECT count(*) AS accounts FROM users').get();
  copy.close();
  console.log(`Saved ${file}: ${accounts} accounts, ${(statSync(file).size / 1e6).toFixed(1)} MB, checked.`);
  process.exit(0);
}

function ready() {
  const {bavail, bsize} = statfsSync(dirname(path));
  const checks = launchChecks({settings: paid, env: process.env, control: ledger.spendControl(), backups: process.env.BACKUP_FOLDER ?? join(dirname(path), 'backups'), freeBytes: bavail * bsize});
  for (const {ok, text} of checks) console.log(`${ok ? 'ok     ' : 'MISSING'} ${text}`);
  const missing = checks.filter(c => !c.ok).length;
  console.log(missing ? `\n${missing} of ${checks.length} are missing. docs/LAUNCH.md says how to do each of them.` : '\nEverything that can be checked here is in place.');
  process.exit(missing ? 1 : 0);
}

function mailer() {
  if (!paid?.mail) fail('Set PAID_CONFIG to a settings file with "mail".');
  return new Mailer(paid.mail, process.env.MAIL_KEY, {replyTo: paid.service?.email});
}

/** Only to people whose address is known to be theirs, or who have paid. Whoever has got this letter does not get it again, so it can be started again the next day. */
async function tell(file) {
  if (!file || !existsSync(file)) fail('Give the file with the letter: the subject in the first line, then an empty line, then the text.');
  const letter = readFileSync(file, 'utf8').replace(/\r\n/g, '\n').trim(), [subject, empty, ...lines] = letter.split('\n'), text = lines.join('\n').trim();
  if (!text || empty.trim() || subject.length > 150) fail('The first line must be the subject, up to 150 characters, then an empty line, then the text.');
  const mail = mailer(), id = createHash('sha256').update(letter).digest('hex');
  const open = db.prepare(`SELECT id, email FROM users WHERE (confirmed_at IS NOT NULL OR id IN (SELECT user_id FROM payment_customers))
    AND id NOT IN (SELECT user_id FROM letters_sent WHERE letter=?) ORDER BY created_at`).all(id);
  let sent = 0, refused = 0;
  for (const user of open) {
    try { await mail.send({to: user.email, subject, text, canWait: true}); } catch (error) {
      refused++;
      console.error(`Not sent: ${error.message}`);
      if (/^No more mail today|answered (?:401|403|429)$/.test(error.message)) break; // the others would fail as well
      continue;
    }
    db.prepare('INSERT OR IGNORE INTO letters_sent VALUES (?,?)').run(id, user.id);
    sent++;
    await new Promise(resolve => setTimeout(resolve, 200)); // mail services take only a few a second
  }
  console.log(`Sent to ${sent} of ${open.length}.${sent < open.length ? ' Run the same command again tomorrow for the others.' : ''}`);
  process.exit(refused ? 1 : 0);
}

async function alert() {
  if (attention.length) await mailer().send({to: paid.service.email, subject: `Needs your attention (${attention.length})`, text: attention.map(line => `- ${line}`).join('\n')});
  console.log(attention.length ? `Sent: ${attention.length}` : 'Nothing needs your attention.');
  process.exit(0);
}

/** The refund itself is made in Stripe, which then tells the server to take the credit back. */
function refund(charge) {
  if (!charge) fail('Give the id of the payment in Stripe, for example: refund ch_123');
  const r = refundable(db, ledger, charge);
  if (!r) fail(`No payment ${charge} that gave credit.`);
  console.log(`Payment ${charge}: ${usd(r.amountCents * 1e4)}${r.refundedCents ? `, ${usd(r.refundedCents * 1e4)} of it already refunded` : ''}
Used of its credit:         ${Math.ceil(r.usedShare * 100)}%
Can be refunded:            ${usd(r.cents * 1e4)}

Refund this amount in Stripe soon; the customer can go on using the credit until then. Used credit is not refunded according to
the plan dialog, but the law of the customer's country may ask for more. Stripe keeps its fee for the payment.`);
  process.exit(0);
}

function fail(text) { console.error(text); process.exit(1); }
