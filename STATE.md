# State — 2026-12-22 (0.20.0-alpha)

Machine-readable version: `PROJECT_STATE.json`. Evidence: `TEST_REPORT.md`.

**`server/` is the main application** (owner's decision, 2026-12-22). The V14 import is no longer planned.
**The audience is everyone, worldwide** (owner, 2026-12-22): English first, with no feature tied to one country.

## Works and was tested
- Accounts: sign up, sign in, delete account.
- Chat with a local model: streaming, stop, history, delete, export, weekly and monthly limits, desktop and mobile UI.
- Files: upload PDF (20 MB, 1,000 pages) and text files, answers with source passages, view the passage, delete.
- Reports from files: runs in the background, checks each sentence, quotes the file when the model's own wording is not confirmed, lists what was left out, warns when the files may not cover the request, Markdown download. Uses 10 messages; failed or cancelled reports use none.
- Skills: six built in and the user's own, chosen by hand or automatically, `SKILL.md` import and download. Only the one in use is sent.
- Interface in English and Japanese. File search in space-separated languages and in Chinese, Japanese, Korean and Thai.
- `server/ledger.mjs`: durable, atomic quota and prepaid ledger. Quota is live in the app.

## Built and tested only with stand-ins
- Cloud models for paying customers: signed Stripe events → credit after costs and profit → held maximum cost → real cost. Off by default. No real payment or cloud call has been made. See `docs/PAID_AI.md`.

## Built, but not connected to anything
- The routing and benchmark modules in `src/`.

## Not built
Word files, text in scanned PDFs (OCR), long-term memory, deep research, GitHub and coding agents, images, audio, video, web automation, password change and reset, email verification.

## Decisions
- **Only paying customers can cause a cloud AI cost** (owner, 2026-12-22), and development costs nothing. A cloud request needs the operator's configuration, the operator's `on` command and enough credit from the customer's own payments.
- **Loopback only, for the web server and the local model server.** `LocalAI` cannot reach a billable service. Ollama `*-cloud` models are hidden because they run remotely on a metered account.
- **The recommended model is chosen by measurement**: `docs/MODEL_SELECTION.md`.
- **Skills are chosen by name, then doubted only if needed.** Qwen chooses well alone and a second question makes it worse; Llama never answers "none", so it gets the second question. Each model is tried once to find out. Automatic choice is not the default because it adds 2 to 3 seconds on a CPU.
- **Paid messages do not use the message quota**, and free messages never touch the credit.
- **Keyword search first, no embeddings model.** It needs no download, works with any model server, and handles English and Japanese. Its measured weakness is paraphrased questions.
- **No match means no passages.** A passage must share 30% of the question's terms. The UI says when files were not used, and when an answer cites nothing.
- **PDFs are read by `pdfjs-dist` in a separate process** that cannot write files or start programs, and is killed after 60 seconds. It can still use the network, which Node 22 cannot block. Only the text is kept, and sources name the page.
- **Unreadable is better than wrong.** Letters a PDF gives no meaning for show as �, and a page missing more than 5% counts as unreadable. The user is told how many pages were not read.
- **Chats store references to passages, not their text**, so deleting a file really removes its content. Answers that quoted it remain in the chat.
- **SQLite with `BEGIN IMMEDIATE`** makes check-and-hold atomic across processes on one machine. Running on several machines needs a server database.
- **A repeated request id is never approved again.** The old in-memory `ReservationLedger` returns `ok: true` for an open duplicate, which could dispatch a paid call twice. Do not wire it up; use `server/ledger.mjs`.
- **Unknown paid cost is charged at the ceiling**, never dropped. A charge above the ceiling is recorded and turns paid spending off.
- **A report sentence needs two passes**: its figures must appear in the source (checked by code), then the model must answer yes to "does the text support this?". A one-word answer beat JSON, quoted evidence and examples in our comparison. A second question about only the closest sentences was tried and dropped: no better on the final set. The check reduces errors; it does not remove them.
- **Report sections search by heading first**, then use the file parts the plan picked, then the plan's question. Mixing them gave a small model unrelated passages.
- **Failed answers do not use quota.** Stopped answers with text do.

## Known debt
- Arabic and Hindi PDFs printed from Chromium lack letter information and are refused; OCR would solve this. A PDF whose fonts name the wrong letters is not detected.
- PDF: page headers and footers are kept as text, and vertical Japanese text is not specially handled.
- Reports from a 3B model leave out about half of the true sentences and sometimes confirm wrong ones. Qwen 3.5 4B is much better but slower.
- Stopping a cloud answer costs its highest possible price, because the provider does not report the real use.
- The skill saving is a token estimate, not a measured count. Long chats are cut from the oldest message, not summarised.
- Japanese text was not reviewed by a second person. Other interface languages are not written yet.
- Paraphrased questions often find nothing (see `TEST_REPORT.md`). Follow-ups like "tell me more" search only their own words.
- `src/reservation-ledger.mjs`, `src/v15-usage-meter.js`, `src/model-router.mjs` and `src/v15-policy.js` overlap each other or `server/`. `scripts/*v14*` and `scripts/stage-reviewed-source.py` are obsolete. Remove them with the owner's agreement.
- Sign-in rate limits are in memory, per process. Behind a reverse proxy all clients share one address limit.
- Sign up reveals whether an email is registered; fixing that needs email verification.
- Local reasoning models are asked to answer without reasoning, because Qwen 3.5 spent its whole answer length on it. A model that cannot turn it off can still hit `MAX_ANSWER_TOKENS`. There is no setting yet for harder questions that would gain from it.
