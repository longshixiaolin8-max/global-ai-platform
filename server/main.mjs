// Start with: node server/main.mjs   (Node 22.16 or newer; npm install adds PDF and scan support)
import {mkdirSync, readFileSync} from 'node:fs';
import {dirname} from 'node:path';
import {openDatabase} from './db.mjs';
import {LocalAI} from './local-ai.mjs';
import {CloudAI} from './cloud-ai.mjs';
import {WebSearch} from './web-search.mjs';
import {ImageAI} from './images.mjs';
import {messagePlans} from './billing.mjs';
import {createApp} from './app.mjs';

const number = (name, fallback) => {
  const value = Number(process.env[name] ?? fallback);
  if (!Number.isSafeInteger(value) || value <= 0) throw new Error(`${name} must be a positive integer`);
  return value;
};

const port = number('PORT', 3000);
const contextTokens = number('CONTEXT_TOKENS', 4096);
const maxAnswerTokens = number('MAX_ANSWER_TOKENS', 1024);
const databasePath = process.env.DATABASE_PATH ?? 'data/platform.sqlite';
mkdirSync(dirname(databasePath), {recursive: true, mode: 0o700});

const db = openDatabase(databasePath);
const ai = new LocalAI({url: process.env.LOCAL_AI_URL ?? 'http://127.0.0.1:11434', maxTokens: maxAnswerTokens});
// Paid AI for paying customers is off unless this file exists; see docs/PAID_AI.md.
const paid = process.env.PAID_CONFIG ? JSON.parse(readFileSync(process.env.PAID_CONFIG, 'utf8')) : null;
const server = createApp({
  db, ai, ...(paid && {cloud: new CloudAI(paid.ai, process.env.PAID_AI_KEY),
    billing: {config: {...paid.billing, plans: paid.plans.paid}, secret: process.env.STRIPE_WEBHOOK_SECRET}, trial: paid.trial, ...(paid.search && {web: new WebSearch(paid.search, process.env.WEB_SEARCH_KEY)}),
    ...(paid.images && {images: new ImageAI(paid.images, process.env.IMAGE_AI_KEY)})}), contextTokens, maxAnswerTokens, publicOrigin: process.env.PUBLIC_ORIGIN || null,
  // For your own computer, or for customers: then the free plan is small and a subscription brings a larger one.
  plans: paid ? messagePlans(paid.plans) : {free: {weeklyUnits: number('WEEKLY_MESSAGES', 200), monthlyUnits: number('MONTHLY_MESSAGES', 600), maxConcurrent: 2}},
});

// Loopback only. To publish it, put an HTTPS reverse proxy in front and set PUBLIC_ORIGIN.
server.listen(port, '127.0.0.1', async () => {
  console.log(`Global AI Platform: http://localhost:${port}`);
  const models = await ai.models();
  console.log(models.length ? `Local models: ${models.join(', ')}` : 'No local model server found. See README.md.');
});

for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, async () => {
  setTimeout(() => process.exit(1), 10_000).unref();
  await server.stopJobs();
  server.close(() => { db.close(); process.exit(0); });
  server.closeIdleConnections();
});
