# State — 2026-12-22

Machine-readable version: `PROJECT_STATE.json`. Evidence: `TEST_REPORT.md`.

## Works and was tested
- `server/`: sign up/in, streamed chat with a local model, stop, history, delete, export, weekly and monthly limits, desktop and mobile UI.
- `server/ledger.mjs`: durable, atomic quota and prepaid ledger. Quota is live in the app.

## Built, but not connected to anything
- The money side of the ledger (credits, clawback, platform cap, off switch). No paid provider or payment webhook exists, and paid spending is off by default.
- The routing, profit and benchmark modules in `src/`.

## Not built
RAG, long-term memory, deep research, GitHub and coding agents, files, images, audio, video, web automation, payments, password reset, email verification, account deletion.

## Blocked on the owner
- **V14 source.** The V14/V15 archive has never been in this repository (see `docs/IMPORT_STATUS.md`). `Integrated application checks` fails on purpose until it is imported.
- The "feature detail report" mentioned in the project brief was not received either.

## Decisions
- **`server/` is separate from the V14 paths** (`src/server.js`, `public/`, `package.json`), and neither import script writes to it. V14 can still be imported and compared.
- **Loopback only, for both the web server and the model server.** This is what guarantees no unplanned API bill. Ollama `*-cloud` models are hidden because they run remotely on a metered account.
- **SQLite with `BEGIN IMMEDIATE`** makes check-and-hold atomic across processes on one machine. Running on several machines needs a server database.
- **A repeated request id is never approved again.** The old in-memory `ReservationLedger` returns `ok: true` for an open duplicate, which could dispatch a paid call twice. Do not wire it up; use `server/ledger.mjs`.
- **Unknown paid cost is charged at the ceiling**, never dropped. A charge above the ceiling is recorded and turns paid spending off.
- **Failed answers do not use quota.** Stopped answers with text do.

## Known debt
- `src/reservation-ledger.mjs` and `src/v15-usage-meter.js` overlap `server/ledger.mjs`; `src/model-router.mjs` overlaps `src/v15-policy.js`. Reconcile after the V14 import.
- Sign-in rate limits are in memory, per process. Behind a reverse proxy all clients share one address limit.
- Sign up reveals whether an email is registered; fixing that needs email verification.
- Reasoning models show "Thinking…" while they reason, and can hit `MAX_ANSWER_TOKENS` before answering.
