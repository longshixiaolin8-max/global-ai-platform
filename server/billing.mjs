// Turns verified Stripe events into AI credit. The server never calls Stripe: customers pay on a
// Stripe Payment Link, and Stripe reports the result to the webhook. No card data passes through here.
import {createHmac, timingSafeEqual} from 'node:crypto';
import {tx} from './db.mjs';
import {paidPlan, paidUntil, subscriptionState} from './subscriptions.mjs';
import {calculateProfitBudget} from '../src/profit-policy.mjs';

const MICRO_PER_CENT = 10_000;
const TOLERANCE_S = 300;
const whole = v => Number.isSafeInteger(v) && v >= 0;
const id = v => typeof v === 'string' && v.length > 0 && v.length <= 200;

/**
 * Message limits by plan id, from the operator's settings: {free: {weeklyMessages, monthlyMessages}, paid: [{id, weeklyMessages, ...}]}.
 * They are for models on the server; what customers can use of cloud models is their credit.
 */
export function messagePlans(config, maxConcurrent = 2) {
  const plans = {};
  let before = null;
  for (const [id, limits] of [['free', config?.free], ...(config?.paid ?? []).map(p => [p.id, p])]) {
    const {weeklyMessages: weekly, monthlyMessages: monthly} = limits ?? {};
    if (!whole(weekly) || !whole(monthly) || !weekly || monthly < weekly)
      throw new Error(`The plan "${id}" needs weeklyMessages and monthlyMessages, and the month cannot be smaller than the week`);
    if (before && (weekly <= before.weeklyUnits || monthly <= before.monthlyUnits)) throw new Error(`The plan "${id}" must allow more messages than the one before it`);
    plans[id] = before = {weeklyUnits: weekly, monthlyUnits: monthly, maxConcurrent};
  }
  return plans;
}

/**
 * A trial of the cloud models for new accounts: {creditCents, profitShareBps}. Without it there is none.
 * It is paid from that share of the profit customers have already brought, so the operator never adds money.
 * The first model is the one a new person starts with, so the credit must be enough for at least one message with it.
 * `billing` names the costs that are paid from the profit before anything is left for trials.
 */
export function freeTrial(config, cloud, billing) {
  if (config == null) return null;
  const {creditCents, profitShareBps} = config;
  if (!whole(creditCents) || !creditCents || !whole(profitShareBps) || !profitShareBps || profitShareBps > 10_000)
    throw new Error('trial needs creditCents, and profitShareBps from 1 to 10000');
  const creditMicroUsd = creditCents * MICRO_PER_CENT;
  if (!cloud.shortMessages(cloud.model(cloud.models()[0].id), creditMicroUsd)) throw new Error('trial.creditCents is not enough for one message with the first model');
  return {creditMicroUsd, profitShareBps, costs: costsAfterwards(billing)};
}

/** What no single payment sets aside, in the form that Ledger.earned() takes. */
export const costsAfterwards = ({monthlyCostsCents, disputeFeeCents, feeBps, feeFixedCents}) =>
  ({monthlyMicroUsd: monthlyCostsCents * MICRO_PER_CENT, disputeMicroUsd: disputeFeeCents * MICRO_PER_CENT, feeBps, feeFixedMicroUsd: feeFixedCents * MICRO_PER_CENT});

/**
 * How much of a payment can be given back without paying for AI that was used: the share of its credit that is left.
 * Null for a payment that is not known or gave no credit.
 */
export function refundable(db, ledger, chargeId) {
  const p = db.prepare('SELECT p.*, c.user_id AS userId FROM payments p JOIN payment_customers c USING (customer_id) WHERE charge_id=?').get(chargeId);
  if (!p?.credit_micro_usd) return null;
  const unused = Math.min(p.credit_micro_usd - p.taken_micro_usd, Math.max(0, ledger.balance(p.userId).availableMicroUsd));
  return {amountCents: p.amount_cents, refundedCents: p.refunded_cents, usedShare: 1 - unused / (p.credit_micro_usd - p.taken_micro_usd || 1),
    cents: Math.min(p.amount_cents - p.refunded_cents, Math.floor(p.amount_cents * unused / p.credit_micro_usd))};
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
   * config: {testMode, portalLink, feeBps, feeFixedCents, taxReserveBps, refundReserveBps, fixedCostCents, supportCents,
   * monthlyCostsCents, disputeFeeCents,
   * plans: [{id, name, priceCents, marginBps, paymentLink}], topUp: {priceCents, marginBps, paymentLink}}.
   * US dollars only, like the AI prices. Plans stand in the order of their price.
   * topUp is optional: extra credit for customers who already subscribe.
   */
  constructor({db, ledger, config, secret, log = console.error}) {
    const amounts = ['feeBps', 'feeFixedCents', 'taxReserveBps', 'refundReserveBps', 'fixedCostCents', 'supportCents', 'monthlyCostsCents', 'disputeFeeCents'];
    for (const name of amounts) if (!whole(config?.[name])) throw new Error(`billing.${name} must be a whole number, 0 or more`);
    if (typeof config.testMode !== 'boolean') throw new Error('billing.testMode must be true or false');
    if (typeof secret !== 'string' || !secret.startsWith('whsec_')) throw new Error('The Stripe webhook secret is missing');
    const {topUp = null, plans} = config;
    if (!Array.isArray(plans) || !plans.length || !plans.every(p => /^[a-z]{1,20}$/.test(p?.id) && p.id !== 'free' && typeof p.name === 'string' && p.name) ||
        new Set(plans.map(p => p.id)).size !== plans.length) throw new Error('billing.plans needs plans with a name and their own id in small letters');
    for (const [name, p] of [...plans.map(p => [p.id, p]), ...(topUp ? [['topUp', topUp]] : [])]) {
      if (!whole(p.priceCents) || !whole(p.marginBps)) throw new Error(`${name}: priceCents and marginBps must be whole numbers`);
      if (new URL(p.paymentLink).protocol !== 'https:') throw new Error(`${name}: paymentLink must use https`);
    }
    if (new URL(config.portalLink).protocol !== 'https:') throw new Error('billing.portalLink must use https');
    this.#db = db; this.#ledger = ledger; this.#config = config; this.#secret = secret; this.#log = log;
    const credit = ({priceCents: cents, marginBps}, subscription) => {
      const budget = calculateProfitBudget(this.#costs(cents, marginBps, subscription));
      if (!budget.allowed) throw new Error(`The price of ${cents} cents leaves nothing for AI after costs and profit (${budget.reason})`);
      return budget.spendableMinor;
    };
    /** Without the profit margin, because this is also what customers are told. */
    this.plans = plans.map(p => ({id: p.id, name: p.name, priceCents: p.priceCents, creditMicroUsd: credit(p, true)}));
    // A payment names no plan, only its amount, so two plans must not cost the same.
    if (this.plans.some((p, i) => i && (p.priceCents <= this.plans[i - 1].priceCents || p.creditMicroUsd <= this.plans[i - 1].creditMicroUsd)))
      throw new Error('billing.plans: every plan must cost more and bring more credit than the one before it');
    this.creditPerTopUp = topUp && credit(topUp, false);
  }

  /** The plan this account has paid for, or null. */
  plan(userId) {
    const id = paidPlan(this.#db, userId);
    return id === null ? null : this.plans.find(p => p.id === id) ?? this.plans[0]; // the operator may have removed a plan
  }

  /** The link carries the account id, which Stripe returns with the finished payment. */
  offer(userId) {
    const {topUp, plans, portalLink} = this.#config;
    const own = href => { const link = new URL(href); link.searchParams.set('client_reference_id', userId); return link.href; };
    return {portalLink, plans: this.plans.map((p, i) => ({...p, paymentLink: own(plans[i].paymentLink)})),
      topUp: topUp ? {priceCents: topUp.priceCents, paymentLink: own(topUp.paymentLink), creditMicroUsd: this.creditPerTopUp} : null};
  }

  paidUntil(userId) { return paidUntil(this.#db, userId); }

  subscription(userId) { return subscriptionState(this.#db, userId); }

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
    const changed = this.#db.prepare('UPDATE payments SET refunded_cents=amount_cents, disputed=1 WHERE charge_id=?').run(charge).changes;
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
      const {topUp, plans} = this.#config, subscription = p.subscription === 1;
      // The amount tells the plan: the dearest one it covers. A smaller amount, after a discount, counts as the smallest plan.
      const plan = plans.findLast(({priceCents}) => priceCents <= p.amount_cents) ?? plans[0];
      const paid = this.#ledger.creditPayment(p.user_id, `stripe:${chargeId}`, this.#costs(p.amount_cents, (subscription || !topUp ? plan : topUp).marginBps, subscription), now);
      if (!paid.ok) this.#log(new Error(`Charge ${chargeId} gave no credit: ${paid.reason}`));
      p.credit_micro_usd = paid.ok ? paid.creditMicroUsd : 0;
      this.#db.prepare('UPDATE payments SET plan=?, profit_micro_usd=? WHERE charge_id=?').run(subscription ? plan.id : null, paid.ok ? paid.protectedProfitMicroUsd : 0, chargeId);
    }
    const taken = Math.max(p.taken_micro_usd, Math.ceil(p.credit_micro_usd * p.refunded_cents / p.amount_cents));
    if (taken > p.taken_micro_usd) this.#ledger.clawback(p.user_id, `stripe:${chargeId}:${taken}`, taken - p.taken_micro_usd, now);
    this.#db.prepare('UPDATE payments SET credit_micro_usd=?, taken_micro_usd=? WHERE charge_id=?').run(p.credit_micro_usd, taken, chargeId);
  }

  /** The monthly hosting is paid by the subscription, so extra credit does not pay it a second time. */
  #costs(cents, marginBps, subscription) {
    const c = this.#config, share = bps => Math.ceil(cents * MICRO_PER_CENT * bps / 10_000);
    return {collectedMinor: cents * MICRO_PER_CENT, paymentFeeMinor: share(c.feeBps) + c.feeFixedCents * MICRO_PER_CENT,
      taxReserveMinor: share(c.taxReserveBps), refundReserveMinor: share(c.refundReserveBps),
      fixedCostAllocationMinor: subscription ? c.fixedCostCents * MICRO_PER_CENT : 0, supportReserveMinor: c.supportCents * MICRO_PER_CENT,
      targetProfitMinor: 0, targetMarginBps: marginBps};
  }
}
