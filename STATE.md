# State — 2026-12-28 (0.120.0-alpha)

Machine-readable version: `PROJECT_STATE.json`. Evidence: `TEST_REPORT.md`.

**`server/` is the main application** (owner's decision, 2026-12-22). The V14 import is no longer planned.
**The audience is everyone, worldwide** (owner, 2026-12-22): English first, with no feature tied to one country.

**Production runs on cloud models that customers pay for** (owner, 2026-12-28). Local models are for development, tests and people who run the app themselves. **The server should be a free one** (owner, 2026-12-28); when it becomes too small, the profit pays for a larger one. Candidates, and how many customers fit, are in `docs/PUBLISHING.md`.

## Works and was tested
- Accounts: sign up, sign in, change password (signs out all other devices), one-time recovery code for a forgotten password, delete account. Who is signed out while writing is told why and finds the text again; another person at the same computer does not.
- Chat with a local model: streaming, stop, try again, edit the newest question, history, search, rename, download one chat as Markdown, delete, export, weekly and monthly limits, desktop and mobile UI.
- Answers with headings, lists, tables, quotes, code and safe links; no HTML and no pictures from a model.
- Long chats: the user's own older messages and matching older answers stay available to the model.
- Dates: the model is told today's date where the user is. If the question names dates, a number of days, weeks, months or years, or a weekday, it also gets the exact days, worked out by the program (`server/dates.mjs`), without a wait for another model. For plans and invitations it gets the weeks in question day by day. In passages of files, the weekday and the distance from today stand behind each date with a year, and the last day behind a period that starts at such a date. Month and unit names of 22 languages, and Chinese, Japanese and Korean.
- Weekdays that do not fit their date are named below an answer, counted by the program (`server/weekdays.mjs`), and told to the model with the next question.
- Answers in the language of the question, also when the chat before or the file is in another one: the program recognises the language and names it to the model (`server/languages.mjs`).
- Memory: notes the user approves, sent with every message; add, change, delete, export, switch off for the whole account; suggestions after an answer.
- Ask me first: at the start of a chat, up to three questions with replies to pick from. Uses no messages. Free with a local model; without any, a cheap cloud model asks at its real cost, and names skills too.
- Files: upload PDF (20 MB, 1,000 pages), Word (.docx), PowerPoint (.pptx, by slide, with tables, charts and speaker notes), Excel (.xlsx, by sheet), .csv and .tsv (tables; totals, counts, averages and comparisons are worked out by the program over the whole table) and text files, answers with source passages, view the passage, delete. The next message can refer to the last answer ("and how do I fix that?"), with EmbeddingGemma installed.
- While the model reads, the chat shows the passages found, which can be opened at once, and the seconds passed.
- Scanned PDF pages, PNG and JPEG: read in the background on this computer, marked as read from a picture, unreliable pages left out.
- File search by words and by meaning, across languages, with the optional model EmbeddingGemma, or without a local model by the cheap cloud model (`server/passage-finder.mjs`; tried with a stand-in and measured with Qwen 3.5 4B only).
- Projects: chats, files and reports of one piece of work together; answers and reports use only the files of their project. Instructions of up to 500 characters are in every answer of a project, after the memory and before a skill; they are never left out unnoticed, so a message that does not fit next to them is refused. Memory and skills are the same everywhere (`server/projects.mjs`).
- Temporary chats: in no list, search, export or backup, without the memory, deleted when they are left and at the latest a day after the last message (`ChatStore.forget`). Files and the instructions of a project work in them.
- New chat from here (`ChatStore.copy`): a copy of a chat up to any answer, made once however often it is asked for; the first chat stays as it is.
- Check with another model (`server/second-opinion.mjs`): a model that did not write the newest answer looks for mistakes in it, with the same passages; free with a local model, at its real cost with a cloud one.
- Tasks at a set time (`schedules.mjs`, rules in `docs/SCHEDULES.md`): daily or on chosen days in the person's time zone, an unread chat as the result, a limit for each run that is shown before saving. Paid plans only.
- Reports from files: runs in the background, checks each sentence, quotes the file when the model's own wording is not confirmed, lists what was left out, warns when the files may not cover the request, Markdown download. Reports know today's date; words such as "last month" limit them to exact days (`server/periods.mjs`: English, German, French, Spanish, Portuguese, Italian, Dutch, Japanese, Chinese, Korean). Uses 10 messages; failed or cancelled reports use none.
- Skills: five built in and the user's own, chosen by hand or automatically, `SKILL.md` import and download, name and description suggested from the user's instructions. Only the one in use is sent.
- Backup command for operators, checked by opening the copy and reading a chat from it.
- Behind a real HTTPS proxy (Caddy) on one computer: texts for customers instead of for the owner of the computer (`forCustomers` in `server/web/i18n.js`), protected cookie, answers bit by bit, stop, one sign-in limit per visitor.
- Interface in English and Japanese. File search in space-separated languages and in Chinese, Japanese, Korean and Thai.
- `server/ledger.mjs`: durable, atomic quota and prepaid ledger. Quota is live in the app.

## Built and tested only with stand-ins
- Three paid plans with their own margins (owner, 2026-12-28). Prices are a proposal. $10 pays for enough messages, but chat alone is free elsewhere: what makes it worth paying is in `docs/PAID_AI.md`.
- A free trial of the cloud models, once for each account, paid from a share of the profit customers have brought. Off unless the operator sets it. Monthly costs, disputes and refunds are taken from the profit first.
- The day and amount of the next payment, in the plan and from a week before in the chat, as Stripe's subscription events tell them. The app sends no email about it; Stripe can (`docs/PAID_AI.md`).
- A cloud model that has become dearer since the customer last used it is named above the message, until they have read it (`server/model-prices.mjs`).
- A small free plan and a paid plan: a subscription payment brings the higher message limits and credit for cloud models, a refund or the end of the paid month takes them away. Limits and prices are in the operator's file. Extra credit can be bought once. On your own computer without that file nothing changes.
- The operator is told how much of a payment can be refunded without paying for used AI, and what is left after all known costs.
- The operator's status command counts paying customers and lists payments and subscriptions that need a refund or a cancellation in Stripe.
- Before paying, a customer sees about how many messages or reports a month's credit is enough for, worked out from the prices of each cloud model.
- Quick messages in a long chat use the provider's cache at its own prices, if the settings have them (`server/sent-chats.mjs` decides when). Tried with a stand-in only.
- With little credit a long chat is shortened instead of refused (at least 3,000 tokens are sent); the server warns of cloud models that are too expensive for the plan.
- Low credit is said before it is used up; an account with a running subscription is deleted only after the customer confirms the cancellation or Stripe has reported it.
- A list of what a customer's credit was used for, which adds up to the balance, also in the export. Costs from before 0.52 have no model name.
- A cut off answer of a cloud model can be finished by that model at its real cost, or free by a local one. Tried with stand-ins and with local models in its place, not with a real cloud model.
- Reports name a wrong weekday or calculation that stands in the file itself, below the sentence; the model's own ones are refused by a program.
- Automatic choice of a skill by a cheap cloud model where there is no local one, at its real cost and only if the customer selects it. How well a cloud model chooses is not measured.
- A stopped cloud answer at its real cost, read unseen until the provider reports it (`server/stopped.mjs`).
- Claude models through the Messages API of Anthropic (`server/anthropic.mjs`), tried with a stand-in only: declined requests, thinking, and higher prices for long inputs. The settings choose the interface.
- Pictures from a description, at the real cost, for customers only. Written after the library of OpenAI and tried with a stand-in; prices, limits of the hold and quality are not confirmed. All of them can be downloaded as one ZIP file.
- Answers from the web with linked sources, at the real cost of the search and the answer. Request format and terms of the search service are not confirmed, answers not measured.
- Exact totals over tables prepared by the customer's cloud model where no suitable local one runs. Whether a real cloud model chooses the right column and conditions is not measured.
- Reports by a cloud model, paid from the customer's credit call by call, with a limit shown before and the cost after.
- Cloud models for paying customers: signed Stripe events → credit after costs and profit → held maximum cost → real cost. Off by default. Who comes back from Stripe's page is told whether the payment has arrived. No real payment or cloud call has been made. See `docs/PAID_AI.md`.

## Built, but not connected to anything
- The routing and benchmark modules in `src/`.

## Not built
Deep research, GitHub and coding agents, changing a picture, audio, video, web automation, password reset by email, email verification.

## Decisions
- **Only paying customers can cause a cloud AI cost** (owner, 2026-12-22), and development costs nothing. A cloud request needs the operator's configuration, the operator's `on` command and enough credit from the customer's own payments.
- **Loopback only, for the web server and the local model server.** `LocalAI` cannot reach a billable service. Ollama `*-cloud` models are hidden because they run remotely on a metered account.
- **The recommended model is chosen by measurement**: `docs/MODEL_SELECTION.md`.
- **Skills are chosen by name, then doubted only if needed.** Qwen chooses well alone and a second question makes it worse; Llama never answers "none", so it gets the second question. Each model is tried once to find out. Automatic choice is not the default because it adds 2 to 3 seconds on a CPU.
- **Free is small, use is paid** (owner, 2026-12-27). The plan is worked out from the payments each time, not stored, so it cannot be forgotten in the wrong state.
- **Paid messages do not use the message quota**, and free messages never touch the credit.
- **Words and meaning, merged by rank.** Word search finds codes and names; meaning finds other wording and languages. EmbeddingGemma was the best and fastest of three models tried. Its two limits (0.42 to match, below 0.32 to veto shared words) were set on the tuning set and hold only for this model, so no other embedding model is used.
- **Only the user writes to memory.** The model picks the number of a sentence the user wrote; it cannot invent or reword a note. Choosing a number worked better than yes-or-no questions on the tuning set (9 of 10 facts found instead of 5).
- **The user asks for questions; the model does not decide.** Research shows that models see unclear requests but rarely ask, and an uninvited question would delay clear requests by 15 to 20 seconds on a CPU.
- **Instructions of a skill are never rewritten by a model.** Rewriting lost 7 of 32 wishes on the final set, such as opening hours.
- **Changes to prompts follow `docs/EXPERIMENTS.md`**: one guess, a comparison on the tuning set, a new final set, and a record of failures.
- **All notes are always sent**, up to about 400 tokens (an estimate). No search can then miss an allergy, and the user knows exactly what the model gets. More space would need a search that is measured first.
- **Suggestions use a local model, or a cheap cloud model only for customers who switched that on**, after the answer, and stop when the next message is sent. They did not make the next answer slower in our test.
- **Long chats are shortened without a summary.** Notes written by Qwen 3.5 4B took 225 seconds for one chat and pushed out the shop's name behind lines about general topics. The user's own messages were only about 16% of the text in our examples, so they are sent word for word and only older answers are left out. No step can invent anything, and it needs no extra model call.
- **Vectors are stored as one byte per dimension**: 768 bytes a passage, a quarter of the size, with the same results. They are compared one by one, which is fast enough at the storage limit for text with spaces.
- **No match means no passages.** A passage must share 30% of the question's terms. The UI says when files were not used, and when an answer cites nothing.
- **PDFs are read by `pdfjs-dist` in a separate process** that cannot write files or start programs, and is killed after 60 seconds. It can still use the network, which Node 22 cannot block. Only the text is kept, and sources name the page.
- **OCR is Tesseract**, because it is free, runs on this computer without a GPU, has language data for most of the world, and all parts have permissive licences. It runs in a separate low-priority process like the PDF reader, but may load the native library that draws PDF pages.
- **Doubtful pages are read in several ways and the best result is kept**: black or white decided per area, then per page, then without grain, then turned. Pages below a confidence of 78 are left out; on the tuning set, pages below it had 10% to 34% wrong characters.
- **The scanned file is kept only until its pages are read**, so that a restart can continue.
- **Word files are read by our own small parser** without a dependency. It keeps the clause numbers Word calculates, because contracts refer to them.
- **Unreadable is better than wrong.** Letters a PDF gives no meaning for show as �, and a page missing more than 5% counts as unreadable. The user is told how many pages were not read.
- **Chats store references to passages, not their text**, so deleting a file really removes its content. Answers that quoted it remain in the chat.
- **SQLite with `BEGIN IMMEDIATE`** makes check-and-hold atomic across processes on one machine. Running on several machines needs a server database.
- **A repeated request id is never approved again.** The old in-memory `ReservationLedger` returns `ok: true` for an open duplicate, which could dispatch a paid call twice. Do not wire it up; use `server/ledger.mjs`.
- **Unknown paid cost is charged at the ceiling**, never dropped. A charge above the ceiling is recorded and turns paid spending off.
- **A report sentence needs two passes**: its figures must appear in the source (checked by code), then the model must answer yes to "does the text support this?". A one-word answer beat JSON, quoted evidence and examples in our comparison. A second question about only the closest sentences was tried and dropped: no better on the final set. The check reduces errors; it does not remove them.
- **Report sections search by heading first**, then use the file parts the plan picked, then the plan's question. Mixing them gave a small model unrelated passages.
- **A lost connection or a closed page does not end an answer.** It is written to its end, saved, and shown when the page is back (tried with stand-ins, not on a real phone). A picture or a report that is asked for again after a lost connection is made and paid for once.
- **Failed answers do not use quota.** Stopped answers with text do.

## Known debt
- A file that breaks off is sent again from its start, not from where it stopped. Slow lines were only imitated by the browser, and photos only simulated. Chromium cannot open HEIC photos; whether Safari on an iPhone turns them into JPEG was not tried.
- Nobody has used the app with a real screen reader, a real phone or a browser other than Chromium. At 400% on a low window the messages keep only about five lines, and the rest of the page has to be scrolled.
- On a window lower than 480 pixels (a phone on its side) reasons for failures are at the end of a long list, except for pictures.
- The search in files, memory, skills, projects and pictures finds letters within what the list shows: not the instructions of a skill, and not other forms of a word. The search for chats and reports looks for the exact words, not for their meaning or other forms of them.
- The free trial of the example settings is enough for one report about files of about 1,000 tokens (a page or two in English, less in Japanese) as long as few messages were sent before. For more the form says that the trial is too small.
- Checking an answer with another model was tried with stand-ins only. How many mistakes it finds, and how often it objects to a right answer, is not measured.
- Tasks at a set time were never run with a real cloud model or over real days. No email tells of an answer or a pause. A page that stays open notices new answers within about three minutes.
- Temporary chats: if the browser is killed, the chat stays on the server for up to a day. Leaving the page to pay or to change the language also ends the chat.
- Deleted texts leave the database files within about a minute (`emptyWriteAheadFile`), later only while another program is reading, such as the backup. They stay in older backups, with the provider of a cloud model as long as its rules say, and possibly in unused parts of the disk, which the app cannot reach.
- Projects: no memory of their own, reports do not follow the instructions, a report cannot be moved to another project, a file is in one project only, and two files of one account cannot have the same name even in different projects.
- **The client for Claude's Messages API was written after the documentation** and never met the real service. The first real call needs the owner's approval. Reports work only with models that can answer without thinking.
- Who stops a cloud answer pays for all that the model writes, also after the stop, because the documentation does not say what a closed connection costs. The first real calls can show whether closing it is cheaper (`docs/PAID_AI.md`).
- An answer that is being written when the server restarts is kept only as far as it was written. A page that waited for it says that the message was not answered if nothing was saved. Suggestions for the memory still end with the connection. The questions of "Ask me first" are kept for ten minutes for a page that lost the connection, but not over a restart.
- A stop during a calculation, a search query or a report still takes the most that this one short call can have cost.
- **Reports about long files still miss much**: the plan sees the headings and up to six found passages, and each section searches by words only, unless EmbeddingGemma is installed. The search for the whole request is made only with a cloud model.
- **Without a local model** a question about more than 1,000 passages of which none shares a word with it finds nothing.
- Only thanks, greetings and a few ways of asking for the last answer in other words are recognised as needing no search (`server/needs-no-search.mjs`), the second kind in eleven languages. Any other message pays for one while the box is ticked, also when no file can help.
- Pictures fill the database and its backups, up to 50 MB for each account.
- The free trial can be used up by one person with many accounts, because email addresses are not verified. It never costs more than its share of the profit, but others then get no trial.
- Changing the plan needs exact settings of Stripe's customer portal (`docs/PAID_AI.md`), which were never tried with Stripe. With others a customer can pay and get almost no credit. So it is off until the operator switches it on.
- Plans: without verified email addresses, one person can open several free accounts.
- Language: Llama 3.2 3B still fails about one in five requests to translate or to write in another language, most often a passage from a file; its translations themselves were not judged. The question's language is recognised for English, German, French, Spanish, Portuguese, Italian, Dutch, Swedish, Polish, Turkish, Indonesian and languages with their own script except Cyrillic and Arabic ones; for others nothing is added. Nor is anything added when a skill is used or a language was named earlier in the chat or in the notes.
- Wrong weekdays: only a weekday directly beside a full date is checked, not a weekday in another cell of a table or a heading, and a date without a year only if it fits neither its last nor its next occurrence. In reports a date without a year is compared with the file only. Not in an answer that was stopped until the chat is opened again. A right weekday on the wrong day is not noticed.
- "What this credit is enough for" assumes 1,000 tokens sent and 500 received for a short message. No customer has been measured, and the hidden thinking of some models costs more.
- Reports still repeat themselves: about half of the repetitions of small models are found. One word more from the file, or a fact put together from two earlier sentences, is enough to keep a sentence, and in a report in another language than the file only the old rule (all words the same) applies. A few remarks without a fact also remain ("the dates are given in the document").
- A report names what the AI did not find only if the request lists things, all files fit into one reading and are in the language of the request. Otherwise it stays silent about it. It can be wrong: in the last check Llama 3.2 3B called 2 of 51 things missing that were there, Gemma 3 4B 1, Qwen 3.5 4B none. Llama also said nothing about 11 of 26 missing things.
- Dates: written-out numbers ("in six weeks"), working days and holidays are not counted, and 03/04/2026 is left alone because it means two different days. The model can still misread the question, for example whether the first day counts. In files, dates without a year and passages with more than 12 dates get no days, and periods are only counted if a word gives the direction ("within", "before", "from") and the same passage has one or two dates. If two dates are possible and no word tells which, the model gets both. A model can quote what the app added as if the file said it (2 of 60 answers). What the program worked out is not shown to the user. In plans, small models can still leave out a day or take the wrong one: on 12 new requests Qwen 3.5 4B got 2 wrong and Llama 3.2 3B 3.
- Time in reports: only fixed words count ("last month"), not "the last three months", "recently" or a business year. Requests that compare, or say "since" or "until", use everything. A sentence without a date after one from another time is left out with it, which can be wrong. Weeks start on Monday. "Overdue" and the like are left to the model, and the check of each sentence does not know today's date, so a true "is overdue" is left out and the due date is quoted instead. Chat answers do not use these limits. Without a graphics card a report takes about 1 to 3 minutes. With Llama 3.2 3B the warning that files may not cover the request is still wrong for some reports that fit (1 of 5 and 3 of 7 in two tests), and it missed 1 of 6 that did not fit. One of about 40 test reports failed because the model gave no usable plan; it could not be repeated.
- Small local models still set up calculations wrongly or give a total without one: on 12 new questions Qwen 3.5 4B got 2 wrong and Llama 3.2 3B 5, all of this kind. The app replaces only a wrong result of a written calculation.
- Gemma 3 4B in Ollama starts a new message instead of going on from its own text. So its results are not replaced while it writes (only corrected below), and "Write the rest" takes another way (`server/rest.mjs`): 11 of 12 answers went on well, in one it wrote a paragraph a second time.
- A report can state what a file does not say, and the check confirms it: "The descaling process is not related to the time of day" (Llama 3.2 3B). Rare: about 3 of 467 sentences, and the commonest kind, "is not mentioned", is now left out.
- Sections of a report that are about something else than the request are moved to its end, but about 4 in 10 of them stay in place (12 of 28 in a test), most often when the request names several things. Llama 3.2 3B also writes a section under a wrong heading (the airline under "Cancelling Gym Membership") and single sentences in the language of the file.
- Memory: Llama 3.2 3B almost never suggests a note, so with small models notes are added by hand. Gemma 3 4B offers a needless one in 4 of 14 messages. Similar or contradicting notes are not detected; the newest stands last. Reports do not use memory.
- Ask me first: only at the start of a chat, because it reads just the new message. It can offer made-up names or addresses as replies; the field for an own answer is meant for those. Questions take 14 to 21 seconds on 4 CPU cores.
- Built-in skills: measured on 13 tasks written by the developers, two runs each, graded by patterns. For summaries and translations there was hardly any difference, because the tasks were easy. Japanese business replies are still weak with both models (wrong side, missing apology).
- Small models review code badly: they start writing before they have thought it through, and find bugs in correct code. There is no built-in skill for it until an answer with reasoning was tried.
- OCR: handwriting was not tested. Photos in bad light can lose lines or change numbers without being refused (see the test report). Only the text of finished pages is searched, and files wait in one queue for all users.
- OCR data for other languages is installed by the operator, not chosen in the app. A page in a language without data is usually refused.
- Word: headers, footers, comments and text inside pictures are not read, nor are formulas laid out. Old `.doc` files are refused.
- PowerPoint: text inside pictures is not read, dates on the axis of a chart appear as numbers, and hidden slides are read like the others. Old `.ppt` files are refused. Files saved by Microsoft PowerPoint itself were not tried.
- Excel: the program calculates, but a model picks the column, the conditions and the kind of calculation, and it can pick wrongly (2 of 18 in the last check). The result therefore shows how it came about. Only Qwen 3.5 4B was good enough to pick; without it, or if the pick does not fit, the answer sees at most four parts of a long table and carries a note. Picking takes about 13 s on the test machine, and about 7 s if the question turns out to need no calculation. Calculations use one table, up to 40 columns, no "or", and no months as groups. Files added before 0.40.0 have to be added again. Reports do not calculate; they carry the note. Charts, comments and drawings are not read, two rows of column names are not joined, and hidden sheets and rows are read like the others. Old `.xls` and `.xlsb` files are refused. Files saved by Microsoft Excel itself were not tried.
- `.csv` and `.tsv`: up to 1 MB and 1,000 columns. Dates such as 03/04/2026 stay text if the file does not show which number is the day. The data export contains the text as it was stored (dates and numbers in one form), not the original file. Files added before 0.41.0 have to be added again.
- Arabic and Hindi PDFs printed from Chromium lack letter information and need OCR data for their language. A PDF whose fonts name the wrong letters is not detected.
- PDF: page headers and footers are kept as text, and vertical Japanese text is not specially handled.
- Reports: a sentence is left out as a repetition only when every word, figure and "not" of it stands in an earlier one, so repetitions in other words stay.
- Reports from a 3B model leave out about half of the true sentences and sometimes confirm wrong ones. Qwen 3.5 4B is much better but slower.
- The skill saving is a token estimate, not a measured count.
- Japanese text was not reviewed by a second person. Other interface languages are not written yet.
- Very long chats: once the user's own messages fill a quarter of the input, the oldest are only found when they match the question. A request such as "list everything I told you" can then miss some. Without EmbeddingGemma they are matched by words only.
- Without EmbeddingGemma, questions in other words often find nothing. If the model server can hold only one model at a time, each question about files makes it swap models, which took over 10 seconds here. Follow-ups like "tell me more" then search only their own words.
- Follow-ups about files get at most the two passages that the last answer named. An answer that named none, or a follow-up in words too far from the passage, still finds only what its own words find.
- `src/reservation-ledger.mjs`, `src/v15-usage-meter.js`, `src/model-router.mjs` and `src/v15-policy.js` overlap each other or `server/`. `scripts/*v14*` and `scripts/stage-reviewed-source.py` are obsolete. Remove them with the owner's agreement.
- Everybody has to sign in again after 30 days, also who uses the app every day, because NIST SP 800-63B-4 recommends no more. (Read in the excerpts of a search engine; the page itself could not be opened from here.) All other devices can be signed out together, not a single one, because nothing is stored that tells them apart.
- Sign-in rate limits are in memory, per process, so a restart clears them. Behind a proxy they rely on its `X-Forwarded-For` (`docs/PUBLISHING.md`).
- Sign up reveals whether an email is registered; fixing that needs email verification.
- Local reasoning models are asked to answer without reasoning, because Qwen 3.5 spent its whole answer length on it. A model that cannot turn it off can still hit `MAX_ANSWER_TOKENS`. There is no setting yet for harder questions that would gain from it.
