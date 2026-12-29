// Durable quota and prepaid-spend ledger. Money is integer micro-USD.
//
// reserve() -> markDispatched() -> settle(), or cancel() when nothing was billed.
// Quota units, prepaid balance and the platform-wide monthly cap are checked and
// held in one write transaction, so concurrent requests cannot oversubscribe them.
// Requests that cost money are limited by the prepaid balance, all others by the message quota.
// Paid spending is off by default (spend_control).
import {tx} from './db.mjs';
import {calculateProfitBudget} from '../src/profit-policy.mjs';
import {usagePeriod} from '../src/usage-periods.mjs';

const whole = v => Number.isSafeInteger(v) && v >= 0;
const id = v => typeof v === 'string' && v.length > 0 && v.length <= 200;
const TRIAL = 'trial'; // the reference of its entry; payments have "stripe:..."
/** Stripe pays out a first payment after up to 14 days. Before that, the money is not there to be spent on others. */
const MONTH_MS = 30 * 86_400_000;
const PAID_OUT_MS = 14 * 86_400_000;
const WINDOWS = {weekly: 'calendar_week', monthly: 'calendar_month'};

// What an answer needed besides itself, and help before a message ("help-") or a second opinion ("check-"), which are lines of their own. Reports have ids made of digits and a to f.
const OF_ANSWER = "(e.reference LIKE 'table-%:%' OR e.reference LIKE 'query-%:%' OR e.reference LIKE 'web-%:%' OR e.reference LIKE 'skill-%:%' OR e.reference LIKE 'memory-%:%' OR e.reference LIKE 'find-%:%' OR e.reference LIKE 'help-%:%' OR e.reference LIKE 'check-%:%')";

export class Ledger {
  #db;
  constructor(db) { this.#db = db; }

  /** plan: {weeklyUnits, monthlyUnits, maxConcurrent} from trusted server config. */
  reserve({accountId, requestId, units = 1, maxCostMicroUsd, model = null, plan, ttlMs, now = Date.now()}) {
    if (!id(accountId) || !id(requestId) || !whole(units) || units === 0 || !whole(maxCostMicroUsd) ||
        !whole(ttlMs) || ttlMs === 0 || !whole(now) ||
        ![plan?.weeklyUnits, plan?.monthlyUnits, plan?.maxConcurrent].every(whole))
      return {ok: false, reason: 'invalid_reservation'};
    return tx(this.#db, () => {
      this.recoverExpired(now);
      const prior = this.#get(accountId, requestId);
      // Never ok: a retry must not dispatch the same request a second time.
      if (prior) return {ok: false, reason: 'duplicate_request', state: prior.state};
      // Calls of a job ("<id>:1") and the customer's own messages have the same limit each, so that neither stops the other.
      const open = this.#db.prepare(`SELECT COUNT(*) AS n FROM reservations
        WHERE account_id=? AND state='reserved' AND (instr(request_id,':')>0)=?`).get(accountId, requestId.includes(':') ? 1 : 0).n;
      if (open >= plan.maxConcurrent) return {ok: false, reason: 'too_many_active_requests'};
      const usage = maxCostMicroUsd === 0 && this.usage(accountId, plan, now);
      for (const window of usage ? ['weekly', 'monthly'] : []) {
        if (units > usage[window].limit - usage[window].used)
          return {ok: false, reason: `${window}_quota_exceeded`, resetsAt: usage[window].resetsAt};
      }
      if (maxCostMicroUsd > 0) {
        const control = this.spendControl();
        if (!control.paidEnabled) return {ok: false, reason: 'paid_usage_disabled'};
        if (maxCostMicroUsd > this.balance(accountId).availableMicroUsd)
          return {ok: false, reason: 'insufficient_credit'};
        if (maxCostMicroUsd > control.monthlyLimitMicroUsd - this.platformCommitted(now))
          return {ok: false, reason: 'platform_limit'};
      }
      this.#db.prepare(`INSERT INTO reservations
        (account_id,request_id,units,max_cost_micro_usd,model,state,created_at,expires_at)
        VALUES (?,?,?,?,?,'reserved',?,?)`)
        .run(accountId, requestId, units, maxCostMicroUsd, model, now, now + ttlMs);
      return {ok: true, reason: 'reserved'};
    });
  }

  /** Call immediately before contacting the provider; from here on a cost may exist. */
  markDispatched(accountId, requestId) {
    return this.#db.prepare(`UPDATE reservations SET dispatched=1
      WHERE account_id=? AND request_id=? AND state='reserved'`).run(accountId, requestId).changes === 1;
  }

  settle(accountId, requestId, {actualCostMicroUsd, inputTokens = null, outputTokens = null, now = Date.now()}) {
    if (!whole(actualCostMicroUsd) || ![inputTokens, outputTokens].every(v => v === null || whole(v)))
      return {ok: false, reason: 'invalid_settlement'};
    return tx(this.#db, () => {
      const r = this.#get(accountId, requestId);
      if (!r) return {ok: false, reason: 'unknown_reservation'};
      if (r.state === 'settled') return r.actual_cost_micro_usd === actualCostMicroUsd
        ? {ok: true, reason: 'already_settled'} : {ok: false, reason: 'conflicting_settlement'};
      if (r.state !== 'reserved') return {ok: false, reason: 'not_reserved'};
      this.#db.prepare(`UPDATE reservations SET state='settled', actual_cost_micro_usd=?,
        input_tokens=?, output_tokens=?, closed_at=? WHERE account_id=? AND request_id=?`)
        .run(actualCostMicroUsd, inputTokens, outputTokens, now, accountId, requestId);
      if (actualCostMicroUsd > 0) this.#entry(accountId, 'usage', requestId, -actualCostMicroUsd, now);
      // The provider charged more than the promised ceiling: record the truth and stop paid spending.
      const overrun = actualCostMicroUsd > r.max_cost_micro_usd;
      if (overrun) this.#db.exec('UPDATE spend_control SET paid_enabled=0');
      return {ok: true, reason: 'settled', overrun};
    });
  }

  /** Releases a hold. Refused once a request with a possible cost was dispatched. */
  cancel(accountId, requestId, now = Date.now()) {
    return tx(this.#db, () => {
      const r = this.#get(accountId, requestId);
      if (!r || r.state !== 'reserved') return {ok: false, reason: 'not_reserved'};
      if (r.dispatched && r.max_cost_micro_usd > 0) return {ok: false, reason: 'cost_may_exist'};
      this.#db.prepare(`UPDATE reservations SET state='cancelled', closed_at=?
        WHERE account_id=? AND request_id=?`).run(now, accountId, requestId);
      return {ok: true, reason: 'cancelled'};
    });
  }

  /** Closes holds left by a crash. Unknown paid costs are charged at the ceiling, never forgotten. */
  recoverExpired(now = Date.now()) {
    return tx(this.#db, () => {
      const stale = this.#db.prepare(
        "SELECT * FROM reservations WHERE state='reserved' AND expires_at<=?").all(now);
      for (const r of stale) {
        if (r.dispatched && r.max_cost_micro_usd > 0)
          this.settle(r.account_id, r.request_id, {actualCostMicroUsd: r.max_cost_micro_usd, now});
        else this.cancel(r.account_id, r.request_id, now);
      }
      return stale.length;
    });
  }

  /**
   * Records a settled customer payment. Fees, reserves and the target profit are set aside first and
   * only the rest becomes AI credit, so a payment cannot fund more AI cost than it leaves room for.
   * `costs` are the micro-USD fields of calculateProfitBudget(). Costs it does not list, and refunds
   * after the credit was used, can still cause a loss.
   */
  creditPayment(accountId, reference, costs, now = Date.now()) {
    const budget = calculateProfitBudget({...costs, projectedVariableCostMinor: 0});
    if (!budget.allowed) return {ok: false, reason: budget.reason};
    const recorded = this.credit(accountId, reference, budget.spendableMinor, now);
    return recorded.ok ? {...recorded, creditMicroUsd: budget.spendableMinor, protectedProfitMicroUsd: budget.protectedProfitMinor} : recorded;
  }

  /** Records settled funds. `reference` must be the payment processor's unique event id. */
  credit(accountId, reference, amountMicroUsd, now = Date.now()) {
    return this.#fund(accountId, 'credit', reference, amountMicroUsd, now);
  }

  /**
   * Gives credit for a trial, once for each account that never had any. It is taken from the profit that customers
   * brought. Entries outlive their account, so deleting accounts brings none of it back.
   */
  startTrial(accountId, trial, now = Date.now()) {
    return tx(this.#db, () => this.trialOpen(accountId, trial, now) && this.credit(accountId, TRIAL, trial.creditMicroUsd, now).ok);
  }

  trialOpen(accountId, {creditMicroUsd, profitShareBps, costs}, now = Date.now()) {
    if (this.#db.prepare("SELECT 1 FROM ledger_entries WHERE account_id=? AND kind='credit'").get(accountId)) return false;
    const fund = Math.floor(this.earned(costs, now, now - PAID_OUT_MS) * profitShareBps / 10_000) - this.trials().totalMicroUsd;
    return creditMicroUsd <= fund && creditMicroUsd <= this.room(now);
  }

  /** Profit set aside from the payments up to then, without what was refunded. */
  profit(until = Date.now()) {
    return this.#db.prepare(`SELECT COALESCE(SUM(profit_micro_usd*(amount_cents-refunded_cents)/amount_cents),0) AS n
      FROM payments WHERE created_at<=?`).get(until).n;
  }

  /**
   * The profit of the payments up to `until`, less everything that no payment sets aside: the costs of every month since
   * the first payment, the fee of each dispute, payment fees that a refund does not bring back, and AI that was used and
   * then refunded. The refund reserve is not counted, so there is rather more than this. Below 0 it is a loss.
   */
  earned({monthlyMicroUsd = 0, disputeMicroUsd = 0, feeBps = 0, feeFixedMicroUsd = 0} = {}, now = Date.now(), until = now) {
    const {first, disputes, refunded, refunds} = this.#db.prepare(`SELECT min(created_at) AS first, coalesce(sum(disputed),0) AS disputes,
      coalesce(sum(refunded_cents),0) AS refunded, coalesce(sum(refunded_cents>0),0) AS refunds FROM payments`).get();
    const {n: unpaid} = this.#db.prepare(`SELECT coalesce(-sum(min(n,0)),0) AS n FROM
      (SELECT sum(amount_micro_usd) AS n FROM ledger_entries GROUP BY account_id)`).get();
    const months = first === null ? 0 : Math.max(1, Math.ceil((now - first) / MONTH_MS));
    return this.profit(until) - months * monthlyMicroUsd - disputes * disputeMicroUsd - refunded * feeBps - refunds * feeFixedMicroUsd - unpaid; // a cent has 10,000 micro-dollars, and so has 100% basis points
  }

  /** What this account got as a trial, 0 if it had none. */
  trialOf(accountId) {
    return this.#db.prepare("SELECT amount_micro_usd AS n FROM ledger_entries WHERE account_id=? AND kind='credit' AND reference=?").get(accountId, TRIAL)?.n ?? 0;
  }

  trials() {
    const {count, total} = this.#db.prepare(`SELECT COUNT(*) AS count, COALESCE(SUM(amount_micro_usd),0) AS total
      FROM ledger_entries WHERE kind='credit' AND reference=?`).get(TRIAL);
    return {count, totalMicroUsd: total};
  }

  /** How much new credit the monthly limit still allows next to what is spent and owed. 0 while paid AI is off. */
  room(now = Date.now()) {
    const {paidEnabled, monthlyLimitMicroUsd} = this.spendControl();
    return paidEnabled ? Math.max(0, monthlyLimitMicroUsd - this.platformCommitted(now) - this.unusedCredit()) : 0;
  }

  /** Refund or chargeback. May make the balance negative, which blocks paid usage. */
  clawback(accountId, reference, amountMicroUsd, now = Date.now()) {
    return this.#fund(accountId, 'clawback', reference, amountMicroUsd, now);
  }

  balance(accountId) {
    const settled = this.#db.prepare(
      'SELECT COALESCE(SUM(amount_micro_usd),0) AS n FROM ledger_entries WHERE account_id=?').get(accountId).n;
    const held = this.#db.prepare(`SELECT COALESCE(SUM(max_cost_micro_usd),0) AS n
      FROM reservations WHERE account_id=? AND state='reserved'`).get(accountId).n;
    return {settledMicroUsd: settled, heldMicroUsd: held, availableMicroUsd: settled - held};
  }

  /** What the requests "<id>:1", "<id>:2" ... of one job cost so far. */
  costOf(accountId, jobId) {
    return this.#db.prepare(`SELECT COALESCE(SUM(actual_cost_micro_usd),0) AS n FROM reservations
      WHERE account_id=? AND request_id>? AND request_id<?`).get(accountId, `${jobId}:`, `${jobId};`).n; // ";" follows ":"
  }

  /**
   * Everything that changed the balance, newest first, with the calls of one report as one entry, and
   * an answer together with the calculation made for it, the search or the choice of a skill
   * ("table-", "query-", "web-" or "skill-<request id>:1"). The amounts add up
   * to the balance. `highest`: the provider did not report the whole use, so the highest cost it can have had was taken.
   */
  history(accountId, limit = -1) {
    return this.#db.prepare(`SELECT max(e.created_at) AS at, sum(e.amount_micro_usd) AS amount, coalesce(max(iif(${OF_ANSWER} OR e.reference LIKE '%:find:%',NULL,r.model)),max(r.model)) AS model,
        CASE e.kind WHEN 'credit' THEN iif(e.reference='${TRIAL}','trial','credit') WHEN 'clawback' THEN 'refund' ELSE iif(e.reference LIKE 'at-%' OR e.reference LIKE '%-at-%:%','task',iif(e.reference LIKE 'picture-%:%','picture',iif(instr(e.reference,':') AND NOT ${OF_ANSWER},'report','chat'))) END AS what,
        max(coalesce(r.actual_cost_micro_usd>0 AND (r.input_tokens IS NULL OR r.output_tokens IS NULL),0)) AS highest
      FROM ledger_entries e LEFT JOIN reservations r ON e.kind='usage' AND r.account_id=e.account_id AND r.request_id=e.reference
      WHERE e.account_id=?
      GROUP BY e.kind, CASE WHEN e.kind<>'usage' THEN e.id WHEN ${OF_ANSWER} THEN substr(e.reference,instr(e.reference,'-')+1,instr(e.reference,':')-instr(e.reference,'-')-1)
        WHEN instr(e.reference,':') THEN substr(e.reference,1,instr(e.reference,':')) ELSE e.reference END
      ORDER BY max(e.id) DESC LIMIT ?`).all(accountId, limit)
      .map(({at, amount, model, what, highest}) => ({at: new Date(at).toISOString(), kind: what, model, amountMicroUsd: amount, highest: highest === 1}));
  }

  /** Use of the message quota. Requests paid from the balance are not part of it. */
  usage(accountId, plan, now = Date.now()) {
    const result = {};
    for (const [name, cadence] of Object.entries(WINDOWS)) {
      const period = usagePeriod(now, cadence);
      const row = this.#db.prepare(`SELECT COALESCE(SUM(units),0) AS used,
          COALESCE(SUM(input_tokens),0) AS input, COALESCE(SUM(output_tokens),0) AS output
        FROM reservations WHERE account_id=? AND state<>'cancelled' AND max_cost_micro_usd=0 AND created_at>=? AND created_at<?`)
        .get(accountId, Date.parse(period.start), Date.parse(period.endExclusive));
      const limit = plan[`${name}Units`];
      result[name] = {used: row.used, limit, remaining: Math.max(0, limit - row.used),
        inputTokens: row.input, outputTokens: row.output, resetsAt: period.endExclusive};
    }
    return result;
  }

  /** Money spent this UTC month plus every open hold, across all accounts. */
  platformCommitted(now = Date.now()) {
    const period = usagePeriod(now, 'calendar_month');
    return this.#db.prepare(`SELECT
      (SELECT COALESCE(SUM(actual_cost_micro_usd),0) FROM reservations
        WHERE state='settled' AND created_at>=? AND created_at<?) +
      (SELECT COALESCE(SUM(max_cost_micro_usd),0) FROM reservations WHERE state='reserved') AS n`)
      .get(Date.parse(period.start), Date.parse(period.endExclusive)).n;
  }

  /** Credit that customers have paid for or got as a trial, and not used. */
  unusedCredit() {
    return this.#db.prepare(`SELECT COALESCE(SUM(max(n,0)),0) AS n FROM
      (SELECT SUM(amount_micro_usd) AS n FROM ledger_entries GROUP BY account_id)`).get().n;
  }

  /** Totals since the start, for the operator. */
  money() {
    const p = this.#db.prepare('SELECT COALESCE(SUM(amount_cents),0) AS amount, COALESCE(SUM(refunded_cents),0) AS refunded FROM payments').get();
    const cost = this.#db.prepare("SELECT COALESCE(-SUM(amount_micro_usd),0) AS n FROM ledger_entries WHERE kind='usage'").get().n;
    return {receivedMicroUsd: p.amount * 10_000, refundedMicroUsd: p.refunded * 10_000, aiCostMicroUsd: cost, unusedCreditMicroUsd: this.unusedCredit()};
  }

  spendControl() {
    const row = this.#db.prepare('SELECT * FROM spend_control WHERE id=1').get();
    return {paidEnabled: row.paid_enabled === 1, monthlyLimitMicroUsd: row.monthly_limit_micro_usd};
  }

  /** Operator action only; deliberately not reachable over HTTP. */
  setSpendControl({paidEnabled, monthlyLimitMicroUsd}) {
    if (typeof paidEnabled !== 'boolean' || !whole(monthlyLimitMicroUsd)) throw new Error('invalid_spend_control');
    this.#db.prepare('UPDATE spend_control SET paid_enabled=?, monthly_limit_micro_usd=?')
      .run(paidEnabled ? 1 : 0, monthlyLimitMicroUsd);
  }

  #get(accountId, requestId) {
    return this.#db.prepare('SELECT * FROM reservations WHERE account_id=? AND request_id=?').get(accountId, requestId);
  }

  #entry(accountId, kind, reference, amount, now) {
    this.#db.prepare(`INSERT INTO ledger_entries
      (account_id,kind,reference,amount_micro_usd,created_at) VALUES (?,?,?,?,?)`)
      .run(accountId, kind, reference, amount, now);
  }

  #fund(accountId, kind, reference, amountMicroUsd, now) {
    if (!id(accountId) || !id(reference) || !whole(amountMicroUsd) || amountMicroUsd === 0)
      return {ok: false, reason: 'invalid_entry'};
    const amount = kind === 'credit' ? amountMicroUsd : -amountMicroUsd;
    return tx(this.#db, () => {
      const prior = this.#db.prepare(`SELECT amount_micro_usd AS amount FROM ledger_entries
        WHERE account_id=? AND kind=? AND reference=?`).get(accountId, kind, reference);
      if (prior) return prior.amount === amount
        ? {ok: true, reason: 'already_recorded'} : {ok: false, reason: 'conflicting_entry'};
      this.#entry(accountId, kind, reference, amount, now);
      return {ok: true, reason: 'recorded'};
    });
  }
}
