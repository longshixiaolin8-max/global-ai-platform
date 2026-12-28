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

## The two plans
| | Free | Paid |
| --- | --- | --- |
| Models on the server's own computer | few messages (example: 20 a week, 60 a month) | many (example: 500 a week, 2,000 a month) |
| Cloud models | a small free trial once, if `trial` is set | from the credit that each payment adds |

- The limits stand under `plans` in the settings file. The numbers in the example are a proposal, not the result of a measurement. A report counts as 10 messages.
- An account has the paid plan for 34 days after its last subscription payment: the month and three days in case the next charge is late. Nobody has to switch it on or off. A full refund or a dispute ends it at once; a cancellation lets the paid month run out.
- Credit that is left stays usable after the plan has ended.
- Who reaches the free limit or picks a cloud model without a subscription is told so and gets a button to the plans. Who already subscribes sees no "Subscribe" button, so that nobody pays twice by mistake.
- Optional `topUp`: a second Payment Link for one payment of extra credit, shown only to subscribers. It does not extend the plan and does not pay the hosting a second time.

## The free trial
Without a local model a free account could not send any message. With `trial` in the settings file, a new account can try the cloud models once. **You pay for it.** Leave `trial` out and there is none.

- `creditCents`: what one account gets. The example, 5 cents, is about 11 short messages at the example prices (estimated). The first model in the list is the one people start with, so put a cheap one there; the server does not start if the credit is not enough for one message with it.
- `monthlyLimitCents`: all trials that start in a calendar month (UTC) together. The example, $10.00, is 200 people. This is the most that new trials of a month can cost you, as long as the provider bills no more than the prices in the settings. After that, new people see the paid plan until the next month.
- It starts with the first message to a cloud model, not at sign-up. Who has ever paid gets none.
- An address on the internet can start five trials a day; the count starts again when the server restarts. Email addresses are not verified, so one person can still open several accounts and use up the month's limit for others.
- Trials get no room in the total set with `operator.mjs on` that is needed for credit customers have paid for. `off` stops trials, too.
- `operator.mjs status` shows how many trials there were and what they can cost.

## What customers can check
Before they pay, the plan dialog says for each cloud model about how many messages or reports a month's credit is enough for. With the example prices: 2,200 short messages, 190 messages in chats as long as contextTokens allows, or 29 reports at their highest cost. A short message is assumed to send 1,000 tokens and receive 500. These are estimates from the prices in the settings file; compare them with real use after the first customers.

"Where your credit went" in the plan dialog lists every answer, report, payment and refund with its amount in credit. A payment is listed with the credit it brought, not with its price. The list comes from the same ledger as the balance, so both always agree.

They are told that credit is low when less than a tenth of a month's credit is left.

After a cancellation the plan dialog says so. The paid plan stays until the paid month is over, and credit that is left stays usable.

An account with a running subscription is deleted only after the customer ticks "I have cancelled my subscription". The app never asks Stripe; it knows only what the webhook reported. If Stripe charges for a deleted account all the same, the server log says so and you have to refund it.

## Choosing contextTokens
Every message sends the chat so far, up to contextTokens. A provider may allow 200,000, but then one message in a long chat can cost many times a short one. contextTokens may be lower than what the provider allows; older parts of a chat are then shortened, as with the models on the server.

The app holds the highest possible cost before each message, by our estimate about four times the real one. The server prints a line at the start for every model whose messages can hold more than a tenth of a month's credit. With the example prices and 32,000 tokens it is $0.13, 2% of the credit.

## Reports with a cloud model
- Set `"reports": true` for a model after you have tried it. It must be able to answer with one word and with plain JSON, because the app sends only settings that every provider accepts. A model that thinks at length before it answers is not suitable: it would use up the short answers.
- The customer sees the most a report can cost before starting it. With the example prices that is $0.27. No call is started that could go above it, and the credit must cover it at the start.
- Each call is held and settled on its own. The real cost is taken also when a report fails or is cancelled, and is shown to the customer.
- With the example prices, three reports by free models would have cost $0.007 to $0.010 each. A better model may write more.

## What this protects against, and what it does not
Someone who has not paid cannot cause a cloud AI cost beyond the free trial, and that includes the operator. Without `trial` they
cause none. A customer cannot use more than the credit from their own payments and what is left of their trial.

A profit is still **not guaranteed**. These can cause a loss:
- free trials of people who never pay, up to `monthlyLimitCents` a month;
- fixed costs before there are enough customers;
- a refund or dispute after the credit was used, and the bank's dispute fee;
- real fees, taxes or provider prices above the numbers in the settings;
- messages to the server's own models. They have no price per message, so only `fixedCostCents` covers them. Check it against the real hosting bill;
- people who open several free accounts, because email addresses are not verified yet;
- a provider that bills more than its published price, or more tokens than the text has bytes. A charge above the hold turns paid AI off.

## Turning it on
Each step has a cost or legal effect, so each is the owner's decision.
1. Choose a model with [MODEL_SELECTION.md](MODEL_SELECTION.md). Read its current price and terms on the provider's own page. Set a spending limit at the provider too.
2. In Stripe test mode, create a monthly subscription product in US dollars, a Payment Link and a customer portal link. For extra credit, add a second Payment Link with a one-time price that always creates a customer (`customer_creation: always`); without a customer the payment cannot be matched, and the server writes that to its log.
3. Add a webhook for `checkout.session.completed`, `charge.succeeded`, `charge.refunded`, `charge.dispute.created`, `customer.subscription.created`, `customer.subscription.updated` and `customer.subscription.deleted`. The last three tell the app of cancellations; their fields were taken from Stripe's documentation and its library for the API version 2026-12-16, and have not been tried with Stripe itself.
4. Copy `paid-config.example.json` outside the repository and fill it in, with the limits of both plans and of the free trial, or without `trial`. The server does not start if the price leaves nothing for AI.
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

The same command counts the paying customers and lists what needs you, with Stripe's ids: a payment that belongs to no account (after an hour), a charge or a running subscription of a deleted account, two running subscriptions of one account, and a payment too small to leave credit. A line disappears when Stripe reports the refund or the cancellation. Payments in another currency or without a customer are not in the list, only in the server log.

7. Test a payment, extra credit, a refund and a cancellation in Stripe test mode before using `"testMode": false`.

## Not done
- A test with Stripe itself, a real provider, or a public HTTPS address.
- Terms of service, privacy policy, refund policy and tax registration. Cloud models send chats to another company, so these need professional review before launch.
- A report by a real cloud model. The way through the cloud client was tried with two free models on our own computer; quality and cost with a paid model were not measured.
- Credit has no expiry date. Prepaid balances are regulated in some countries.
- If Stripe uses the same customer for the subscription and for extra credit, the extra payment also extends the plan and pays the hosting share. Look at this in test mode.
- Payments in other currencies, and giving credit back when a dispute is won. The latter needs a manual entry.
- Deleting an account does not cancel its subscription; the app asks the customer to cancel first.
