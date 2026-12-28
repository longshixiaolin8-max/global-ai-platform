// What the payments and subscriptions reported by Stripe mean, for one account and for the operator.
/** A payment keeps the paid plan for its month and three days more, in case the next charge is late. */
const PAID_FOR_MS = 34 * 86_400_000;
/** The checkout that names the account can arrive after the charge, but not this much later. */
const CHECKOUT_LATE_MS = 3_600_000;

/** When the paid plan ends if nothing more is paid; null without a subscription payment that still counts. */
export function paidUntil(db, userId, now = Date.now()) {
  const {last} = db.prepare(`SELECT max(p.created_at) AS last FROM payment_customers c JOIN payments p USING (customer_id)
    WHERE c.user_id=? AND c.subscription=1 AND p.refunded_cents<p.amount_cents`).get(userId);
  return last !== null && last + PAID_FOR_MS > now ? last + PAID_FOR_MS : null;
}

/** Id of the dearest plan paid for in the time that still counts, so a change to a smaller one waits until its month begins. Null without one. */
export function paidPlan(db, userId, now = Date.now()) {
  const row = db.prepare(`SELECT p.plan FROM payment_customers c JOIN payments p USING (customer_id)
    WHERE c.user_id=? AND c.subscription=1 AND p.refunded_cents<p.amount_cents AND p.created_at>? ORDER BY p.amount_cents DESC LIMIT 1`).get(userId, now - PAID_FOR_MS);
  return row ? row.plan ?? '' : null;
}

/**
 * 'running': there will be another charge. 'cancelled': there will be none, but the paid plan still runs. Otherwise null.
 * Without word from Stripe a paid subscription counts as running, also when a payment came after the last word.
 */
export function subscriptionState(db, userId, now = Date.now()) {
  if (db.prepare(`SELECT 1 FROM subscriptions s JOIN payment_customers c USING (customer_id)
    WHERE c.user_id=? AND s.ending=0`).get(userId)) return 'running';
  if (!paidUntil(db, userId, now)) return null;
  return db.prepare(`SELECT 1 FROM payment_customers c JOIN payments p USING (customer_id)
    WHERE c.user_id=? AND c.subscription=1 AND p.refunded_cents<p.amount_cents AND p.created_at>?
      AND p.created_at>coalesce((SELECT max(told_at) FROM subscriptions s WHERE s.customer_id=c.customer_id),0)`)
    .get(userId, now - PAID_FOR_MS) ? 'running' : 'cancelled';
}

/**
 * How many accounts pay, and what only a person with access to Stripe can settle. A line disappears once Stripe
 * reports the refund or the cancellation. It names no customer, only Stripe's own ids.
 */
export function paymentStatus(db, now = Date.now()) {
  const count = {running: 0, cancelled: 0}, attention = [];
  for (const {id} of db.prepare('SELECT DISTINCT u.id FROM users u JOIN payment_customers c ON c.user_id=u.id').all()) {
    const state = subscriptionState(db, id, now);
    if (state) count[state]++;
  }
  const withoutCredit = db.prepare(`SELECT p.*, c.user_id AS linked, u.id AS user_id FROM payments p
    LEFT JOIN payment_customers c USING (customer_id) LEFT JOIN users u ON u.id=c.user_id
    WHERE p.refunded_cents<p.amount_cents AND coalesce(p.credit_micro_usd,0)=0 ORDER BY p.created_at`).all();
  for (const p of withoutCredit) {
    if (!p.linked && p.created_at > now - CHECKOUT_LATE_MS) continue;
    const day = new Date(p.created_at).toISOString().slice(0, 10), left = ((p.amount_cents - p.refunded_cents) / 100).toFixed(2);
    attention.push(`Payment ${p.charge_id} of ${day}, $${left}: ${
      !p.linked ? 'no account belongs to it, so nobody got credit. Find the customer in Stripe, or refund it.'
      : !p.user_id ? 'charged for a deleted account. Refund it, and cancel the subscription in Stripe.'
      : 'it left no credit after costs and profit. Refund it, or check the prices in the settings.'}`);
  }
  const running = `FROM subscriptions s JOIN payment_customers c USING (customer_id) LEFT JOIN users u ON u.id=c.user_id WHERE s.ending=0`;
  for (const {id} of db.prepare(`SELECT s.subscription_id AS id ${running} AND u.id IS NULL ORDER BY 1`).all())
    attention.push(`Subscription ${id} still runs for a deleted account. Cancel it in Stripe.`);
  for (const {n, ids} of db.prepare(`SELECT count(*) AS n, group_concat(s.subscription_id, ', ' ORDER BY s.subscription_id) AS ids
    ${running} AND u.id IS NOT NULL GROUP BY u.id HAVING count(*)>1`).all())
    attention.push(`One account has ${n} running subscriptions: ${ids}. Ask the customer which one to cancel.`);
  return {...count, attention};
}
