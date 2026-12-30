# Publishing on the internet

**Nothing is published yet.** This page is the plan for the day the owner decides to. Publishing needs the owner's approval, a computer that
stays on, an address and the open points at the end.

## Where: a free server
The owner wants a free server (2026-12-28). Without a local model the app is small. Measured on 2026-12-28 on x86 with a stand-in for the cloud model, memory of the server and its helpers:

| | Memory |
| --- | --- |
| Waiting | 105 MB |
| 20 people signing up at once | 235 MB |
| 20 answers at once | 119 MB |
| Reading a PDF | 205 MB |
| Reading a scanned PDF (OCR) | 462 MB |

The system and the proxy come on top. At most two PDFs and one scan are read at a time, others wait. The app needs a disk that keeps its files, because the database is one file.

| Offer | Fits? | Known limits |
| --- | --- | --- |
| Oracle Cloud Always Free, Ampere A1 | **First choice**: up to 2 cores and 12 GB for free ([Oracle](https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm)) | No SLA and no support; a card is needed to prove who you are; one account for each person ([FAQ](https://www.oracle.com/cloud/free/faq/)). Halved in June 2026 without an announcement ([InfoQ](https://www.infoq.com/news/2026/07/oracle-cloud-free-tier-limits/)). A machine may be taken back if for 7 days processor, network and memory are all used less than 20% |
| Google Cloud Free Tier, e2-micro | Second choice: one small machine in three US regions, 30 GB disk ([Google](https://docs.cloud.google.com/free/docs/free-cloud-features)) | Only 1 GB of outbound data a month is free; what is above costs money. Memory is tight for scans. Not found: whether the public address is free |
| Render, free | No: files are lost at every new deployment, and it sleeps ([report](https://dev.to/build996/render-free-hosting-review-2026-deploy-web-apps-databases-and-cron-jobs-for-free-b39)) | |

### How many customers fit
How long one person can hold up all others: with a very full account `node server/e2e/full-account.mjs <folder>`, with strange input `node server/e2e/odd-input.mjs <folder>`, with ordinary use `node server/e2e/everyday.mjs <folder>`, beside many others `node server/e2e/many-customers.mjs <folder>`, after a year `node server/e2e/after-a-year.mjs <folder>`, results in `TEST_REPORT.md`; run all five once on the chosen server. `SMALL_MACHINE=0.25,1000` before the command imitates a server with a quarter of a core and 1,000 MB. Do not start the server with `--max-old-space-size`: it takes the place of the memory limit for reading added files.

Measured with `node server/e2e/load.mjs <folder>` on 2026-12-28, with the app on **one processor core** and a stand-in that writes 500 tokens in 10 seconds:

| Answers at the same time | First words, middle / 95% within | Memory of the app |
| --- | --- | --- |
| 50 | 0.3 s / 0.3 s | 128 MB |
| 150 | 0.3 s / 0.6 s | 154 MB |
| 400 | 0.7 s / 1.6 s | 174 MB |

All 600 answers were stored and charged exactly once. Each took 5 KB of disk; a file with 20 pages takes about 210 KB of disk (170 measured; since 0.127 text takes a quarter more).
Outbound data, measured on 2026-12-30 with `node server/e2e/traffic.mjs <caddy> <folder>`: 11 KB for an answer of 500 tokens, 17 KB for opening the app, 99 KB after an update. To the provider of the model go about 7 KB for a message in a chat of five, more in long chats and with files.
**Estimated** from this, for a customer who writes 330 messages a month (three times the average of ChatGPT), opens the app 60 times and uploads 20 files of 20 pages a year:

| Limit | Oracle, free | Google, free |
| --- | --- | --- |
| Answers at the same time | more than 400 on our core; an ARM core may be slower | about 50 to 150: imitated with a quarter of a core, where the first words of 150 answers took 2.5 s, of 400 13 s |
| Outbound data, 7.5 MB a month for each customer (25 before 0.128) | 10 TB ([Oracle](https://cloud.oracle.com/free)): not the limit | 1 GB: **about 130 customers** |
| Disk, 23 MB a year for each customer, with 15 GB used for the database | **about 650 customers** for a year | the same |

Pictures come on top: up to 50 MB for each customer who makes many, so only 300 such customers fill those 15 GB. How large real pictures are was not measured.

So the disk is what fills up first on Oracle. `node server/operator.mjs status` shows the space left and warns in time. Before that, other limits may show that a stand-in cannot: how many requests a minute the AI provider allows a new account, and real people who upload many scans at once.

### Choosing it
- Choose a small A1 machine, such as 1 core and 2 GB. That is enough, and its memory is then not mostly unused. Do not run programs that only make it look busy; that would be getting around the rules.
- **A free server can disappear.** With paying customers a daily backup on another computer is a must, and the first profit should go into a small paid server. Then put its cost in `fixedCostCents`.
- Not checked: whether the terms of the free offers allow a commercial service (read them before signing up), the app on an ARM processor (all parts it needs exist for ARM), a free address instead of a bought domain.

The app listens only on its own computer. A reverse proxy in front of it adds HTTPS. [Caddy](https://caddyserver.com) is free and gets the certificate by itself.

## 1. The app
Start it with your address:

```bash
PUBLIC_ORIGIN=https://ai.example.com node server/main.mjs
```

This makes the sign-in cookie HTTPS-only and lets the app see each visitor's own address, so that one person guessing passwords does not lock out everybody.

## 2. The proxy
Put this in the `Caddyfile`, with your address:

```caddyfile
ai.example.com {
	header Strict-Transport-Security "max-age=31536000"
	request_body {
		max_size 25MB
	}
	reverse_proxy 127.0.0.1:3000 {
		flush_interval -1
	}
}
```

Another proxy works too, if it keeps the `Host` header, adds the visitor's address at the **end** of `X-Forwarded-For`, and does not collect
answers before passing them on. With nginx: `proxy_set_header Host $host;`, `proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;`, `client_max_body_size 25m;` and `proxy_buffering off;`.
If a service such as a CDN stands in front of your proxy, the address at the end is that service's, and all visitors share one limit again.

The app packs what it sends and tells browsers what they may keep, so the proxy needs no compression of its own. A customer on a slow line may need
several minutes for a file: leave the time that the proxy allows for a request at 20 minutes or more (Caddy sets no limit; nginx only looks at pauses).

## 3. Backups
Run this every day, for example with cron, and keep copies on another computer:

```bash
node server/operator.mjs backup backups/$(date +%F).sqlite
```

Try once to open a copy. A backup that was never opened is only a hope.

What a person deletes stays in the older copies. So delete copies after a fixed time, for example 30 days, and name that time in the privacy policy.

## Checked
`node server/e2e/proxy.mjs <path to caddy>` runs the block above with Caddy 2.6 on one computer: HTTPS, the cookie, answers that arrive bit
by bit, stopping, and the sign-in limit. The nginx lines were not tried, nor was a real domain or a real certificate.

## Open before a launch
- Owner's decision, hosting and domain.
- Terms, privacy policy, refunds and tax for the countries served.
- Email verification: today anybody can sign up with an address that is not theirs.
- An independent security review and a load test. One computer answers only a few people at the same time with a local model.
