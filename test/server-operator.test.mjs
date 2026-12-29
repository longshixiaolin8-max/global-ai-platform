import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync, readFileSync, rmSync, statSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {openDatabase} from '../server/db.mjs';
import {ChatStore} from '../server/chat-store.mjs';

test('a backup taken while the server has the database open can be opened again', t => {
  const dir = mkdtempSync(join(tmpdir(), 'backup-')), path = join(dir, 'live.sqlite'), file = join(dir, 'backups', 'copy.sqlite');
  t.after(() => rmSync(dir, {recursive: true, force: true}));
  const live = openDatabase(path);
  live.exec("INSERT INTO users (id,email,password_hash,plan,created_at) VALUES ('u','u@example.com','x','free',0)");
  const {id} = new ChatStore(live).create('u');
  new ChatStore(live).addTurn('u', id, {question: 'Q', answer: 'A', model: 'm', truncated: false});
  const passing = new ChatStore(live).create('u', {temporary: true}).id;
  new ChatStore(live).addTurn('u', passing, {question: 'WALRUS', answer: 'A', model: 'm', truncated: false});
  const run = (...args) => spawnSync(process.execPath, ['--no-warnings', fileURLToPath(new URL('../server/operator.mjs', import.meta.url)), ...args],
    {encoding: 'utf8', env: {...process.env, DATABASE_PATH: path}});

  assert.match(run('status').stdout, /Database: +0\.\d MB, \d+\.\d [MG]B left on its disk\n/);
  assert.match(run('status').stdout, /No payment needs your attention|The disk is nearly full/);
  live.exec("INSERT INTO payments (charge_id,customer_id,amount_cents,refunded_cents,created_at) VALUES ('ch_x','cus_x',2000,0,0)");
  assert.match(run('status').stdout, /Paying customers: +0\n[^]*Needs your attention \(\d\)\n[^]*- Payment ch_x of 1970-01-01, \$20\.00/);

  live.exec(`INSERT INTO payment_customers (customer_id,user_id) VALUES ('cus_x','u'); UPDATE payments SET credit_micro_usd=8000000, profit_micro_usd=5000000;
    INSERT INTO ledger_entries (account_id,kind,reference,amount_micro_usd,created_at) VALUES ('u','credit','stripe:ch_x',8000000,1),('u','usage','r',-2000000,2)`);
  assert.match(run('refund', 'ch_x').stdout, /Used of its credit: +25%\nCan be refunded: +\$15\.00\n/);
  assert.match(run('refund', 'ch_y').stderr, /No payment ch_y/);
  assert.match(run('status').stdout, /Left for you: +set PAID_CONFIG/);

  const saved = run('backup', file);
  assert.equal(saved.status, 0, saved.stderr);
  assert.match(saved.stdout, /1 accounts, .* checked/);
  assert.equal(statSync(file).mode & 0o777, 0o600);
  assert.equal(readFileSync(file).includes('WALRUS'), false); // a chat that is not kept is not in the copy
  assert.ok(new ChatStore(live).get('u', passing));
  live.exec('DELETE FROM users');
  live.close();
  const copy = openDatabase(file);
  assert.deepEqual(new ChatStore(copy).get('u', id).messages.map(m => m.content), ['Q', 'A']);
  copy.close();

  assert.match(run('backup', file).stderr, /already exists/);
  assert.match(run('backup', join(path, 'x.sqlite')).stderr, /backup failed/);
  assert.match(run('backup').stderr, /Give a file/);
});
