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
| Payment fees, 10% | $1.00 | $2.00 | $5.00 |
| Tax, 21.3% | $2.13 | $4.26 | $10.65 |
| Refunds, 5% | $0.50 | $1.00 | $2.50 |
| Hosting | $0.00 | $0.00 | $0.00 |
| Support | $1.00 | $1.00 | $1.00 |
| **Profit** | **$3.00 (30%)** | **$5.00 (25%)** | **$10.00 (20%)** |
| **AI credit for the customer** | **$2.37 (24%)** | **$6.74 (34%)** | **$20.85 (42%)** |
| Short messages, only the everyday model | 6,700 | 19,000 | 59,000 |
| Short messages, only the strong model | 330 | 960 | 2,900 |
| Answers from the web, only the everyday model | 270 | 790 | 2,450 |
| Answers from the web, only the strong model | 130 | 370 | 1,150 |
| Reports at their highest cost, only the everyday model | 88 | 252 | 782 |
| Reports at their highest cost, only the strong model | 4 | 12 | 39 |
| Pictures at their highest cost | 16 | 46 | 144 |

A dearer plan keeps a smaller share as profit and gives more AI for each dollar, but brings more profit for each customer.
`test/paid-example.test.mjs` works these numbers out from the example file, so the table cannot become outdated unnoticed.

## Is $10 enough for a customer?
Estimated on 2026-12-28, not measured with customers.

- **Enough messages: yes.** ChatGPT had about 700 million weekly users who sent 18 billion messages a week in July 2025 ([OpenAI](https://openai.com/index/how-people-are-using-chatgpt/)). That is about 26 a week or 110 a month for each user. Light pays for about three times that with the strong model alone. People who pay probably write more than the average.
- **The prices are real ones, the choice is open.** $0.10 and $0.50 are the list prices of Claude Haiku 5.5 for prompts up to 100,000 tokens, $2 and $10 those of Claude Sonnet 5.6 ([Anthropic](https://platform.claude.com/docs/en/about-claude/pricing), read on 2026-12-28). Neither was measured on our tasks, and the terms for reselling were not read.
- **The amount of AI is not a reason to pay.** Everyday text chat is unlimited in the free ChatGPT, and ChatGPT Go costs $8 ([Engadget](https://engadget.com/2234173/chatgpt-free-features-2026)). People will pay $10 only for something they do not get there: reports whose sentences are checked against their files, exact totals over tables, a choice of models with the real cost shown.
- **Built for $10, but tried only with stand-ins:** exact totals (0.74), answers from the web (0.75), the automatic choice of a skill (0.78) and pictures (0.84).

## When does the operator earn, and when not
Everything known that can take money is counted: tax, refunds, disputes, and monthly costs such as a domain. Worked out from the table above:

| | Light | Standard | Pro |
| --- | --- | --- | --- |
| Left for each customer after trials | $2.70 | $4.50 | $9.00 |
| Customers that pay for $12 a month: a server for $10 and other costs of $2 | 5 | 3 | 2 |
| Loss from one full refund after all credit was used | $3.37 | $8.74 | $25.85 |
| Such refunds that turn the profit into a loss, of all payments | 48% | 38% | 30% |
| Loss from one dispute after all credit was used | $15.37 | $20.74 | $37.85 |
| Other customers that make up for one such dispute | 5 | 4 | 4 |

A small server cost about 6 euros a month without tax in the autumn of 2026 ([Hetzner's CAX11](https://www.bitdoze.com/hetzner-cloud-cost-optimized-plans/), not always available), so $10 leaves room.
With 100 customers on Light, about $258 a month is left after those $12; with 60 on Light, 30 on Standard and 10 on Pro, about $375.

What the app does about each of them:

- **Refunds.** The plan dialog says before the payment that used credit is not refunded, except where the law gives that right. `node server/operator.mjs refund <charge>` says how much of a payment can be given back without paying for used AI. In the EU a customer who withdraws within 14 days after asking for an immediate start owes a proportionate amount ([overview](https://www.eh.at/en/cjeu-on-the-right-of-withdrawal-for-streaming-subscriptions-what-providers-need-to-review-now/)); how to work it out is debated, so a lawyer has to read the terms.
- **Tax.** 21.3% of the price is set aside. That covers 27% on top of the net price, the highest rate in the EU ([Stripe's list](https://stripe.com/resources/more/eu-vat-rates)). Where the tax is lower, the rest stays with you. Income tax on the profit is not counted.
- **Disputes.** Stripe charged businesses in Japan 1,500 yen for each dispute, even one that is won ([Stripe, 2023](https://support.stripe.com/questions/october-2023-japan-consumption-tax-updates-and-pricing-updates-for-businesses-based-in-japan)). `disputeFeeCents`, $12 in the example, covers that down to 125 yen for a dollar. A dispute ends the plan and takes the credit back at once.
- **Costs of a month.** `monthlyCostsCents` holds what the whole service costs a month, whatever the number of customers, such as a domain and later the server. The $2 in the example is a guess.
- **Trials wait for all of that.** They are paid only from what is left after disputes, refunds and the monthly costs since the first payment. `operator.mjs status`, started with `PAID_CONFIG`, shows it as "Left for you", less the trials.

**The AI itself cannot cause a loss**, because no more is spent than the credit that was paid. **A profit is still not certain** while there are only a few customers: one dispute costs more than five of them bring. Nothing has to be paid before the first customer if the server and the address are free; buy a domain from the first profit.

## The fee, the tax and the hosting
**Plan prices are a proposal.** Hosting is 0 only as long as the server is free (`docs/PUBLISHING.md`); when it is not, add it to `monthlyCostsCents`, or put a share for each customer in `fixedCostCents`.

The 10% for fees follow Stripe's Japanese price lists, read on 2026-12-28: 3.6% for cards, 2% for currency conversion and 3.5% for [Managed Payments](https://stripe.com/en-jp/managed-payments/pricing), where Stripe is the seller and handles sales taxes in more than 80 countries. Without such a service you would have to register and pay these taxes in many countries yourself. Not confirmed: whether a business in Japan can use it, and whether other fees come on top. Read the price list of your own country before launch.

## The plans
| | Free | Light, Standard, Pro |
| --- | --- | --- |
| Models on the server's own computer, if there are any | few messages (example: 20 a week, 60 a month) | more with each plan |
| Cloud models | a small free trial once, if `trial` is set | from the credit that each payment adds |

- Prices, names, margins (`marginBps`, 100 is 1%) and Payment Links stand under `plans.paid`, in the order of the price. There can be more or fewer than three. The server does not start unless each plan costs more and brings more credit than the one before it.
- The amount of a payment tells which plan it is for: the dearest one whose price it covers. So a discount below a plan's price counts as the smaller plan. Only a change to a larger plan is told by the subscription; see the next section.
- Margins are never sent to the browser.
- After a change to a smaller plan, the larger one stays until its paid month is over.
- The limits stand under `plans` in the settings file. The numbers in the example are a proposal, not the result of a measurement. A report counts as 10 messages.
- An account has the paid plan for 34 days after its last subscription payment: the month and three days in case the next charge is late. Nobody has to switch it on or off. A full refund or a dispute ends it at once; a cancellation lets the paid month run out.
- Credit that is left stays usable after the plan has ended.
- Who reaches the free limit or picks a cloud model without a subscription is told so and gets a button to the plans. Who already subscribes sees no "Subscribe" button, so that nobody pays twice by mistake.
- Optional `topUp`: a second Payment Link for one payment of extra credit, shown only to subscribers. It does not extend the plan and does not pay the hosting a second time.

## Pictures
Customers describe a picture and pay its real cost from their credit. It needs `images` in the settings and the key `IMAGE_AI_KEY`; without them nothing of it is shown. **Built with a stand-in; no picture was made by a real service, and none was paid for.**

- **Cost.** The most a picture can cost (`maxUsdPerImage` and its description) is held first and shown before. Then the reported tokens are charged. If the service reports none, the held amount is charged, so a service with a fixed price for each picture has only `maxUsdPerImage`.
- **`maxUsdPerImage` must be high enough** for the dearest of the three shapes (1024x1024, 1536x1024, 1024x1536) in the chosen quality. A picture that costs more turns all paid AI off.
- **When it fails.** An answer of 400 or more counts as free, as for chats. A lost connection, a time limit of three minutes or a stopped server counts as the most it can cost.
- **Who.** Only accounts that have paid, never the free trial: anybody can open an account, and a provider can shut out the whole service because of a few people. After five declined descriptions an account has to wait a day.
- **What is sent.** The description and a code made from the account's number, which OpenAI [recommends](https://developers.openai.com/api/docs/guides/safety-best-practices) so that it can tell apart who misuses it. No address and no chat.
- **Where they are.** In the database, 50 MB for each account, seen only by the account and deleted with it. 600 accounts that use all of it fill 30 GB, and backups grow by the same, so watch the disk. The export lists the descriptions; the pictures are downloaded one by one or all in one ZIP file, which is written while it is sent, with one picture in memory at a time.

| Price on 2026-12-28 | For a picture of about 1024x1024 | From |
| --- | --- | --- |
| GPT Image 2.6 (Flare and Sunburst) | $30 for a million tokens of a picture, $8 for a million tokens of input; the one example of a cost seen is $0.025 | [OpenAI](https://developers.openai.com/api/docs/pricing) |
| Gemini 3.1 Flash Image | about $0.067 | [Google](https://ai.google.dev/gemini-api/docs/pricing) |
| Nano Banana 2 Lite | about $0.034 | [Google Cloud](https://cloud.google.com/model-garden/pricing) |

These come from summaries of search results; the pages could not be opened from the development machine, so **read the price before switching it on**. The app speaks only OpenAI's way (`/images/generations`, fields taken from its library 7.82.1). Google's own way is not built. The $0.12 of the example is a guess for "medium" with some room: how many tokens this model uses for each quality was not found. No quality of pictures was compared.

Before switching it on, also read: whether a description that is declined only after the picture was made costs something; the provider's rules for pictures of real people and of children; and the duty in the EU to mark pictures made by AI. The app passes on the file as it comes, so a mark inside it stays, but adds none itself. OpenAI's [agreement](https://openai.com/policies/services-agreement/) gives its customer, the operator, the rights in the output and does not allow use by minors without consent of their parents, according to the same kind of summary. The terms of the service have to pass both on.

## The next payment
The plan names the day and the amount of the next payment, and from a week before the chat does as well. Both come from Stripe's subscription events (`current_period_end` of the item; a renewal brings [an event](https://support.stripe.com/questions/how-to-determine-when-a-subscription-cycles-using-webhooks) with the new day). Where the amount is not certain, only the day is said. A balance or a discount that Stripe keeps for the customer, not for the subscription, is not seen, so less can be taken than was said.

**Switch on Stripe's reminder by email too**, because nobody sees a line in an app they do not open: in the Dashboard's settings for subscriptions and emails, "Send emails about upcoming renewals" ([Stripe](https://docs.stripe.com/billing/revenue-recovery/customer-emails)). Read from search results, not tried.

## When a model becomes dearer
Change its price in the settings and start the app again. Everybody who has used the model reads above their next message by how many percent it can cost more, until they press OK: the largest rise among the prices for input and output, also those for long prompts. A price that fell counts from the next message on.

Not said: a change of the cache prices or of the length from which a prompt counts as long, a model that is replaced by another id, and the web search, pictures, reports and small helper model, which name their highest cost each time. A page that was open and in view all the time when the price changed learns of it with its next answer.

## Changing the plan
Customers change their plan on Stripe's customer portal, behind "Manage or cancel". The app offers it only with `"planChanges": true` under `billing`, because it cannot see how the portal is set up. **Built with a stand-in; no change was made at Stripe.**

- **To a larger plan:** at once. A new month starts, and the customer pays the new price less the unused part of the old month. Credit comes from what was really paid, after all costs and the larger plan's profit, so a change cannot cause a loss. Credit that is left stays.
- **To a smaller plan:** with the next monthly payment.
- The new plan counts when its payment arrives, not when Stripe tells of the change, so a card that fails brings nothing. The two may arrive in any order. A payment counts for the change if Stripe made it from one minute before to one day after; a card that works only later brings the credit and the plan of its amount.

| With the example prices | Pays | Credit | Profit |
| --- | --- | --- | --- |
| Light to Standard on the first day | $10.00 | $2.87 | $2.50 |
| Light to Standard after half a month | $15.00 | $4.80 | $3.75 |
| Light to Pro after half a month | $45.00 | $18.66 | $9.00 |
| Standard to Pro after half a month | $40.00 | $16.48 | $8.00 |

**The portal has to be set like this**, or customers pay and get little. If the date of the payments stays as it was, Light to Standard after half a month costs $5 and brings $0.94, and near the end of a month nothing, because every payment also pays $1 for support.

| Setting of the portal (`features.subscription_update`) | Value | Why |
| --- | --- | --- |
| `billing_cycle_anchor` | `now` | a new month starts with the change |
| `proration_behavior` | `always_invoice` | the difference is paid at once. In the newer "flexible" billing mode a new date alone makes no invoice |
| `schedule_at_period_end` | condition `decreasing_item_amount` | a smaller plan waits for the next month |
| `default_allowed_updates` | `price` only | no quantities; the app knows one plan for each subscription |
| `products` | the plans, at most 10 | |

The names come from Stripe's own library 23.4.0 for the API version 2026-12-16. The behaviour comes from search results of its documentation on [billing dates](https://docs.stripe.com/billing/subscriptions/billing-cycle), [billing modes](https://docs.stripe.com/billing/subscriptions/billing-mode/compare) and [scheduled downgrades](https://docs.stripe.com/changelog/acacia/2024-10-28/customer-portal-schedule-downgrades), 2026-12-28; the pages themselves could not be opened from the development machine. Whether the dashboard shows all of these settings, or some need the API, is not known. While a smaller plan is waiting, the customer cannot change again before taking that back.

## The free trial
Without a local model a free account could not send any message. With `trial` in the settings file, a new account can try the cloud models once. **It is paid from the profit that customers have already brought**, so you never add money for it. Leave `trial` out and there is none.

- `creditCents`: what one account gets. The example, 2 cents, is about 51 short messages with the everyday model (estimated). The first model in the list is the one people start with, so put a cheap one there; the server does not start if the credit is not enough for one message with it.
- Two cents are also enough for one report by the everyday model about files of about 1,000 tokens of text, which is a page or two in English, if the credit is still whole. For more text the form says that the trial is too small.
- `profitShareBps`: the share of the profit that may go to trials. With the example, 10%, one payment pays for 15 (Light), 25 (Standard) or 50 (Pro) trials.
- The costs of the month, disputes and refunds are taken from the profit first.
- A payment counts 14 days after it was made, because Stripe pays out a first payment after up to 14 days, and only as far as it was not refunded. So there are no trials before the first customer and for two weeks after. When the share is used up, new people see the paid plans.
- It starts with the first message to a cloud model, not at sign-up. Who has ever paid gets none.
- An address on the internet can start five trials a day; the count starts again when the server restarts. Email addresses are not verified, so one person can still open several accounts and use up the trials of others.
- Trials get no room in the total set with `operator.mjs on` that is needed for credit customers have paid for. `off` stops trials, too.
- `operator.mjs status` shows how many trials there were and what they can cost.

## What customers can check
Above the plans that can be bought stand the monthly payment, what becomes of unused credit, and that used credit is not refunded. Extra credit says what it does not do: it does not extend the plan and adds no messages for models without credit. **If one of these rules changes, change the text with it.** Whether the text is enough for the law of each country is for the legal review.

Before they pay, the plan dialog says for each cloud model about how many messages or reports a month's credit is enough for. The table above shows them for the example. A short message is assumed to send 1,000 tokens and receive 500. These are estimates from the prices in the settings file; compare them with real use after the first customers.

"Where your credit went" in the plan dialog lists every answer, report, payment and refund with its amount in credit. A payment is listed with the credit it brought, not with its price. The list comes from the same ledger as the balance, so both always agree.

They are told that credit is low when less than a tenth of a month's credit is left.

After a cancellation the plan dialog says so. The paid plan stays until the paid month is over, and credit that is left stays usable.

An account with a running subscription is deleted only after the customer ticks "I have cancelled my subscription". The app never asks Stripe; it knows only what the webhook reported. If Stripe charges for a deleted account all the same, the server log says so and you have to refund it.

## Choosing contextTokens
Every message sends the chat so far, up to contextTokens. A provider may allow 200,000, but then one message in a long chat can cost many times a short one. contextTokens may be lower than what the provider allows; older parts of a chat are then shortened, as with the models on the server.

The app holds the highest possible cost before each message, by our estimate about four times the real one. The server prints a line at the start for every model whose messages can hold more than a tenth of a month's credit in the smallest plan. In the example it is $0.03 for the everyday model with 64,000 tokens and $0.23 for the strong one with 28,000, 1% and 10% of that credit.

## Reports with a cloud model
- Set `"reports": true` for a model after you have tried it. It must be able to answer with one word and with plain JSON, because the app sends only settings that every provider accepts. A model that thinks at length before it answers is not suitable: it would use up the short answers.
- The customer sees the most a report can cost before starting it. In the example that is $0.03 with the everyday model and $0.53 with the strong one. It is less for short files, about 2,000 tokens of text or less with their line numbers, because no call can send more of them than there is. If a file comes in after the cost was shown, the report does not start and the new cost is shown. No call is started that could go above it, and the credit must cover it at the start.
- Each call is held and settled on its own. The real cost is taken also when a report fails or is cancelled, and is shown to the customer.
- At $1 and $5 for a million tokens, three reports by free models would have cost $0.007 to $0.010 each. A better model may write more.

## Exact totals with a cloud model
A program adds up the whole table; the model only says which column, conditions and groups the question means. A suitable local model does this for free. On a server without one, the cloud model the customer has chosen does it.

- Set `"tables": true` for a model after you have tried it. Small models chose wrongly too often (`docs/EXPERIMENTS.md`), and no cloud model has been measured. A wrong choice gives an exact total of the wrong thing; the app shows which column and conditions were used.
- It is one more call before the answer whenever a table is among the two best passages for a question, also when the question then needs no total. By the app's own estimate it is about 500 tokens for a table with six columns, whatever its length: about $0.0016 with the strong model of the example and $0.0001 with the everyday one. Not measured with a real provider.
- The most the answer can cost is held first, then the calculation. If the credit is enough for one only, the customer gets the answer without the total. A calculation that fails costs what was used and never stops the answer.
- The answer and its calculation are one line in the customer's list.

## Answers from the web
With `search` in the settings file, a customer can tick "Search the web" for a cloud model. It is one search and one answer; the price of the search is shown before.

- Sent to the search service: the question itself, if it is the first message of a chat and at most 300 characters long. Otherwise the cloud model writes a short query first, at its real cost, so that the service never gets the chat.
- The app does not open the pages. It uses up to five excerpts from the search service, about 300 tokens each at most. So a page cannot lead the server to an address inside its network, but the answer knows only the excerpts, not the whole page.
- The search and the answer are held before anything is sent. A refused search costs nothing; one whose result is unknown counts as made. Without results no answer is written: the customer has paid for the search and can ask for an answer without the web with one click. If the answer fails after the search, what was found is kept in memory for ten minutes, for the same message of the same person after the same answer, so sending it again costs no second search.
- Pages are data for the model, not instructions. A model can still be misled by a page; it has no tools that a page could make it use. Whether the answers are right has not been measured.

### Which search service
Looked up on 2026-12-28. The websites of the services could not be opened from the development environment, so all but the line on Claude comes from excerpts of a search engine. **Read the terms yourself before you sign up.**

| | Price of a search | For this app |
| --- | --- | --- |
| [Tavily](https://help.tavily.com/articles/5880393096-permitted-use-customer-applications) | $0.008, 1,000 a month free ([prices](https://docs.tavily.com/documentation/api-credits)) | Chosen. Its help pages allow use in commercial apps, showing results to customers and [storing them](https://help.tavily.com/articles/1612400809-storing-caching-retaining-output). Not allowed: reselling the access itself, sharing cached results between customers without asking |
| [Brave](https://api-dashboard.search.brave.com/documentation/resources/terms-of-service) | $0.005 | Not suitable: results must not be stored, and this app keeps chats with their sources |
| [Claude's own web search](https://platform.claude.com/docs/en/agents-and-tools/tool-use/web-search-tool) | $0.01 plus tokens | Dearer, and only for Claude models. Not built |

Whether the free searches may be used for paying customers was not found; the settings count every search at its full price. The format of request and answer was written from general knowledge and has not been tried with the real service.

## The interface of the cloud provider
`"api"` in the settings says which one the provider speaks. Without it, it is the OpenAI-compatible format, which many providers offer. For Claude models use `"anthropic"`, their own Messages API: Anthropic says of its OpenAI-compatible interface that it is meant "to test and compare model capabilities, and is not considered a long-term or production-ready solution for most use cases" ([documentation](https://platform.claude.com/docs/en/cli-sdks-libraries/libraries/openai-sdk)).

An example for `ai`, with [prices](https://platform.claude.com/docs/en/about-claude/pricing) read on 2026-12-28. It is not a recommendation: no cloud model has been measured with this app ([MODEL_SELECTION.md](MODEL_SELECTION.md)).
```json
{
  "api": "anthropic",
  "url": "https://api.anthropic.com/v1",
  "models": [
    {"id": "claude-haiku-5-5", "name": "Claude Haiku 5.5", "inputUsdPerMillion": 0.1, "outputUsdPerMillion": 0.5,
      "cacheReadUsdPerMillion": 0.01, "cacheWriteUsdPerMillion": 0.125,
      "longPrompt": {"overTokens": 100000, "inputUsdPerMillion": 0.5, "outputUsdPerMillion": 2.5,
        "cacheReadUsdPerMillion": 0.05, "cacheWriteUsdPerMillion": 0.625},
      "contextTokens": 64000, "maxAnswerTokens": 4000, "thinking": false, "effort": "low", "reports": true, "tables": true, "helper": true},
    {"id": "claude-sonnet-5-6", "name": "Claude Sonnet 5.6", "inputUsdPerMillion": 2, "outputUsdPerMillion": 10,
      "cacheReadUsdPerMillion": 0.1, "cacheWriteUsdPerMillion": 2.5,
      "contextTokens": 28000, "maxAnswerTokens": 4000, "effort": "low", "tables": true}
  ]
}
```
- **Thinking.** These models think before they answer unless `"thinking": false` is set, and their thoughts are paid like an answer and count towards `maxAnswerTokens`. Haiku 5.5 allows switching it off; Sonnet 5.6 and Opus 5.6 do not. The customer sees "Thinking…" meanwhile. If the whole length goes into thoughts, there is no answer, and the customer pays for it and is told so. `effort` (`low` to `max`) says how much a model thinks; without it the provider decides.
- **Reports** need `"thinking": false`, because they ask many questions with one word as the answer. The server does not start otherwise. For the short calls that prepare a total or a web search, 1,000 tokens are added for thoughts (an assumption, not measured) and held first.
- **Long prompts.** Haiku 5.5 costs five times as much, for the whole request, once its input is over 100,000 tokens. `longPrompt` holds and charges that price. Because the app holds as if every byte were a token, it already holds the higher price from about 100 kB of text: up to $0.13 for a message in the longest chat.
- **Declined requests.** The provider's safety checks can decline a request, even a harmless one, before or in the middle of an answer. As Anthropic asks, the beginning of such an answer is not kept. The customer is told and pays only what [is billed](https://platform.claude.com/docs/en/build-with-claude/refusals-and-fallback/pricing): nothing if it was declined before any output, except for some categories. The app does not send it to another model by itself, because only the cost of the chosen one was held.
- **Long chats cost less** when both cache prices are set; see the next section.

Tried with a stand-in written after the documentation, never with the real service.

## The provider's cache: long chats for less
Every message sends the whole chat again, so in a long chat most of the money goes into text the model has read before. Anthropic keeps marked text for 5 minutes: writing it costs 1.25 times the input price, reading it 0.1 times (Haiku 5.5) or 0.05 times (Sonnet 5.6 and Opus 5.6), from 512 tokens on ([documentation](https://platform.claude.com/docs/en/build-with-claude/prompt-caching), [prices](https://platform.claude.com/docs/en/about-claude/pricing), read on 2026-12-28). The customer gets the discount: the cost is worked out from the tokens the provider reports.

Writing what is never read again would make chats dearer. So the app asks for the cache only when a message follows the one before within 5 minutes and begins with exactly the same text, and not in a chat whose beginning was last used again only once. Calculated for questions of 100 and answers of 500 tokens without thoughts, change of the cost of a whole chat:

| 20 messages | Everyday model | Strong model | If it were always asked for |
| --- | --- | --- | --- |
| All within 5 minutes | -55% | -58% | the same |
| 8 of 10 within 5 minutes | -32% | -35% | -41% to -43% |
| 2 of 10 | +1% | 0% | +2% to +3% |
| None | 0% | 0% | +17% |
| Always two together, then a break: the worst case | +9% | +9% | -20% to -22% |

A chat of only two quick messages costs about 3% more, one of 40 messages in the worst case 11%. With a stand-in for the provider and the app's real requests, 90 quick messages to the strong model cost 66% less, and the last 20 of them, when the app was already shortening the chat, 61% less. **All of this is calculated with assumed lengths. How quickly customers write, and the real service, were not measured.** Thoughts make the share saved smaller.

- The highest cost held before a message is up to a quarter higher for the part that may be written. Who has too little credit for that gets the answer without the cache.
- Set `cacheReadUsdPerMillion` and `cacheWriteUsdPerMillion`, also inside `longPrompt`. Without them the cache is not asked for.
- Compatible providers often keep a cache without being asked and report `cached_tokens`. Set only `cacheReadUsdPerMillion` there, or their discount stays with you instead of the customer.
- Of the small tasks of the helper only the search in files for an answer uses it. Reports and exact totals do not.
- What the app remembers for this, a fingerprint of the last request of each chat, is in memory only and gone after 5 minutes.

## Choosing a skill with a cloud model
With "Automatic" as the skill, a model reads the message with the names and descriptions of the skills and names one. A suitable local model does this for free. On a server without one, the model with `"helper": true` does it, whichever model answers. Without either, "Automatic" cannot be selected.

- Give `"helper": true` to one cheap model that answers without thinking. **No cloud model has been measured with this.** Qwen 3.5 4B, a small local model, chose right for 15 of 15 messages with one question (`docs/EXPERIMENTS.md`). `node server/e2e/skills.mjs` measures it for local models.
- It is one question; a customer does not pay for the two trial questions and the check that some local models need.
- With the built-in skills it is about 150 tokens and the message, by our own estimate: about $0.00002 with the everyday model of the example, and never more than $0.0006. The most it can cost is shown before. It grows with the customer's own skills.
- It is not the default, so nobody pays for it without choosing it. The answer comes first: with too little credit for both, or if the choice fails or takes longer than 15 seconds, there is an answer without a skill.
- The choice and the answer are one line in the customer's list.

## Questions before the work, and a name for a skill
"Ask me first" and "Fill in the rest for me" are free with a local model. On a server without any, the model with `"helper": true` does both, whichever model answers. Without a helper the buttons are not shown.

- Why the cheap model: two small local models (3B and 4B) asked questions that brought 21 of 34 unmentioned needs into the answer, instead of 2 and 4 (`docs/EXPERIMENTS.md`). **No cloud model has been measured.**
- It is one or two calls, and one more if the answer has a broken format. By our own estimate that is about $0.0001 for a short request with the everyday model of the example. The most it can cost is for the longest request ($0.0047); it is shown before, and no call goes above it. The real cost is shown after, also when it failed.
- It costs only when the button is pressed, counts as no message and is one line of its own in the customer's list. Closing the window early takes what was used until then, at most the highest cost of the call that was running.

## Checking an answer with another model
"Check with another model" below the newest answer sends the question, the answer, all passages it was given and up to four earlier messages (1,000 characters of each) to a model that did not write it. The customer picks the model.

- Why another model: in [one study](https://arxiv.org/html/2604.17112) the disagreement of other models was strongest where a model was wrong and sure of itself, which asking the same model again does not show; [another](https://arxiv.org/pdf/2502.15845) reports that even a weaker model helps to check. Both were read as search excerpts only, and measure something else than a written list of objections. **How well this works here is not measured.** So the app calls it an opinion and never says that an answer is right.
- The highest cost is shown before, with the longest reply the model can give. The real cost is shown after, also when it failed. It counts as no message and is a line of its own in the customer's list.
- Models without room for the whole answer and all its passages are not offered: a shortened text would bring false objections.
- The next answer is not told the opinion. Who agrees with it can write so.

## Suggestions for the memory
After an answer the app can offer to remember a sentence of the message. With a local model that is free and on from the start. On a server without any, the model with `"helper": true` reads the message, and only for customers who have switched that on under Memory: a cost after every message must be somebody's own choice.

- By our own estimate it costs about $0.00002 for a short message with the everyday model of the example, and never more than $0.0012, which is shown next to the switch. It joins the line of its answer in the customer's list.
- Messages of more than 12 sentences are not read, and none is read twice when an answer is made again. With too little credit, or if it fails, nothing is said and nothing offered.
- Qwen 3.5 4B found 22 of 23 facts in a hard set and made 8 needless offers in 27 other messages. **No cloud model has been measured.**

## Finding passages in files
Search by meaning needs a local model. Without one only words were compared, and a question in other words than the file, or in another language, found the right passage for 3 of 24 questions. So the model with `"helper": true` reads the files before the answer: each passage shortened to the 30 words that tell it apart, about a third of the text. It names up to four passages. The best one's neighbours and what the words find are added, six passages at most.

- With Qwen 3.5 4B in place of the cloud model, the right passage was found for **16 of 24** questions kept for the last check, among 111 passages. **No cloud model has been measured.**
- It runs when "Use my files" is ticked, there is credit and no local model is installed. The box is ticked from the start once there are files, and the most it can cost is shown above the message.
- By our own estimate one search in those 111 passages (about 20,000 words) costs $0.0007 with the everyday model of the example, and a tenth of that for more questions within 5 minutes if the cache prices are set. The largest collections cost about $0.0025, and with up to 1,000 passages never more than $0.01. Every message with the box ticked pays for it, except thanks, greetings and wishes such as "shorter, please" about the last answer (`server/needs-no-search.mjs`). Next to an answer by the everyday model, about $0.0004, that is much; next to one by the strong model, about $0.007, little.
- The answer gets up to two passages more than before: about 600 tokens, $0.0012 with the strong model.
- **Reports** use it once, for the whole request, if the files are too long for the model that plans the report. The passages found are shown to it next to the headings. In a last check with Qwen 3.5 4B in place of both models, 9 of 34 facts reached the writer instead of 1. The cost is part of the limit shown before the report, and the search is left out if it could take more than half of that. If it fails, the report is planned from the headings.
- More than 1,000 passages are not read whole. The model first sees the name and the beginning of each file and writes about 20 words that the answer probably contains, in the languages of the files. Then it reads the passages with these words or those of the question, at most 1,000. Both calls are in the price that is shown: by our own estimate at most about $0.011 with the everyday model of the example and 91 files. If the credit ends between the two, the first one is paid for and the words of the question are searched.
- If it fails, takes longer than 15 seconds or the credit is too small for both, the words are searched as before. It joins the line of its answer in the customer's list.
- Reports still search by words only.

## What a stopped or broken answer costs
Providers report the use at the end of an answer. In the documentation of Anthropic on [streaming](https://platform.claude.com/docs/en/build-with-claude/streaming), [errors](https://platform.claude.com/docs/en/api/errors) and [prices](https://platform.claude.com/docs/en/about-claude/pricing) nothing was found (2026-12-28, not every page was read in full) on what a connection costs that the app closes early, or whether the model then stops. So the app does not guess in anybody's favour:

- **The connection is lost, or the page is closed:** nothing stops. The customer pays for the whole answer, so it is written to its end and saved, and the page shows it when it is back. `server/running-answers.mjs` remembers for ten minutes how each answer ended. The same message sent twice with one id is answered and paid for once.
- **The customer presses Stop:** the answer ends at once and is kept as far as it was written. The app reads the rest unseen, stores none of it, and takes the real cost. Until then the highest possible cost is held, and the answer counts as one of the two messages at the same time. A model that wrote on for long costs more than the words the customer saw; the Plan page says so.
- **The answer breaks off, or takes longer than five minutes:** nobody reports the real cost, so the most it can have cost is taken. With the Messages API the real input is known from the start, and only the output is counted at its limit. With the other interface it is everything that was held.
- **The server is shut down in the meantime:** an answer that nobody is connected to is ended and kept as far as it was written, and the cost is settled as above, before the database closes. After a crash the hold is taken in full.

The list of what the credit was used for marks every amount that is not the real one.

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
3. Add a webhook for `checkout.session.completed`, `charge.succeeded`, `charge.refunded`, `charge.dispute.created`, `customer.subscription.created`, `customer.subscription.updated` and `customer.subscription.deleted`. The last three tell the app of cancellations and changes of the plan; their fields were taken from Stripe's documentation and its library for the API version 2026-12-16, and have not been tried with Stripe itself.
4. Copy `paid-config.example.json` outside the repository and fill it in, with `service`, `mail` (both are needed for real payments and letters, see [LAUNCH.md](LAUNCH.md)), the plans and the free trial, or without `trial`. The server does not start if a price leaves nothing for AI.
5. Set `PAID_CONFIG` to that file, and `PAID_AI_KEY`, `STRIPE_WEBHOOK_SECRET` and, with `search`, `WEB_SEARCH_KEY`, with `images`, `IMAGE_AI_KEY`, with `mail`, `MAIL_KEY` as environment variables. Never commit them.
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

7. Test a payment, extra credit, a refund, a cancellation and a change to a larger and a smaller plan in Stripe test mode before using `"testMode": false`. Set `"planChanges": true` only when both changes gave the amounts in "Changing the plan".

## Not done
- A test with Stripe itself, a real provider, or a public HTTPS address.
- Tax registration, and a lawyer's review of the terms, the privacy policy and the refunds, which are drafts ([LAUNCH.md](LAUNCH.md)).
- A report by a real cloud model. The way through the cloud client was tried with two free models on our own computer; quality and cost with a paid model were not measured.
- Credit has no expiry date. Prepaid balances are regulated in some countries.
- If Stripe uses the same customer for the subscription and for extra credit, the extra payment also extends the plan and pays the hosting share. Look at this in test mode.
- Payments in other currencies, and giving credit back when a dispute is won. The latter needs a manual entry.
- Deleting an account does not cancel its subscription; the app asks the customer to cancel first.
