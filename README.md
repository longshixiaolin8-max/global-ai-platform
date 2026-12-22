# Global AI Platform

An AI workspace that runs on your own computer. The current version is a private chat app
for local models. It can answer from your own PDF and text files and show which passage each answer came from.
It can also write a report from your files: every sentence is checked against its source, and sentences
that cannot be confirmed are left out and listed separately.

The interface is in English and Japanese. Files, questions and reports can be in other languages;
quality depends on the model. It also has accounts, saved history, visible usage limits and data export.

It makes no paid API calls: the server only talks to a model server on the same machine.

## Run it

You need [Node.js](https://nodejs.org) 22.16 or newer and a local model server such as
[Ollama](https://ollama.com). `npm install` adds the PDF reader, the only dependency; without it
everything except PDF files works.

```bash
ollama pull phi4-mini
```

```bash
npm install
```

```bash
npm start
```

Open http://localhost:3000 and create an account.

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `3000` | Port on 127.0.0.1 |
| `DATABASE_PATH` | `data/platform.sqlite` | Accounts, chats and the usage ledger |
| `LOCAL_AI_URL` | `http://127.0.0.1:11434` | Any OpenAI-compatible server on this machine; other hosts are refused |
| `CONTEXT_TOKENS` | `4096` | Context size your model server is set to |
| `MAX_ANSWER_TOKENS` | `1024` | Longest answer |
| `WEEKLY_MESSAGES` / `MONTHLY_MESSAGES` | `200` / `600` | Limits per account |
| `PUBLIC_ORIGIN` | none | Your HTTPS address when behind a reverse proxy |

## Test it

```bash
npm test
```

The browser check needs Playwright and a running model server:

```bash
npm run test:browser
```

To measure how well a model answers from files:

```bash
node server/e2e/answers.mjs phi4-mini
```

To measure the sentence check, or to read a real report:

```bash
node server/e2e/claims.mjs phi4-mini
```

```bash
node server/e2e/reports.mjs phi4-mini
```

## Where things are

- `server/` – the runnable app. `ledger.mjs` holds quota and prepaid-spend control; `knowledge.mjs` searches files; `pdf.mjs` reads PDFs in a restricted process; `report.mjs` writes and checks reports; `web/i18n.js` holds translations.
- `src/`, `docs/` – V15 policy modules and plans. `server/` uses `src/usage-periods.mjs`.
- [STATE.md](STATE.md) – what works, what does not, and what is next. Start here to continue development.
