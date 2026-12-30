import {createHash, randomUUID} from 'node:crypto';
import {isIP, isIPv6} from 'node:net';
import {createServer} from 'node:http';
import {Readable} from 'node:stream';
import {pipeline} from 'node:stream/promises';
import {emptyWriteAheadFile, tx} from './db.mjs';
import {Billing, freeTrial} from './billing.mjs';
import {BYTES_PER_TOKEN} from './cloud-ai.mjs';
import {paidCalls, reportLimit} from './paid-calls.mjs';
import {createCaller} from './report.mjs';
import {MAX_QUERY, WEB_TOKENS} from './web-search.mjs';
import {Auth} from './auth.mjs';
import {ChatStore, MAX_TITLE} from './chat-store.mjs';
import {Ledger} from './ledger.mjs';
import {readFile as readAddedFile} from './files.mjs';
import {Knowledge, MAX_FILE_BYTES, PASSAGE_TOKENS, preparePages, questionWithPassages} from './knowledge.mjs';
import {Embeddings} from './embeddings.mjs';
import {isPdf, MAX_PDF_BYTES, readPdf} from './pdf.mjs';
import {hasTables, rowsOf} from './sheets.mjs';
import {chatWithResults} from './calculator.mjs';
import {untilStopped} from './stopped.mjs';
import {RunningAnswers} from './running-answers.mjs';
import {onlyRest, restMessages, restTokens, writeRest} from './rest.mjs';
import {needsNoSearch} from './needs-no-search.mjs';
import {MAX_FOUND, PassageFinder} from './passage-finder.mjs';
import {SentChats} from './sent-chats.mjs';
import {calculateFor, CALCULATORS, MAX_RESULT_TOKENS, resultText, withResult} from './tables.mjs';
import {MAX_OFFICE_BYTES} from './office.mjs';
import {isPicture} from './ocr.mjs';
import {SYSTEM_PROMPT} from './prompt.mjs';
import {withLanguage} from './languages.mjs';
import {datedTexts, dateNotes, todayIn, todayLine, withDates} from './dates.mjs';
import {wrongWeekdays} from './weekdays.mjs';
import {OcrJobs} from './ocr-jobs.mjs';
import {ReportJobs} from './report-jobs.mjs';
import {Pictures} from './pictures.mjs';
import {storedZip, zipSize} from './stored-zip.mjs';
import {chooseSkill, formatSkill, parseSkill, Skills, CHOICE_TOKENS, longestChoice} from './skills.mjs';
import {buildContext, ChatMemory} from './chat-memory.mjs';
import {askBack, assistLimit, describeSkill} from './assist.mjs';
import {checkPrompt} from './second-opinion.mjs';
import {ModelPrices} from './model-prices.mjs';
import {projectPrompt, Projects} from './projects.mjs';
import {Schedules, within} from './schedules.mjs';
import {MAX_MEMORY_TOKENS, Memories, suggestMemory, longestSuggestion} from './memories.mjs';
import {estimateTokens} from './local-ai.mjs';
import {citedSources} from './web/markdown.js';
import {legalPages} from './legal.mjs';
import {letter} from './mail.mjs';
import {sendJson, sendPieces, sendWebFile, textSender} from './web-files.mjs';

const MAX_BODY_BYTES = 128 * 1024;
const LANGUAGE_TOKENS = 15;
const STAYS_LOADED_MS = 4 * 60_000; // Ollama takes a model out of memory after five idle minutes
const PASSAGE_PROMPT_TOKENS = 150; // wording and [n] labels added by questionWithPassages
const SEARCH_KEPT_MS = 10 * 60_000;
const FOUND_TOKENS = MAX_FOUND * (PASSAGE_TOKENS + 25); // room for the passages a cloud model finds in the files
const REFUSED = {duplicate_request: 409, insufficient_credit: 402, paid_usage_disabled: 503, platform_limit: 503}; // others: 429
const COOKIE = 'gap_session';
const HISTORY = 50; // entries of the list of credit in the app; the export has all
const TRIALS_PER_ADDRESS = 5; // a day; a family or an office may share one address
const MIN_PAID_INPUT = 3000; // tokens; about what the models on the server's computer get
// Best first by our own measurements (docs/MODEL_SELECTION.md). Only decides which installed model is
// selected until the user picks one.
const MEASURED_MODELS = ['qwen3.5:4b', 'gemma3:4b', 'llama3.2:3b'];
const localChooser = localModels => MEASURED_MODELS.find(id => localModels.includes(id)) ?? null;
const SECURITY_HEADERS = {
  'content-security-policy': "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; " +
    "connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer',
  'cross-origin-opener-policy': 'same-origin', 'cross-origin-resource-policy': 'same-origin',
  'cache-control': 'no-store',
};

class HttpError extends Error {
  constructor(status, reason, extra = {}) { super(reason); Object.assign(this, {status, reason, extra}); }
}

/**
 * plans: {free: {weeklyUnits, monthlyUnits, maxConcurrent}, <id of a paid plan>: {...}}; ai: LocalAI-compatible client.
 * cloud: CloudAI, and billing: {config, secret}. Both or neither: paid AI is only for paying customers,
 * and with trial: {creditCents, profitShareBps} for the first few messages of new accounts. web: WebSearch, for answers of cloud models.
 * images: ImageAI, for pictures. service: who sells the service, see legal.mjs; without it there are no terms to accept. mailer: Mailer, for letters.
 */
export function createApp({db, ai, cloud = null, web = null, images = null, billing: billingOptions = null, trial: trialOptions = null, service = null, mailer = null, plans, ocr = {}, contextTokens = 4096, maxAnswerTokens = 1024,
  requestTimeoutMs = 300_000, reportTimeoutMs = 3_600_000, reportFindMs, choiceTimeoutMs = 15_000, temporaryMs = 24 * 3_600_000, scheduleMs = 30_000, bodyTimeoutMs = 30_000, eraseMs = 60_000, cacheMs = 300_000, publicOrigin = null, authLimit = 30, log = console.error}) {
  const auth = new Auth(db), chats = new ChatStore(db), ledger = new Ledger(db), knowledge = new Knowledge(db), skills = new Skills(db), memories = new Memories(db), modelPrices = new ModelPrices(db), projects = new Projects(db);
  if (Boolean(cloud) !== Boolean(billingOptions)) throw new Error('Paid AI needs both a cloud provider and billing');
  if (images && !billingOptions) throw new Error('Pictures need billing');
  const billing = billingOptions && new Billing({db, ledger, log, ...billingOptions});
  // Nobody can be charged real money by a seller who is not named, or who cannot be found under an address of their own.
  if (billing && !billingOptions.config.testMode && !(service && publicOrigin)) throw new Error('Real payments need the "service" settings and PUBLIC_ORIGIN, see docs/LAUNCH.md');
  if (mailer && !publicOrigin) throw new Error('Letters need PUBLIC_ORIGIN for their links');
  const legal = legalPages(service, {plans: billing?.plans ?? [], topUp: billingOptions?.config.topUp ?? null}), termsDate = service?.termsDate ?? null;
  const trial = billing && freeTrial(trialOptions, cloud, billingOptions.config);
  for (const {id, name} of billing ? cloud.models() : []) {
    const highest = cloud.highestCost(cloud.model(id)), percent = Math.round(100 * highest / billing.plans[0].creditMicroUsd);
    if (percent > 10) log(`${name}: one message can hold up to $${(highest / 1e6).toFixed(2)} of credit, ${percent}% of what the smallest plan brings a month. Set a lower contextTokens for it.`);
  }
  const unseenAnswers = new Set(); // stopped cloud answers whose real cost is not known yet: {stop, done}
  const answers = new RunningAnswers();
  // The last help before a message of each account: {id, at, stop, ended, outcome}. It is kept for a while, for a page that lost the connection.
  const helping = new Map(), HELP_KEPT_MS = 10 * 60_000;
  const receiving = new Map(); // how many files an account is sending
  const busy = new Set(), suggesting = new Set(), lastUsed = new Map();
  const searches = new Map(); // what the web search of a person found whose answer then failed: {key, results, at}
  const sent = new SentChats(cacheMs), sentFiles = new SentChats(cacheMs), finder = new PassageFinder(knowledge);
  const embeddings = new Embeddings({db, ai, log, busy: () => busy.size > 0});
  embeddings.start(); // files added before the search model was installed
  const scans = new OcrJobs({db, knowledge, log, onText: () => embeddings.start(), ...ocr});
  scans.start(); // pages that were waiting when the server stopped
  const memory = new ChatMemory({db, embeddings, log});
  const forget = () => chats.forget(Date.now() - temporaryMs, id => busy.has(id));
  forget(); // those that were left while the server was off
  const forgetting = setInterval(() => { try { forget(); } catch (error) { log(error); } }, Math.min(temporaryMs, 10 * 60_000)).unref();
  // So deleted texts are gone from the disk within about a minute; all the files of a large account take some minutes.
  const clearIndex = () => { knowledge.clearIndex().catch(log); };
  clearIndex(); // what was left when the server stopped
  const erasing = setInterval(() => { clearIndex(); try { emptyWriteAheadFile(db); } catch (error) { log(error); } }, eraseMs).unref();
  const limiter = createLimiter(15 * 60_000), trialLimiter = createLimiter(24 * 3_600_000), mailLimiter = createLimiter(3_600_000);
  const inputTokens = contextTokens - maxAnswerTokens;
  if (inputTokens < 256) throw new Error('contextTokens must exceed maxAnswerTokens by at least 256');
  const reports = new ReportJobs({db, ai, cloud, ledger, knowledge, embeddings, finder, findMs: reportFindMs, timeoutMs: reportTimeoutMs, maxInputTokens: inputTokens, log});
  const pictures = images && new Pictures({db, images, ledger, log});
  const publicUrl = publicOrigin ? new URL(publicOrigin) : null;
  const schedules = new Schedules({db, run: runTask, log});
  schedules.start(scheduleMs);

  const server = createServer(async (req, res) => {
    for (const [name, value] of Object.entries(SECURITY_HEADERS)) res.setHeader(name, value);
    // Nobody may keep the server waiting for the rest of a request. Only a file may take long, and only while more of it arrives.
    let waiting;
    req.expectWithin = ms => { clearTimeout(waiting); waiting = setTimeout(() => { if (!req.complete) req.destroy(); }, ms); };
    req.expectWithin(bodyTimeoutMs);
    req.on('close', () => clearTimeout(waiting));
    try {
      await route(req, res);
    } catch (error) {
      if (!(error instanceof HttpError)) log(error);
      const known = error instanceof HttpError ? error : new HttpError(500, 'internal_error');
      if (res.headersSent) res.destroy();
      else send(res, known.status, {error: known.reason, ...known.extra});
    }
  });
  server.requestTimeout = 20 * 60_000; // the largest file over a slow line; for all else see expectWithin

  /** A file may take minutes over a slow line. Each is held in memory, so an account sends only a few at a time. */
  async function receiveFile(user, req, limit) {
    const now = receiving.get(user.id) ?? 0;
    if (now >= 3) throw new HttpError(429, 'too_many_uploads');
    receiving.set(user.id, now + 1);
    const more = () => req.expectWithin(2 * bodyTimeoutMs);
    req.on('data', more);
    try { return await readBody(req, limit); }
    finally {
      if (receiving.get(user.id) > 1) receiving.set(user.id, receiving.get(user.id) - 1); else receiving.delete(user.id);
    }
  }

  function planOf(user) {
    const plan = plans[billing?.plan(user.id)?.id] ?? plans[user.plan];
    if (!plan) throw new Error('User has an unknown plan');
    return plan;
  }

  function origins() {
    const {port} = server.address();
    return [`http://127.0.0.1:${port}`, `http://localhost:${port}`, ...(publicUrl ? [publicUrl.origin] : [])];
  }

  async function route(req, res) {
    const allowed = origins();
    // Exact Host match stops DNS rebinding from reaching this loopback server.
    if (!allowed.some(o => new URL(o).host === req.headers.host)) throw new HttpError(421, 'unknown_host');
    const {pathname, searchParams} = new URL(req.url, 'http://internal');
    const key = `${req.method} ${pathname}`;
    if (sendWebFile(req, res, pathname, searchParams.get('v'))) return;
    if (req.method === 'GET' && legal.has(pathname)) {
      res.writeHead(200, {'content-type': 'text/html; charset=utf-8'});
      return res.end(legal.get(pathname));
    }
    if (key === 'GET /healthz') return send(res, 200, {ok: true});
    if (billing && key === 'POST /api/webhooks/stripe') { // proven by its signature, not by an origin or session
      const status = billing.receive(req.headers['stripe-signature'], await readBody(req, 512 * 1024));
      return send(res, status, {ok: status === 200});
    }
    if (req.method !== 'GET' && !allowed.includes(req.headers.origin)) throw new HttpError(403, 'bad_origin');

    if (key === 'POST /api/register' || key === 'POST /api/login') {
      if (!limiter(`ip:${clientAddress(req)}`, authLimit)) throw new HttpError(429, 'too_many_attempts');
      const {email, password, terms, language} = await readJson(req);
      if (key === 'POST /api/login') {
        if (!limiter(`email:${String(email).trim().toLowerCase().slice(0, 254)}`, 10))
          throw new HttpError(429, 'too_many_attempts');
        const userId = await auth.login(email, password);
        if (!userId) throw new HttpError(401, 'invalid_credentials');
        return startSession(req, res, userId, 200);
      }
      if (termsDate && terms !== termsDate) throw new HttpError(400, 'terms_required');
      const result = await auth.register(email, password, Date.now(), termsDate);
      if (!result.ok) throw new HttpError(result.reason === 'email_taken' ? 409 : 400, result.reason);
      if (mailer) sendLetter(auth.account(result.userId), 'confirm', language).catch(log); // nobody waits for the mail service to sign up
      return startSession(req, res, result.userId, 201);
    }

    if (mailer && (key === 'POST /api/forgot' || key === 'POST /api/confirm' || key === 'POST /api/reset')) {
      const {email, token, newPassword, language} = await readJson(req);
      if (!limiter(`ip:${clientAddress(req)}`, authLimit)) throw new HttpError(429, 'too_many_attempts');
      if (key === 'POST /api/forgot') {
        // Answered first: neither the answer nor its speed says whether the address has an account.
        send(res, 202, {ok: true});
        return void setImmediate(async () => {
          try {
            const known = auth.byEmail(email);
            if (known && mailLimiter(`reset:${known.id}`, 3)) await sendLetter(known, 'reset', language);
          } catch (error) { log(error); }
        });
      }
      if (key === 'POST /api/confirm') {
        if (!auth.confirm(token)) throw new HttpError(410, 'link_expired');
        return send(res, 200, {ok: true});
      }
      const result = await auth.resetByMail(token, newPassword);
      if (!result.ok) throw new HttpError(result.reason === 'invalid_password' ? 400 : 410, result.reason);
      return startSession(req, res, result.userId, 200);
    }
    if (key === 'POST /api/recover') {
      const {email, code, newPassword} = await readJson(req);
      if (!limiter(`ip:${clientAddress(req)}`, authLimit) || !limiter(`recover:${String(email).trim().toLowerCase().slice(0, 254)}`, 10))
        throw new HttpError(429, 'too_many_attempts');
      const result = await auth.recover(email, code, newPassword);
      if (!result.ok) throw new HttpError(result.reason === 'invalid_password' ? 400 : 401, result.reason);
      return startSession(req, res, result.userId, 200);
    }

    // What a visitor is told before there is an account. Nothing is named that could not be had right now.
    if (key === 'GET /api/welcome') {
      const free = billing ? ledger.room() : 0, plans = billing ? billing.plans.filter(p => p.creditMicroUsd <= free) : [];
      return send(res, 200, {terms: termsDate, contact: service?.email ?? null, mail: Boolean(mailer), trialMessages: trialState('', 0)?.messages ?? 0, fromCents: plans.length ? Math.min(...plans.map(p => p.priceCents)) : null});
    }

    const token = readCookie(req);
    const user = auth.user(token);
    if (!user) throw new HttpError(pathname.startsWith('/api/') ? 401 : 404,
      pathname.startsWith('/api/') ? 'unauthenticated' : 'not_found');
    const plan = planOf(user);
    // Opening the page and asking for something count as use. What a page left open fetches by itself does not.
    const longer = key === 'GET /api/me' || req.method === 'POST' ? auth.extendSession(token) : null;
    if (longer) res.setHeader('set-cookie', cookie(req, token, longer.maxAgeSeconds));

    if (key === 'POST /api/logout') {
      auth.logout(token);
      res.setHeader('set-cookie', cookie(req, '', 0));
      return send(res, 200, {ok: true});
    }
    if (key === 'GET /api/me') {
      const {terms, confirmed} = auth.standing(user.id);
      // newTerms: the date of terms this person has not accepted yet.
      return send(res, 200, {email: user.email, plan: user.plan, hasRecoveryCode: auth.hasRecoveryCode(user.id), contact: service?.email ?? null,
        newTerms: termsDate && terms !== termsDate ? termsDate : null, unconfirmed: Boolean(mailer) && !confirmed});
    }
    if (termsDate && key === 'POST /api/me/terms') {
      if ((await readJson(req)).terms !== termsDate) throw new HttpError(409, 'terms_required');
      auth.acceptTerms(user.id, termsDate);
      return send(res, 200, {ok: true});
    }
    if (mailer && key === 'POST /api/me/confirm') {
      if (auth.standing(user.id).confirmed) return send(res, 200, {ok: true});
      if (!mailLimiter(`confirm:${user.id}`, 3)) throw new HttpError(429, 'too_many_letters');
      try { await sendLetter(user, 'confirm', (await readJson(req)).language); } catch (error) { log(error); throw new HttpError(502, 'mail_failed'); }
      return send(res, 200, {ok: true});
    }
    if (pathname === '/api/me/sessions' && ['GET', 'DELETE'].includes(req.method)) {
      if (req.method === 'DELETE') auth.logoutOthers(user.id, token);
      return send(res, 200, {others: auth.otherSessions(user.id, token)});
    }
    if (key === 'POST /api/me/recovery') {
      if (!limiter(`email:${user.email}`, 10)) throw new HttpError(429, 'too_many_attempts');
      const code = await auth.createRecoveryCode(user.id, (await readJson(req)).password);
      if (!code) throw new HttpError(403, 'wrong_password');
      return send(res, 201, {code});
    }
    if (key === 'POST /api/me/password') {
      if (!limiter(`email:${user.email}`, 10)) throw new HttpError(429, 'too_many_attempts');
      const {password, newPassword} = await readJson(req);
      const result = await auth.changePassword(user.id, password, newPassword);
      if (!result.ok) throw new HttpError(result.reason === 'wrong_password' ? 403 : 400, result.reason);
      return startSession(req, res, user.id, 200);
    }
    if (key === 'DELETE /api/me') {
      if (!limiter(`email:${user.email}`, 10)) throw new HttpError(429, 'too_many_attempts');
      const {password, subscriptionCancelled} = await readJson(req);
      // Stripe would go on charging, and without the account nobody could use what is paid.
      if (billing?.subscription(user.id) === 'running' && subscriptionCancelled !== true) throw new HttpError(409, 'subscription_running');
      if ([...busy].some(id => chats.get(user.id, id))) throw new HttpError(409, 'conversation_busy');
      if (!await auth.checkPassword(user.id, password)) throw new HttpError(403, 'wrong_password');
      await Promise.all([reports.stopFor(user.id), pictures?.stopFor(user.id), stopHelp(user.id)]);
      await auth.deleteAccount(user.id);
      scans.prune();
      clearIndex();
      res.setHeader('set-cookie', cookie(req, '', 0));
      return send(res, 200, {ok: true});
    }
    if (key === 'GET /api/usage') return send(res, 200, ledger.usage(user.id, plan));
    if (key === 'GET /api/models') {
      const models = await ai.models();
      return send(res, 200, {models, preferred: MEASURED_MODELS.find(id => models.includes(id)) ?? null,
        cloud: cloud && ledger.spendControl().paidEnabled ? cloud.models().map(m => {
          const settings = cloud.model(m.id);
          return {...m, inputUsdPerMillion: settings.inputUsdPerMillion, ...(settings.reports === true && {reportLimitMicroUsd: reportLimit(settings)})};
        }) : [], webSearch: cloud && web && {costMicroUsd: web.costMicroUsd},
        // The most that questions before the work, or a name for a skill, cost without a local model; null: not possible.
        assistMicroUsd: helperOn() ? assistMost(cloud.helper()) : null,
        suggestMicroUsd: helperOn() ? cloud.maxCost(cloud.helper(), longestSuggestion(), 16) : null});
    }
    if (key === 'GET /api/billing') return send(res, 200, billing ? billingState(user.id) : {available: false});
    if (key === 'GET /api/billing/history') {
      const entries = ledger.history(user.id, HISTORY + 1);
      return send(res, 200, {entries: entries.slice(0, HISTORY), more: entries.length > HISTORY});
    }
    if (key === 'GET /api/export') {
      res.setHeader('content-disposition', 'attachment; filename="global-ai-platform-export.json"');
      return sendPieces(req, res, {exportedAt: new Date().toISOString(), email: user.email, projects: projects.list(user.id), conversations: () => chats.export(user.id),
        files: () => knowledge.export(user.id), reports: () => reports.export(user.id), skills: skills.export(user.id), memories: memories.export(user.id),
        memorySettings: memories.settings(user.id), tasks: schedules.list(user.id), ...(pictures && {pictures: pictures.list(user.id).pictures}), credit: ledger.history(user.id)}).catch(error => { if (error.code !== 'ERR_STREAM_PREMATURE_CLOSE') log(error); }); // that is a person who stopped it
    }
    // Chats, files and reports are asked for and added by project: ?project=<id>, or none.
    const project = searchParams.get('project') || null;
    if (project && !projects.has(user.id, project)) throw new HttpError(404, 'project_not_found');
    if (key === 'GET /api/projects') return send(res, 200, {projects: projects.list(user.id), full: projects.full(user.id)});
    const named = /^\/api\/projects\/([0-9a-f-]{36})$/.exec(pathname);
    if (key === 'POST /api/projects' || (named && ['PUT', 'DELETE'].includes(req.method))) {
      const result = req.method === 'DELETE' ? projects.remove(user.id, named[1]) : projects.save(user.id, await readJson(req), named?.[1]);
      if (!result.ok) throw new HttpError({project_not_found: 404, project_exists: 409, project_busy: 409, too_many_projects: 409}[result.reason] ?? 400, result.reason);
      return send(res, named ? 200 : 201, result);
    }
    const moveTo = (kind, id, to) => {
      if (to !== null && typeof to !== 'string') throw new HttpError(400, 'invalid_request');
      if (!projects.move(user.id, kind, id, to)) throw new HttpError(404, to && !projects.has(user.id, to) ? 'project_not_found' : 'not_found');
    };

    // Tasks that run at a set time. Asking for the price first shows the customer the limit that is then agreed to.
    if (key === 'GET /api/tasks') return send(res, 200, {tasks: schedules.list(user.id), full: schedules.full(user.id)});
    if (key === 'POST /api/tasks' || key === 'POST /api/tasks/price') {
      const task = await readJson(req), reason = schedules.problem(task), paid = cloud?.model(task.model);
      if (reason) throw new HttpError(reason === 'message_too_long' ? 413 : 400, reason);
      // Not from the free trial, which is for trying the app and would be used up unseen.
      if (billing && !billing.isCustomer(user.id)) throw new HttpError(402, 'tasks_need_plan');
      if (!paid && !(await ai.models()).includes(task.model)) throw new HttpError(503, 'model_unavailable');
      if (task.useWeb && !(web && paid)) throw new HttpError(400, 'web_unavailable');
      const limitMicroUsd = taskLimit(user.id, task, project);
      if (key.endsWith('price')) return send(res, 200, {limitMicroUsd});
      if (task.limitMicroUsd !== limitMicroUsd) throw new HttpError(409, 'price_changed', {limitMicroUsd});
      const result = schedules.add(user.id, task, limitMicroUsd, project);
      if (!result.ok) throw new HttpError({invalid_request: 400, task_not_found: 404}[result.reason] ?? 409, result.reason);
      return send(res, 201, result);
    }
    const task = /^\/api\/tasks\/([0-9a-f-]{36})$/.exec(pathname);
    if (task && ['PUT', 'DELETE'].includes(req.method)) {
      const paused = req.method === 'PUT' && (await readJson(req)).paused;
      if (req.method === 'PUT' && typeof paused !== 'boolean') throw new HttpError(400, 'invalid_request');
      if (!(req.method === 'PUT' ? schedules.pause(user.id, task[1], paused) : schedules.remove(user.id, task[1]))) throw new HttpError(404, 'not_found');
      return send(res, 200, {ok: true});
    }

    // The newest of a list, and whether there are more: ?count=
    const newest = (name, list) => {
      const count = Number(searchParams.get('count') ?? 200);
      if (!Number.isInteger(count) || count < 1 || count > 1e6) throw new HttpError(400, 'invalid_request');
      const found = list(count + 1);
      return send(res, 200, {[name]: found.slice(0, count), more: found.length > count});
    };
    if (key === 'GET /api/conversations') return newest('conversations', count => chats.list(user.id, project, count));
    if (key === 'POST /api/conversations') return send(res, 201, chats.create(user.id, {project, temporary: searchParams.get('temporary') === '1'}));
    // POST keeps the words out of addresses, which servers and browsers like to log.
    if (key === 'POST /api/conversations/search') {
      const {query} = await readJson(req);
      if (typeof query !== 'string' || !query.trim() || query.length > 200) throw new HttpError(400, 'invalid_query');
      if (!limiter(`search:${user.id}`, 600)) throw new HttpError(429, 'too_many_attempts');
      return send(res, 200, {...await chats.search(user.id, query), ...await reports.search(user.id, query)});
    }

    if (key === 'GET /api/skills') {
      const list = skills.list(user.id), free = localChooser(await ai.models()), helper = cloud?.helper();
      return send(res, 200, {skills: list.map(s => ({...s, tokens: estimateTokens(s.instructions)})), full: skills.full(user.id),
        // The most an automatic choice costs next to a cloud answer; null: there is none.
        choiceMicroUsd: free ? 0 : helper ? cloud.maxCost(helper, longestChoice(list), CHOICE_TOKENS) : null});
    }
    const skill = /^\/api\/skills\/([\w-]{1,64})(\.md)?$/.exec(pathname);
    if (key === 'POST /api/skills' || (skill && !skill[2] && req.method === 'PUT')) {
      const body = await readJson(req);
      const given = typeof body.markdown === 'string' ? parseSkill(body.markdown) : body;
      const result = given ? skills.save(user.id, given, skill?.[1] ?? null) : {ok: false, reason: 'not_a_skill_file'};
      if (!result.ok) throw new HttpError({skill_exists: 409, not_found: 404}[result.reason] ?? 400, result.reason);
      return send(res, skill ? 200 : 201, result);
    }
    if (skill?.[2] && req.method === 'GET') {
      const found = skills.get(user.id, skill[1]);
      if (!found) throw new HttpError(404, 'not_found');
      res.writeHead(200, {'content-type': 'text/markdown; charset=utf-8', 'content-disposition': 'attachment; filename="SKILL.md"'});
      return res.end(formatSkill(found));
    }
    if (skill && !skill[2] && req.method === 'DELETE') {
      if (!skills.remove(user.id, skill[1])) throw new HttpError(404, 'not_found');
      return send(res, 200, {ok: true});
    }

    if (key === 'POST /api/assist/questions' || key === 'POST /api/assist/skill') return assist(req, res, user, plan, project, pathname.endsWith('/skill'));
    const help = /^\/api\/assist\/([\w-]{8,100})$/.exec(pathname);
    if (help && req.method === 'DELETE') {
      const job = helping.get(user.id);
      if (job?.id === help[1]) job.stop.abort();
      return send(res, 200, {ok: true});
    }

    if (key === 'GET /api/memories') return send(res, 200, {memories: memories.list(user.id),
      usedTokens: memories.usedTokens(user.id), maxTokens: MAX_MEMORY_TOKENS, ...memories.settings(user.id)});
    if (key === 'PUT /api/memories/settings') {
      const settings = memories.change(user.id, await readJson(req));
      if (!settings) throw new HttpError(400, 'invalid_request');
      return send(res, 200, settings);
    }
    if (key === 'POST /api/memories/suggest') return suggest(req, res, user, plan);
    const note = /^\/api\/memories\/([0-9a-f-]{36})$/.exec(pathname);
    if (key === 'POST /api/memories' || (note && req.method === 'PUT')) {
      const result = memories.save(user.id, (await readJson(req)).text, note?.[1] ?? null);
      if (!result.ok) throw new HttpError({not_found: 404, memory_full: 409}[result.reason] ?? 400, result.reason);
      return send(res, note ? 200 : 201, result);
    }
    if (note && req.method === 'DELETE') {
      if (!memories.remove(user.id, note[1])) throw new HttpError(404, 'not_found');
      return send(res, 200, {ok: true});
    }

    if (key === 'GET /api/files') {
      const helper = helperOn() && !(await ai.models()).length ? cloud.helper() : null, files = withScans(user.id, project);
      const writers = cloud && ledger.spendControl().paidEnabled ? cloud.models().map(m => m.id).filter(id => cloud.model(id).reports === true) : [];
      const limits = reports.limits(user.id, project, files.reduce((n, f) => n + f.characters, 0), writers.map(id => cloud.model(id)));
      return send(res, 200, {files, reportLimits: Object.fromEntries(writers.map((id, i) => [id, limits[i]])), meaning: await embeddings.status(user.id),
        findMicroUsd: helper && await finder.most(user.id, (messages, maxTokens) => cloud.maxCost(helper, cloud.asksForCache(helper) ? messages : messages.map(({cache, ...m}) => m), maxTokens), project)});
    }
    if (key === 'POST /api/files') {
      const name = searchParams.get('name');
      const bytes = await receiveFile(user, req, /\.pdf$/i.test(name ?? '') ? MAX_PDF_BYTES : /\.(?:do[ct][xm]?|p[po][ts][xm]?|xl[st][xmb]?|png|jpe?g)$/i.test(name ?? '') ? MAX_OFFICE_BYTES : MAX_FILE_BYTES);
      const digest = createHash('sha256').update(`${name}\0`).update(bytes).digest('base64url');
      const here = () => new HttpError(409, knowledge.list(user.id, project).some(f => f.name === name?.trim()) ? 'file_exists' : 'file_elsewhere', {same: knowledge.hasSent(user.id, digest)});
      if (knowledge.hasSent(user.id, digest)) throw here();
      const result = isPdf(name, bytes) ? await addPdf(res, token, user, name, bytes)
        : isPicture(bytes) ? store(user, name && knowledge.freeName(user.id, name), [''], bytes)
        : knowledge.keep(user.id, name, await whileThere(res, token, signal => readAddedFile(name, {bytes}, {signal})));
      if (result.ok && project) projects.move(user.id, 'documents', result.id, project); // if it was deleted meanwhile, the file is in none
      if (result.ok) knowledge.noteSent(result.id, digest);
      if (result.reason === 'file_exists') throw here();
      if (!result.ok) throw new HttpError({server_busy: 503, pdf_not_installed: 503, too_many_scans: 429}[result.reason] ?? 400, result.reason);
      embeddings.start();
      scans.start();
      return send(res, 201, result);
    }
    const file = /^\/api\/files\/([0-9a-f-]{36})(?:\/passages\/(\d{1,7}))?$/.exec(pathname);
    if (file?.[2] && req.method === 'GET') {
      const passage = knowledge.passage(user.id, file[1], Number(file[2]));
      if (!passage) throw new HttpError(404, 'not_found');
      return send(res, 200, passage);
    }
    if (file && !file[2] && req.method === 'PUT') {
      moveTo('documents', file[1], (await readJson(req)).project);
      return send(res, 200, {ok: true});
    }
    if (file && !file[2] && req.method === 'DELETE') {
      if (!knowledge.remove(user.id, file[1])) throw new HttpError(404, 'not_found');
      scans.prune();
      clearIndex();
      return send(res, 200, {ok: true});
    }

    if (key === 'POST /api/models/ready') {
      const {model} = await readJson(req);
      if (!(await ai.models()).includes(model)) throw new HttpError(503, 'model_unavailable');
      getReady(model);
      return send(res, 202, {ok: true});
    }
    if (key === 'POST /api/models/price-read') {
      const {model} = await readJson(req), settings = cloud?.model(model);
      if (!settings) throw new HttpError(503, 'model_unavailable');
      modelPrices.read(user.id, model, settings);
      return send(res, 200, {ok: true});
    }
    if (key === 'GET /api/reports') return newest('reports', count => reports.list(user.id, project, count));
    if (key === 'POST /api/reports') {
      const {topic, model, timeZone = 'UTC', id, limitMicroUsd} = await readJson(req);
      if (limitMicroUsd !== undefined && !Number.isSafeInteger(limitMicroUsd)) throw new HttpError(400, 'invalid_request');
      if (typeof timeZone !== 'string' || timeZone.length > 100) throw new HttpError(400, 'invalid_request');
      if (typeof topic !== 'string' || !topic.trim()) throw new HttpError(400, 'empty_message');
      if (estimateTokens(topic) > 500) throw new HttpError(413, 'message_too_long');
      const paid = cloud?.model(model) ?? null;
      if (paid ? paid.reports !== true : !(await ai.models()).includes(model)) throw new HttpError(503, 'model_unavailable');
      if (paid) startTrial(req, user.id);
      const started = reports.start(user, plan, {topic: topic.trim(), model, paid, helper: paid && helperFor(await ai.models(), model), today: todayIn(timeZone), id, project, shownMicroUsd: limitMicroUsd});
      if (!started.ok) throw new HttpError(['no_files', 'invalid_request'].includes(started.reason) ? 400 : ['report_running', 'cost_changed'].includes(started.reason) ? 409 : REFUSED[started.reason] ?? 429,
        started.reason, started.resetsAt ? {resetsAt: started.resetsAt} : {});
      return send(res, 201, started);
    }
    const report = /^\/api\/reports\/([0-9a-f-]{36})(\.md)?$/.exec(pathname);
    if (report && req.method === 'GET') {
      const found = report[2] ? reports.markdown(user.id, report[1]) : reports.get(user.id, report[1]);
      if (!found) throw new HttpError(404, 'not_found');
      if (!report[2]) return send(res, 200, found);
      res.writeHead(200, {'content-type': 'text/markdown; charset=utf-8', 'content-disposition': 'attachment; filename="report.md"'});
      return res.end(found);
    }
    if (report && !report[2] && req.method === 'DELETE') {
      if (!await reports.remove(user.id, report[1])) throw new HttpError(404, 'not_found');
      return send(res, 200, {ok: true});
    }

    if (key === 'GET /api/pictures') return send(res, 200, pictures ? {available: true, name: images.name, isCustomer: billing.isCustomer(user.id),
      perPictureMicroUsd: images.perPictureMicroUsd, perByteMicroUsd: images.perByteMicroUsd, ...pictures.list(user.id)} : {available: false});
    if (pictures && key === 'POST /api/pictures') {
      const wanted = await readJson(req);
      // Not from the free trial: anybody can open an account, and the provider holds the whole service responsible.
      if (!billing.isCustomer(user.id)) throw new HttpError(402, 'pictures_need_plan');
      const {ok, id, reason, maxCostMicroUsd} = pictures.start(user, plan, wanted);
      if (!ok) throw new HttpError({empty_message: 400, invalid_request: 400, picture_running: 409, pictures_full: 409}[reason] ?? REFUSED[reason] ?? 429, reason,
        reason === 'insufficient_credit' ? {maxCostMicroUsd, balanceMicroUsd: ledger.balance(user.id).availableMicroUsd} : {});
      return send(res, 201, {id});
    }
    if (pictures && key === 'GET /api/pictures.zip') {
      const files = pictures.files(user.id);
      if (!files.length) throw new HttpError(404, 'not_found');
      if (!limiter(`zip:${user.id}`, 20)) throw new HttpError(429, 'too_many_attempts');
      res.writeHead(200, {'content-type': 'application/zip', 'content-length': zipSize(files), 'content-disposition': 'attachment; filename="global-ai-platform-pictures.zip"'});
      // One picture after the other, as fast as they are taken. If one is deleted meanwhile, the connection ends and the browser reports it.
      return pipeline(Readable.from(storedZip(files, ({id}) => pictures.get(user.id, id)?.data), {highWaterMark: 1}), res).catch(() => {});
    }
    const picture = pictures && /^\/api\/pictures\/([0-9a-f-]{36})$/.exec(pathname);
    if (picture && req.method === 'GET') {
      const found = pictures.get(user.id, picture[1]), etag = `"${picture[1]}"`;
      if (!found) throw new HttpError(404, 'not_found');
      // The browser may keep it but has to ask each time, so that nobody sees it after signing out.
      const headers = {'cache-control': 'private, no-cache', etag};
      if (req.headers['if-none-match'] === etag) { res.writeHead(304, headers); return res.end(); }
      res.writeHead(200, {...headers, 'content-type': found.type, 'content-length': found.data.length});
      return res.end(found.data);
    }
    if (picture && req.method === 'DELETE') {
      const removed = pictures.remove(user.id, picture[1]);
      if (!removed) throw removed === null ? new HttpError(404, 'not_found') : new HttpError(409, 'picture_running');
      return send(res, 200, {ok: true});
    }

    // For a page that lost its connection: how its answer ended. An answer is only stopped by asking for it.
    const asked = /^\/api\/answers\/([\w-]{8,100})$/.exec(pathname);
    if (asked && req.method === 'GET') {
      const state = answers.state(user.id, asked[1]);
      if (!state) throw new HttpError(404, 'not_found');
      return send(res, 200, state);
    }
    if (asked && req.method === 'DELETE') {
      if (!limiter(`stop:${user.id}`, 600)) throw new HttpError(429, 'too_many_attempts');
      answers.stop(user.id, asked[1]);
      return send(res, 200, {ok: true});
    }

    const copied = /^\/api\/conversations\/([0-9a-f-]{36})\/copy$/.exec(pathname);
    if (copied && req.method === 'POST') {
      if (!limiter(`copy:${user.id}`, 60)) throw new HttpError(429, 'too_many_attempts');
      const {id, messages: count} = await readJson(req), made = chats.copy(user.id, copied[1], {id, count});
      if (!made.ok) throw new HttpError(made.reason === 'not_found' ? 404 : 400, made.reason);
      return send(res, 201, {id: made.id});
    }

    const check = /^\/api\/conversations\/([0-9a-f-]{36})\/check$/.exec(pathname);
    if (check && req.method === 'GET') return send(res, 200, {models: await checkers(user.id, check[1])});
    if (check && req.method === 'POST') return secondOpinion(req, res, user, plan, check[1]);

    const match = /^\/api\/conversations\/([0-9a-f-]{36})(\/messages)?$/.exec(pathname);
    if (match) {
      const conversation = chats.get(user.id, match[1]);
      if (!conversation) throw new HttpError(404, 'not_found');
      if (match[2] && req.method === 'POST') return answer(req, res, user, plan, conversation.id);
      const answering = answers.inChat(user.id, conversation.id);
      if (!match[2] && req.method === 'GET') chats.seen(conversation.id);
      if (!match[2] && req.method === 'GET') return send(res, 200, {...conversation, ...(answering && {answering}),
        messages: conversation.messages.map(m => m.role === 'assistant' ? {...m, weekdays: wrongWeekdays(m.content, todayIn('UTC', m.createdAt))} : m)});
      if (!match[2] && req.method === 'PUT') {
        const {title, project: to} = await readJson(req);
        const clean = typeof title === 'string' ? title.replace(/\s+/g, ' ').trim() : '';
        if (!clean || clean.length > MAX_TITLE) throw new HttpError(400, 'invalid_title');
        if (to !== undefined) moveTo('conversations', conversation.id, to);
        chats.rename(user.id, conversation.id, clean);
        return send(res, 200, {title: clean});
      }
      if (!match[2] && req.method === 'DELETE') {
        if (searchParams.get('empty') === '1' && conversation.messages.length) throw new HttpError(409, 'not_empty'); // a page that takes back a chat it could not begin
        if (conversation.temporary) answers.stopInChat(conversation.id); // nobody can come back to it
        else if (busy.has(conversation.id)) throw new HttpError(409, 'conversation_busy');
        chats.remove(user.id, conversation.id);
        return send(res, 200, {ok: true});
      }
    }
    throw new HttpError(404, 'not_found');
  }

  function sendLetter({id, email}, kind, language) {
    return mailer.send({to: email, canWait: kind === 'confirm', ...letter(kind, {origin: publicUrl.origin, token: auth.createLink(id, kind), name: service?.name ?? 'Global AI Platform', language})});
  }

  /** Null when there is no trial for this account. messages: about how many short ones it is still enough for. */
  function trialState(userId, balanceMicroUsd) {
    const started = ledger.trialOf(userId) > 0;
    if (!started && !(trial && ledger.trialOpen(userId, trial))) return null;
    const creditMicroUsd = started ? Math.max(0, balanceMicroUsd) : trial.creditMicroUsd;
    return {started, creditMicroUsd, messages: cloud.shortMessages(cloud.model(cloud.models()[0].id), creditMicroUsd)};
  }

  /** Called when somebody uses a cloud model, not when they sign up, so that accounts nobody uses take no trial from others. */
  function startTrial(req, userId) {
    if (!trial || !ledger.trialOpen(userId, trial)) return;
    if (mailer && !auth.standing(userId).confirmed) throw new HttpError(403, 'confirm_first');
    // One person can have many addresses, and without mail they are not even verified. The share of the profit holds in any case.
    if (!trialLimiter(clientAddress(req), TRIALS_PER_ADDRESS)) throw new HttpError(402, 'trial_unavailable');
    ledger.startTrial(userId, trial);
  }

  function billingState(userId) {
    const free = ledger.room(); // do not sell credit that the monthly limit would not let the customer use
    const {topUp, plans: offers, portalLink, planChanges} = billing.offer(userId), plan = billing.plan(userId), paidUntil = billing.paidUntil(userId), subscription = billing.subscription(userId), next = billing.nextPayment(userId);
    const messages = plan => plan && {weekly: plan.weeklyUnits, monthly: plan.monthlyUnits};
    const {availableMicroUsd: balanceMicroUsd, heldMicroUsd} = ledger.balance(userId), isCustomer = billing.isCustomer(userId);
    // Who already subscribes must not be able to start a second subscription by mistake.
    const mayBuy = !paidUntil && subscription !== 'running';
    const paidPlans = offers.map(({creditMicroUsd, paymentLink, ...offer}) => ({...offer, creditMicroUsd, messages: messages(plans[offer.id] ?? plans.free),
      pictures: images ? Math.floor(creditMicroUsd / images.highestMicroUsd) : 0,
      paymentLink: mayBuy && free >= creditMicroUsd ? paymentLink : null,
      // What the credit of one month is enough for, one of these at a time.
      enoughFor: cloud.models().map(({id, name}) => {
        const settings = cloud.model(id);
        return {id, name, ...cloud.messagesFor(settings, creditMicroUsd), reports: settings.reports === true ? Math.floor(creditMicroUsd / reportLimit(settings)) : 0};
      })}));
    return {available: true, portalLink, planChanges, plan: plan && {id: plan.id, name: plan.name}, plans: paidPlans, canBuy: paidPlans.some(p => p.paymentLink), balanceMicroUsd, heldMicroUsd, isCustomer, payments: billing.payments(userId), trial: isCustomer ? null : trialState(userId, balanceMicroUsd), creditLow: isCustomer && balanceMicroUsd < (plan ?? billing.plans[0]).creditMicroUsd / 10,
      subscription, paidUntil: paidUntil && new Date(paidUntil).toISOString(), nextPayment: next && {at: new Date(next.at).toISOString(), cents: next.cents},
      freeMessages: messages(plans.free),
      // Models that have become dearer since this customer last used them: percent by id.
      dearer: Object.fromEntries(cloud.models().map(({id}) => [id, modelPrices.dearer(userId, id, cloud.model(id))]).filter(([, percent]) => percent)),
      topUp: paidUntil && topUp && free >= topUp.creditMicroUsd ? topUp : null};
  }

  /** Reads a file as long as the person waits for it. The account may have been deleted in the meantime. */
  async function whileThere(res, token, read) {
    const stop = new AbortController(), onClose = () => stop.abort();
    res.on('close', onClose);
    try {
      const result = await read(stop.signal);
      if (!auth.user(token)) throw new HttpError(401, 'unauthenticated');
      return result;
    } finally { res.off('close', onClose); }
  }

  async function addPdf(res, token, user, name, bytes) {
    const {pages, error} = await whileThere(res, token, signal => readPdf(bytes, {signal}));
    return error ? {ok: false, reason: error} : store(user, name, pages, bytes, await whileThere(res, token, signal => readAddedFile(name, {pages}, {signal})));
  }

  // Pages without text are pictures; they are read in the background when that is installed.
  function store(user, name, pages, bytes, read = preparePages(name, pages)) {
    const waiting = pages.flatMap((text, i) => text ? [] : [i + 1]);
    if (!waiting.length) return knowledge.keep(user.id, name, read);
    if (!scans.available) return isPicture(bytes) ? {ok: false, reason: 'ocr_not_installed'} : knowledge.keep(user.id, name, read);
    if (scans.full(user.id)) return {ok: false, reason: 'too_many_scans'};
    const stored = knowledge.keep(user.id, name, read, {onStored: id => scans.add(id, bytes, waiting)});
    return stored.ok ? {ok: true, id: stored.id, pages: stored.pages, scannedPages: waiting.length} : stored;
  }

  // Loading a model takes seconds, so it starts while the person still types. One word on the usual instruction
  // loads it on any server, and that instruction does not have to be read again. Always local, so it costs nothing.
  function getReady(model) {
    if (busy.size || Date.now() - (lastUsed.get(model) ?? 0) < STAYS_LOADED_MS) return;
    lastUsed.set(model, Date.now());
    (async () => {
      const messages = [{role: 'system', content: SYSTEM_PROMPT}, {role: 'user', content: 'Hi'}];
      for await (const part of ai.chat({model, messages, maxTokens: 1, thinking: false, signal: AbortSignal.timeout(60_000)})) void part;
      await ai.continues(model, AbortSignal.timeout(60_000)); // so that the first answer need not wait for it
    })().catch(error => { lastUsed.delete(model); log(error); });
  }

  function withScans(userId, project) {
    const status = scans.status(userId);
    return knowledge.list(userId, project).map(f => status.has(f.id) ? {...f, scan: status.get(f.id)} : f);
  }

  const helperOn = () => Boolean(cloud?.helper()) && ledger.spendControl().paidEnabled;
  /** Without any local model the operator's cheap cloud model helps those who use a cloud model. */
  const helperFor = (localModels, model) => !localModels.length && cloud?.model(model) ? cloud.helper() : null;

  // A nicety, so chats come first and nothing is said when it fails. A cloud model reads the message only for customers who chose that.
  async function suggest(req, res, user, plan) {
    const {content, model, requestId} = await readJson(req); // requestId: of the answer, whose line in the list the cost joins
    if (typeof content !== 'string') throw new HttpError(400, 'invalid_request');
    const none = () => send(res, 200, {text: null}), {use, suggest: wanted, suggestPaid} = memories.settings(user.id);
    const localModels = await ai.models(), helper = helperFor(localModels, model);
    if (!use || suggesting.has(user.id)) return none();
    if (helper ? !suggestPaid || typeof requestId !== 'string' || !/^[\w-]{8,100}$/.test(requestId) : !wanted || busy.size || !localModels.includes(model)) return none();
    const stop = new AbortController(), onClose = () => stop.abort(), timer = setTimeout(onClose, 60_000);
    suggesting.add(user.id);
    res.on('close', onClose);
    try {
      const costs = helper && paidCalls({cloud, ledger, accountId: user.id, id: `memory-${requestId}`, model: helper, plan, limitMicroUsd: Infinity, pausesMs: []});
      const text = await suggestMemory({ai: costs ?? ai, model: helper ?? model, signal: stop.signal, message: content});
      return text && !memories.list(user.id).some(m => m.text === text) ? send(res, 200, {text}) : none();
    } catch (error) {
      if (!stop.signal.aborted && !REFUSED[error.code] && error.code !== 'too_many_active_requests') log(error);
      if (!res.destroyed) none();
    } finally {
      clearTimeout(timer);
      res.off('close', onClose);
      suggesting.delete(user.id);
    }
  }

  const ASSIST_TOKENS = 1200; // the instructions and the longest answer
  const assistMost = helper => assistLimit((messages, maxTokens) => cloud.maxCost(helper, messages, maxTokens), (contextTokens - ASSIST_TOKENS) * BYTES_PER_TOKEN);

  // Help before the real work: free by a local model. Without any, the operator's cheap cloud model does it at the customer's cost.
  // The caller decides what to use of it.
  async function assist(req, res, user, plan, project, forSkill) {
    const {content, model, requestId = null, temporary = false} = await readJson(req);
    if (typeof content !== 'string' || !content.trim()) throw new HttpError(400, 'empty_message');
    if (requestId !== null && (typeof requestId !== 'string' || !/^[\w-]{8,100}$/.test(requestId))) throw new HttpError(400, 'invalid_request');
    const notes = memories.settings(user.id).use && !forSkill && !temporary ? memories.list(user.id).map(m => m.text) : [], wishes = forSkill ? '' : projects.instructions(user.id, project);
    if (wishes) notes.push(wishes.replace(/\s+/g, ' ')); // so that nothing is asked that they say already
    if ([content, ...notes].reduce((sum, text) => sum + estimateTokens(text), ASSIST_TOKENS) > contextTokens) throw new HttpError(413, 'message_too_long');
    const localModels = await ai.models(), helper = helperFor(localModels, model);
    if (!helper && !localModels.includes(model)) throw new HttpError(503, 'model_unavailable');
    return helpOnce(res, user, requestId, stop => {
      if (helper) startTrial(req, user.id);
      const costs = helper && paidCalls({cloud, ledger, accountId: user.id, id: `help-${randomUUID()}`, model: helper, plan, limitMicroUsd: assistMost(helper), pausesMs: []});
      const by = {ai: costs ?? ai, model: helper ?? model, signal: stop.signal};
      return help(stop, costs, 120_000, async () => forSkill ? describeSkill({...by, instructions: content}) : {questions: await askBack({...by, request: content, notes})});
    });
  }

  /** Asked for again, by a browser on its own or by a page that is connected again: it is done and paid for once. */
  async function helpOnce(res, user, requestId, run) {
    let job = helping.get(user.id);
    if (!requestId || job?.id !== requestId) {
      if (job && !job.ended) throw new HttpError(409, 'assist_busy');
      if (!limiter(`assist:${user.id}`, 60)) throw new HttpError(429, 'too_many_attempts');
      for (const [id, {ended, at}] of helping) if (ended && Date.now() - at > HELP_KEPT_MS) helping.delete(id);
      const started = job = {id: requestId, at: Date.now(), stop: new AbortController(), ended: false};
      if (!requestId) res.on('close', () => started.stop.abort()); // nobody could ask for it again
      helping.set(user.id, job);
      job.outcome = (async () => run(started.stop))().then(result => ({result}), error => ({error}))
        .finally(() => Object.assign(started, {ended: true, at: Date.now()}));
    }
    const {result, error} = await job.outcome;
    if (res.destroyed) return;
    if (error) throw error;
    return send(res, 200, result);
  }

  async function stopHelp(userId) {
    const job = helping.get(userId);
    job?.stop.abort();
    await job?.outcome;
    helping.delete(userId);
  }

  /** The result of run() with what it cost, also when it fails. costs: of paidCalls(), or null for a local model. */
  async function help(stop, costs, mostMs, run) {
    const timer = setTimeout(() => stop.abort(), mostMs);
    try {
      const result = await run();
      return {...result, ...(costs && {costMicroUsd: costs.costMicroUsd})};
    } catch (error) {
      const cost = costs && {costMicroUsd: costs.costMicroUsd};
      if (REFUSED[error.code] || error.code === 'too_many_active_requests') throw new HttpError(REFUSED[error.code] ?? 429, error.code, cost ?? {});
      if (!stop.signal.aborted) log(error);
      throw new HttpError(502, 'assist_failed', cost ?? {});
    } finally {
      clearTimeout(timer);
    }
  }

  /** What the passages of an answer said, in the same order, so that [1] keeps its meaning. */
  function sourceTexts(userId, sources) {
    return (sources ?? []).map(s => {
      if (s.web) return s;
      const passage = knowledge.passage(userId, s.documentId, s.position);
      if (!passage) throw new HttpError(409, 'sources_changed');
      return s.calculation ? {...s, content: resultText({name: s.name, columns: []}, {...s.calculation, listed: []})} : {...s, content: passage.content};
    });
  }

  /** The newest answer of a chat and what another model is asked about it. */
  function toCheck(userId, conversationId) {
    const {messages} = chats.get(userId, conversationId) ?? {}, answer = messages?.at(-1);
    if (!answer) throw new HttpError(404, 'not_found');
    const prompt = checkPrompt({question: messages.at(-2).content, answer: answer.content, earlier: messages.slice(0, -2),
      passages: sourceTexts(userId, answer.sources), today: todayIn('UTC')});
    return {prompt, id: chats.history(userId, conversationId).at(-1).id, writers: answer.model.split(' + ')};
  }

  /** The models that did not write the newest answer and have room to check it, and the most that costs. */
  async function checkers(userId, conversationId) {
    const {prompt, writers} = toCheck(userId, conversationId), tokens = estimateTokens(prompt);
    const paid = cloud && ledger.spendControl().paidEnabled ? cloud.models().map(({id}) => ({id, model: cloud.model(id)})) : [];
    return [...(tokens <= inputTokens ? await ai.models() : []).map(id => ({id, name: id, mostMicroUsd: 0})),
      ...paid.filter(({model}) => tokens <= model.contextTokens - model.maxAnswerTokens).map(({id, model}) => ({id, name: model.name, mostMicroUsd: cloud.maxCost(model, [{content: prompt}])}))]
      .filter(m => !writers.includes(m.name));
  }

  async function secondOpinion(req, res, user, plan, conversationId) {
    const {model, requestId} = await readJson(req);
    if (typeof requestId !== 'string' || !/^[\w-]{8,100}$/.test(requestId)) throw new HttpError(400, 'invalid_request');
    return helpOnce(res, user, requestId, async stop => {
      if (busy.has(conversationId)) throw new HttpError(409, 'conversation_busy');
      const chosen = (await checkers(user.id, conversationId)).find(m => m.id === model), {prompt, id} = toCheck(user.id, conversationId), paid = cloud?.model(model) ?? null;
      if (!chosen) throw new HttpError(503, 'model_unavailable');
      if (paid) startTrial(req, user.id);
      const costs = paid && paidCalls({cloud, ledger, accountId: user.id, id: `check-${randomUUID()}`, model: paid, plan, limitMicroUsd: Infinity, pausesMs: []});
      if (paid) modelPrices.used(user.id, model, paid);
      return help(stop, costs, 240_000, async () => {
        const {text, complete} = await createCaller(costs ?? ai, paid ?? model, stop.signal).call(prompt, {maxTokens: paid?.maxAnswerTokens ?? 600});
        if (!text) throw new Error('The model wrote nothing about the answer');
        const checked = {model: chosen.name, text, truncated: !complete};
        return {checked, saved: chats.addCheck(user.id, conversationId, id, checked)};
      });
    });
  }

  /** One web search, already held as webId, with a query of the customer's cloud model where the question alone is not enough. */
  async function lookUp({ledger, id, userId, webId, paid, plan, content, messages, today, signal, limitMicroUsd, onQuery}) {
    let query = content.trim(), costMicroUsd = 0;
    if (messages.length || query.length > MAX_QUERY || query.includes('\n')) {
      const calls = paidCalls({cloud, ledger, accountId: userId, id: `query-${id}`, model: paid, plan, limitMicroUsd, pausesMs: []});
      try {
        const earlier = messages.slice(-4).map(m => `${m.role === 'user' ? 'Person' : 'Assistant'}: ${m.content.slice(0, 500)}`).join('\n');
        const {text} = await createCaller(calls, paid, signal).call(`Write one web search query, of at most 12 words, that finds what the last message asks for. Use the language of the message. Leave out names and details of private persons. ` +
          `Today is ${today.toISOString().slice(0, 10)}. Answer with the query only.\n\n${earlier && `<earlier>\n${earlier}\n</earlier>\n\n`}<message>\n${query.slice(0, 2000)}\n</message>`, {maxTokens: 60});
        query = text.split('\n').find(line => line.trim())?.trim().replace(/^["“「']+|["”」']+$/g, '') || query;
      } catch (error) { if (!signal.aborted && error.code !== 'insufficient_credit') log(error); } // the question itself can be searched for as well
      costMicroUsd = calls.costMicroUsd;
    }
    query = query.replace(/\s+/g, ' ').slice(0, MAX_QUERY).toWellFormed();
    if (signal.aborted || !ledger.markDispatched(userId, webId)) { ledger.cancel(userId, webId); return {error: 'web_failed', costMicroUsd}; }
    onQuery(query);
    let spent = web.costMicroUsd, known = null; // what is not known counts as a search
    try {
      const results = await web.search(query, signal);
      known = 0;
      return {results, query, error: results.length ? null : 'web_nothing', costMicroUsd: costMicroUsd + spent};
    } catch (error) {
      if (!signal.aborted) log(error);
      if (error.refused) spent = 0;
      return {error: 'web_failed', costMicroUsd: costMicroUsd + spent};
    } finally {
      ledger.settle(userId, webId, {actualCostMicroUsd: spent, inputTokens: known, outputTokens: known});
    }
  }

  async function answer(req, res, user, plan, conversationId) {
    const body = await readJson(req), {requestId} = body;
    if (typeof requestId !== 'string' || !/^[\w-]{8,100}$/.test(requestId)) throw new HttpError(400, 'invalid_request_id');
    const running = answers.begin(user.id, requestId, conversationId, res);
    if (!running) throw new HttpError(409, 'duplicate_request');
    try { await writeAnswer(req, res, user, plan, conversationId, body, running); }
    catch (error) { running.end({type: 'error', error: error.reason ?? 'internal_error', ...error.extra}); throw error; }
    finally { running.end({type: 'error', error: 'internal_error'}); } // only if nothing else was said
  }

  /** The most that one run of a task may cost, in whole cents with room for a memory that grows: 0 without a cloud model. */
  function taskLimit(userId, {content, model, useWeb, timeZone}, project) {
    const paid = cloud?.model(model);
    if (!paid) return 0;
    const system = SYSTEM_PROMPT + todayLine(todayIn(timeZone)) + memories.prompt(userId, MAX_MEMORY_TOKENS + 60) + projectPrompt(projects.instructions(userId, project));
    const most = cloud.maxCost(paid, [{role: 'system', content: system}, {role: 'user', content}]) + (useWeb ? Math.ceil(WEB_TOKENS * BYTES_PER_TOKEN * paid.inputUsdPerMillion) + web.costMicroUsd : 0);
    return Math.ceil(most * 1.5 / 10_000) * 10_000;
  }

  /** One run of a task, as a message in a new chat, without a connection. */
  async function runTask({id, userId, project, content, model, useWeb, timeZone, limitMicroUsd}) {
    const user = auth.account(userId), plan = planOf(user), {id: chat} = chats.create(userId, {project, schedule: id}), requestId = `at-${randomUUID()}`;
    const nobody = {destroyed: true, on() {}, writeHead() {}, flushHeaders() {}, write() {}, end() {}};
    const running = answers.begin(userId, requestId, chat, nobody), money = within(ledger, limitMicroUsd);
    try {
      // One more at the same time, so that a person who is chatting at eight does not miss the task of eight.
      await writeAnswer(null, nobody, user, {...plan, maxConcurrent: plan.maxConcurrent + 1}, chat, {requestId, content, model, useWeb, timeZone}, running, money);
    } catch (error) {
      if (!(error instanceof HttpError)) log(error);
      running.end({type: 'error', error: error.reason ?? 'internal_error'});
    }
    const {type, error} = running.event;
    if (type === 'done') { chats.arrived(chat, `${todayIn(timeZone).toISOString().slice(0, 10)} `); return {ok: true}; }
    chats.remove(userId, chat);
    return {ok: false, reason: error === 'insufficient_credit' && money.reached ? 'over_limit' : error};
  }

  async function writeAnswer(req, res, user, plan, conversationId, body, running, money = ledger) {
    const finish = event => { running.end(event); if (!res.destroyed) res.end(JSON.stringify(event) + '\n'); };
    const {requestId, content: written, model, useFiles: filesWanted = false, useWeb: webWanted = false, skill: wanted = null, replaceLast = false, goOn = false, timeZone = 'UTC'} = body;
    // goOn: write the rest of the newest answer, which was cut off. Its question, files and skill stay the same.
    const {project = null, temporary = false, messages: earlier = []} = chats.get(user.id, conversationId) ?? {}; // its files, and no others
    const [asking, unfinished] = goOn === true ? earlier.slice(-2) : [];
    const content = goOn === true ? asking?.content : written;
    if (goOn && (replaceLast || !unfinished?.truncated)) throw new HttpError(400, 'invalid_request');
    if (typeof content !== 'string' || !content.trim()) throw new HttpError(400, 'empty_message');
    if ([filesWanted, webWanted, replaceLast, goOn].some(v => typeof v !== 'boolean')) throw new HttpError(400, 'invalid_request');
    if (wanted !== null && typeof wanted !== 'string') throw new HttpError(400, 'invalid_request');
    if (typeof timeZone !== 'string' || timeZone.length > 100) throw new HttpError(400, 'invalid_request');
    const paid = cloud?.model(model) ?? null;
    if (webWanted && !goOn && !(web && paid)) throw new HttpError(400, 'web_unavailable');
    // Nobody pays for a search to say thanks, or to have the last answer shorter. But "it" can be a file that was added since that answer.
    const answered = earlier.at(replaceLast ? -3 : -1), plain = goOn ? null : needsNoSearch(content, answered?.content);
    const noSearch = plain === 'again' && knowledge.list(user.id, project).some(f => f.createdAt > answered.createdAt) ? null : plain;
    const useFiles = filesWanted && !goOn && !noSearch, useWeb = webWanted && !goOn && !noSearch, webTokens = useWeb ? WEB_TOKENS : 0;
    if (paid && req) startTrial(req, user.id);
    const today = todayIn(timeZone), about = SYSTEM_PROMPT + todayLine(today);
    const rules = projectPrompt(projects.instructions(user.id, project)), always = estimateTokens(about + rules); // never left out: a message that does not fit next to them is refused
    // With little credit left, a long chat is shortened to what the credit covers, but not so far that the answer suffers.
    const maxInput = paid ? Math.min(paid.contextTokens - paid.maxAnswerTokens, Math.max(MIN_PAID_INPUT, always + estimateTokens(content) + 1000 + webTokens,
      cloud.affordableInput(paid, money.balance(user.id).availableMicroUsd))) : inputTokens;
    // Notes never push out the question itself.
    const base = about + (temporary ? '' : memories.prompt(user.id, Math.min(MAX_MEMORY_TOKENS + 60, maxInput / 5,
      maxInput - always - estimateTokens(content)))) + rules;
    const maxQuestion = maxInput - estimateTokens(base);
    if (estimateTokens(content) + (webTokens && webTokens + PASSAGE_PROMPT_TOKENS + LANGUAGE_TOKENS) > maxQuestion) throw new HttpError(413, 'message_too_long');
    const localModels = await ai.models();
    if (!paid && !localModels.includes(model)) throw new HttpError(503, 'model_unavailable');
    // To replace the newest question and answer, the model must not see them. To go on, they are added at the end.
    const before = messages => replaceLast || goOn ? messages.slice(0, -2) : messages;
    const history = before(chats.history(user.id, conversationId));
    const isLong = history.reduce((sum, m) => sum + estimateTokens(m.content), estimateTokens(content)) > maxQuestion;
    const vector = isLong || (useFiles && knowledge.list(user.id, project).length) ? await embeddings.query(content) : null;
    const recall = isLong ? await memory.recall({messages: history, question: content, vector, maxTokens: maxInput}) : [];
    if (busy.has(conversationId)) throw new HttpError(409, 'conversation_busy');
    // Read after the awaits above so the context cannot miss a turn that just finished.
    const conversation = chats.get(user.id, conversationId);
    if (!conversation) throw new HttpError(404, 'not_found');
    if (goOn && conversation.messages.at(-1)?.content !== unfinished.content) throw new HttpError(409, 'conversation_busy');
    if (replaceLast && !conversation.messages.length) throw new HttpError(400, 'invalid_request');
    conversation.messages = before(conversation.messages);

    const last = conversation.messages.at(-1);
    const named = citedSources(last?.content ?? '', last?.sources ?? []);

    const skillFits = s => estimateTokens(content) + estimateTokens(s.instructions) + 20 <= maxQuestion;
    let skill = goOn ? skills.list(user.id).find(s => s.name === unfinished.skill && skillFits(s)) ?? null : wanted && wanted !== 'auto' ? skills.get(user.id, wanted) : null;
    if (!goOn && wanted && wanted !== 'auto' && !skill) throw new HttpError(404, 'skill_not_found');
    if (skill && !skillFits(skill)) throw new HttpError(413, 'message_too_long');

    // A local model chooses a skill for free, even for a cloud answer. Without one the operator's cheap cloud model does.
    const chooser = paid ? localChooser(localModels) ?? cloud.helper() : model;
    const withSkill = s => s ? `${base}\n\nFollow these instructions for this task:\n${s.instructions}` : base;
    const said = [base.slice(about.length), ...conversation.messages.filter(m => m.role === 'user').map(m => m.content)];
    const notes = dateNotes(content, today), dateTokens = estimateTokens(withDates('', notes));
    // The same passages in the same order, so that [1] keeps its meaning.
    let given = goOn ? sourceTexts(user.id, unfinished.sources) : [];
    if (noSearch === 'again' && last?.sources?.every(s => s.web ? webWanted : filesWanted)) try {
      given = sourceTexts(user.id, last.sources);
      // They must not push out the answer that is to be written again.
      if ([base, content, ...conversation.messages.slice(-2).map(m => m.content), ...given.flatMap(p => [p.name, p.content])].reduce((n, text) => n + estimateTokens(text), PASSAGE_PROMPT_TOKENS + LANGUAGE_TOKENS + 100) > maxInput) given = [];
    } catch (error) { if (error.reason !== 'sources_changed') throw error; } // the answer itself is still there
    let found = []; // on the web
    let chosen = []; // by the operator's cheap cloud model, in the files
    const searcher = paid && useFiles && knowledge.countPassages(user.id, project) ? helperFor(localModels, model) : null;
    // What the files have to say, best first. Used again only as long as nothing is waited for: a file may be deleted meanwhile.
    const look = () => useFiles ? knowledge.rank(user.id, content, {project, vector, chosen, before: named.filter(s => !s.web)}) : [];
    const context = (s, ranked, result = null, mostTokens = maxInput) => {
      const system = withSkill(s), dates = estimateTokens(system) + estimateTokens(content) + dateTokens <= maxInput ? notes : '';
      // Files may fill at most half the input, and never push the question itself out.
      let passages = useFiles ? knowledge.taken(ranked, {...(chosen.length && {limit: MAX_FOUND}),
        maxTokens: Math.min(maxInput / 2, maxInput - estimateTokens(system) - estimateTokens(content) - (dates && dateTokens) - PASSAGE_PROMPT_TOKENS - LANGUAGE_TOKENS) - webTokens -
          (result ? estimateTokens(result.content) + estimateTokens(result.name) : 0)}) : given;
      if (result) passages = withResult(passages, result);
      passages = [...passages, ...found];
      // Only the model sees the notes behind dates; the sources and quotes stay as they are in the file. Not in a calculation of the app, nor in a page of the web, whose "today" is another day.
      const texts = datedTexts(passages.map(p => p.calculation || p.web ? '' : p.content), today), ask = list => withDates(questionWithPassages(content, list), dates);
      const dated = ask(passages.map((p, i) => p.calculation || p.web ? p : {...p, content: texts[i]}));
      const more = goOn ? restTokens(unfinished.content) : 0, asked = estimateTokens(system) + estimateTokens(dated) + LANGUAGE_TOKENS + more <= maxInput ? dated : ask(passages);
      const question = s ? asked : withLanguage(asked, content, [last?.content, ...passages.map(p => p.content)], said); // a skill says itself what to write
      const rest = goOn ? endOf(unfinished.content, maxInput - more - estimateTokens(system) - estimateTokens(question)) : '';
      return {passages, rest, messages: buildContext({system, recall, history: conversation.messages, question, maxTokens: mostTokens - more - (rest && estimateTokens(rest))})};
    };
    // Providers differ in whether they accept an unfinished answer at the end, so a cloud model is asked for the rest.
    const toCloud = ({messages, rest}) => {
      const kept = keepsCache && messages.length > 2 && sent.worthKeeping(conversationId, paid.id, messages) ? messages.with(-2, {...messages.at(-2), cache: true}) : messages;
      return goOn ? restMessages(kept, rest) : kept;
    };
    let candidates = !goOn && noSearch !== 'talk' && wanted === 'auto' && chooser ? skills.list(user.id).filter(skillFits) : [];
    // Local answers cost nothing and only use the message quota. For a cloud answer the highest
    // possible cost is held first, whichever skill is chosen, so it can never exceed the balance.
    let ranked = null;
    const highest = list => { ranked ??= look(); return Math.max(...list.map(s => cloud.maxCost(paid, toCloud(context(s, ranked))))); };
    // Writing to the provider's cache costs more than normal input, so it needs a higher hold. Who has too little credit for that goes without.
    let keepsCache = Boolean(paid) && cloud.asksForCache(paid);
    let maxCostMicroUsd = paid ? highest([skill, ...candidates]) : 0;
    if (keepsCache && maxCostMicroUsd > money.balance(user.id).availableMicroUsd) { keepsCache = false; maxCostMicroUsd = highest([skill, ...candidates]); }
    // An answer without a skill is better than none.
    if (paid && candidates.length && maxCostMicroUsd > money.balance(user.id).availableMicroUsd) { candidates = []; maxCostMicroUsd = highest([skill]); }
    if (useWeb) maxCostMicroUsd += Math.ceil(webTokens * BYTES_PER_TOKEN * paid.inputUsdPerMillion); // room for what is found
    if (searcher) maxCostMicroUsd = Math.max(maxCostMicroUsd, Math.min(money.balance(user.id).availableMicroUsd, maxCostMicroUsd + Math.ceil(FOUND_TOKENS * BYTES_PER_TOKEN * paid.inputUsdPerMillion)));
    // Totals over tables: by a free local model if there is one, otherwise by the customer's cloud model if the operator allows it.
    const calculator = goOn || !useFiles ? null : CALCULATORS.find(id => localModels.includes(id)) ?? (paid?.tables === true ? paid : null);
    // Room for the result, so that no calculation is paid for and then left out; but little credit goes to the answer first.
    if (paid && calculator) maxCostMicroUsd = Math.max(maxCostMicroUsd, Math.min(money.balance(user.id).availableMicroUsd,
      maxCostMicroUsd + Math.ceil(MAX_RESULT_TOKENS * BYTES_PER_TOKEN * paid.inputUsdPerMillion)));
    const hold = money.reserve({accountId: user.id, requestId, maxCostMicroUsd, model: paid?.name, plan, ttlMs: requestTimeoutMs + 30_000});
    // Whoever sends a message again because no answer came does not pay for the same search twice.
    const searchKey = useWeb && createHash('sha256').update(JSON.stringify([content, project, last?.content ?? null])).digest('base64url');
    const kept = searches.get(user.id), known = kept?.key === searchKey && Date.now() - kept.at < SEARCH_KEPT_MS ? kept.results : null;
    // The search is held before anything is sent, too: nobody pays for a search whose answer they cannot pay for, or the other way round.
    const webId = `web-${requestId}:1`, webCost = useWeb && !known ? web.costMicroUsd : 0;
    const refusal = !hold.ok ? hold : webCost ? money.reserve({accountId: user.id, requestId: webId, maxCostMicroUsd: webCost, plan: {...plan, maxConcurrent: plan.maxConcurrent + 1}, ttlMs: requestTimeoutMs + 30_000}) : hold;
    if (hold.ok && !refusal.ok) money.cancel(user.id, requestId);
    if (!refusal.ok) throw new HttpError(REFUSED[refusal.reason] ?? 429, refusal.reason,
      refusal.resetsAt ? {resetsAt: refusal.resetsAt} : refusal.reason === 'insufficient_credit' ? {maxCostMicroUsd: maxCostMicroUsd + webCost, balanceMicroUsd: money.balance(user.id).availableMicroUsd} : {});

    if (paid) modelPrices.used(user.id, model, paid);
    busy.add(conversationId);
    running.question = replaceLast || goOn ? null : content;
    running.asked = true;
    // One plain controller: AbortSignal.any() and timeout() can be garbage collected before they fire.
    const {stop} = running, {signal} = stop;
    const provider = new AbortController(); // goes on after a stop, until the real cost is known
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; stop.abort(); provider.abort(); }, requestTimeoutMs);
    let unseen = null; // the rest of a stopped cloud answer
    let extraMicroUsd = 0, text = goOn ? unfinished.content : '', end = null, failure = null, sources = goOn ? unfinished.sources : given.length ? last.sources : null;
    try {
      if (!paid) money.markDispatched(user.id, requestId);
      res.writeHead(200, {'content-type': 'application/x-ndjson; charset=utf-8', 'x-accel-buffering': 'no'});
      res.flushHeaders();
      if (candidates.length) {
        const costs = typeof chooser === 'object' ? paidCalls({cloud, ledger: money, accountId: user.id, id: `skill-${requestId}`, model: chooser, plan, limitMicroUsd: Infinity, pausesMs: []}) : null;
        const soon = costs ? AbortSignal.timeout(choiceTimeoutMs) : null; // the answer waits no longer; named, so that it lives as long as the choice
        try { skill = await chooseSkill({ai: costs ?? ai, model: chooser, signal: soon ? AbortSignal.any([signal, soon]) : signal, question: content, skills: candidates}); }
        catch (error) { if (!signal.aborted && error.code !== 'insufficient_credit') log(error); } // an answer without a skill is better than none
        extraMicroUsd += costs?.costMicroUsd ?? 0;
        ranked = null;
      }
      if (skill) res.write(JSON.stringify({type: 'skill', name: skill.name, builtIn: skill.builtIn}) + '\n');
      let {passages, messages, rest} = context(skill, ranked ?? look());
      const fits = c => !paid || cloud.maxCost(paid, toCloud(c)) <= maxCostMicroUsd;
      // Next to a result or pages fewer passages are sent, so a chat that was shortened may fit whole again and cost more than was held.
      const sentTokens = messages.reduce((n, m) => n + estimateTokens(m.content), 0);
      const fitted = (result, room) => {
        const ranked = look();
        let c = context(skill, ranked, result);
        for (let most = Math.min(maxInput, sentTokens + room); !fits(c) && most > maxInput / 4; most *= 0.8) c = context(skill, ranked, result, most);
        return c;
      };
      if (searcher) {
        res.write(JSON.stringify({type: 'finding'}) + '\n');
        const costs = paidCalls({cloud, ledger: money, accountId: user.id, id: `find-${requestId}`, model: searcher, plan, limitMicroUsd: Infinity, pausesMs: []});
        const soon = AbortSignal.timeout(choiceTimeoutMs); // named, so that it lives as long as the search
        const keep = asked => {
          const kept = cloud.asksForCache(searcher) && sentFiles.worthKeeping(user.id, searcher.id, asked);
          sentFiles.add(user.id, searcher.id, asked);
          return kept;
        };
        try { chosen = await finder.find({ai: costs, model: searcher, signal: AbortSignal.any([signal, soon]), userId: user.id, project, question: content, earlier: conversation.messages.at(-2)?.content, keep}); }
        catch (error) { if (!signal.aborted && error.code !== 'insufficient_credit') log(error); } // the words of the question are searched for in any case
        extraMicroUsd += costs.costMicroUsd;
        ({passages, messages, rest} = fitted(null, FOUND_TOKENS));
      }
      if (useWeb) {
        const looked = known ? {results: known, costMicroUsd: 0} : await lookUp({ledger: money, id: requestId, userId: user.id, webId, paid, plan, content, messages: conversation.messages, today, signal, limitMicroUsd: maxCostMicroUsd,
          onQuery: query => res.write(JSON.stringify({type: 'searching', query}) + '\n')});
        extraMicroUsd += looked.costMicroUsd;
        if (looked.error) {
          money.cancel(user.id, requestId);
          return finish({type: 'error', error: looked.error === 'web_failed' && extraMicroUsd ? 'web_failed_charged' : looked.error, query: looked.query});
        }
        found = looked.results;
        ({passages, messages, rest} = fitted(null, webTokens + (searcher ? FOUND_TOKENS : 0)));
      }
      let calculated = null;
      // It may cost as much as the answer can, and is held and settled on its own.
      const billed = calculator && calculator === paid ? paidCalls({cloud, ledger: money, accountId: user.id, id: `table-${requestId}`, model: paid, plan, limitMicroUsd: maxCostMicroUsd, pausesMs: []}) : null;
      if (calculator) try {
        calculated = await calculateFor({ai: billed ?? ai, model: calculator, signal, knowledge, userId: user.id, passages, question: content,
          earlier: named.length ? conversation.messages.at(-2)?.content : '', onStart: () => res.write(JSON.stringify({type: 'calculating'}) + '\n')});
      } catch (error) { if (!signal.aborted && error.code !== 'insufficient_credit') log(error); } // the answer then uses the rows that were found, with a note
      // It must fit the held amount as well. What was paid for may push out the oldest messages, a free result may not.
      if (calculated) {
        const more = billed ? fitted(calculated, webTokens + (searcher ? FOUND_TOKENS : 0) + MAX_RESULT_TOKENS) : context(skill, look(), calculated);
        if ((billed || more.messages.length === messages.length) && fits(more)) ({passages, messages} = more);
      }
      if (useFiles || useWeb) {
        sources = passages.map(({web, url, documentId, name, position, startLine, endLine, page, content, calculation, rows}) =>
          web ? {web, url, name, content} : ({documentId, name, position, startLine, endLine, page, ...(calculation ? {rows, calculation} : page && hasTables(name) && rowsOf(content))}));
        res.write(JSON.stringify({type: 'sources', sources}) + '\n');
      } else if (noSearch && sources) res.write(JSON.stringify({type: 'sources', sources}) + '\n');
      let costMicroUsd = 0, input = null;
      const sender = textSender(res);
      try {
        signal.throwIfAborted();
        // Files can change while a skill is chosen; the held amount must still cover the request.
        const request = paid && toCloud({messages, rest});
        if (paid && cloud.maxCost(paid, request) > maxCostMicroUsd) throw new Error('The request grew after its cost was held');
        if (paid && !money.markDispatched(user.id, requestId)) throw new Error('The hold for this request is gone');
        // On an ordinary computer a reasoning model can spend the whole answer length on thinking.
        if (paid) sent.add(conversationId, paid.id, messages);
        costMicroUsd = maxCostMicroUsd; // until the provider reports the real use
        const fromCloud = () => untilStopped(cloud.chat({model: paid, messages: request, signal: provider.signal, onInput: tokens => { input = tokens; }}), signal, ended => { unseen = ended; });
        for await (const part of paid ? goOn ? onlyRest(fromCloud(), rest, {keepAll: true}) : fromCloud() // nothing the customer paid for is thrown away
          : (goOn ? writeRest : chatWithResults)(ai, {model, messages, signal, thinking: false}, `${last?.content ?? ''}\n${content}`, rest)) {
          if (part.done) end = part;
          else { text += part.text; sender.add(part.text); }
        }
      } catch (error) {
        failure = error;
        if (error.refused) costMicroUsd = 0;
        if (!signal.aborted) log(error);
      }
      sender.end();
      const most = () => cloud.mostCost(paid, input, maxCostMicroUsd);
      if (paid && costMicroUsd) costMicroUsd = (end && cloud.cost(paid, end)) ?? most();
      const allMicroUsd = costMicroUsd + extraMicroUsd + (billed?.costMicroUsd ?? 0);
      const settle = (actualCostMicroUsd, end) => money.settle(user.id, requestId,
        {actualCostMicroUsd, inputTokens: end?.inputTokens ?? input?.inputTokens ?? null, outputTokens: end?.outputTokens ?? null});
      const later = Boolean(unseen) && !timedOut;
      if (later) {
        const job = {stop: () => provider.abort()};
        job.done = unseen.then(({end, error}) => settle(error?.refused ? 0 : (end && cloud.cost(paid, end)) ?? most(), end))
          .catch(log).finally(() => { clearTimeout(timer); unseenAnswers.delete(job); });
        unseenAnswers.add(job);
      }
      // A partial answer is worth keeping when the user stopped it or time ran out,
      // but a model-server crash is a failure and must not use up quota.
      // Half an answer never replaces a whole one.
      // The provider asks that the beginning of an answer it then declined is not used.
      const declined = end?.finishReason === 'refusal';
      const keep = !declined && text.trim() && (end || (signal.aborted && !replaceLast && text !== unfinished?.content));
      if (!keep) {
        if (!later && (costMicroUsd || !money.cancel(user.id, requestId).ok)) settle(costMicroUsd, end);
        if (found.length && !known) {
          for (const [id, {at}] of searches) if (Date.now() - at >= SEARCH_KEPT_MS) searches.delete(id);
          searches.set(user.id, {key: searchKey, results: found, at: Date.now()});
        }
        return finish({type: 'error', ...(found.length && {searchKept: true}), error: declined ? allMicroUsd ? 'cloud_declined_charged' : 'cloud_declined' : paid && end && allMicroUsd ? 'cloud_empty_charged' : paid && allMicroUsd && !costMicroUsd ? 'cloud_failed_prepared' : paid ? allMicroUsd ? 'cloud_failed_charged' : 'cloud_failed'
          : timedOut ? 'timeout' : failure ? 'model_failed' : 'empty_answer'});
      }
      if (known) searches.delete(user.id);
      const truncated = !end || end.finishReason === 'length';
      const saved = tx(db, () => {
        if (!later) settle(costMicroUsd, end);
        return chats.addTurn(user.id, conversationId, {question: content, answer: text, model: goOn ? writers(unfinished.model, paid?.name ?? model) : paid?.name ?? model, truncated, sources,
          skill: goOn ? unfinished.skill : skill?.name ?? null, replaceLast: replaceLast || goOn});
      });
      const weekdays = wrongWeekdays(text, today);
      return finish({type: 'done', truncated, title: saved?.title, ...(weekdays.length && {weekdays}), ...(messages.length < conversation.messages.length + 2 && {shortened: true}), ...(paid && {costMicroUsd: allMicroUsd})});
    } catch (error) {
      money.cancel(user.id, requestId);
      if (useWeb) money.cancel(user.id, webId);
      throw error;
    } finally {
      if (!unseen) clearTimeout(timer); // otherwise it ends the unseen rest
      busy.delete(conversationId);
      if (!paid) lastUsed.set(model, Date.now());
    }
  }

  function startSession(req, res, userId, status) {
    const {token, maxAgeSeconds} = auth.createSession(userId);
    res.setHeader('set-cookie', cookie(req, token, maxAgeSeconds));
    return send(res, status, {ok: true});
  }

  const viaProxy = req => publicUrl !== null && req.headers.host === publicUrl.host;

  // Behind a reverse proxy every connection comes from this computer. The proxy adds the real address at the
  // end of the list; everything before it can be invented by the visitor.
  function clientAddress(req) {
    const last = viaProxy(req) ? req.headers['x-forwarded-for']?.split(',').at(-1).trim() : null;
    return addressGroup(isIP(last) ? last : req.socket.remoteAddress);
  }

  function cookie(req, value, maxAge) {
    const secure = publicUrl?.protocol === 'https:' && viaProxy(req);
    return `${COOKIE}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${secure ? '; Secure' : ''}`;
  }

  const stopUnseen = () => Promise.all([...unseenAnswers].map(job => { job.stop(); return job.done; }));
  server.on('close', () => { clearInterval(forgetting); clearInterval(erasing); schedules.stop(); knowledge.stop(); });
  server.stopJobs = () => Promise.all([schedules.stop(), answers.close().then(stopUnseen), reports.stopAll(), pictures?.stopAll(), embeddings.stop(), scans.stop(), knowledge.stop(), ...[...helping.keys()].map(stopHelp)]);
  return server;
}

function send(res, status, body) {
  sendJson(res.req, res, status, body);
}

/** The end of an unfinished answer that fits, from the start of a line if possible. */
function endOf(text, maxTokens) {
  if (maxTokens < 50) throw new HttpError(413, 'message_too_long');
  if (estimateTokens(text) <= maxTokens) return text;
  let end = text;
  while (estimateTokens(end) > maxTokens) end = end.slice(Math.ceil(end.length / 10));
  const line = end.indexOf('\n') + 1;
  return (line && line < end.length / 2 ? end.slice(line) : end).toWellFormed();
}

const writers = (before, now) => before.split(' + ').includes(now) ? before : `${before} + ${now}`;

async function readBody(req, limit) {
  const parts = [];
  let size = 0;
  try {
    for await (const part of req) {
      size += part.length;
      if (size > limit) throw new HttpError(413, 'body_too_large');
      parts.push(part);
    }
  } catch (error) { throw error.code === 'ECONNRESET' || error.code === 'ERR_STREAM_PREMATURE_CLOSE' ? new HttpError(408, 'incomplete_request') : error; } // the line broke or was too slow
  return Buffer.concat(parts);
}

async function readJson(req) {
  if (!/^application\/json\b/i.test(req.headers['content-type'] ?? '')) throw new HttpError(415, 'json_required');
  const body = await readBody(req, MAX_BODY_BYTES);
  let value;
  try { value = JSON.parse(body.toString('utf8')); } catch { /* handled below */ }
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new HttpError(400, 'invalid_json');
  return value;
}

function readCookie(req) {
  for (const part of (req.headers.cookie ?? '').split(';')) {
    const [name, value] = part.trim().split('=');
    if (name === COOKIE) return value;
  }
  return null;
}

// In-memory and per process: enough for the single-process server this is.
/** One visitor usually has a whole /64 of IPv6 addresses, so these count as one. */
export function addressGroup(address) {
  if (!isIPv6(address)) return address;
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address);
  if (mapped) return mapped[1];
  const [head, tail] = address.replace(/%.*$/, '').split('::'), left = head ? head.split(':') : [];
  const right = tail ? tail.split(':') : [], count = right.length + (tail?.includes('.') ? 1 : 0);
  const groups = tail === undefined ? left : [...left, ...Array(Math.max(0, 8 - left.length - count)).fill('0'), ...right];
  return `${groups.slice(0, 4).map(g => parseInt(g, 16).toString(16)).join(':')}::/64`;
}

function createLimiter(windowMs) {
  const hits = new Map();
  return (key, limit) => {
    const now = Date.now();
    if (hits.size > 10_000) for (const [k, h] of hits) if (h.until <= now) hits.delete(k);
    let hit = hits.get(key);
    if (!hit || hit.until <= now) hits.set(key, hit = {count: 0, until: now + windowMs});
    return ++hit.count <= limit;
  };
}
