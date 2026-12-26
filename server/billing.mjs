// Turns verified Stripe events into AI credit. The server never calls Stripe: customers pay on a
// Stripe Payment Link, and Stripe reports the result to the webhook. No card data passes through here.
import {createHmac, timingSafeEqual} from 'node:crypto';
import {tx} from './db.mjs';
import {calculateProfitBudget} from '../src/profit-policy.mjs';

const MICRO_PER_CENT = 10_000;
const TOLERANCE_S = 300;
const whole = v => Number.isSafeInteger(v) && v >= 0;
const id = v => typeof v === 'string' && v.length > 0 && v.length <= 200;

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
   * refundReserveBps, fixedCostCents, supportCents, marginBps}. US dollars only, like the AI prices.
   */
  constructor({db, ledger, config, secret, log = console.error}) {
    const amounts = ['priceCents', 'feeBps', 'feeFixedCents', 'taxReserveBps', 'refundReserveBps', 'fixedCostCents', 'supportCents', 'marginBps'];
    for (const name of amounts) if (!whole(config?.[name])) throw new Error(`billing.${name} must be a whole number, 0 or more`);
    if (typeof config.testMode !== 'boolean') throw new Error('billing.testMode must be true or false');
    if (typeof secret !== 'string' || !secret.startsWith('whsec_')) throw new Error('The Stripe webhook secret is missing');
    for (const name of ['paymentLink', 'portalLink'])
      if (new URL(config[name]).protocol !== 'https:') throw new Error(`billing.${name} must use https`);
    this.#db = db; this.#ledger = ledger; this.#config = config; this.#secret = secret; this.#log = log;
    const budget = calculateProfitBudget(this.#costs(config.priceCents));
    if (!budget.allowed) throw new Error(`This price leaves nothing for AI after costs and profit (${budget.reason})`);
    this.creditPerPayment = budget.spendableMinor;
  }

  /** The link carries the account id, which Stripe returns with the finished payment. */
  offer(userId) {
    const link = new URL(this.#config.paymentLink);
    link.searchParams.set('client_reference_id', userId);
    return {priceCents: this.#config.priceCents, paymentLink: link.href, portalLink: this.#config.portalLink,
      creditMicroUsd: this.creditPerPayment};
  }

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
      return 200;
    });
  }

  #link({client_reference_id: userId, customer}, now) {
    if (!id(userId) || !id(customer) || !this.#db.prepare('SELECT 1 FROM users WHERE id=?').get(userId))
      return this.#log(new Error('A checkout has no matching account'));
    this.#db.prepare('INSERT OR IGNORE INTO payment_customers VALUES (?,?)').run(customer, userId);
    // Stripe does not promise an order: the charge often arrives before the checkout.
    for (const {charge_id} of this.#db.prepare('SELECT charge_id FROM payments WHERE customer_id=?').all(customer))
      this.#apply(charge_id, now);
  }

  #charge(charge, now) {
    const amount = charge.amount_captured ?? charge.amount, refunded = charge.amount_refunded ?? 0;
    if (!id(charge.id) || !id(charge.customer) || charge.status !== 'succeeded') return;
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
    const p = this.#db.prepare(`SELECT p.*, u.id AS user_id FROM payments p JOIN payment_customers c USING (customer_id)
      LEFT JOIN users u ON u.id=c.user_id WHERE charge_id=?`).get(chargeId);
    if (!p) return;
    if (!p.user_id) return this.#log(new Error(`Charge ${chargeId} belongs to a deleted account`));
    if (p.credit_micro_usd === null) {
      const paid = this.#ledger.creditPayment(p.user_id, `stripe:${chargeId}`, this.#costs(p.amount_cents), now);
      if (!paid.ok) this.#log(new Error(`Charge ${chargeId} gave no credit: ${paid.reason}`));
      p.credit_micro_usd = paid.ok ? paid.creditMicroUsd : 0;
    }
    const taken = Math.max(p.taken_micro_usd, Math.ceil(p.credit_micro_usd * p.refunded_cents / p.amount_cents));
    if (taken > p.taken_micro_usd) this.#ledger.clawback(p.user_id, `stripe:${chargeId}:${taken}`, taken - p.taken_micro_usd, now);
    this.#db.prepare('UPDATE payments SET credit_micro_usd=?, taken_micro_usd=? WHERE charge_id=?').run(p.credit_micro_usd, taken, chargeId);
  }

  #costs(cents) {
    const c = this.#config, share = bps => Math.ceil(cents * MICRO_PER_CENT * bps / 10_000);
    return {collectedMinor: cents * MICRO_PER_CENT, paymentFeeMinor: share(c.feeBps) + c.feeFixedCents * MICRO_PER_CENT,
      taxReserveMinor: share(c.taxReserveBps), refundReserveMinor: share(c.refundReserveBps),
      fixedCostAllocationMinor: c.fixedCostCents * MICRO_PER_CENT, supportReserveMinor: c.supportCents * MICRO_PER_CENT,
      targetProfitMinor: 0, targetMarginBps: c.marginBps};
  }
}
