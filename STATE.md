# State — 2026-12-22 (0.17.0-alpha)

Machine-readable version: `PROJECT_STATE.json`. Evidence: `TEST_REPORT.md`.

**`server/` is the main application** (owner's decision, 2026-12-22). The V14 import is no longer planned.

## Works and was tested
- Accounts: sign up, sign in, delete account.
- Chat with a local model: streaming, stop, history, delete, export, weekly and monthly limits, desktop and mobile UI.
- Files: upload text files, answers with source passages, view the passage, delete.
- `server/ledger.mjs`: durable, atomic quota and prepaid ledger. Quota is live in the app.

## Built, but not connected to anything
- The money side of the ledger. No paid provider or payment webhook exists, and paid spending is off by default.
- The routing, profit and benchmark modules in `src/`.

## Not built
PDF and Word files, long-term memory, deep research, GitHub and coding agents, images, audio, video, web automation, payments, password change and reset, email verification.

## Decisions
- **Loopback only, for both the web server and the model server.** This is what guarantees no unplanned API bill. Ollama `*-cloud` models are hidden because they run remotely on a metered account.
- **Keyword search first, no embeddings model.** It needs no download, works with any model server, and handles English and Japanese. Its measured weakness is paraphrased questions.
- **No match means no passages.** A passage must share 30% of the question's terms. The UI says when files were not used, and when an answer cites nothing.
- **Chats store references to passages, not their text**, so deleting a file really removes its content. Answers that quoted it remain in the chat.
- **SQLite with `BEGIN IMMEDIATE`** makes check-and-hold atomic across processes on one machine. Running on several machines needs a server database.
- **A repeated request id is never approved again.** The old in-memory `ReservationLedger` returns `ok: true` for an open duplicate, which could dispatch a paid call twice. Do not wire it up; use `server/ledger.mjs`.
- **Unknown paid cost is charged at the ceiling**, never dropped. A charge above the ceiling is recorded and turns paid spending off.
- **Failed answers do not use quota.** Stopped answers with text do.

## Known debt
- Paraphrased questions often find nothing (see `TEST_REPORT.md`). Follow-ups like "tell me more" search only their own words.
- `src/reservation-ledger.mjs`, `src/v15-usage-meter.js`, `src/model-router.mjs` and `src/v15-policy.js` overlap each other or `server/`. `scripts/*v14*` and `scripts/stage-reviewed-source.py` are obsolete. Remove them with the owner's agreement.
- Sign-in rate limits are in memory, per process. Behind a reverse proxy all clients share one address limit.
- Sign up reveals whether an email is registered; fixing that needs email verification.
- Reasoning models show "Thinking…" while they reason, and can hit `MAX_ANSWER_TOKENS` before answering.
