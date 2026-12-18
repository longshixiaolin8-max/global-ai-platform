// Local per-account successful-turn telemetry. NOT billing, quotas or provider charges.
import { DatabaseSync } from 'node:sqlite';
export class UsageMeter {
  #db;
  constructor(path = ':memory:') {
    this.#db = new DatabaseSync(path);
    this.#db.exec(`PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL;
      CREATE TABLE IF NOT EXISTS v15_turn_usage (
        account TEXT NOT NULL, conversation TEXT NOT NULL, revision INTEGER NOT NULL,
        mode TEXT NOT NULL CHECK(mode IN ('demo','local')),
        occurred INTEGER NOT NULL,
        PRIMARY KEY(account,conversation,revision)
      );
      CREATE INDEX IF NOT EXISTS v15_usage_by_account ON v15_turn_usage(account,occurred);`);
  }
  record({account,conversation,revision,mode,occurred=Date.now()}) {
    if (![account,conversation].every(x=>typeof x==='string'&&x.length>0&&x.length<=256) ||
      !Number.isSafeInteger(revision)||revision<0 ||
      !['demo','local'].includes(mode) ||
      !Number.isSafeInteger(occurred)||occurred<0||occurred>8640000000000000) throw Error('Invalid local usage');
    const result = this.#db.prepare(`INSERT OR IGNORE INTO v15_turn_usage
      (account,conversation,revision,mode,occurred) VALUES(?,?,?,?,?)`)
      .run(account,conversation,revision,mode,occurred);
    if (result.changes === 0) {
      const prior = this.#db.prepare(
        'SELECT mode, occurred FROM v15_turn_usage WHERE account=? AND conversation=? AND revision=?'
      ).get(account,conversation,revision);
      if (!prior || prior.mode !== mode || prior.occurred !== occurred)
        throw Error('Conflicting local usage revision');
    }
  }
  summary(account,now=Date.now()) {
    if(typeof account!=='string'||!account||!Number.isSafeInteger(now)||now<0||now>8640000000000000)
      throw Error('Invalid local usage query');
    const d=new Date(now);
    const week=Date.UTC(d.getUTCFullYear(),d.getUTCMonth(),d.getUTCDate()-(d.getUTCDay()+6)%7);
    const month=Date.UTC(d.getUTCFullYear(),d.getUTCMonth(),1);
    const count=(start)=>this.#db.prepare(
      'SELECT mode, COUNT(*) AS n FROM v15_turn_usage WHERE account=? AND occurred>=? AND occurred<=? GROUP BY mode'
    ).all(account,start,now);
    const tally=(start)=>{
      const rows=count(start);
      return Object.fromEntries(['demo','local'].map(mode=>
        [mode,rows.find(x=>x.mode===mode)?.n??0]));
    };
    return {simulation:false,scope:'local_successful_turns_only',
      weekly:{...tally(week),start:new Date(week).toISOString()},
      monthly:{...tally(month),start:new Date(month).toISOString()},
      paidProviderUsageAvailable:false,quotaTrackingAvailable:false,
      note:'Counts successfully saved local/demo turns only. Not a billing meter or quota ledger.'};
  }
  close(){this.#db.close();}
}
