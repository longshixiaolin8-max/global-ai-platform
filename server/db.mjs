// SQLite storage. Every multi-step write goes through tx(), which takes the
// database write lock up front so check-then-write is atomic across processes.
import {DatabaseSync} from 'node:sqlite';
import {chmodSync} from 'node:fs';

export const MIGRATIONS = [`
  CREATE TABLE users (
    id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, password_hash TEXT NOT NULL,
    plan TEXT NOT NULL, created_at INTEGER NOT NULL
  ) STRICT;
  CREATE TABLE sessions (
    token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at INTEGER NOT NULL
  ) STRICT;
  CREATE INDEX sessions_by_user ON sessions(user_id);

  CREATE TABLE conversations (
    id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title TEXT NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
  ) STRICT;
  CREATE INDEX conversations_by_user ON conversations(user_id, updated_at);
  CREATE TABLE messages (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,
    conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
    role TEXT NOT NULL CHECK (role IN ('user','assistant')),
    content TEXT NOT NULL, model TEXT, truncated INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL
  ) STRICT;
  CREATE INDEX messages_by_conversation ON messages(conversation_id, seq);

  CREATE TABLE reservations (
    account_id TEXT NOT NULL, request_id TEXT NOT NULL,
    units INTEGER NOT NULL CHECK (units > 0),
    max_cost_micro_usd INTEGER NOT NULL CHECK (max_cost_micro_usd >= 0),
    actual_cost_micro_usd INTEGER CHECK (actual_cost_micro_usd >= 0),
    state TEXT NOT NULL CHECK (state IN ('reserved','settled','cancelled')),
    dispatched INTEGER NOT NULL DEFAULT 0,
    input_tokens INTEGER, output_tokens INTEGER,
    created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL, closed_at INTEGER,
    PRIMARY KEY (account_id, request_id)
  ) STRICT;
  CREATE INDEX reservations_by_account ON reservations(account_id, created_at);
  CREATE INDEX reservations_by_time ON reservations(created_at);
  CREATE INDEX reservations_open ON reservations(expires_at) WHERE state = 'reserved';
  CREATE TABLE ledger_entries (
    id INTEGER PRIMARY KEY AUTOINCREMENT, account_id TEXT NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('credit','clawback','usage')),
    reference TEXT NOT NULL, amount_micro_usd INTEGER NOT NULL, created_at INTEGER NOT NULL,
    UNIQUE (account_id, kind, reference)
  ) STRICT;
  CREATE TRIGGER ledger_no_update BEFORE UPDATE ON ledger_entries
    BEGIN SELECT RAISE(ABORT, 'ledger entries are immutable'); END;
  CREATE TRIGGER ledger_no_delete BEFORE DELETE ON ledger_entries
    BEGIN SELECT RAISE(ABORT, 'ledger entries are immutable'); END;
  CREATE TABLE spend_control (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    paid_enabled INTEGER NOT NULL, monthly_limit_micro_usd INTEGER NOT NULL
  ) STRICT;
  INSERT INTO spend_control VALUES (1, 0, 0);
`, `
  CREATE TABLE documents (
    id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name TEXT NOT NULL, characters INTEGER NOT NULL, created_at INTEGER NOT NULL,
    UNIQUE (user_id, name)
  ) STRICT;
  CREATE TABLE passages (
    id INTEGER PRIMARY KEY, document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    position INTEGER NOT NULL, start_line INTEGER NOT NULL, end_line INTEGER NOT NULL, content TEXT NOT NULL,
    UNIQUE (document_id, position)
  ) STRICT;
  CREATE VIRTUAL TABLE passage_index USING fts5(terms, tokenize='unicode61');
  INSERT INTO passage_index(passage_index, rank) VALUES ('secure-delete', 1);
  CREATE TRIGGER passages_unindex AFTER DELETE ON passages
    BEGIN DELETE FROM passage_index WHERE rowid = old.id; END;
  -- JSON list of the passages given to the model; NULL when files were not searched.
  ALTER TABLE messages ADD COLUMN sources TEXT;
`, `
  CREATE TABLE reports (
    id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    topic TEXT NOT NULL, model TEXT NOT NULL,
    state TEXT NOT NULL CHECK (state IN ('running','done','failed')),
    progress TEXT, result TEXT, error TEXT,
    created_at INTEGER NOT NULL, finished_at INTEGER
  ) STRICT;
  CREATE INDEX reports_by_user ON reports(user_id, created_at);
`, `
  ALTER TABLE passages ADD COLUMN page INTEGER; -- NULL for files without pages
`, `
  CREATE TABLE skills (
    id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name TEXT NOT NULL, description TEXT NOT NULL, instructions TEXT NOT NULL,
    UNIQUE (user_id, name)
  ) STRICT;
  ALTER TABLE messages ADD COLUMN skill TEXT; -- name of the skill used for an answer
`, `
  -- Kept when an account is deleted: these are accounting records.
  CREATE TABLE payment_customers (customer_id TEXT PRIMARY KEY, user_id TEXT NOT NULL) STRICT;
  CREATE TABLE payments (
    charge_id TEXT PRIMARY KEY, customer_id TEXT NOT NULL,
    amount_cents INTEGER NOT NULL, refunded_cents INTEGER NOT NULL,
    credit_micro_usd INTEGER, -- NULL until the customer is known
    taken_micro_usd INTEGER NOT NULL DEFAULT 0, -- credit taken back after refunds
    created_at INTEGER NOT NULL
  ) STRICT;
  CREATE INDEX payments_by_customer ON payments(customer_id);
`, `
  -- Meaning of a passage, one signed byte per dimension. Missing rows are filled in the background.
  CREATE TABLE passage_vectors (
    passage_id INTEGER PRIMARY KEY REFERENCES passages(id) ON DELETE CASCADE, vector BLOB NOT NULL
  ) STRICT;
`, `
  -- The same for older parts of long chats, filled when a question first needs them.
  CREATE TABLE message_vectors (
    message_id INTEGER NOT NULL REFERENCES messages(seq) ON DELETE CASCADE, part INTEGER NOT NULL,
    vector BLOB NOT NULL, PRIMARY KEY (message_id, part)
  ) STRICT;
`, `
  -- Pages that are pictures. The file is only kept until its waiting pages (a JSON list) are read.
  CREATE TABLE scans (
    document_id TEXT PRIMARY KEY REFERENCES documents(id) ON DELETE CASCADE,
    file BLOB, waiting TEXT NOT NULL, total INTEGER NOT NULL, found INTEGER NOT NULL DEFAULT 0
  ) STRICT;
  ALTER TABLE passages ADD COLUMN scanned INTEGER NOT NULL DEFAULT 0;
`, `
  -- Notes the user approved. They are sent with the user's messages.
  CREATE TABLE memories (
    id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    text TEXT NOT NULL, updated_at INTEGER NOT NULL
  ) STRICT;
  CREATE INDEX memories_by_user ON memories(user_id);
`, `
  -- Hash of a one-time code that replaces a forgotten password.
  ALTER TABLE users ADD COLUMN recovery_hash TEXT;
`, `
  ALTER TABLE users ADD COLUMN use_memory INTEGER NOT NULL DEFAULT 1;
  ALTER TABLE users ADD COLUMN suggest_memory INTEGER NOT NULL DEFAULT 1;
`, `
  -- Whole tables of Excel files, to calculate over all rows (tables.mjs). JSON: {name, title, columns, rows}.
  CREATE TABLE sheet_tables (
    document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    page INTEGER NOT NULL, first_row INTEGER NOT NULL, last_row INTEGER NOT NULL, data TEXT NOT NULL,
    PRIMARY KEY (document_id, page, first_row)
  ) STRICT;
`, `
  -- 0 for a customer who only bought extra credit once. Before this column there were only subscriptions.
  ALTER TABLE payment_customers ADD COLUMN subscription INTEGER NOT NULL DEFAULT 1;
  CREATE INDEX payment_customers_by_user ON payment_customers(user_id);
`, `
  ALTER TABLE reports ADD COLUMN cloud INTEGER NOT NULL DEFAULT 0; -- 1 when a cloud model wrote it at the customer's cost
`, `
  ALTER TABLE reservations ADD COLUMN model TEXT; -- name of the cloud model, for the customer's list of costs
`, `
  -- What Stripe said last about a subscription. ending: 1 when it is cancelled, even if the paid time still runs.
  CREATE TABLE subscriptions (
    subscription_id TEXT PRIMARY KEY, customer_id TEXT NOT NULL,
    ending INTEGER NOT NULL, ended INTEGER NOT NULL, told_at INTEGER NOT NULL
  ) STRICT;
  CREATE INDEX subscriptions_by_customer ON subscriptions(customer_id);
`, `
  ALTER TABLE payments ADD COLUMN plan TEXT; -- id of the paid plan; NULL for extra credit
  ALTER TABLE payments ADD COLUMN profit_micro_usd INTEGER NOT NULL DEFAULT 0; -- set aside from this payment
`, `
  ALTER TABLE payments ADD COLUMN disputed INTEGER NOT NULL DEFAULT 0; -- 1 when the bank took it back, which costs a fee as well
`, `
  -- Suggestions by a cloud model cost the customer something each time, so nobody gets them without choosing them.
  ALTER TABLE users ADD COLUMN suggest_paid INTEGER NOT NULL DEFAULT 0;
`, `
  -- A subscription moved to another plan, and Stripe's own time of a payment, to tell which payment was for that.
  ALTER TABLE subscriptions ADD COLUMN plan TEXT;
  ALTER TABLE subscriptions ADD COLUMN changed_at INTEGER;
  ALTER TABLE payments ADD COLUMN charged_at INTEGER;
`, `
  -- Pictures made from a description (pictures.mjs). data: the file as the service sent it.
  CREATE TABLE pictures (
    id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    prompt TEXT NOT NULL, shape TEXT NOT NULL, model TEXT NOT NULL,
    state TEXT NOT NULL CHECK (state IN ('making','done','failed')), error TEXT,
    type TEXT, size INTEGER NOT NULL DEFAULT 0, cost_micro_usd INTEGER, created_at INTEGER NOT NULL, finished_at INTEGER, data BLOB
  ) STRICT;
  CREATE INDEX pictures_by_user ON pictures(user_id, created_at);
  -- Apart from the pictures, so that deleting them does not reset the count.
  CREATE TABLE declined_pictures (user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, at INTEGER NOT NULL) STRICT;
  CREATE INDEX declined_pictures_by_user ON declined_pictures(user_id, at);
`, `
  -- When Stripe takes the next payment of a subscription, and how much if that is certain. NULL: not known.
  ALTER TABLE subscriptions ADD COLUMN renews_at INTEGER;
  ALTER TABLE subscriptions ADD COLUMN renews_cents INTEGER;
`, `
  -- The prices in US dollars per million tokens at which a customer knows a cloud model (model-prices.mjs).
  CREATE TABLE model_prices (
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, model TEXT NOT NULL,
    input REAL NOT NULL, output REAL NOT NULL, long_input REAL NOT NULL, long_output REAL NOT NULL, PRIMARY KEY (user_id, model)
  ) STRICT;
`, `
  -- What belongs together (projects.mjs). Deleting a project deletes nothing that was in it.
  CREATE TABLE projects (
    id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name TEXT NOT NULL, created_at INTEGER NOT NULL, UNIQUE (user_id, name)
  ) STRICT;
  ALTER TABLE conversations ADD COLUMN project_id TEXT REFERENCES projects(id) ON DELETE SET NULL;
  ALTER TABLE documents ADD COLUMN project_id TEXT REFERENCES projects(id) ON DELETE SET NULL;
  ALTER TABLE reports ADD COLUMN project_id TEXT REFERENCES projects(id) ON DELETE SET NULL;
  CREATE INDEX conversations_by_project ON conversations(project_id) WHERE project_id IS NOT NULL;
  CREATE INDEX documents_by_project ON documents(project_id) WHERE project_id IS NOT NULL;
  CREATE INDEX reports_by_project ON reports(project_id) WHERE project_id IS NOT NULL;
`, `
  ALTER TABLE projects ADD COLUMN instructions TEXT NOT NULL DEFAULT '';
`, `
  -- Chats that are not kept: deleted when they are left, or by ChatStore.forget().
  ALTER TABLE conversations ADD COLUMN temporary INTEGER NOT NULL DEFAULT 0;
  CREATE INDEX conversations_temporary ON conversations(updated_at) WHERE temporary = 1;
`, `
  -- Tasks that run at a set time (schedules.mjs). next_at is NULL exactly while a task is paused.
  CREATE TABLE schedules (
    id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    project_id TEXT REFERENCES projects(id) ON DELETE SET NULL,
    content TEXT NOT NULL, model TEXT NOT NULL, use_web INTEGER NOT NULL,
    days TEXT NOT NULL, minutes INTEGER NOT NULL, time_zone TEXT NOT NULL,
    limit_micro_usd INTEGER NOT NULL CHECK (limit_micro_usd >= 0),
    created_at INTEGER NOT NULL, resumed_at INTEGER NOT NULL DEFAULT 0,
    next_at INTEGER, paused TEXT, failures INTEGER NOT NULL DEFAULT 0, last_at INTEGER, last_result TEXT,
    CHECK ((next_at IS NULL) = (paused IS NOT NULL))
  ) STRICT;
  CREATE INDEX schedules_by_user ON schedules(user_id);
  CREATE INDEX schedules_due ON schedules(next_at) WHERE next_at IS NOT NULL;
  ALTER TABLE conversations ADD COLUMN schedule_id TEXT REFERENCES schedules(id) ON DELETE SET NULL;
  ALTER TABLE conversations ADD COLUMN unread INTEGER NOT NULL DEFAULT 0;
  CREATE INDEX conversations_by_schedule ON conversations(schedule_id) WHERE schedule_id IS NOT NULL;
`, `
  ALTER TABLE sessions ADD COLUMN signed_in_at INTEGER NOT NULL DEFAULT 0;
  UPDATE sessions SET signed_in_at=expires_at-1209600000;
`, `
  -- What another model said about an answer (second-opinion.mjs). JSON: {model, text, truncated}
  ALTER TABLE messages ADD COLUMN checked TEXT;
`, `
  -- Of the name and the contents as they were sent, so that a file which is sent again after a lost connection is recognized.
  ALTER TABLE documents ADD COLUMN digest TEXT;
`, `
  -- Deleted passages whose words are still in the search index. Taking them out needs some milliseconds for each, so it is done afterwards (Knowledge.clearIndex).
  CREATE TABLE unindexed (id INTEGER PRIMARY KEY) STRICT;
  DROP TRIGGER passages_unindex;
  CREATE TRIGGER passages_unindex AFTER DELETE ON passages BEGIN INSERT INTO unindexed VALUES (old.id); END;
`, `
  -- Every word in the search index begins with the number of its owner, "42xcoffee", so that a search reads only what this person has and does
  -- not take longer the more customers there are. A number is never used again: the words of a deleted account leave the index later.
  CREATE TABLE owners (number INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE) STRICT;
  INSERT INTO owners (user_id) SELECT DISTINCT user_id FROM documents;
  ALTER TABLE passage_index RENAME TO old_index;
  -- With M*, a word with vowel signs, as in Hindi, stays one word; its second half would be without the number.
  CREATE VIRTUAL TABLE passage_index USING fts5(terms, tokenize="unicode61 categories 'L* M* N* Co'");
  INSERT INTO passage_index(passage_index, rank) VALUES ('secure-delete', 1);
  INSERT INTO passage_index (rowid, terms) SELECT p.id, iif(i.terms='', '', o.number || 'x' || replace(i.terms, ' ', ' ' || o.number || 'x'))
    FROM old_index i JOIN passages p ON p.id=i.rowid JOIN documents d ON d.id=p.document_id JOIN owners o ON o.user_id=d.user_id;
  DROP TABLE old_index;
  DELETE FROM unindexed;
`, `
  -- Sums that are needed for every paid request. Adding up all entries of all customers each time took a second after a year of use.
  -- Entries are never changed or deleted, and a request is settled once, so each of them is counted here exactly once, in the same transaction.
  CREATE TABLE account_totals (account_id TEXT PRIMARY KEY, amount_micro_usd INTEGER NOT NULL) STRICT, WITHOUT ROWID;
  INSERT INTO account_totals SELECT account_id, sum(amount_micro_usd) FROM ledger_entries GROUP BY account_id;
  CREATE TRIGGER ledger_total AFTER INSERT ON ledger_entries BEGIN
    INSERT INTO account_totals VALUES (new.account_id, new.amount_micro_usd)
      ON CONFLICT (account_id) DO UPDATE SET amount_micro_usd=amount_micro_usd+excluded.amount_micro_usd;
  END;
  CREATE TABLE month_costs (month TEXT PRIMARY KEY, micro_usd INTEGER NOT NULL) STRICT, WITHOUT ROWID; -- '2026-12', of the time of the request in UTC
  INSERT INTO month_costs SELECT strftime('%Y-%m', created_at/1000, 'unixepoch'), sum(actual_cost_micro_usd) FROM reservations
    WHERE state='settled' AND actual_cost_micro_usd>0 GROUP BY 1;
  CREATE TRIGGER month_cost AFTER UPDATE OF state ON reservations WHEN new.state='settled' AND old.state<>'settled' AND new.actual_cost_micro_usd>0 BEGIN
    INSERT INTO month_costs VALUES (strftime('%Y-%m', new.created_at/1000, 'unixepoch'), new.actual_cost_micro_usd)
      ON CONFLICT (month) DO UPDATE SET micro_usd=micro_usd+excluded.micro_usd;
  END;
  CREATE TRIGGER month_cost_new AFTER INSERT ON reservations WHEN new.state='settled' AND new.actual_cost_micro_usd>0 BEGIN
    INSERT INTO month_costs VALUES (strftime('%Y-%m', new.created_at/1000, 'unixepoch'), new.actual_cost_micro_usd)
      ON CONFLICT (month) DO UPDATE SET micro_usd=micro_usd+excluded.micro_usd;
  END;
  CREATE INDEX reservations_held ON reservations(account_id) WHERE state='reserved';
  CREATE INDEX ledger_credits ON ledger_entries(reference, amount_micro_usd) WHERE kind='credit';
`, `
  ALTER TABLE users ADD COLUMN terms_date TEXT; -- the version of the terms this person has accepted, and when
  ALTER TABLE users ADD COLUMN terms_at INTEGER;
  ALTER TABLE users ADD COLUMN confirmed_at INTEGER; -- when a link sent to the address was opened
  CREATE TABLE mail_links (
    token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    kind TEXT NOT NULL CHECK (kind IN ('confirm','reset')), expires_at INTEGER NOT NULL,
    UNIQUE (user_id, kind)
  ) STRICT;
  -- Who has got which letter to all customers, so that sending can go on the next day.
  CREATE TABLE letters_sent (letter TEXT NOT NULL, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, PRIMARY KEY (letter, user_id)) STRICT;
`];

/** For work that costs money or leaves something behind: the browser chooses the id, so that asking twice, after a lost connection, does not start it twice.
 *  Null: not used yet. Otherwise the answer to give. */
export function askedBefore(db, table, userId, id) {
  if (typeof id !== 'string' || !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id)) return {ok: false, reason: 'invalid_request'};
  const row = db.prepare(`SELECT user_id FROM ${table} WHERE id=?`).get(id);
  return row ? row.user_id === userId ? {ok: true, id} : {ok: false, reason: 'invalid_request'} : null;
}

const BUSY_MS = 10_000;

export function openDatabase(path = ':memory:') {
  const db = new DatabaseSync(path);
  db.exec(`PRAGMA busy_timeout=${BUSY_MS}; PRAGMA foreign_keys=ON; PRAGMA secure_delete=ON;`);
  if (path !== ':memory:') {
    chmodSync(path, 0o600);
    db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL;');
  }
  tx(db, () => {
    const version = db.prepare('PRAGMA user_version').get().user_version;
    if (version > MIGRATIONS.length) throw new Error('Database was created by a newer version');
    for (let i = version; i < MIGRATIONS.length; i++) {
      db.exec(MIGRATIONS[i]);
      db.exec(`PRAGMA user_version=${i + 1}`);
    }
  });
  return db;
}

/** secure_delete clears the database file, but the write-ahead file keeps every text until it is emptied. While another program reads,
 *  such as the backup, this does nothing: waiting would hold up everybody. True when the file is empty. */
export function emptyWriteAheadFile(db) {
  db.exec('PRAGMA busy_timeout=0');
  try { return db.prepare('PRAGMA wal_checkpoint(TRUNCATE)').get().busy === 0; } finally { db.exec(`PRAGMA busy_timeout=${BUSY_MS}`); }
}

// Joins the current transaction when one is already open.
export function tx(db, fn) {
  if (db.isTransaction) return fn();
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    if (db.isTransaction) db.exec('ROLLBACK');
    throw error;
  }
}
