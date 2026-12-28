# Paid AI for paying customers

**Status: built and tested with stand-ins on one machine. No real payment and no real cloud AI has been used.**
It is off until the operator does all of the steps below. Developing and testing it costs nothing.

## How the money flows
1. The customer pays on a Stripe Payment Link. The app never calls Stripe and never sees a card.
2. Stripe sends a signed event to `/api/webhooks/stripe`. Forged, old and wrong-mode events give no credit.
3. Fees, tax, refunds, hosting, support and profit are set aside first. Only the rest becomes the customer's AI credit.
4. Before each cloud request, its highest possible cost is held from that credit. If the credit is too small, nothing is sent.
5. The provider's reported use is charged and the rest of the hold is returned.

With the example numbers, on a free server:

| | Light | Standard | Pro |
| --- | --- | --- | --- |
| Price a month | $10.00 | $20.00 | $50.00 |
| Payment fees, 7% | $0.70 | $1.40 | $3.50 |
| Tax, 10% | $1.00 | $2.00 | $5.00 |
| Refunds, 5% | $0.50 | $1.00 | $2.50 |
| Hosting | $0.00 | $0.00 | $0.00 |
| Support | $1.00 | $1.00 | $1.00 |
| **Profit** | **$3.00 (30%)** | **$5.00 (25%)** | **$10.00 (20%)** |
| **AI credit for the customer** | **$3.80 (38%)** | **$9.60 (48%)** | **$28.00 (56%)** |
| Short messages, only the everyday model | 10,000 | 27,000 | 80,000 |
| Short messages, only the strong model | 540 | 1,300 | 4,000 |
| Reports at their highest cost, only the everyday model | 142 | 360 | 1,050 |
| Reports at their highest cost, only the strong model | 7 | 18 | 52 |

A dearer plan keeps a smaller share as profit and gives more AI for each dollar, but brings more profit for each customer.
`test/paid-example.test.mjs` works these numbers out from the example file, so the table cannot become outdated unnoticed.

## Is $10 enough for a customer?
Estimated on 2026-12-28, not measured with customers.

- **Enough messages: yes.** ChatGPT had about 700 million weekly users who sent 18 billion messages a week in July 2025 ([OpenAI](https://openai.com/index/how-people-are-using-chatgpt/)). That is about 26 a week or 110 a month for each user. Light pays for about five times that with the strong model alone. People who pay probably write more than the average.
- **The prices are real ones, the choice is open.** $0.10 and $0.50 are the list prices of Claude Haiku 5.5 for prompts up to 100,000 tokens, $2 and $10 those of Claude Sonnet 5.6 ([Anthropic](https://platform.claude.com/docs/en/about-claude/pricing), read on 2026-12-28). Neither was measured on our tasks, and the terms for reselling were not read.
- **The amount of AI is not a reason to pay.** Everyday text chat is unlimited in the free ChatGPT, and ChatGPT Go costs $8 ([Engadget](https://engadget.com/2234173/chatgpt-free-features-2026)). People will pay $10 only for something they do not get there: reports whose sentences are checked against their files, exact totals over tables, a choice of models with the real cost shown.
- **What is missing for $10**, most important first: exact totals without a local model, answers from the web with sources, making pictures.

## When does the operator earn, and when not
The server is free at first. When it becomes too small, the profit pays for a larger one. Worked out from the table above; the trials take up to 10% of the profit.

| | Light | Standard | Pro |
| --- | --- | --- | --- |
| Left for each customer after trials | $2.70 | $4.50 | $9.00 |
| Customers that pay for a server of $10 a month | 4 | 3 | 2 |
| Loss from one full refund after all credit was used | $4.50 | $11.00 | $31.50 |
| Such refunds that turn the profit into a loss, of all payments | 41% | 33% | 26% |

A small server cost about 6 euros a month without tax in the autumn of 2026 ([Hetzner's CAX11](https://www.bitdoze.com/hetzner-cloud-cost-optimized-plans/), not always available), so $10 leaves room.
With 100 customers on Light and a server of $10, about $260 a month is left; with 60 on Light, 30 on Standard and 10 on Pro, about $377.

**The AI itself cannot cause a loss**, because no more is spent than the credit that was paid. A profit is still not certain:
- With very few customers one refund or dispute is more than the profit. So write into the terms that credit that was used is not refunded, as far as the law of the customer's country allows it. Unused credit is taken back by the app.
- 10% is set aside for tax. Some countries take 20% and more of the price. At 20%, included in the price, $1.67 of $10 is tax and Light keeps $2.33 instead of $3.00.
- Not in the table: Stripe's charge for a dispute, a domain, the operator's own time, an accountant.

## The fee, the tax and the hosting
**Plan prices and tax are placeholders, not checked amounts.** Hosting is 0 only as long as the server is free (`docs/PUBLISHING.md`); when it is not, put its share for each customer in `fixedCostCents`, or it comes out of the profit. The fee follows Stripe's Japanese price list, read on 2026-12-28: 3.6% for cards and 2% for currency conversion; the rest is a margin for charges that were not checked, such as those for subscriptions. Read the price list of your own country before launch.

## The plans
| | Free | Light, Standard, Pro |
| --- | --- | --- |
| Models on the server's own computer, if there are any | few messages (example: 20 a week, 60 a month) | more with each plan |
| Cloud models | a small free trial once, if `trial` is set | from the credit that each payment adds |

- Prices, names, margins (`marginBps`, 100 is 1%) and Payment Links stand under `plans.paid`, in the order of the price. There can be more or fewer than three. The server does not start unless each plan costs more and brings more credit than the one before it.
- The amount of a payment tells which plan it is for: the dearest one whose price it covers. So a discount below a plan's price counts as the smaller plan.
- Margins are never sent to the browser.
- After a change to a smaller plan, the larger one stays until its paid month is over. The app offers no way to change the plan while a subscription runs; try the one of Stripe's customer portal in test mode before switching it on, because it can charge for parts of a month.
- The limits stand under `plans` in the settings file. The numbers in the example are a proposal, not the result of a measurement. A report counts as 10 messages.
- An account has the paid plan for 34 days after its last subscription payment: the month and three days in case the next charge is late. Nobody has to switch it on or off. A full refund or a dispute ends it at once; a cancellation lets the paid month run out.
- Credit that is left stays usable after the plan has ended.
- Who reaches the free limit or picks a cloud model without a subscription is told so and gets a button to the plans. Who already subscribes sees no "Subscribe" button, so that nobody pays twice by mistake.
- Optional `topUp`: a second Payment Link for one payment of extra credit, shown only to subscribers. It does not extend the plan and does not pay the hosting a second time.

## The free trial
Without a local model a free account could not send any message. With `trial` in the settings file, a new account can try the cloud models once. **It is paid from the profit that customers have already brought**, so you never add money for it. Leave `trial` out and there is none.

- `creditCents`: what one account gets. The example, 2 cents, is about 51 short messages with the everyday model (estimated). The first model in the list is the one people start with, so put a cheap one there; the server does not start if the credit is not enough for one message with it.
- `profitShareBps`: the share of the profit that may go to trials. With the example, 10%, one payment pays for 15 (Light), 25 (Standard) or 50 (Pro) trials.
- A payment counts 14 days after it was made, because Stripe pays out a first payment after up to 14 days, and only as far as it was not refunded. So there are no trials before the first customer and for two weeks after. When the share is used up, new people see the paid plans.
- It starts with the first message to a cloud model, not at sign-up. Who has ever paid gets none.
- An address on the internet can start five trials a day; the count starts again when the server restarts. Email addresses are not verified, so one person can still open several accounts and use up the trials of others.
- Trials get no room in the total set with `operator.mjs on` that is needed for credit customers have paid for. `off` stops trials, too.
- `operator.mjs status` shows how many trials there were and what they can cost.

## What customers can check
Before they pay, the plan dialog says for each cloud model about how many messages or reports a month's credit is enough for. The table above shows them for the example. A short message is assumed to send 1,000 tokens and receive 500. These are estimates from the prices in the settings file; compare them with real use after the first customers.

"Where your credit went" in the plan dialog lists every answer, report, payment and refund with its amount in credit. A payment is listed with the credit it brought, not with its price. The list comes from the same ledger as the balance, so both always agree.

They are told that credit is low when less than a tenth of a month's credit is left.

After a cancellation the plan dialog says so. The paid plan stays until the paid month is over, and credit that is left stays usable.

An account with a running subscription is deleted only after the customer ticks "I have cancelled my subscription". The app never asks Stripe; it knows only what the webhook reported. If Stripe charges for a deleted account all the same, the server log says so and you have to refund it.

## Choosing contextTokens
Every message sends the chat so far, up to contextTokens. A provider may allow 200,000, but then one message in a long chat can cost many times a short one. contextTokens may be lower than what the provider allows; older parts of a chat are then shortened, as with the models on the server.

The app holds the highest possible cost before each message, by our estimate about four times the real one. The server prints a line at the start for every model whose messages can hold more than a tenth of a month's credit in the smallest plan. In the example it is $0.03 for the everyday model with 64,000 tokens and $0.26 for the strong one with 32,000, 1% and 7% of that credit.

## Reports with a cloud model
- Set `"reports": true` for a model after you have tried it. It must be able to answer with one word and with plain JSON, because the app sends only settings that every provider accepts. A model that thinks at length before it answers is not suitable: it would use up the short answers.
- The customer sees the most a report can cost before starting it. In the example that is $0.03 with the everyday model and $0.53 with the strong one. No call is started that could go above it, and the credit must cover it at the start.
- Each call is held and settled on its own. The real cost is taken also when a report fails or is cancelled, and is shown to the customer.
- At $1 and $5 for a million tokens, three reports by free models would have cost $0.007 to $0.010 each. A better model may write more.

## What this protects against, and what it does not
Someone who has not paid cannot cause a cloud AI cost beyond the free trial, and that includes the operator. Without `trial` they
cause none. A customer cannot use more than the credit from their own payments and what is left of their trial.

A profit is still **not guaranteed**. These can cause a loss:
- free trials whose payment is refunded after the trial was given;
- fixed costs before there are enough customers. Hosting and a domain cost money before the first payment, unless they are free;
- the time between: Stripe pays out days after the customer paid, but the AI provider may want its money at once or in advance;
- a refund or dispute after the credit was used, and the bank's dispute fee;
- real fees, taxes or provider prices above the numbers in the settings;
- messages to the server's own models. They have no price per message, so only `fixedCostCents` covers them. Check it against the real hosting bill;
- people who open several free accounts, because email addresses are not verified yet;
- a provider that bills more than its published price, or more tokens than the text has bytes. A charge above the hold turns paid AI off.

## Turning it on
Each step has a cost or legal effect, so each is the owner's decision.
1. Choose a model with [MODEL_SELECTION.md](MODEL_SELECTION.md). Read its current price and terms on the provider's own page. Set a spending limit at the provider too.
2. In Stripe test mode, create a monthly subscription in US dollars with its own Payment Link for each plan, and a customer portal link. For extra credit, add another Payment Link with a one-time price that always creates a customer (`customer_creation: always`); without a customer the payment cannot be matched, and the server writes that to its log.
3. Add a webhook for `checkout.session.completed`, `charge.succeeded`, `charge.refunded`, `charge.dispute.created`, `customer.subscription.created`, `customer.subscription.updated` and `customer.subscription.deleted`. The last three tell the app of cancellations; their fields were taken from Stripe's documentation and its library for the API version 2026-12-16, and have not been tried with Stripe itself.
4. Copy `paid-config.example.json` outside the repository and fill it in, with the plans and the free trial, or without `trial`. The server does not start if a price leaves nothing for AI.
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
