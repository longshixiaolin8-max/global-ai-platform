# Paid AI for paying customers

**Status: built and tested with stand-ins on one machine. No real payment and no real cloud AI has been used.**
It is off until the operator does all of the steps below. Developing and testing it costs nothing.

## How the money flows
1. The customer pays on a Stripe Payment Link. The app never calls Stripe and never sees a card.
2. Stripe sends a signed event to `/api/webhooks/stripe`. Forged, old and wrong-mode events give no credit.
3. Fees, tax, refunds, hosting, support and profit are set aside first. Only the rest becomes the customer's AI credit.
4. Before each cloud request, its highest possible cost is held from that credit. If the credit is too small, nothing is sent.
5. The provider's reported use is charged and the rest of the hold is returned.

With the example numbers, $20.00 becomes $7.90 of AI credit after $1.10 fees, $2.00 tax, $1.00 refunds,
$1.00 hosting, $1.00 support and $6.00 profit. **These are placeholders, not checked prices or tax rates.**

## What this protects against, and what it does not
Someone who has not paid cannot cause a cloud AI cost, and that includes the operator. A customer cannot
use more than the credit from their own payments.

A profit is still **not guaranteed**. These can cause a loss:
- fixed costs before there are enough customers;
- a refund or dispute after the credit was used, and the bank's dispute fee;
- real fees, taxes or provider prices above the numbers in the settings;
- a provider that bills more than its published price, or more tokens than the text has bytes. A charge above the hold turns paid AI off.

## Turning it on
Each step has a cost or legal effect, so each is the owner's decision.
1. Choose a model with [MODEL_SELECTION.md](MODEL_SELECTION.md). Read its current price and terms on the provider's own page. Set a spending limit at the provider too.
2. In Stripe test mode, create a monthly subscription product in US dollars, a Payment Link and a customer portal link.
3. Add a webhook for `checkout.session.completed`, `charge.succeeded`, `charge.refunded` and `charge.dispute.created`.
4. Copy `paid-config.example.json` outside the repository and fill it in. The server does not start if the price leaves nothing for AI.
5. Set `PAID_CONFIG` to that file, and `PAID_AI_KEY` and `STRIPE_WEBHOOK_SECRET` as environment variables. Never commit them.
6. Start the server, then allow spending up to a monthly total for all customers:

```bash
node server/operator.mjs on 50
```

Stop all paid AI at once:

```bash
node server/operator.mjs off
```

See money received, AI cost and credit still owed:

```bash
node server/operator.mjs status
```

7. Test a payment, a refund and a cancellation in Stripe test mode before using `"testMode": false`.

## Not done
- A test with Stripe itself, a real provider, or a public HTTPS address.
- Terms of service, privacy policy, refund policy and tax registration. Cloud models send chats to another company, so these need professional review before launch.
- Reports with cloud models: reports always use a model on this computer.
- Credit has no expiry date. Prepaid balances are regulated in some countries.
- Payments in other currencies, and giving credit back when a dispute is won. The latter needs a manual entry.
- Deleting an account does not cancel its subscription; the app asks the customer to cancel first.
