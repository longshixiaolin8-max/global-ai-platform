// Operator commands, run where the server's database is:
//   node server/operator.mjs status        money in, AI cost, credit owed
//   node server/operator.mjs on <dollars>  allow paid AI up to this much per month, for all customers together
//   node server/operator.mjs off           stop paid AI at once
import {existsSync} from 'node:fs';
import {openDatabase} from './db.mjs';
import {Ledger} from './ledger.mjs';

const path = process.env.DATABASE_PATH ?? 'data/platform.sqlite';
const [command = 'status', limit] = process.argv.slice(2);
if (!existsSync(path)) fail(`No database at ${path}. Start the server once first.`);
const ledger = new Ledger(openDatabase(path));
if (command === 'on') {
  if (!/^\d{1,7}(\.\d{1,2})?$/.test(limit ?? '') || Number(limit) <= 0) fail('Give the monthly limit in US dollars, for example: on 50');
  ledger.setSpendControl({paidEnabled: true, monthlyLimitMicroUsd: Math.round(Number(limit) * 1e6)});
} else if (command === 'off') ledger.setSpendControl({...ledger.spendControl(), paidEnabled: false});
else if (command !== 'status') fail('Use: status, on <dollars> or off');

const usd = micro => `$${(micro / 1e6).toFixed(2)}`;
const {paidEnabled, monthlyLimitMicroUsd} = ledger.spendControl(), m = ledger.money();
console.log(`Paid AI:                    ${paidEnabled ? `on, up to ${usd(monthlyLimitMicroUsd)} a month` : 'off'}
AI cost this month:         ${usd(ledger.platformCommitted())} (including requests in progress)

Since the start
Received from customers:    ${usd(m.receivedMicroUsd)}
Refunded or disputed:       ${usd(m.refundedMicroUsd)}
AI cost:                    ${usd(m.aiCostMicroUsd)}
Unused credit of customers: ${usd(m.unusedCreditMicroUsd)}
Left if all credit is used: ${usd(m.receivedMicroUsd - m.refundedMicroUsd - m.aiCostMicroUsd - m.unusedCreditMicroUsd)}, before payment fees, tax, hosting and support`);

function fail(text) { console.error(text); process.exit(1); }
