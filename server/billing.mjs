// Turns verified Stripe events into AI credit. The server never calls Stripe: customers pay on a
// Stripe Payment Link, and Stripe reports the result to the webhook. No card data passes through here.
import {createHmac, timingSafeEqual} from 'node:crypto';
import {tx} from './db.mjs';
import {calculateProfitBudget} from '../src/profit-policy.mjs';

const MICRO_PER_CENT = 10_000;
const TOLERANCE_S = 300;
/** A payment keeps the paid plan for its month and three days more, in case the next charge is late. */
const PAID_FOR_MS = 34 * 86_400_000;
const whole = v => Number.isSafeInteger(v) && v >= 0;
const id = v => typeof v === 'string' && v.length > 0 && v.length <= 200;

/** Message limits from the operator's settings: {free: {weeklyMessages, monthlyMessages}, paid: {...}}. */
export function paidPlans(config, maxConcurrent = 2) {
  const plans = {};
  for (const name of ['free', 'paid']) {
    const {weeklyMessages: weekly, monthlyMessages: monthly} = config?.[name] ?? {};
    if (!whole(weekly) || !whole(monthly) || !weekly || monthly < weekly)
      throw new Error(`plans.${name} needs weeklyMessages and monthlyMessages, and the month cannot be smaller than the week`);
    plans[name] = {weeklyUnits: weekly, monthlyUnits: monthly, maxConcurrent};
  }
  if (plans.paid.weeklyUnits <= plans.free.weeklyUnits || plans.paid.monthlyUnits <= plans.free.monthlyUnits)
    throw new Error('plans.paid must allow more messages than plans.free');
  return plans;
}

/** Stripe's documented scheme: HMAC-SHA256 of "<t>.<raw body>", sent as v1. */
export function validSignature(header, body, secret, now = Date.now()) {
  const parts = String(header ?? '').split(',').map(p => p.trim().split('='));
  const time = parts.find(([k]) => k === 't')?.[1];
  if (!/^\d{1,12}$/.test(time ?? '') || Math.abs(now / 1000 - Number(time)) > TOLERANCE_S) return false;
  const expected = createHmac('sha256', secret).update(`${time}.`).update(body).digest();
  return parts.some(([k, v]) => k === 'v1' && /^[0-9a-f]{64}$/.test(v ?? '') && timingSafeEqual(Buffer.from(v, 'hex'), expected));
}

export class Billing {
  #db; #ledger; #config; #secret; #log;

  /**
   * config: {testMode, priceCents, paymentLink, portalLink, feeBps, feeFixedCents, taxReserveBps,
   * refundReserveBps, fixedCostCents, supportCents, marginBps, topUp: {priceCents, paymentLink}}.
   * US dollars only, like the AI prices. topUp is optional: extra credit for customers who already subscribe.
   */
  constructor({db, ledger, config, secret, log = console.error}) {
    const amounts = ['priceCents', 'feeBps', 'feeFixedCents', 'taxReserveBps', 'refundReserveBps', 'fixedCostCents', 'supportCents', 'marginBps'];
    for (const name of amounts) if (!whole(config?.[name])) throw new Error(`billing.${name} must be a whole number, 0 or more`);
    if (typeof config.testMode !== 'boolean') throw new Error('billing.testMode must be true or false');
    if (typeof secret !== 'string' || !secret.startsWith('whsec_')) throw new Error('The Stripe webhook secret is missing');
    const {topUp = null} = config;
    if (topUp && !whole(topUp.priceCents)) throw new Error('billing.topUp.priceCents must be a whole number');
    for (const [name, link] of Object.entries({paymentLink: config.paymentLink, portalLink: config.portalLink, ...(topUp && {'topUp.paymentLink': topUp.paymentLink})}))
      if (new URL(link).protocol !== 'https:') throw new Error(`billing.${name} must use https`);
    this.#db = db; this.#ledger = ledger; this.#config = config; this.#secret = secret; this.#log = log;
    const credit = (cents, subscription) => {
      const budget = calculateProfitBudget(this.#costs(cents, subscription));
      if (!budget.allowed) throw new Error(`The price of ${cents} cents leaves nothing for AI after costs and profit (${budget.reason})`);
      return budget.spendableMinor;
    };
    this.creditPerPayment = credit(config.priceCents, true);
    this.creditPerTopUp = topUp && credit(topUp.priceCents, false);
  }

  /** The link carries the account id, which Stripe returns with the finished payment. */
  offer(userId) {
    const {topUp, priceCents, paymentLink, portalLink} = this.#config;
    const own = href => { const link = new URL(href); link.searchParams.set('client_reference_id', userId); return link.href; };
    return {priceCents, paymentLink: own(paymentLink), portalLink, creditMicroUsd: this.creditPerPayment,
      topUp: topUp ? {priceCents: topUp.priceCents, paymentLink: own(topUp.paymentLink), creditMicroUsd: this.creditPerTopUp} : null};
  }

  /** When the paid plan ends if nothing more is paid; null without a subscription payment that still counts. */
  paidUntil(userId, now = Date.now()) {
    const {last} = this.#db.prepare(`SELECT max(p.created_at) AS last FROM payment_customers c JOIN payments p USING (customer_id)
      WHERE c.user_id=? AND c.subscription=1 AND p.refunded_cents<p.amount_cents`).get(userId);
    return last !== null && last + PAID_FOR_MS > now ? last + PAID_FOR_MS : null;
  }

  /**
   * 'running': there will be another charge. 'cancelled': there will be none, but the paid plan still runs. Otherwise null.
   * Without word from Stripe a paid subscription counts as running, also when a payment came after the last word.
   */
  subscription(userId, now = Date.now()) {
    if (this.#db.prepare(`SELECT 1 FROM subscriptions s JOIN payment_customers c USING (customer_id)
      WHERE c.user_id=? AND s.ending=0`).get(userId)) return 'running';
    if (!this.paidUntil(userId, now)) return null;
    return this.#db.prepare(`SELECT 1 FROM payment_customers c JOIN payments p USING (customer_id)
      WHERE c.user_id=? AND c.subscription=1 AND p.refunded_cents<p.amount_cents AND p.created_at>?
        AND p.created_at>coalesce((SELECT max(told_at) FROM subscriptions s WHERE s.customer_id=c.customer_id),0)`)
      .get(userId, now - PAID_FOR_MS) ? 'running' : 'cancelled';
  }

  /** Whether this account ever paid, so that it can be sent to Stripe's page for its contract. */
  isCustomer(userId) { return Boolean(this.#db.prepare('SELECT 1 FROM payment_customers WHERE user_id=?').get(userId)); }

  /** Returns an HTTP status. Stripe sends an event again after anything but 2xx. */
  receive(header, body, now = Date.now()) {
    if (!validSignature(header, body, this.#secret, now)) return 400;
    let event;
    try { event = JSON.parse(body.toString('utf8')); } catch { return 400; }
    // A test payment must never pay for real AI use, nor the other way round.
    if (event?.livemode !== !this.#config.testMode) { this.#log(new Error('Ignored a Stripe event from the other mode')); return 200; }
    const object = event.data?.object;
    if (!object) return 400;
    return tx(this.#db, () => {
      if (event.type === 'checkout.session.completed') this.#link(object, now);
      else if (event.type === 'charge.succeeded' || event.type === 'charge.refunded') this.#charge(object, now);
      else if (event.type === 'charge.dispute.created') return this.#dispute(object, now);
      else if (['created', 'updated', 'deleted'].some(e => event.type === `customer.subscription.${e}`)) this.#subscription(object, whole(event.created) ? event.created * 1000 : now);
      return 200;
    });
  }

  #link({client_reference_id: userId, customer, mode}, now) {
    if (!id(userId) || !id(customer) || !this.#db.prepare('SELECT 1 FROM users WHERE id=?').get(userId))
      return this.#log(new Error('A checkout has no matching account'));
    this.#db.prepare(`INSERT INTO payment_customers (customer_id,user_id,subscription) VALUES (?,?,?)
      ON CONFLICT (customer_id) DO UPDATE SET subscription=max(subscription, excluded.subscription)`).run(customer, userId, mode === 'payment' ? 0 : 1);
    // Stripe does not promise an order: the charge often arrives before the checkout.
    for (const {charge_id} of this.#db.prepare('SELECT charge_id FROM payments WHERE customer_id=?').all(customer))
      this.#apply(charge_id, now);
  }

  /** Events can arrive in any order, so an older one changes nothing, and an ended subscription stays ended. */
  #subscription({id: subscription, customer, status, cancel_at: at, cancel_at_period_end: atPeriodEnd}, toldAt) {
    if (!id(subscription) || !id(customer)) return this.#log(new Error('A subscription event names no subscription or customer'));
    const ended = status === 'canceled' || status === 'incomplete_expired';
    this.#db.prepare(`INSERT INTO subscriptions (subscription_id,customer_id,ending,ended,told_at) VALUES (?,?,?,?,?)
      ON CONFLICT (subscription_id) DO UPDATE SET ending=excluded.ending, ended=excluded.ended, told_at=excluded.told_at
      WHERE excluded.ended>ended OR (excluded.ended=ended AND excluded.told_at>=told_at)`)
      .run(subscription, customer, ended || at || atPeriodEnd ? 1 : 0, ended ? 1 : 0, toldAt);
  }

  #charge(charge, now) {
    const amount = charge.amount_captured ?? charge.amount, refunded = charge.amount_refunded ?? 0;
    if (!id(charge.id) || charge.status !== 'succeeded') return;
    if (!id(charge.customer)) return this.#log(new Error(`Charge ${charge.id} was not credited: its payment link does not create a customer`));
    if (charge.currency !== 'usd' || !whole(amount) || !amount || !whole(refunded))
      return this.#log(new Error(`Charge ${charge.id} was not credited: only US dollar payments are supported`));
    // Refund totals only grow, so a late or repeated event cannot undo a newer one.
    this.#db.prepare(`INSERT INTO payments (charge_id,customer_id,amount_cents,refunded_cents,created_at) VALUES (?,?,?,?,?)
      ON CONFLICT (charge_id) DO UPDATE SET refunded_cents=max(refunded_cents, excluded.refunded_cents)`)
      .run(charge.id, charge.customer, amount, Math.min(refunded, amount), now);
    this.#apply(charge.id, now);
  }

  #dispute({charge}, now) {
    if (!id(charge)) return 200;
    const changed = this.#db.prepare('UPDATE payments SET refunded_cents=amount_cents WHERE charge_id=?').run(charge).changes;
    if (!changed) return 503; // its charge event has not arrived yet
    this.#apply(charge, now);
    return 200;
  }

  #apply(chargeId, now) {
    const p = this.#db.prepare(`SELECT p.*, c.subscription, u.id AS user_id FROM payments p JOIN payment_customers c USING (customer_id)
      LEFT JOIN users u ON u.id=c.user_id WHERE charge_id=?`).get(chargeId);
    if (!p) return;
    if (!p.user_id) return this.#log(new Error(`Charge ${chargeId} belongs to a deleted account`));
    if (p.credit_micro_usd === null) {
      const paid = this.#ledger.creditPayment(p.user_id, `stripe:${chargeId}`, this.#costs(p.amount_cents, p.subscription === 1), now);
      if (!paid.ok) this.#log(new Error(`Charge ${chargeId} gave no credit: ${paid.reason}`));
      p.credit_micro_usd = paid.ok ? paid.creditMicroUsd : 0;
    }
    const taken = Math.max(p.taken_micro_usd, Math.ceil(p.credit_micro_usd * p.refunded_cents / p.amount_cents));
    if (taken > p.taken_micro_usd) this.#ledger.clawback(p.user_id, `stripe:${chargeId}:${taken}`, taken - p.taken_micro_usd, now);
    this.#db.prepare('UPDATE payments SET credit_micro_usd=?, taken_micro_usd=? WHERE charge_id=?').run(p.credit_micro_usd, taken, chargeId);
  }

  /** The monthly hosting is paid by the subscription, so extra credit does not pay it a second time. */
  #costs(cents, subscription) {
    const c = this.#config, share = bps => Math.ceil(cents * MICRO_PER_CENT * bps / 10_000);
    return {collectedMinor: cents * MICRO_PER_CENT, paymentFeeMinor: share(c.feeBps) + c.feeFixedCents * MICRO_PER_CENT,
      taxReserveMinor: share(c.taxReserveBps), refundReserveMinor: share(c.refundReserveBps),
      fixedCostAllocationMinor: subscription ? c.fixedCostCents * MICRO_PER_CENT : 0, supportReserveMinor: c.supportCents * MICRO_PER_CENT,
      targetProfitMinor: 0, targetMarginBps: c.marginBps};
  }
}
