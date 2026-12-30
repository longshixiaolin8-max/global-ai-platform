# Global AI Platform

An AI workspace that runs on your own computer, with free models.

- **Totals you can trust.** Ask for a sum, a count, an average or the highest value of an Excel or CSV table. The AI only says what to calculate; the app works it out over every row and shows how. Calculations that a model writes in any other answer are worked out again by the app: a wrong result is replaced while a local model writes, or corrected below the answer.
- **Answers from your files.** Ask about your PDF, Word, PowerPoint, Excel and text files, and about scans and photos of pages, and open the exact passage behind an answer. It finds the right place even if you use other words or another language: 24 of 24 in our [test](TEST_REPORT.md), against 3 of 24 with word search alone.
- **Long chats that remember.** When a chat gets too long for the model, your own messages stay available word for word, and older answers are found again when you ask about them.
- **Memory you control.** The AI remembers only the notes you approve. You can read, change and delete every one.
- **No prompt writing needed.** Press **Ask me first** and the AI asks for what is missing, with replies to pick from. [Good practice](docs/METHODS.md) from published guides and research is built in.
- **Reports you can check.** Every sentence is checked against your files. If the AI's wording cannot be confirmed, you get the matching sentence from the file as a quote instead, or it is left out and listed.
- **Skills that take no space until used.** A skill teaches the AI one kind of task. Only the one in use is sent: 96 to 206 tokens instead of 628 for all five built-in skills, 67 to 85% less (estimates). Skills are plain `SKILL.md` files you can write, import and download.
- **Tuned for each model.** The app finds out what a model can do and adapts. Models are recommended by [measured results](docs/MODEL_SELECTION.md), not by name.

The interface is in English and Japanese. Files, questions and reports can be in other languages;
quality depends on the model. It also has accounts, saved history, visible usage limits and data export.

By default the server only talks to a model server on the same machine and makes no paid API calls.
An operator can add [cloud models for paying customers](docs/PAID_AI.md); this has not been used with real payments yet. What is left before real customers: [docs/LAUNCH.md](docs/LAUNCH.md).

## Run it

You need [Node.js](https://nodejs.org) 22.16 or newer and a local model server such as
[Ollama](https://ollama.com). `npm install` adds the PDF reader and the reader for scanned pages (about 165 MB);
without it, text, Word, PowerPoint and Excel files still work.

```bash
ollama pull qwen3.5:4b
```

```bash
ollama pull embeddinggemma
```

```bash
npm install
```

```bash
npm start
```

Open http://localhost:3000 and create an account. The second model is optional: it finds passages by meaning and
needs about 0.7 GB of memory next to the chat model. Without it, search uses words only.

Scanned pages are read in English and Japanese. For another language, add its data with the
[Tesseract code](https://tesseract-ocr.github.io/tessdoc/Data-Files-in-different-versions.html), such as `deu`, `spa`, `chi_sim`, `ara` or `hin`,
and restart. Repeat it after each `npm install`:

```bash
npm install --no-save @tesseract.js-data/deu@1.0.0
```

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `3000` | Port on 127.0.0.1 |
| `DATABASE_PATH` | `data/platform.sqlite` | Accounts, chats and the usage ledger |
| `LOCAL_AI_URL` | `http://127.0.0.1:11434` | Any OpenAI-compatible server on this machine; other hosts are refused |
| `CONTEXT_TOKENS` | `4096` | Context size your model server is set to |
| `MAX_ANSWER_TOKENS` | `1024` | Longest answer |
| `WEEKLY_MESSAGES` / `MONTHLY_MESSAGES` | `200` / `600` | Limits per account on your own computer. With `PAID_CONFIG`, the limits of the plans in that file apply instead |
| `PUBLIC_ORIGIN` | none | Your HTTPS address when behind a reverse proxy; see [docs/PUBLISHING.md](docs/PUBLISHING.md) |
| `PAID_CONFIG`, `PAID_AI_KEY`, `STRIPE_WEBHOOK_SECRET`, `WEB_SEARCH_KEY`, `IMAGE_AI_KEY`, `MAIL_KEY` | none | Cloud models for paying customers; see [docs/PAID_AI.md](docs/PAID_AI.md) |

Copy the whole database, also while the server runs. The copy holds everybody's chats, so keep it as safe as the original, and delete old copies: deleted accounts are still in them.

```bash
node server/operator.mjs backup backups/2027-01-31.sqlite
```

To go back to a copy, stop the server and put the copy in place of the file at `DATABASE_PATH`. Remove the files next to it that end in `-wal` and `-shm`.

## Test it

```bash
npm test
```

The browser check needs Playwright and a running model server:

```bash
npm run test:browser
```

The paid flow, with stand-ins for Stripe and the cloud AI (nothing is paid):

```bash
node server/e2e/paid.mjs
```

How answers look, on desktop and phone, with a stand-in for the model:

```bash
node server/e2e/answers.mjs
```

To measure file search, or how well a model answers from files:

```bash
node server/e2e/search.mjs final
```

```bash
node server/e2e/long-chat.mjs qwen3.5:4b final
```

```bash
node server/e2e/answers.mjs qwen3.5:4b
```

To measure the sentence check and the choice of skills, or to read a real report:

```bash
node server/e2e/claims.mjs qwen3.5:4b final
```

```bash
node server/e2e/skills.mjs qwen3.5:4b final
```

```bash
node server/e2e/skill-effect.mjs qwen3.5:4b results.jsonl 2
```

```bash
node server/e2e/reports.mjs qwen3.5:4b
```

## Where things are

- `server/` – the runnable app. `ledger.mjs` holds quota and prepaid-spend control; `knowledge.mjs` and `embeddings.mjs` search files; `chat-memory.mjs` decides what the model receives in long chats; `memories.mjs` holds the notes for all chats; `prompt.mjs` holds what every model is told first; `dates.mjs` tells it the date and counts days; `languages.mjs` recognises the language of a question; `tables.mjs` calculates over whole tables; `assist.mjs` asks questions back and names skills; `pdf.mjs` and `ocr.mjs` read PDFs and scans in restricted processes; `csv.mjs`, `word.mjs`, `slides.mjs` and `sheets.mjs` read Word, PowerPoint and Excel files with `office.mjs`; `report.mjs` writes and checks reports; `skills.mjs` and `skills/` hold skills; `billing.mjs` and `cloud-ai.mjs` are the optional paid part; `web/i18n.js` holds translations.
- `src/`, `docs/` – V15 policy modules and plans. `server/` uses `src/usage-periods.mjs` and `src/profit-policy.mjs`.
- [STATE.md](STATE.md) – what works, what does not, and what is next. Start here to continue development.
