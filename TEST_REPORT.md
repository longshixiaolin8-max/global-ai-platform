# Test report — 2026-12-28 (0.131.0-alpha)

Environment: Linux, Node 22.24, 4 CPU cores, no GPU, Ollama 0.40.23. All values below were measured unless marked as an estimate.

| Check | Result |
| --- | --- |
| `npm run check`: the tests and the three checks with stand-ins below, about 40 seconds | all passed |
| `npm test` | 510 passed, 0 failed |
| `npm run test:browser`, Chromium with Llama 3.2 3B Q4_K_M | 19 of 19 steps on 0.68.0-alpha. A run before it was stopped by its time limit of 280 s after 15 steps, while `npm run check` ran at the same time. On 0.46.0-alpha 2 of 3 runs; one stopped at step 10 (questions about a Word file and a photo); why is not known, because the check failed to take its picture of the error. That is repaired. One run on 0.34.0-alpha stopped at step 10, because the answer did not name the Word file as its source; the same question then went right 4 times out of 4 and in the full run. A small model does not always cite correctly |
| `node server/e2e/paid.mjs`, stand-ins for Stripe and the cloud AI | 39 of 39 steps: a phone on its side, a web search without results, 50 projects, 40 pictures and 10 tasks, full memory and 50 skills, photos of a phone, a slow line, the keys keep their place, enlarged pages and large letters, chats and reports after long use, reports and files found by words, another model checks an answer, tasks at a set time, back from Stripe's page before and after the payment is reported, a picture and a report asked for while the connection breaks, a lost connection and a closed page, three plans to choose from, pictures, a change to a larger plan, a passage found by a small cloud model, memory suggestions only after switching them on, questions first by a small cloud model, a skill chosen by a small cloud model, a stopped answer at its real cost, an answer from the web, a declined message, an exact total prepared by the cloud model, the free trial from its offer to its end, a server without a local model, the rest of a cut off answer at its real cost, a cancelled subscription, low credit, deleting an account with a subscription, the list of credit use, a report by the cloud model with its cost, the free plan used up, a cloud model without a payment, a payment with the paid plan and the real cost, Japanese on a phone |
| `node server/e2e/service.mjs`, a stand-in for the mail service | 5 of 5 steps: sign-up only with the terms accepted, the address confirmed from another device, a forgotten password, new terms, the three pages in both languages on a wide screen and a phone |
| `bash deploy/try.sh`, the installer on a fresh Ubuntu 24.04 with systemd in a container, x86 | 20 of 20: installation, start, reading a PDF and a photo under the protection of systemd, no access for others, update, two broken updates refused, old backups deleted, crash, restart, a backup put back. Not on a real server or ARM |
| `node server/e2e/proxy.mjs <caddy>`, Caddy 2.6.2 on the same computer, a stand-in for the model | 4 of 4 steps, now also the texts for customers in English and Japanese, with and without a model |
| axe-core (WCAG 2.2 A and AA, and best practices), 11 screens and dialogs, light on desktop and dark on a phone | 0 violations. Automatic checks find only some problems; nobody has tested with a screen reader |
| `node server/e2e/answers.mjs`, a stand-in for the model | 31 of 31 steps: long and strange answers, a new chat from an earlier answer, signing out all other devices, a temporary chat deleted however it is left, signed out while writing, the next person at the same computer, wrong weekdays named below an answer, a wrong total corrected, the first screen on a phone, a report about this year, deleting the account, writing the rest of an answer, PowerPoint, Excel and CSV files with calculated totals, menu, skills and reports without files on a phone, chat download, memory switches on two devices, passages shown while waiting, recovery code, try again and edit, chat search and rename, layout, phone width, right-to-left, hostile links, scripts and pictures |
| `node server/e2e/load.mjs <folder>`, the app on one processor core, a stand-in for the cloud model | 50, 150 and 400 answers at the same time: all 600 stored and charged exactly once; first words within 1.6 s for 95% at 400; memory at most 174 MB. Not measured on ARM or on a free server |
| Ledger race: 4 processes, 160 attempts for 10 available holds (measured on 0.17) | exactly 10 approved |
| Ledger reserve + settle on disk, account with 5,000 requests (measured on 0.16) | median 1.5 ms, p95 2.8 ms |

## Free and paid plan
Tested with stand-ins only, no real payment: limits before and after a payment, a payment 35 days ago, half and full refund, extra credit that does not extend the plan, events in the wrong order, and opening a database of 0.48 with this version. Not tested: Stripe itself.

## Long chats and little credit
Calculated with the code of the app, without any AI: a model for $5 and $25 per million tokens with 200,000 tokens of context held up to $2.03 for one message in a Japanese chat of 50 messages, of $7.90 credit a month. Since 0.54 the request is fitted to the credit: in 45 combinations of language, length and credit the held amount never exceeded the credit (at most 89% of it).

## The app as a new customer uses it
On 2026-12-29, on a server without a local model and with stand-ins for Stripe, the cloud models and the picture service: visit, a password that is too short, account, free trial, files, a question, a refused report, plans, payment, answer, report, picture, deleting the account with a wrong and the right password. English and Japanese, 1280 and 375 pixels: all four went through, nothing was wider than the screen, no errors of the page. Looked at by the developer, not by a customer. Since 0.87 the refused report says before it is written that the trial is too small, with a button to the plans; so does a picture. Not tried: a real phone, a screen reader.

## Reports about long files
With stand-ins: the search is made once, only for long files, only with a cloud model and a helper; its cost is part of the report and of its limit; nothing found, a refused search, a broken connection and a search that is too dear all still give a report. With a local model in place of the cloud models: 9 instead of 1 of 34 facts for the writer on new requests (`docs/EXPERIMENTS.md`). Not measured: any cloud model.

## Projects
A file with another secret in each of two projects and outside: answers, by words and by meaning, reports and the search by a cloud model (stand-in) saw only their own. Another account reached none of it in ten kinds of request. In a browser: made, filled, a chat and a file moved, deleted in another window, deleted. Eighteen parts of the logic were taken out one at a time. Seventeen were noticed at once; the search inside a report only after the test was made stricter. Not tried with a real model.

Instructions of a project: that they reach the model, in which order, that they are part of the highest price that is held, and that a long message does not push them out was checked with stand-ins. Eight parts of the logic were changed one at a time. Five were noticed at once and two after the tests were made stricter; the last only changes how much of an old chat fits when little credit is left, and no test covers it. **How well real models follow the instructions was not measured.** The price shown beside them is an estimate from the number of characters.

## The app after long use
300 chats (one with 40 long messages), 60 reports, 60 files, 40 notes, 30 skills and 25 projects were put into the database, with long names, Japanese and Arabic, and looked at in English and Japanese at 375 and 1280 pixels, in Chromium on this computer with stand-ins for the cloud. Before the change the first chat stood 2,717 pixels from the top, now 446. The page opened in about 0.1 seconds (five times each), the long chat in 0.15 and the list with all 300 chats in 0.07. Over a real network it takes longer; that was not measured. No window was wider than the screen. Nine protections were taken out one at a time; one, hiding "Show older chats" during a search, was noticed only after the browser check was made stricter.

The search for chats and reports over the same data (1,236 messages, 60 reports with 60 sentences each) took 16 to 20 milliseconds, also for a word that stands nowhere. Ten protections around it were taken out one at a time, for example that only the own reports are searched; the tests noticed all ten.

## How long one person can hold up all others
Measured on 2026-12-30 with `node server/e2e/full-account.mjs <folder>` on this computer: 99 files with 20 million characters, 3,000 chats and one with 1,000 questions, 500 reports, 33 pictures, 50,000 charges, and 40 smaller accounts beside it. A second person asks for a tiny answer every 5 ms; the longest wait counts. Stand-in for the model.

| The owner of the full account | Before (0.123) | Now |
| --- | --- | --- |
| deletes the account | 50 s (one run) | 0.06 s |
| deletes a file | 1.0 s | 0.04 s |
| writes in the long chat and asks about files | 1.1 s | 0.4 s |
| writes in the long chat | 0.9 s | 0.2 s |
| saves everything | 0.9 s | 0.3 s |
| asks about files | 0.6 s | 0.4 s |
| starts a report | 0.6 s | 0.5 s |
| opens the long chat | 0.2 s | 0.1 s |

The other 13 steps held up others for less than 0.2 s before and now. Except for the account, "before" and "now" are the middle of three runs each. Afterwards the words of all deleted files leave the search index within 4 minutes, during which others wait up to 0.08 s. Not measured: a server with a slow or shared processor, where everything takes longer.

13 protections were taken out one at a time: 10 were noticed at once, the other 3 after two tests were added.

## Letters, terms and the launch
On 2026-12-30, with a stand-in for the mail service: each link works once and ends by itself, a newer one replaces the older, a new password signs out all devices and removes the recovery code, and nobody learns by it who has an account. 18 changes that undo parts of it were made one at a time; the tests noticed 17, and one for the last (the trial without a confirmed address) was added. The first run in a container found that the folder of the installed versions could be written by everybody. Reading the change again found that a failed backup kept back the letter about it, that many false sign-ups could use up the letters of a day, and that an update was not tried with the settings of the server. The check for a phone on its side found that the new line below the chat left too little room to read. All were corrected.

## Questions about files, and choosing a skill
Measured on 2026-12-30 with `full-account.mjs` (99 files with 20 million characters, a chat of 1,000 questions, 50 skills) and `everyday.mjs` (about 20 ordinary files). How long all others wait at most, two runs each before (0.129) and now; the higher number is shown. The quarter of a core is imitated.

| | Before | Now | Before, a quarter | Now, a quarter |
| --- | --- | --- | --- | --- |
| Question about 20 ordinary files | not measured | not measured | 1.3 s | 0.16 s |
| Report about them | not measured | not measured | 0.80 s | 0.62 s |
| Very full account: question about files | 0.26 s | 0.06 s | 1.4 s | 0.27 s |
| Message in the long chat | 0.19 s | 0.11 s | 1.0 s | 0.56 s |
| Both together | 0.24 s | 0.13 s | 1.5 s | 0.66 s |
| Both, with a skill chosen automatically | 4.1 s | 0.17 s | 18 s | 0.84 s |
| Report | 0.22 s | 0.11 s | 1.2 s | 0.65 s |

- The same 48 questions (many and few files, short and long chat, two models, with and without a choice of the skill, much and little credit) were asked of both versions twice: the 116 requests to the stand-in, the amounts held and the answers were the same to the letter. The first try of this comparison was worthless, because every question was refused with 404.
- Six changes that undo parts of it were made one at a time; the two new tests noticed all.

## After a year of use
Measured on 2026-12-30 with `node server/e2e/after-a-year.mjs <folder>`: 130 customers with 1.2 million paid requests in 12 months (made up; 600 MB), a stand-in for the model. How long all others wait at most, middle of five requests; the whole computer was measured twice, the higher number is shown, the rest once.

| | Before (0.128) | Now | Before, a quarter of a core | Now, a quarter |
| --- | --- | --- | --- | --- |
| A visitor sees the first page | 7.9 s | 0.001 s | 35 s | 0.001 s |
| A customer opens the app or has got an answer (credit and plans) | 2.0 s | 0.001 s | 8.6 s | 0.001 s |
| A customer writes a message | 0.09 s | 0.006 s | 0.38 s | 0.012 s |
| A customer opens the list of costs | 0.06 s | 0.08 s | 0.20 s | 0.21 s |

- After one month (100,000 requests) the first page held up others for 0.5 s before, on a quarter of a core for 2.0 s; now 0.001 s.
- The sums are money, so a test does 1,000 random payments, refunds, holds, charges, repeated charges and undone steps over several months, and after each compares the sums with all entries added up. Another takes over an older database, a third looks at how the database would search and fails if a request of a customer reads all entries.
- Nine changes that undo parts of it were made one at a time; the tests noticed all.
- The queries of all tests were collected, and those that read a whole table were looked at: no others were found that a customer's request makes and that grow with the number of requests.

## Traffic of one customer
Measured on 2026-12-30 with `node server/e2e/traffic.mjs <caddy> <folder>`: Chromium, Caddy with HTTPS and HTTP/2 as in `docs/PUBLISHING.md`, 100 chats, a stand-in that writes 500 tokens in 5 seconds. Counted at the proxy, with 52 bytes added for each packet (calculated, packets counted from the pieces that arrived).

| | Before (0.127) | Now |
| --- | --- | --- |
| An answer of 500 tokens, with what is loaded after it (5 each) | 64.1 to 64.5 KB in about 510 packets | 10.7 to 10.9 KB in about 59 |
| First visit, until the form is seen | 87 KB | 88 KB |
| Own page, nothing kept | 99 KB | 99 KB |
| Own page again | 17 KB | 17 KB |
| An older chat with 5 answers of 400 words | 5 KB | 5 KB |

- To the provider of the model go 0.7 KB with the first message of such a chat and 2.9 KB more with each further one, without HTTPS. This leaves the server too; it did not change.
- 50, 150 and 400 answers at once (`load.mjs`, two runs each before and now, on one core and on an imitated quarter): all 4,800 stored and charged once. On one core nothing else changed. On the quarter, 400 answers began after 13.3 and 11.0 s before (middle), 10.1 and 7.7 now; 50 and 150 as before.
- Eight changes that undo parts of it were made one at a time; the tests noticed all.

## Search in files beside many customers
Measured on 2026-12-30 with `node server/e2e/many-customers.mjs <folder>`: one person with 100,000 characters asks, the others have a million characters each. Middle of 30 searches; nobody else is answered during one.

| Other customers | Before (0.126) | Now |
| --- | --- | --- |
| 0 | 1.2 ms | 3.5 ms |
| 20 | 15 ms | 4.0 ms |
| 60 | 49 ms | 4.2 ms |
| 200 | 151 ms | 4.1 ms |
| 200, a quarter of a core (imitated), two runs | 678 and 657 ms | 20 and 19 ms |

- **The same passages are found**: for one person alone the whole ranked list was the same as before for all 397 questions in `test/fixtures/knowledge`, over 3 fixture files and the documents of this repository. 257 of them found something.
- **Beside others** the first passage was another than alone for 70 questions with ten others and 81 with sixty; now for 3 and 4.
- For a very full account (20 million characters) an ordinary question holds up others as long as before: 317 and 332 ms before, 312 and 319 now; on a quarter of a core 1,536 and 1,495 before, 1,538 and 1,478 now. **A question of 64 different words became slower there**: 240 ms instead of 173, one of 18 words 83 instead of 70. A first version took 608 ms for the longest and was replaced.
- An older database with 200 million characters of files was taken over in 6 s, on a quarter of a core in 24 s (one run each), and found the same passages. It grew from 456 to 762 MB, of which 206 are free for new files; made anew it has 570.
- 13 parts were changed one at a time: 11 were noticed at once, one after a test was made stricter. The last, not asking the index for somebody without files, changes no result.

## On a small server
Measured on 2026-12-30 with the app and all it starts held on a part of one processor core and 1,000 MB of memory (`SMALL_MACHINE`, `server/e2e/small-machine.mjs`). **This imitates a small server on this computer**; a real one has another processor, a slower disk and neighbours. Stand-in for the model.

Ten people sign up at once on an eighth of a core, while six others are getting answers:

| | Before (0.125), 4 runs | Now, 4 runs |
| --- | --- | --- |
| Others wait at most | 1.5, 1.6, 4.5 and 8.3 s | 0.2, 0.2, 0.3 and 0.4 s |
| Answers of others that broke off | 9 in 2 of the runs | 0 |
| All ten are signed up after | 23 to 24 s | 28 to 30 s |

Ordinary use, one run each (`node server/e2e/everyday.mjs <folder>`): how long it takes, and in brackets how long others wait at most.

| | Whole computer (0.125) | A quarter of a core | An eighth |
| --- | --- | --- | --- |
| sign up | 0.2 s | 1.4 s | 3.0 s |
| open the app or a chat | 0.01 s | 0.01 s | 0.02 s |
| Word file of 500 pages | 0.3 s | 1.8 s (0.1) | 4.1 s (0.1) |
| Excel file of 29,000 rows | 2.0 s | 14.8 s (0.1) | 25.2 s (0.4) |
| PDF of 1,000 pages | 2.9 s | 22.4 s (0.1) | 46.4 s (0.5) |
| photo of a page, read in the background | 1.8 s | 11.8 s (0.2) | 28.9 s (1.7) |
| question about 20 such files | (0.2) | (1.0) | (2.7) |
| report about them | (0.3) | (0.9) | (2.1) |

The Excel file had come close to the old limit of 30 seconds, the PDF to that of 60; they are now 120 and 180.

Answers at the same time (`load.mjs`, one run each), first words in the middle / for 95% within. All 1,800 answers were stored and charged exactly once:

| | One core | A quarter | An eighth |
| --- | --- | --- | --- |
| 50 | 0.3 / 0.4 s | 1.2 / 2.0 s | 2.4 / 4.3 s |
| 150 | 0.4 / 0.8 s | 2.5 / 6.8 s | 6.1 / 17 s |
| 400 | 0.8 / 1.8 s | 13 / 28 s | 27 / 53 s |

With strange input on a quarter of a core others waited up to 1.3 s for a file and 3.3 s for a report about all of them. With a very full account on an eighth: up to 3.7 s. The two main protections were taken out one at a time, and the tests noticed both; that reading files gives way to answers is not covered by a test.

## Strange input
Measured on 2026-12-30 on this computer with `node server/e2e/odd-input.mjs <folder>`, like above: how long others wait while somebody sends it. The middle of three runs each; both versions got the same input. Stand-in for the model.

| Somebody sends | Before (0.124) | Now |
| --- | --- | --- |
| a text file: 1 MB of empty lines | more than 20 s (stopped there) | 0.01 s |
| a report about last month, 18 million characters of such files | 4.2 s | 0.2 s |
| a Word file of 40 KB that unpacks to 38 MB | 2.7 s | 0.06 s |
| a text file: 1 MB of spaces | 2.5 s | 0.01 s |
| an Excel file with 290,000 cells | 1.8 s | 0.3 s |
| a Word file with 13 million characters | 1.5 s | 0.3 s |
| a skill that never ends its head | 1.0 s | less than 0.01 s |
| a report about all these files | 0.9 s | 0.3 s |
| a text file: 1 MB of one Arabic sign | 0.7 s | 0.3 s |
| a CSV file of 1 MB | 0.6 s | 0.05 s |
| an answer with 8,000 dates | 0.5 s | 0.02 s |

The other 10 steps held up others for less than 0.3 s before and now. The person who adds the file waits about as long as before; for the Word file that unpacks to 38 MB, which is refused, it takes 5.5 s instead of 2.7. The text functions were also tried alone with about 680 inputs of 100,000 characters, files with 1,000,000: before, 13 of about 30 took more than 4 seconds on some of them.

In Chromium, how long the page does not react:

| Answer | Before (0.124) | Now |
| --- | --- | --- |
| 12,848 characters in 3,212 pieces, as fast as they come (2 runs before, 3 now) | 19 s | 0.03 s |
| the same at 150 pieces a second (2 and 3 runs) | 5 s | 0.04 s at most |
| the same, the processor slowed down 4 times | not finished after 100 s (one run) | 0.08 to 0.15 s |
| 100,000 characters: 25,000 headings (3 runs) | 14 s | 0.3 s |
| 25,000 code marks | 7.8 s | 0.2 s |
| 25,000 list items | 5.1 s | 0.5 s |
| 11,000 paragraphs | 2.8 s | 0.1 s |
| a table of 8,000 columns and 16,000 rows (one run) | more than 40 s | 0.1 s, as text |

Real cloud answers and real phones were not tried.

31 protections were taken out one at a time. 16 were noticed at once and 10 after tests were added. Of the other 5, three only save time, for one no input was found where it matters (it was there before), and one was dropped because it was not needed.

## Very many files

Measured on 2026-12-30 on this computer, without any AI:

| | Before | Now |
| --- | --- | --- |
| Looking for the passages to read, 5,866 passages | 6.4 s, the whole server waits | 0.2 s |
| The same with 12,357 passages | 46 s | 0.3 s |
| Price of the search above the message | missing, but charged | shown, for both calls |
| Questions in other words than the file whose passage could be read by the model, 5,866 passages | 13 of 48 | not measured, it depends on the words that a real model writes |

9 protections were taken out one at a time: 8 were noticed at once, the ninth (the price without the first of the two calls) after the test was completed.

## A phone on its side

Measured on 2026-12-29 in Chromium at 740 x 360 pixels, with 25 files, 50 projects, 35 skills, 40 notes and stand-ins:

| | Before | Now |
| --- | --- | --- |
| Height for reading in a chat | 144 pixels; the message field ended below the window | 209 pixels, all in the window |
| The same in a new chat | 144 pixels | 209 pixels |
| The same with a message of six lines | 144 pixels | 146 pixels, all in the window |
| Reason for a failed deletion, below the window by | files 1,831, notes 1,836, skills 3,334, projects 2,615, tasks 1,120 pixels | in sight in every list |

At 844 x 390 the list of chats took 270 of 844 pixels; now it opens over the page. English at 740 x 360 and 844 x 390 and Japanese at 667 x 375 were looked at. Six protections were taken out one at a time, and all were noticed. One of them first stopped at the wrong place: a check that breaks the connection once could hit the loading of a picture instead of the deletion, also in the older check for long lists. Now only the deletion is broken. No real phone was used, and the keyboard of a phone takes more of the height than was tried.

## A web search without an answer

On 2026-12-29, with stand-ins for the search service and the cloud model and the example price of $0.008 a search:

| | Before | Now |
| --- | --- | --- |
| The search finds nothing | the customer pays $0.008 and is told to "try other words", without the words that were searched for | the same price, the words, and a button for an answer without the web |
| The answer fails after the search, and the message is sent again | a second search, $0.016 in all | one search, $0.008 |

English on a wide window and Japanese on 375 pixels were looked at. 12 protections were taken out one at a time, and all were noticed. How often a real search finds nothing, or a real model fails after it, is not known.

## Messages that need no search

"Thank you" with "Use my files" or "Search the web" ticked used to start a full search. What that cost, **estimated** with the example prices and the strong model, never measured with a real provider:

| | Before | Now |
| --- | --- | --- |
| Files (111 passages) | about $0.0007, and the wait for one call | nothing |
| Web | about $0.012 (search $0.008, writing the query, reading five results), and an error if nothing was found | nothing |

How often customers write such messages is not known, so the total saving is not known either. The rules were run over 12,080 short texts from this repository's tests and measuring scripts, as if each followed an answer: 8 were taken for one that needs no search, all of them real greetings or thanks. Of 57 messages written to mislead them, 2 did at first ("tak" is "thanks" in Danish and "yes" in Polish; "to polish" is not always a language); both were corrected. 31 thanks and greetings and 35 wishes were recognised, but the phrases and these examples have the same author, so other people's wording will be missed more often. 13 protections were taken out one at a time: 11 were noticed at once, two after the test was improved. One of these two hardly did anything and was replaced by a better one. Whether a real cloud model shortens or translates well this way was not tried.

## Projects, pictures and tasks after a long time

On 2026-12-29 an account was given 50 projects, 10 tasks and 150 pictures (tiny ones, so a real list is longer). Window of 375 x 740 pixels, before and after:

| | Before | Now |
| --- | --- | --- |
| Reason why deleting a project failed | 2,237 pixels below what is seen | in sight |
| … a task | 2,232 pixels below | in sight |
| … the 41st picture | 8,849 pixels above | in sight |
| Form for a new project | below 4.6 windows of list | one button, in sight |
| Form for a new task | below 3.9 windows | one button, in sight |
| Finding one of 150 pictures | 54 windows, no search | a search |

At 1280 pixels: 1,923, 1,862 and 5,919 pixels away before, in sight now. English and Japanese were looked at. Nine protections were taken out one at a time. Eight were noticed at once; the ninth (an empty bar that covered half of "Save task", found on a screenshot) after its check was rewritten. Not tested: a real phone.

## Memory and skills after a long time

On 2026-12-29 an account was filled until the app refused more: 26 short notes and 50 own skills (55 with the built-in ones). Window of 375 x 740 pixels, before and after:

| | Before | Now |
| --- | --- | --- |
| Length of the list of skills | 9.7 windows, no search | the same, with a search |
| Length of the memory | 4 windows, no search | the same, with a search |
| Reason why a deletion failed | 1,673 (memory) and 5,325 pixels (skills) below what is seen | in sight |
| "New skill" with 50 skills | refused after the form was filled in | said at once |
| Deleting a note | at once, for good | asks first |

At 1280 pixels the reasons were 836 and 2,863 pixels below; now in sight. English and Japanese were looked at. Nine protections were taken out one at a time; the browser check noticed all of them. Not tested: a real phone, whose keyboard covers part of the window.

## Photos of a phone, made smaller

On 2026-12-29, 12-megapixel photos (4032 x 3024) of known texts were **simulated**: a page on a table, turned a little, with a shadow, blur and grain. Each was read as before and after being made smaller in the browser to about 8 million pixels (7.7 for the first four, which were used for choosing the size), JPEG quality 0.8. One run each. Wrong characters:

| Text, 11 points | Good light, before | Good light, now | Dim light, before | Dim light, now |
| --- | --- | --- | --- | --- |
| Lease, English | 0.0% | 0.0% | 15.2% | 0.3% |
| Garden notes, English | 0.0% | 0.0% | 14.4% | 1.0% |
| Working rules, Japanese | 7.1% | 1.6% | refused | 16.3% |
| Customer service, German | 5.1% | 3.5% | 4.1% | 4.5% |
| Travel insurance, English (not used for choosing) | 0.0% | 0.0% | 39.2% | 0.6% |

- Sent: 1.0 instead of 5.5 MB in good light, 2.1 instead of 7.4 MB in dim light.
- Small print (7.5 points), four pages: in good light almost the same (at most 0.6 points worse; one of 5 numbers was lost on the Japanese page), in dim light all refused, before and now.
- A page full of dense mixed text (a JSON file, not a normal document) got worse in good light: 4.7% before, refused now.
- The server makes large JPEG photos smaller in the same way if a browser did not. No automatic test covers that part.

Eight protections in the program were taken out one at a time (the same photo twice, other accounts, the names, the size, small photos unchanged, sending again, a file that had arrived, HEIC); the tests noticed all of them. Not tested: a real phone, real photos, Safari.

## A phone on a slow line

On 2026-12-29 Chromium imitated a line of 400 kbit/s with 400 ms delay and a processor four times slower, on a server without a local model and with a stand-in for the cloud model. One run each, version 0.115.0 and this one:

| | Before | Now |
| --- | --- | --- |
| First visit, until the form is seen | 7.5 s, 298 KB, a white page meanwhile | 3.2 s, 84 KB, "Opening…" meanwhile |
| Second visit | 7.5 s, 298 KB | 1.4 s, 8 KB |
| Own page again, signed in | 8.4 s, 313 KB | 1.9 s, 19 KB |
| Own page with 300 chats | 8.9 s, 334 KB | 2.4 s, 22 KB |
| A chat of 40 long messages | 1.5 s, 44 KB | 0.9 s, 1 KB (the same sentence again and again; real texts pack less) |
| A file of 2.5 MB at 25 KB/s | cut off after 90 s | arrived after 100 s |

Pressing "Create account" and Enter twice made one account and sent one message, before and now. Eleven protections were taken out one at a time, and the tests noticed all of them. Not tested: a real phone, a real mobile network, and a line that breaks in the middle of a file.

## Without a mouse, and enlarged

On 2026-12-29 a script used the app with the keys only, on a server without a local model and with a stand-in for the cloud model: account, question, copying, files, a report, all windows, renaming and deleting, on a wide screen and in the size of a phone.

| | Before | Now |
| --- | --- | --- |
| Place of the keyboard after closing 9 windows, phone size | lost 9 times | kept 9 times |
| After deleting a chat or a report, wide and phone size | lost 4 times | kept 4 times |
| Height of the list of chats at 200% (640 x 360) and 400% (320 x 256) | 0 pixels, no chat could be opened | 160 pixels |
| Letters set to 32 pixels in the browser | ignored | used |

axe-core (WCAG 2.2 A and AA, and best practices) found nothing on these screens, before and after, light and dark. It did not see any of the problems above. Ten protections were taken out one at a time; the browser check noticed eight at once and the other two after it had been made stricter. Taking one out also showed a fault in the new code: the reason why a report was not started was scrolled out of sight again. Not tested: a real screen reader, real phones, Firefox and Safari.

## The highest cost of a report about short files
With a stand-in that charges for the text it gets and writes, counted by the app's own estimate: files of 1 to 100 facts, every fact written in other words and checked on its own. All were finished, for at most 17% of the new limit (100 facts: 114 calls, $0.050 of $0.291 at $1 and $10 per million tokens). What a real provider counts can differ. The limit itself is kept as before, because no call starts that could go above it. Ten protections were taken out one at a time; a missing one, the files of another project, was noticed only after the test was made stricter. The faster comparison of sentences gave the same answer as before in 6,000 random cases, 703 of them repetitions.

## A walk through the app as a new customer
On 2026-12-29 with stand-ins, no local model, with and without a free trial, opened under a name as customers do (on `localhost` the texts for the operator appear): 375 px in English and Japanese and 1280 px in English, about 30 screens each. Three faults were found and repaired. The free trial in the paid flow now runs under a name too and checks that no text for the operator is shown. Six protections were taken out one at a time, and each was noticed.

## A new chat from an earlier answer
One test: every column of the messages is copied, the first chat stays the same, both go on by themselves, the same request twice makes one copy, and nothing comes from a question, a temporary chat or another account. One browser step in English and in Japanese at 375 px, with the connection breaking after the copy was made. Nine protections were taken out one at a time, and each was noticed.

## What is said before a purchase
The rules in the text were compared with the code: extra credit leaves the plan's end and the message limits as they were, and credit works after the plan has ended (both in the test of subscriptions). The paid flow checks in the browser that the text stands above the first button, in English and in Japanese at 375 px, and that nothing is said twice. Three ways to break that were tried, and all were noticed. No customer has read it.

## Checking an answer with another model
Stand-ins only: **whether a real model finds mistakes this way is not measured.** Four tests: real cost and the highest one named before, paid once if asked for twice, only models that did not write the answer and have room for all its passages, nothing kept for an answer that was written anew meanwhile, a deleted file, no credit, an empty reply, somebody else's chat, the downloaded file. One browser step, in English and in Japanese at 375 px, also with the window closed too early. Ten protections were taken out one at a time. Nine were noticed at once; the one for the closed window only after the check had been made stricter.

## Signing out other devices
One test (two devices at the same moment, a sign-in that has ended, somebody else's account) and one browser step with two browsers, in which the half-written sentence on the signed-out one is still there after signing in again. Seven protections were taken out one at a time, and each was noticed. The window was looked at in English and in Japanese at 375 px.

## Deleted texts on the disk
Measured by searching the database's files for the words. Before: after the account was deleted, the database itself held none of them, but the write-ahead file still held all of them (chat 6 times, file 82, note 2, address 2). Now: none in any file. One test covers chats, answers, files, changed notes and the account, also while another program reads. Six protections were taken out one at a time, and each was noticed.

Emptying the file took 0.3 to 0.8 ms for a single small change and 7 to 8 ms for 4 MB on this computer. While another program was reading it would have waited 10 seconds with the usual setting, and everybody with it; now it gives up at once and tries again a minute later. Not checked: unused parts of a real disk, where the operating system may keep old data.

## Staying signed in
Three tests: daily use for 30 days with a clock set by the test, two weeks without use, another device, what counts as use, a new password, signing out, and a database from before the change. Eleven protections were taken out one at a time, and each was noticed. Not tried: a real browser over real days.

## The screen for tasks at a set time
One new browser step in the paid flow, with stand-ins for the model and the search: the offer for people without a plan, the cost before saving, a cost that changed or was not seen yet, saving after a lost connection, a run while the page is open, the unread mark, a task that stopped by itself, changing, deleting, the list of costs, and Japanese on a 375 px wide screen. The screens were looked at. Nineteen protections were taken out one at a time (12 in the page, 7 in the server): 18 were noticed at once and one after a stricter test. Not tried: a real cloud model, a real phone, a screen reader.

## Tasks at a set time
Server part. Fourteen tests with stand-ins for the model and the search: the next time in several time zones and over a whole year with clock changes, the limit of a run, credit that is used up, a server that was off, stops, or crashes, unread answers, and other people's tasks. Twenty-six protections were taken out one at a time: 24 were noticed at once, one after a stricter test, and one is not covered (that looking for tasks ends when the server is closed without its normal stop). Not tried with a real cloud model or over real days.

## Line under the message field, and small wording
With every option shown, at six widths from 721 to 1280 pixels, in English and Japanese: no button takes two lines, nothing covers anything else, and both lists are wide enough to read. The first version of this change passed its check while two lists overlapped; that was seen in a screenshot, and the check now looks for it. It then found that Japanese needs more room than English. Six protections were taken out one at a time, and all were noticed.

## Temporary chats
Checked with a stand-in for the model: that nothing of them is in a list, the search, the export, a backup or, after leaving, the database; that the notes of the memory are not sent; and the ways to leave (new chat, another chat, loading the page again, deleting, signing out, deleting while an answer is written, never leaving). Fourteen protections were taken out one at a time. Thirteen were noticed at once and one after the browser check was made stricter. Not checked: a phone that ends the browser, and what a provider of cloud models keeps.

## A model that has become dearer
Tried by changing the price a customer knows, with a page that stays open, in English at 1280 and Japanese at 375 pixels. Eight parts of the logic were taken out one at a time; each was noticed.

## The next payment
Tried with events shaped like the types in Stripe's library 23.4.0, not with Stripe. The amount is left out in ten cases in which it could differ (discounts, taxes on top, a planned change, more than one unit, another currency), and nothing is said in eight in which no payment is certain. Seen in English at 1280 and in Japanese at 375 pixels.

## Writing on a phone
At 375 x 740 in Chromium, the box for a message in a running chat is 109 pixels high in place of 151. Seen in English and Japanese; no real phone was tried. Five parts of the logic were changed one at a time: four were noticed at once, the fifth after the check was extended.

One of 20 runs of the paid flow failed. The reason was the app: a message sent with Enter before the list of models had arrived was not sent. With that list delayed by 0.7 seconds it failed every time; this delay is part of the check now.

## Comparing the plans
Seen in Chromium in English and Japanese, 375 and 1280 pixels wide. At 1280 x 800 all three plans with their buttons are visible at once; before, the third was cut off. The messages a day are the estimate for a month divided by 31 and rounded down. They are calculated from prices, not measured with real customers. Five parts of the logic were changed one at a time, and all were noticed. The first version of this check did not wait for the window to open and passed only by luck; after the repair it passed ten times out of ten, four of them side by side.

## The first page
Seen in Chromium in English and Japanese, 375 and 1280 pixels wide: everything up to "I already have an account" fits on a phone of 375 x 740. Whether more visitors sign up because of it is not measured.

The check of the paid flow failed once in this round and passed the next five times. The reason was a mistake of the app: a payment reported after a cancellation made the subscription count as running. There is a test for it now, which failed before the repair.

## "Ask me first" when the connection breaks
With stand-ins in Chromium, in millionths of a dollar: a connection closed while the questions were written cost 69 before, because the browser sent the request again by itself, and costs 39 now, the price of one request. Ten protections were removed one at a time and all were noticed, three of them by a check that never ended.

## Back from Stripe's page
In Chromium with a stand-in for the page of Stripe and signed events. Before the change, a payment reported about 2 seconds after the return left the free plan and three buttons to subscribe on the screen. Six protections were removed one at a time and all were noticed, two of them only after the check was extended. Removing a seventh changes nothing, because the same condition is looked at twice. An eighth condition turned out to be unnecessary and was deleted. How long Stripe really takes was not measured.

## A picture or a report when the connection breaks
In Chromium with stand-ins, the answer to the request was held back and the connection cut. Before the change, asking again made 2 pictures and 2 reports, each paid for; now 1 of each. Also tried: a request that never arrived, one that arrived late, and a connection lost while the picture was made. Ten protections were removed one at a time. Eight were noticed at first; the check was extended for the other two, and then all ten were noticed. Not tried on a real phone or with a real picture service.

## Signed out while writing
In Chromium with a stand-in: sessions deleted while a message and a note were being written, the same person and another one afterwards, signing out by hand, and another person who signs in in a second window. The whole page, hidden parts too, is searched for texts and addresses of the person before. Nine protections were removed one at a time and eight were noticed. The ninth empties the forms before loading, for browsers that fill them in again; Chromium does not, and no other browser was tried.

## A lost connection
With stand-ins: a connection cut in the middle of an answer, no network for a while, a page closed and opened again, a connection that stays open but silent, a message that never arrived, a failure while nobody was connected, the same message sent twice, another account that asks for or stops the answer, a stop that arrives before its message, and a server that is shut down meanwhile. The credit was charged once for each answer. 15 protections were removed one at a time, and a check noticed each. Not tried: a real phone, a real change from Wi-Fi to mobile, a real cloud model.

## Pictures
With a stand-in for the service: who may ask, the held and the real cost, ten ways in which the service can answer (no picture, no usage, wrong usage, a program in place of a picture, a lost connection), another account, a signed-out browser that still has the picture, full space, five declined descriptions, a restart, a deleted account and the time limit. In the browser in English at 1280 px and in Japanese at 375 px. Twenty-two protections were taken out one at a time in a copy; 21 made a test fail, and without the time limit the test never ended, so it has a limit of its own now. The tests found one mistake before release: when the text of an error could not be read, a picture that was never made was charged at its highest cost. Not tested: any real service, its prices, how it words a declined description, and the quality of pictures.

The ZIP file with all pictures: opened with Python and `unzip`, names that look like paths, very long and invisible ones, another account, signed out, pictures that failed, a picture deleted during the download, somebody who does not take the data. Measured once on the development computer, 170 pictures of 300 KB: 0.13 seconds, about 5 MB more memory, the server busy for at most 0.09 seconds. Not tried: Windows, a phone, the free server.

## Changing the plan
With signed events made by the test: news and payment in four orders, repeated events, a change on the first day whose amount is exactly the smaller plan's price, a full and a partial refund before and after, a failed card, a payment two days late, a smaller plan, a discount, an ended subscription, another customer's change, prices the app does not know, and prices changed later. Credit and profit are the same in every order. Seventeen protections were taken out one at a time in a copy; a test noticed 13 at once and the other four after more checks. While building, reading the own code found that a lower price set later would have added credit to old payments at a refund; that has a test now. Not tested: Stripe itself, its portal, and real amounts.

## Passages found by a cloud model
With a stand-in: a passage that shares no word with the question, the message before, names and numbers that do not exist, another person's files, no credit, a failure, no reply in time, a local model, no helper, no files, the box not ticked, a replaced file, the cache, and more than 1,000 passages. Twenty-two protections were taken out one at a time in a copy. At first the three that keep other people's passages out, one for similar file names and one for six passages were not noticed; the code was right, the tests were not, and checks were added until all 22 were.

`FINDER_MODEL=qwen3.5:4b node server/e2e/search.mjs final`, one run, 111 passages, 37 s a question on a processor without a graphics card: right passage for 16 of 24 questions in other words (words only 3), nothing for 6 of 16 unrelated ones (words only 6). Not tested: any cloud model, and files of real customers.

## The provider's cache
With a stand-in that keeps and bills text as the documentation says: the real cost of reading and writing, the higher hold, too little credit for it, a stopped answer, slow messages, another model, a new note, the same question again, prices for long prompts, wrong settings, and compatible providers that report wrong numbers. Fourteen protections were taken out one at a time in a copy; a test noticed 13 at once and the last, a mark on the question itself, after one more check was added. Calculated savings are in `docs/PAID_AI.md`. Not tested: the real service, and how quickly customers write.

## Memory suggestions by a cloud model
With stand-ins only: never without the customer's choice, real cost in the line of the answer, one per answer, no credit, switched off, failure, stop, the longest message within the cost shown before. Ten protections were taken out one at a time in a copy, and a test noticed each. Measured: Qwen 3.5 4B on the new set `hard`, 22 of 23 facts and 8 needless offers in 27 messages, one run. Not tested: how well a cloud model suggests.

## Questions first by a cloud model
With stand-ins only: real cost and its line in the list, no credit, credit that ends between two calls, the free trial, switched off, a refused or useless answer, a stop, two at once, the longest request within the cost shown before, a local model present, no helper, wrong model. Twelve protections were taken out one at a time in a copy, and a test noticed each. Not tested: how good the questions of a cloud model are.

## A skill chosen by a cloud model
With stand-ins only: real cost and one line in the list, the most it can cost with the longest message, no credit, little credit, a refused, broken, useless, slow and stopped choice, a refused answer after it, a free local model first, no helper at all, wrong settings. Fourteen protections were taken out one at a time in a copy: a test noticed 13 at first and all 14 after one was added for the time limit. Measured: comparing words instead of asking a model found 4 of 13 skills. Not tested: how well a cloud model chooses.

## Stopped and broken cloud answers
With stand-ins only: a stop after the first words and before them, the next message while the rest is read, a refusal after a stop, a model that never ends, a broken connection, an error and the time limit in the middle of an answer, a shutdown, an impossible report of the input, the limit for messages at the same time. Fourteen protections were taken out one at a time in a copy: a test noticed 13 at first and all 14 after one was added. Not tested: the real service, and whether it charges less when the connection is closed.

## The Messages API of Anthropic
With a stand-in only, written after the documentation: form of the request, the key only in its header and never sent on to another address, answers in parts with unknown events between them, cut off and broken answers, errors before and during an answer (400, 401, 429, 500, 529), tokens with and without a cache, missing tokens, declined requests of the documented categories, room for thinking, the higher price for long inputs, chat, the rest of a cut off answer, and a report. The free trial in the browser runs over it. Twenty-three protections were taken out one at a time in a copy: a test noticed 21 at first and all 23 after two tests were made stricter. Not tested: the real service.

## Answers from the web
With stand-ins only, for the search service and the model: no search without credit, exact cost, a refused, broken, redirected, oversized and empty search, links that are not public websites, a page that tries to give orders or to end the passages, little credit, long chats in two scripts, files and web together, the rest of a cut off answer. Fifteen protections were taken out one at a time in a copy: a test noticed 13 at first and all 15 after two tests were made stricter. Not tested: the real search service, and whether answers are right.

## Exact totals by a cloud model
With stand-ins only: no call without credit, exact cost, a busy provider, nonsense, a broken connection, little credit, a full chat, a small table, two chats at the same time. Ten protections were taken out one at a time in a copy; a test noticed each. Whether a real cloud model picks the right column and conditions is not measured. The size of the extra call, about 500 tokens, is the app's own estimate.

## Reports by a cloud model
No paid service was called. With stand-ins: exact cost, too little credit, a broken connection, paid AI switched off and a cancelled report while it runs, a busy provider, the limit. With free models on our own computer in place of the cloud, through the same client: 3 of 3 reports were finished (Gemma 3 4B two, Llama 3.2 3B one), with 13 to 32 calls and about 3,900 to 6,600 tokens. In 52 earlier local reports the most was 28 calls; the limit allows for 70. One of the three warned without need that the files may not cover the request, a known weakness of Llama.

## Wrong weekdays named below an answer
Run over 1,253 different answers that local models gave during development, most of them not about dates: 45 were flagged. The developer read all 45, and each named weekday was really wrong. How many wrong ones it misses was not counted. Every date from 400 days back to 800 days ahead as `Intl` writes it in 27 languages and variants: none called wrong.

## Plans and messages with weekdays
12 new requests in six languages, asked as if it were 27 December 2026 (`node server/e2e/date-plans.mjs <model> final [--without]`), one run each, read and judged by the developer. Right: the days asked for, each with its real weekday.

| | Qwen 3.5 4B | Llama 3.2 3B |
| --- | --- | --- |
| 0.48 | 3 of 12 | 4 of 12 |
| 0.49 | **10 of 12** | **9 of 12** |

## PowerPoint files
Two real files, one made with python-pptx and one saved by LibreOffice, are read exactly as expected: titles, levels, a table, a chart, speaker notes, Japanese.
SmartArt, percentages and hostile files were tested with small hand-made files. Not tested: files saved by Microsoft PowerPoint itself. Answers of real models about slides: see the next section.

## Excel files
Two real files, one made with openpyxl and one saved by LibreOffice, are read exactly as expected: dates, currency, percentages, formulas, merged cells, two tables on one sheet, Japanese.
A made-up sheet with 50,000 rows and five columns (1.3 MB) took 1.8 s to read, while a model was running on the same 4 cores. The server answers nobody else during that time.

Real models asked about these files and two PowerPoint files (`node server/e2e/office.mjs <model>`), one run each, questions written by the developers and graded by patterns:

| Questions | Llama 3.2 3B before | now | Qwen 3.5 4B before | now |
| --- | --- | --- | --- | --- |
| One place in a slide or table holds the answer | 9 of 10 | not run | 10 of 10 | 10 of 10 |
| Sum, count or highest value over a whole table | **0 of 4** | **3 of 4** | **2 of 4** | **4 of 4** |

"Now" is 0.40.0: the program calculates, and Qwen picks the calculation for both. Llama's miss has the right amount but leaves out whose order it was. These four questions were also used while building, so the picking was checked on two other tables (below).

Three of the four questions about a whole table are about one with 60 rows, of which the model saw at most four parts. Before, the wrong answers were stated as facts, for example 360 EUR instead of 436.50 EUR. One right answer (the highest price) was partly luck: the row was among those seen.
Llama missed one: whether an order was paid. It said that it found no information, although the row was in the passages that it was given (Qwen found it in the same ones).

Does a model pick the right calculation? `node server/e2e/calculations.mjs <model>`, one run each. The last check uses two made-up tables (Spanish, Japanese) with questions in three languages, asked once before anything was changed because of them. "No result" is harmless: the answer is then written as before, with a note.

| Model | Tuning, right | wrong | Last check, right | no result | wrong |
| --- | --- | --- | --- | --- | --- |
| Qwen 3.5 4B | 15 of 16 | 1 | **15 of 18** | 1 | 2 |
| Llama 3.2 3B | 9 of 16 | 5 | 6 of 18 | 6 | 6 |
| Gemma 3 4B | not finished | at least 5 | not run | | |

One of Qwen's two wrong ones was right but graded too strictly; the other counted the unpaid expenses by the wrong column. The missing result came from the format and was repaired afterwards; those questions were asked again, the whole set was not. Middle time to pick: 17 s with Qwen. Since 0.41.1 the model is stopped as soon as it says that no calculation is needed: on a quiet machine four look-ups asked twice took 7.4 s in the middle (two of the eight about 1 s, because the model had just read the same question), all still right. Before the change only one of them was timed on a quiet machine: 13.7 s. With a calculation it is about 13 s: 7 s to read the question and the columns, 6 s to write the choice.
Not tested: files saved by Microsoft Excel itself.

## The language of the answer
Questions that were not used to choose the way (`SET=final node server/e2e/languages.mjs <model> <file>`), written by the developers; a program recognised the language of each answer and the ones it called wrong were read:

| The question is in another language than | Llama 3.2 3B before | now | Qwen 3.5 4B before | now |
| --- | --- | --- | --- | --- |
| the chat so far | 9 of 12 | **12 of 12** | 6 of 6 | 6 of 6 |
| the file | 8 of 8 | 8 of 8 | 4 of 4 | 4 of 4 |

Llama two runs, Qwen one. On the tuning questions Llama went from 5 to 12 of 12. Nothing changed for Llama where nothing was needed (6 of 6). Asked again with the instruction of 0.42.2: Llama 12 of 12, 8 of 8 and 6 of 6, Qwen 6 of 6, 4 of 4 and 3 of 3.

The user asks for a language (`SET=wishes-final`, new questions, counted after reading; only the language was judged, not how good a translation is):

| Request | Llama 3.2 3B on 0.42.1 | 0.42.2 | Qwen 3.5 4B on 0.42.1 | 0.42.2 |
| --- | --- | --- | --- | --- |
| Translate, or write in a language | 11 of 20 | **16 of 20** | 10 of 10 | 10 of 10 |
| A question that only mentions a language | 6 of 6 | 6 of 6 | 3 of 3 | 3 of 3 |

Only English, German, Spanish and Japanese were measured. In the 19-step check, Llama answered the English question at the end of a chat in Japanese on 0.42.0 and in English on 0.42.1.

## Questions about dates
New questions that were not used to choose the wording (`SET=last node server/e2e/date-questions.mjs <model> <file>`), written by the developers, asked as if it were 26 December 2026:

| Questions | Qwen 3.5 4B before | now | Llama 3.2 3B before | now |
| --- | --- | --- | --- | --- |
| Needs today's date | 0 of 4 | **4 of 4** | 0 of 8 | **4 of 8** |
| Counting days, days of the week | 2 of 4 | **3 of 4** | 0 of 8 | **4 of 8** |
| Other questions with numbers | 4 of 4 | 4 of 4 | 7 of 8 | 6 of 8 |

Qwen one run, Llama two. The dates given to the model were right in every case; the misses are the model not using them, or answering in another form than asked. The time to the first word with Qwen went from 2.7 to 4.9 s (middle), the whole answer from 9.4 to 9.0 s.
Not tested: Gemma, cloud models, and dates in languages other than English, German, French, Spanish, Japanese, Korean and Russian (the last two only the program, without a model).

## Questions about dates in files
New questions that were not used to choose the way (`SET=final node server/e2e/file-dates.mjs <model> <file>`), written by the developers in English, German, Spanish and Japanese, asked as if it were 26 December 2026. One run each, three short files for each question:

| Questions | Qwen 3.5 4B before | now | Gemma 3 4B before | now | Llama 3.2 3B before | now |
| --- | --- | --- | --- | --- | --- | --- |
| About a date in the file | 7 of 14 | **12 of 14** | 3 of 14 | **12 of 14** | 1 of 14 | **8 of 14** |
| Other questions | 6 of 6 | 6 of 6 | 6 of 6 | 6 of 6 | 6 of 6 | 6 of 6 |

Middle time to the first word: 3.9 to 4.6 s, 3.7 to 4.3 s and 1.8 to 2.0 s. Graded by patterns; the developer read all answers of the new way, found that two patterns were too kind, and corrected them for both ways before this count.

Deadlines (0.63), another 12 new questions, most of them about the end of a period ("within 28 days of the date of issue"), and 8 others (`SET=last`), one run:

| | Qwen 3.5 4B | Gemma 3 4B | Llama 3.2 3B |
| --- | --- | --- | --- |
| Weekday and distance only (0.62) | 8 of 12 | 2 of 12 | 2 of 12 |
| **With the last day of periods** | **10 of 12** | **8 of 12** | **6 of 12** |
| After a repair that these questions led to | 12 of 12 | 7 of 12 | 8 of 12 |
| Other questions, all three ways | 8 of 8 | 8 of 8 | 7 of 8 |

The middle row is the fair one: the questions were new for it. Middle time to the first word: 4.1 to 5.8 s, 4.4 to 4.8 s and 2.1 to 2.7 s (first to last row). The developer read all answers of the middle row; four patterns were corrected and all rows counted again. One answer of Qwen that the patterns accept (11) is counted as wrong here: it begins with 21 January in bold and ends with the right 22 January.
Not tested: long files, the app's own search in this check, and cloud models.

## CSV files
Written by hand in German, American, Japanese and Swiss form and read exactly as expected. Eleven hostile or very large files of about 1 MB took at most 1.3 s each, while a model was running on the same 4 cores.
Not tested: files exported by real shops, banks or accounting programs, and answers of a real model about a CSV file (the calculation is the same as for Excel).

## Follow-up questions about files
`node server/e2e/follow-ups.mjs <model> <file>`, through the app's own search with EmbeddingGemma, one run each. Questions written by the developers. The last check (`SET=final`) was used once.

| | Qwen 3.5 4B before | now | Llama 3.2 3B before | now |
| --- | --- | --- | --- | --- |
| Continue the last answer, tuning | 3 of 12 | 9 of 12 | 1 of 12 | 7 of 12 |
| Continue the last answer, last check | 2 of 6 | 6 of 6 | 3 of 6 | 5 of 6 |
| About something else, another file or another part of it, both sets | 28 of 29 | 28 of 29 | 26 of 29 | 26 of 29 |

`node server/e2e/follow-gate.mjs`: a message counts as standing on its own from a likeness of 0.50 to some passage. 16 of 18 follow-ups are recognised.
88 of 937 pairs of a complete question and an unrelated earlier passage are taken for follow-ups too. They get that passage in addition to their own.
Not tested: long files with many similar passages, and chats of several follow-ups in a row.

## Sentence check in reports
`node server/e2e/claims.mjs <model> final`, one run each. 48 sentences in several languages (26 true, 22 false), written by the developers.

| Model | True sentences kept | False sentences caught | Time |
| --- | --- | --- | --- |
| Qwen 3.5 4B | 26 of 26 | 22 of 22 | 123 s |
| Gemma 3 4B | 25 of 26 | 15 of 22 | 111 s |
| Llama 3.2 3B | 12 of 26 | 19 of 22 | 43 s |

Before figures such as "午後3時" and "15 Uhr" were treated as equal, Qwen kept 25 and Gemma 24. That change came from reading a real
report, but it also fixed one sentence of this set.

Two views averaged (the whole passage and its closest sentences) looked better on the 71 tuning sentences, but not on the final
set (Qwen 25/26 and 22/22 either way; Gemma caught 16 instead of 15), so the simpler single question was kept.
Before this version, reasoning models such as Qwen 3.5 confirmed nothing, because the answer was cut off during their reasoning.

## Choice of skills
`node server/e2e/skills.mjs <model> final`, one run each, 14 messages that need a skill and 8 that do not.

| Model | Right skill | Right to use none | Time per message |
| --- | --- | --- | --- |
| Qwen 3.5 4B | 14 of 14 | 7 of 8 | 8.7 s |
| Gemma 3 4B | 13 of 14 | 3 of 8 | 9.4 s |
| Llama 3.2 3B | 8 of 14 | 6 of 8 | 5.6 s |

The machine was slower on this day: the same check took 2.4, 3.0 and 2.0 seconds before (with a slightly shorter question to the model), and
the first run of the browser check ran out of time in the report step.
Before the change that also chooses a skill for a message that is only material, Gemma had 14 and 4, and Llama 9 and 5.
The final set also influenced one decision: asking a second question lowered Qwen to 9 of 14, so it is now only used for models that need it.
These numbers were measured with six built-in skills, before code review was removed in 0.35.0. With five they were not measured again.
Size of the instructions: 628 tokens for all five built-in skills, 96 to 206 for one (**estimates**, not counted by a tokenizer).

## What the built-in skills change
`node server/e2e/skill-effect.mjs <model> <results file> 2`: 13 tasks in English, Japanese and German, two runs each, 132 checks by ordinary code.

| Model | Without a skill | With the skill |
| --- | --- | --- |
| Qwen 3.5 4B | 105 | 125 |
| Llama 3.2 3B | 97 | 115 |

Without the checks that ask for just what a skill demands: 105 and 116 of 122 (Qwen), 96 and 106 (Llama). The wording of the email skill was
chosen on these tasks; on 3 new ones Qwen had 33 of 38 both ways. All tasks were written by the developers. Details and failures: `docs/EXPERIMENTS.md`.

## Repetitions in reports
0.65: `server/e2e/report-repeats.mjs`, one report about each of 6 new short files (en, ja, de, fr) per model, written with 0.64. The new rule was applied to the saved sentences, and the developer read all 175 of them.

| | Qwen 3.5 4B | Gemma 3 4B | Llama 3.2 3B | All |
| --- | --- | --- | --- | --- |
| Sentences | 45 | 85 | 45 | 175 |
| Repetitions, counted by hand | 9 | 36 | 9 | 54 |
| **Left out by the rule** | **6** | **18** | **4** | **28** |
| Left out although they said something new | 0 | 0 | 0 | 0 |

Two of the reports were written again with 0.65 (Qwen): 8 instead of 12 and 7 instead of 9 sentences, 21 instead of 25 and 18 instead of 21 model calls, 144 instead of 154 s and 121 instead of 130 s. Not tested: long files, cloud models.

## Remarks about missing information in reports
0.66: 12 reports about 4 new files that lack part of what was asked for (en, ja, de, es; set "gaps"), three local models, written with 0.65. The new rule was applied to the saved sentences, and the developer read all 73 of them.

| | |
| --- | --- |
| "There is no information about ..." in the text | 4 |
| Refused by the rule | 3; the fourth form was added afterwards |
| Of these 3, wrong as well | 2 (the file says "there is no exam", "there is no bus") |
| Sentences of the file that deny something, wrongly refused | 0 |

Read on the way: Gemma wrote "the garden is open from April to October"; the file says that water is free in that time. The check confirmed it.

## What a report calls missing
0.67: 13 requests that list 77 things, 51 of them in the files and 26 not, and 3 requests without a list (en, de, es, fr, ja, zh; set "same" of `report-missing.json`, written by the developer). The files were partly used before, the requests were new. One run.

| | Qwen 3.5 4B | Gemma 3 4B | Llama 3.2 3B |
| --- | --- | --- | --- |
| Missing things that were named (of 26) | 26 | 26 | 15 |
| **Things that are there, called missing (of 51)** | **0** | **1** | **2** |
| Words that are no things, called missing | 0 | 0 | 2 ("short", "easy to understand") |
| Time for a request with a list | 9 to 29 s | 14 to 43 s | 1 to 14 s |

Gemma had 2 wrong ones when it ran. The other, "break", stands in the file word for word; the rule that such a word is never called missing came after that and was applied to the saved answers. For Gemma and Llama the times are from before that rule.

## Reports from planned lines
0.68: `server/e2e/report-repeats.mjs`, one report for each file. Facts were counted by patterns (one for each fact in the file). "Tuning" files were used to choose the change, "final" files were not. Before: saved reports of 0.64 and 0.65.

| Qwen 3.5 4B, 6 files each | Tuning, before | Tuning, after | Final, before | Final, after |
| --- | --- | --- | --- | --- |
| Facts in the report | 38 of 40 | 38 of 40 | 37 of 42 | 39 of 42 |
| Headings under which nothing was found | 3 | 0 | 9 | 0 |
| Sentences | 51 | 32 | 39 | 34 |
| Mean time | 100 s | 101 s | 98 s | 112 s |

The developer read the 34 final sentences and found no wrong one. Llama 3.2 3B on the tuning files: 37 to 36 of 40 facts, 5 to 2 empty headings, 100 s to 53 s.

Gemma was not measured again: small local models are not what customers will use. No cloud model was tried.

## Real reports
Read by the developer, not scored. The files are the fixtures; the Japanese rules are the only source for working hours.

| Request | Model | Result |
| --- | --- | --- |
| English, Japanese source | Qwen 3.5 4B | all sentences correct; two sections repeat each other; an unnecessary "may not cover this request" warning; 158 s |
| Japanese | Qwen 3.5 4B | all sentences correct; one true sentence rejected and shown as a quote; 124 s |
| Spanish, Japanese source | Qwen 3.5 4B | mostly correct; 5 true sentences rejected, 2 of the lost facts shown as Japanese quotes; 136 s. Three rejections were 18:00 or 12:00 style times, handled since then |
| English, with search by meaning | Qwen 3.5 4B | all sentences correct; the coffee machine is covered twice; the same unnecessary warning; 141 s |
| Spanish, with search by meaning | Qwen 3.5 4B | one mistranslation (core hours described as when flexible hours apply); 3 true sentences rejected; 98 s |
| English | Llama 3.2 3B | wrong claim about the leave deadline passed the check; invented working hours were caught; mixed languages; 98 s |

## PDF
Fixtures in `test/fixtures/pdf` cover Chromium and ReportLab output, two columns, a table, fonts that are not embedded,
passwords and scans; they run in `npm test`. Further checks by hand, not in the repository:

| Check | Result |
| --- | --- |
| 14 test PDFs from the pdf.js project | 2 damaged files refused, 1 with no text, 11 returned text. A 14-page two-column paper took 0.4 s |
| One of those 11, with wrong letter names in its font | returned nonsense and was **not** detected |
| Same paragraph printed by Chromium: Hebrew | identical to the original |
| Thai | 127 of 133 search terms; missing letters shown as � |
| Arabic, Hindi | the PDFs lack letter information; read as pictures, see below |
| Real report over 3 PDFs (27 pages), Llama 3.2 3B | 37 s, prices and notice period correct with pages 1 and 2. The delivery section stayed empty: three correct sentences were rejected |

## Scanned pages
`node server/e2e/scans.mjs final`. Known texts were drawn as pages, then turned, blurred, darkened and given grain by a program.
**These are simulated scans and photos, not paper.** The final set is small (4 documents) and was not used
for choosing limits. It was run twice: after the first run, a failing test led to a change in how results are chosen. The second run is shown; the
only accuracy that changed was one Japanese scan, from 1.8% to 2.7%.
"Photo" means a strong shadow, more grain and 160 dots per inch. One page at a time, 4 CPU cores.

| Final set | Wrong characters | Numbers right | Time per page |
| --- | --- | --- | --- |
| Scan, English (2) | 0.0%, 0.0% | 22 of 22 | 1.0 to 1.5 s |
| Scan, Japanese (2) | 2.7%, 2.3% | 11 of 11 | 2.4 to 3.4 s |
| Photo, English (2) | 2.0%, **17.5%** | 18 of 22 | 2.4 to 2.7 s |
| Photo, Japanese (2) | both refused as unreliable | – | 6.0 to 9.0 s |

The 17.5% page was **not** refused: 3 of its 6 numbers were missing or wrong. This is why the app marks such text and asks to check the original.

Languages, scan quality, on the tuning set (the right column was measured before that change). English and Japanese data are installed by default:

| Page | Default data | With its own data added |
| --- | --- | --- |
| Spanish | 1.9% wrong characters | 0.2% |
| German | 3.5% | 0.3% to 1.5% |
| Chinese | refused | 1.5% |

Arabic, Hindi and Thai pages drawn from a clean PDF: all search terms right (31, 29 and 101). With five languages installed, Japanese pages took 7 to 14 s
(measured while other checks were running). Pages on their side or upside down, fax compression (CCITT), JPEG 2000 and a simple table were read correctly; an empty page and pure noise gave no text.

## Word
| Check | Result |
| --- | --- |
| 18 documents, most of this repository, converted by pandoc and saved again by LibreOffice (36 files) | 12,313 of 12,326 words that pandoc reads were found. Checked cases: a list number that continues where pandoc begins again, and a formula |
| 47 sample files of the python-docx and mammoth projects | all 419 words of the files that both can read; 7 more hold only empty tables or pictures and are reported as without text |
| Time | at most 27 ms a file |
| Files made to use up memory, damaged, locked and old files | refused with the reason (in `npm test`) |

## Questions asked back, and new skills
`node server/e2e/assist.mjs <model> final`, one run each. 12 short requests in 6 languages that leave something out, and 10 skills written in a
user's own words in 6 languages, each with a message that is only the material for it. Written by the developers.

| Model | Requests with a useful question | Questions about something already said | Seconds | Own skill chosen for its message | Chosen for a general message |
| --- | --- | --- | --- | --- | --- |
| Qwen 3.5 4B | 10 of 12 | 1 of 34 | 20 | 10 of 10 | 0 of 10 |
| Gemma 3 4B | 11 of 12 | 0 of 36 | 21 | 9 of 10 | 0 of 10 |
| Llama 3.2 3B | 9 of 12 | 1 of 35 | 14 | 4 of 10 | 0 of 10 |

Questions are checked by keywords, which is generous: read by hand, Qwen also asked how much time there is for a "30 minute" plan. Whether
the final answers get better is the next section. An earlier Gemma run had one failure when the test machine ran out of memory; it was repeated.
The skills set is new. The wording was changed after an earlier final set, which is now part of the tuning set (`docs/EXPERIMENTS.md`).

## Do the questions lead to better answers?
`node server/e2e/needs.mjs <model>`, one run each: 10 short requests in 6 languages from scripted people with 34 needs they did not mention,
such as a nut allergy. They tell a need only when a question asks about it. Needs that show in the answer, checked by keywords:

| Model | Asked about | Met without questions | Met with questions |
| --- | --- | --- | --- |
| Qwen 3.5 4B | 20 of 34 | 2 of 34 | 21 of 34 |
| Llama 3.2 3B | 19 of 34 | 4 of 34 | 21 of 34 |

The left number has to be low, because nobody can guess an unmentioned need. The result is that the questions bring out more than half of
them and the answers use them. Real people may skip questions or answer differently; that was not measured. Answers still
have gaps such as "[Your name]" (6 of 10 with Qwen, 5 of 10 with Llama). Qwen asked only one question for "Schreibe eine Einladung" and
missed what, when and where.

## Popular prompting tricks
`node server/e2e/tricks.mjs <model> tuning`: 16 generated questions about three lists of staff, with exactly checked answers.
One run each on the **tuning** set, so these numbers guide our choice and are not a result to advertise.

| Model | As now | Everything twice | Question before and after | Quote first |
| --- | --- | --- | --- | --- |
| Qwen 3.5 4B | 13 | 15 | not measured | not measured |
| Llama 3.2 3B | 11 | 13 | 8 | 11 |

The best one was repeated once on the **final** set, 16 new questions of the same kind:

| Model | As now | Everything twice |
| --- | --- | --- |
| Qwen 3.5 4B | 13 | 16 |
| Llama 3.2 3B | 12 | 11 |

Over both sets that is 26 → 31 of 32 for Qwen and 23 → 24 of 32 for Llama. None of these is switched on. Times are not compared, because the
speed of the machine changed during the runs; reading the text a second time does cost time.

## Memory
`node server/e2e/memory.mjs <model> final`, one run each, in English, Japanese, Spanish, German and Chinese. The developers wrote the messages, notes and questions.
10 of 24 messages contain a lasting fact or wish; 14 do not. Answers are checked by keywords.

| Model | Facts offered to remember | Needless offers | Notes used when needed | Same, without notes | General questions right with notes |
| --- | --- | --- | --- | --- | --- |
| Qwen 3.5 4B | 9 of 10 | 2 of 14 | 8 of 8 | 3 of 8 | 12 of 12 |
| Gemma 3 4B | 8 of 10 | 4 of 14 | 7 of 8 | 2 of 8 | 12 of 12 |
| Llama 3.2 3B | 1 of 10 | 0 of 14 | 8 of 8 | 3 of 8 | 12 of 12 |

The first wording of the notes made small models worse at **general** questions: Gemma answered 4 of 6 and Llama 5 of 6, against 6 of 6 without
notes ("my notes don't include who wrote Hamlet"). The wording was changed on the tuning set, and the 12 general questions above are new. The 8 questions
that need notes had been seen before.
An offer takes about 2 seconds after the answer. The first word of the next answer came equally fast with and without an offer in between (Qwen 0.8 s, Llama 0.4 s, one try each).
In the browser check the offer itself is a stand-in, because the small test model rarely makes one.

## Long chats
`node server/e2e/long-chat.mjs <model> final`, one run each. Two chats of 16 turns (English and Spanish), about 2,200 tokens each, with a
model input of 1,536 tokens; the default is 3,072. The developers wrote the chats and questions, including the assistant's answers.
Facts are mentioned early and asked at the end; two of them change during the chat.

| Final set, correct answers | Oldest turns cut off (before) | Now |
| --- | --- | --- |
| Said by the user, Qwen 3.5 4B | 3 of 18 | **17 of 18** |
| Said by the user, Llama 3.2 3B | 2 of 18 | **16 of 18** |
| Said by the assistant, Qwen 3.5 4B | 2 of 4 | 3 of 4 |
| Said by the assistant, Llama 3.2 3B | 1 of 4 | 4 of 4 |

Answers are scored by keyword and stop after 40 tokens, so a few of the "before" answers may be right by chance. Questions about things never mentioned got no
invented answer (4 of 4 for both models, read by hand), although one Qwen reply wrongly added that the user had shared the information.
Tuning set (English and Japanese), Qwen: 2 → 17 of 18, and 0 → 4 of 4, measured with up to 8 recalled parts.
The final version recalls at most 4. The browser check had shown a wrong "not found" from Llama, and repeating three questions 8 times gave
20 of 24 with 8 parts and 24 of 24 with 4. The "now" column was measured again with 4; with 8, Llama had 17 instead of 16.

Summary by the model, tried on the Japanese tuning chat with Qwen: 225 s of writing, and the shop's name and seats were gone from
the notes. Only that one version of the instructions was tried, so a better one may exist.

Text that differs from the previous request and has to be read again, average per question once a chat is too long
(**estimates** from the four chats, without recalled parts): 1,066 to 1,219 tokens before, 168 to 223 now.

## File search
`node server/e2e/search.mjs final`, 58 passages in five languages. The developers wrote the files and questions. The final questions avoid the
words of the files, and many are in another language. Methods and limits were chosen on a separate tuning set.

| Final set | Words only | Words and meaning |
| --- | --- | --- |
| Other words: right passage in the top 4 | 3 of 24 | **24 of 24** |
| Other words: right passage first | 2 of 24 | **21 of 24** |
| Unrelated questions: nothing returned | 8 of 16 | **14 of 16** |
| Same words: right passage first (also used for tuning) | 15 of 15 | 15 of 15 |

The final set was run once before the rule that drops shared words with a distant meaning was added; right answers in first place
were 17 then. The rule and its limit come from the tuning set, but the final result is therefore not fully blind.
The script prints 20 of 22 unrelated questions, because it adds 6 that were also used for tuning.
On the tuning set: 2 → 23 of 24 in the top 4, and 18 → 21 of 22 unrelated. A question takes about 30 ms, and preparing the 58 passages 5 s.
With 18,100 passages (19 MB of random text, artificial vectors) a search takes 89 ms instead of 6 ms, and the vectors 14 MB.

One question each in Spanish, German, Chinese, Korean, Thai, Arabic, Hindi and Russian finds its file (part of `npm test`).

## Answers from files, Qwen 3.5 4B
`node server/e2e/answers.mjs qwen3.5:4b 8`, one run with search by meaning, 17 questions.

| Measure | Result |
| --- | --- |
| Same words: contains the expected keyword | 7 of 8 |
| Same words: cites the right file | 7 of 8 |
| Other words: contains the expected keyword | 6 of 6 |
| Other words: cites the right file | 6 of 6 |
| Says the files do not contain the answer | 3 of 3 |

The script first scored 6 of 8 and 5 of 6, because it did not accept "3 営業日" with a space. That is fixed in the script, and the two
answers were counted again by hand. The remaining miss, about profit protection, is a wrong answer without a source.
With reasoning on, the first question failed after 30 s with no answer; with reasoning off it was right in 3 s. Chats now turn it off.

## Answers from files, Llama 3.2 3B (measured on 0.17)
`node server/e2e/answers.mjs llama3.2:3b 8`, one run, 11 questions in 46 seconds.

| Measure | Result |
| --- | --- |
| Contains the expected keyword | 7 of 8 |
| Cites the right file | 8 of 8 |
| Says the files do not contain the answer | 3 of 3 |

## Bug found by the browser check
Stop sometimes left the model running: the partial answer was not saved and the request kept its
quota hold. Cause: Node's `fetch` can lose an abort after a garbage collection. Reproduced in
`test/server-abort.test.mjs`, which failed before the fix and passes now.

## Not tested
Any real payment, Stripe's own test mode, any cloud AI, models above 4B, reports on long files, a larger or independent question set, a native-speaker review of the Japanese interface, load with many users, power loss during a write, Safari and Firefox,
screen readers, Windows and macOS, HTTPS reverse proxy setup, independent security review,
any comparison with competitors.

## Waiting for the first words (2026-12-27)

On this machine, without a graphics card. Seconds until the first words, one question each:

| Model | Never loaded since the start | Loaded before, but not now | Loaded |
| --- | --- | --- | --- |
| Qwen 3.5 4B | 11.5 | 6.3 | 0.9 |
| Llama 3.2 3B | 8.3 | 6.2 | 0.7 |

Loading was not the main part of the long wait seen earlier: whole answers took 37 to 159 seconds, because they are written at 7 to 10 tokens a second. One of eight answers reached the limit of 1,024 tokens and was cut off.

In the browser, three English questions typed at 150 ms a key, the model taken out of memory before each. Seconds from sending to the first words:

| Model | Loading starts when the message is sent | Loading starts with the first key |
| --- | --- | --- |
| Qwen 3.5 4B | 8.1, 7.7, 8.0 | 3.3, 5.3, 6.2 |
| Llama 3.2 3B | 7.2, 6.3, 6.3 | 1.3, 1.1, 2.0 |

The longer the typing, the more is gained. When the message is pasted and sent at once, nothing is gained.

## Writing the rest of an answer (2026-12-27)

Through the whole app, answers limited to 130 tokens and continued up to twice: 8 of 8 joins in German and Japanese were seamless (4 with Llama 3.2 3B, 4 with Qwen 3.5 4B), read by hand. The two questions about a file were answered before the limit, so going on with sources was tested only with a stand-in for the model. What the answers said was not judged; some of it was wrong. Not tried: other model servers than Ollama.
