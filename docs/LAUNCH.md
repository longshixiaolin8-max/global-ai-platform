# Before real customers

The steps that only the owner can take, in the order that saves most work if one of them fails. Japanese: [LAUNCH.ja.md](LAUNCH.ja.md).
On the server, `sudo global-ai ready` says what is still missing. It checks 11 things itself; for the other five (`confirmed` in the settings) it believes the day you write down.

**Nobody with legal training has read this page or the texts of the app.** Where a source is named, it was read in December 2026; the rest is general knowledge.

## 1. Written permission of the AI provider (`providerAllowsIt`)
Do this first: without it the rest is for nothing.
- Anthropic's [Commercial Terms](https://www.anthropic.com/legal/commercial-terms) (June 17, 2025) allow using its models in a product for your own customers (A.1), but forbid building a competing product or service and reselling the service unless Anthropic approves (D.4). Whether a chat that is sold with credit falls under this, the text does not settle. Ask. The terms of OpenAI could not be opened from the development machine.
- The [Usage Policy](https://www.anthropic.com/legal/aup) wants people to be told that they write with an AI. The app does so below every chat. The service is for adults only, because there are extra rules for minors.
- Ask the search and picture services the same, or leave `search` and `images` out of the settings.

A letter you can send:

> We plan to offer a web application to consumers and small companies: chat, questions about their own files and reports. Customers pay a monthly subscription to us. A part of it becomes credit, from which the actual cost of the API calls they cause is paid. Customers do not get an API key or direct access to your API. Is this allowed under your commercial terms (in particular the clauses on competing products and reselling), and do we need an approval or a separate agreement? Our company is in Japan and customers may be in any country that you support.

## 2. A lawyer (`termsReviewed`)
Give them `/terms`, `/privacy` and `/seller` (also `/terms/ja` and so on) as the app shows them with your settings, and these questions:
- Is the page about the seller enough for the Japanese Act on Specified Commercial Transactions? Address and telephone may, as far as we read, be left out only if they are given without delay to whoever asks ([Money Forward](https://biz.moneyforward.com/tax_return/basic/79606/); the official page could not be opened).
- Does the credit fall under the Payment Services Act? It has no end date. As far as we read, more than 10 million yen unused on March 31 or September 30 must be reported within two months ([source](https://www.shigyo.co.jp/search_post/kinyu/prepaid/issuance-notification/)). `global-ai status` warns from $40,000.
- Is it right that used credit is not refunded, and is the text about the 14 days of the EU and the United Kingdom enough? It may need a separate consent before the payment.
- Do sales to the EU and the United Kingdom need a representative for data protection, and agreements with the companies that get data?
- Which taxes on sales abroad must be registered, from when? The example sets 21.3% aside.

If you change `termsDate`, everybody is asked to accept the new terms.

## 3. Stripe (`paymentTried`)
- Open an account for this service, not one of another business.
- Follow "Turning it on" in [PAID_AI.md](PAID_AI.md): three monthly Payment Links, one for extra credit, the customer portal, the webhook `https://<your address>/api/webhooks/stripe` with the seven events. Let Stripe send its receipts and its letters before a renewal.
- **During the test keep paid AI off** (`global-ai off`): payments of the test mode are not real, but answers of the provider would be.
- Try a payment, a renewal, extra credit, a refund and a cancellation. Look at the credit in the app each time.
- With Managed Payments, Stripe takes care of taxes in many countries ([conditions](https://docs.stripe.com/payments/managed-payments/eligibility)). Whether a seller in Japan can use it was not found; ask.

## 4. A domain and letters
- A domain costs about $10 to $15 a year (estimate). Mail services need one of your own.
- The app speaks the interface of [Resend](https://resend.com/pricing): free for 100 letters a day and 3,000 a month when read. So 100 is `perDay`; a quarter of it is kept for people who forgot their password. More than about 75 new customers a day need a larger plan. No letter was sent through Resend yet.
- `service.email` must be an address you read every day. Customers write there, and so does the server when something needs you.

## 5. The server
Which one is in [PUBLISHING.md](PUBLISHING.md). Read whether its free offer allows a commercial service. Choose Ubuntu 24.04, let the ports 80 and 443 through in the settings of the provider **and** in the firewall of the machine (the images of Oracle block them there too), and point the domain to its address. The open pull requests have to be merged into `main` before, because the server takes the app from there. Then, on the server:

```bash
git clone https://github.com/longshixiaolin8-max/global-ai-platform.git
```
```bash
sudo bash global-ai-platform/deploy/install.sh ai.your-domain.com
```

It installs the app, a proxy with HTTPS, a service that starts by itself, and a daily backup. Fill in:

```bash
sudo nano /etc/global-ai/settings.json
```
```bash
sudo nano /etc/global-ai/keys.env
```
```bash
sudo systemctl restart global-ai global-ai-daily.timer
```

Keys belong only into `keys.env`, never into a chat, a letter or the repository.

## 6. Prices (`pricesChecked`)
Compare every price under `ai`, `search` and `images` with the price list of the provider on that day. A price that is too low in the settings is a loss with every answer. Set a spending limit at the provider too.

**Money for the first two weeks.** Stripe pays out days after the customer paid, the first time after up to 14 days, while AI providers often want credit in advance. The app cannot bridge this. Either a small amount is advanced (with ten customers on Light at most $24 of AI), or paid AI starts only when the first payment has arrived, which customers would not accept. This is the owner's decision.

## 7. Copies on another computer (`backupElsewhere`)
The daily copies are in `/var/lib/global-ai/backups`, on the same disk as the data. Fetch them every day to a computer of yours, open one once, and delete them there after `backupDays` too, because the privacy policy promises it.

## 8. Opening
```bash
sudo global-ai ready
```
```bash
sudo global-ai on 20
```
`on 20` lets the AI of all customers together cost at most $20 a month; the app sells no plan that would not fit in. Raise it as customers come. Then buy the smallest plan yourself, use it, and give the money back in Stripe.

## Afterwards
| | |
| --- | --- |
| How it stands, and what needs you | `sudo global-ai status` |
| Stop all paid AI at once | `sudo global-ai off` |
| How much of a payment can be given back | `sudo global-ai refund ch_…` |
| A letter to all customers, such as higher prices 30 days before | `sudo global-ai tell letter.txt` (subject, empty line, text) |
| Messages of the server | `sudo global-ai log` |
| Update | `git -C global-ai-platform pull`, then the installer again |

An update is first started with a copy of the data and your settings. If that fails, the old version goes on. To put a backup back: stop `global-ai`, delete `platform.sqlite`, `platform.sqlite-wal` and `platform.sqlite-shm` in `/var/lib/global-ai`, then `sudo install -o global-ai -g global-ai -m 600 <backup> /var/lib/global-ai/platform.sqlite`, and start it.

## What was tried, and what was not
`bash deploy/try.sh` runs the installer on a fresh Ubuntu 24.04 with systemd in a container, in about a minute: 20 checks from the installation to putting back a backup, all passed on 2026-12-30 on x86.
Not tried: a real server, ARM, a real domain and certificate, a real letter, Stripe, and a real provider of AI. There was no independent security review.
