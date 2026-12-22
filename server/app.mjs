import {createServer} from 'node:http';
import {readFileSync} from 'node:fs';
import {tx} from './db.mjs';
import {Auth} from './auth.mjs';
import {ChatStore} from './chat-store.mjs';
import {Ledger} from './ledger.mjs';
import {Knowledge, MAX_FILE_BYTES, questionWithPassages} from './knowledge.mjs';
import {isPdf, MAX_PDF_BYTES, readPdf} from './pdf.mjs';
import {ReportJobs} from './report-jobs.mjs';
import {buildContext, estimateTokens} from './local-ai.mjs';

const MAX_BODY_BYTES = 128 * 1024;
const SYSTEM_PROMPT = 'You are a helpful assistant. Answer clearly and concisely in the language the user writes in. ' +
  'If you are not sure of something, say so.';
const PASSAGE_PROMPT_TOKENS = 150; // wording and [n] labels added by questionWithPassages
const COOKIE = 'gap_session';
const STATIC = Object.fromEntries([
  ['/', 'index.html', 'text/html'], ['/app.js', 'app.js', 'text/javascript'],
  ['/i18n.js', 'i18n.js', 'text/javascript'], ['/styles.css', 'styles.css', 'text/css'], ['/icon.svg', 'icon.svg', 'image/svg+xml'],
].map(([path, file, type]) => [path, {type: `${type}; charset=utf-8`,
  body: readFileSync(new URL(`./web/${file}`, import.meta.url))}]));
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

/** plans: {free: {weeklyUnits, monthlyUnits, maxConcurrent}}; ai: LocalAI-compatible client. */
export function createApp({db, ai, plans, contextTokens = 4096, maxAnswerTokens = 1024,
  requestTimeoutMs = 300_000, reportTimeoutMs = 3_600_000, publicOrigin = null, authLimit = 30, log = console.error}) {
  const auth = new Auth(db), chats = new ChatStore(db), ledger = new Ledger(db), knowledge = new Knowledge(db);
  const busy = new Set();
  const limiter = createLimiter(15 * 60_000);
  const inputTokens = contextTokens - maxAnswerTokens;
  if (inputTokens < 256) throw new Error('contextTokens must exceed maxAnswerTokens by at least 256');
  const maxQuestionTokens = inputTokens - estimateTokens(SYSTEM_PROMPT);
  const reports = new ReportJobs({db, ai, ledger, knowledge, timeoutMs: reportTimeoutMs, maxInputTokens: inputTokens, log});
  const publicUrl = publicOrigin ? new URL(publicOrigin) : null;

  const server = createServer(async (req, res) => {
    for (const [name, value] of Object.entries(SECURITY_HEADERS)) res.setHeader(name, value);
    try {
      await route(req, res);
    } catch (error) {
      if (!(error instanceof HttpError)) log(error);
      const known = error instanceof HttpError ? error : new HttpError(500, 'internal_error');
      if (res.headersSent) res.destroy();
      else send(res, known.status, {error: known.reason, ...known.extra});
    }
  });
  server.requestTimeout = 30_000;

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
    if (req.method === 'GET' && Object.hasOwn(STATIC, pathname)) {
      res.writeHead(200, {'content-type': STATIC[pathname].type});
      return res.end(STATIC[pathname].body);
    }
    if (key === 'GET /healthz') return send(res, 200, {ok: true});
    if (req.method !== 'GET' && !allowed.includes(req.headers.origin)) throw new HttpError(403, 'bad_origin');

    if (key === 'POST /api/register' || key === 'POST /api/login') {
      if (!limiter(`ip:${req.socket.remoteAddress}`, authLimit)) throw new HttpError(429, 'too_many_attempts');
      const {email, password} = await readJson(req);
      if (key === 'POST /api/login') {
        if (!limiter(`email:${String(email).trim().toLowerCase().slice(0, 254)}`, 10))
          throw new HttpError(429, 'too_many_attempts');
        const userId = await auth.login(email, password);
        if (!userId) throw new HttpError(401, 'invalid_credentials');
        return startSession(req, res, userId, 200);
      }
      const result = await auth.register(email, password);
      if (!result.ok) throw new HttpError(result.reason === 'email_taken' ? 409 : 400, result.reason);
      return startSession(req, res, result.userId, 201);
    }

    const token = readCookie(req);
    const user = auth.user(token);
    if (!user) throw new HttpError(pathname.startsWith('/api/') ? 401 : 404,
      pathname.startsWith('/api/') ? 'unauthenticated' : 'not_found');
    const plan = plans[user.plan];
    if (!plan) throw new Error('User has an unknown plan');

    if (key === 'POST /api/logout') {
      auth.logout(token);
      res.setHeader('set-cookie', cookie(req, '', 0));
      return send(res, 200, {ok: true});
    }
    if (key === 'GET /api/me') return send(res, 200, {email: user.email, plan: user.plan});
    if (key === 'DELETE /api/me') {
      if (!limiter(`email:${user.email}`, 10)) throw new HttpError(429, 'too_many_attempts');
      const {password} = await readJson(req);
      if (chats.list(user.id).some(c => busy.has(c.id))) throw new HttpError(409, 'conversation_busy');
      if (!await auth.checkPassword(user.id, password)) throw new HttpError(403, 'wrong_password');
      await reports.stopFor(user.id);
      auth.deleteAccount(user.id);
      res.setHeader('set-cookie', cookie(req, '', 0));
      return send(res, 200, {ok: true});
    }
    if (key === 'GET /api/usage') return send(res, 200, ledger.usage(user.id, plan));
    if (key === 'GET /api/models') return send(res, 200, {models: await ai.models()});
    if (key === 'GET /api/export') {
      res.setHeader('content-disposition', 'attachment; filename="global-ai-platform-export.json"');
      return send(res, 200, {exportedAt: new Date().toISOString(), email: user.email, conversations: chats.export(user.id),
        files: knowledge.export(user.id), reports: reports.export(user.id)});
    }
    if (key === 'GET /api/conversations') return send(res, 200, {conversations: chats.list(user.id)});
    if (key === 'POST /api/conversations') return send(res, 201, chats.create(user.id));

    if (key === 'GET /api/files') return send(res, 200, {files: knowledge.list(user.id)});
    if (key === 'POST /api/files') {
      const name = searchParams.get('name');
      const bytes = await readBody(req, /\.pdf$/i.test(name ?? '') ? MAX_PDF_BYTES : MAX_FILE_BYTES);
      const result = isPdf(name, bytes) ? await addPdf(res, token, user, name, bytes)
        : bytes.length > MAX_FILE_BYTES ? {ok: false, reason: 'not_a_text_file'} : knowledge.add(user.id, name, bytes);
      if (!result.ok) throw new HttpError({file_exists: 409, server_busy: 503, pdf_not_installed: 503}[result.reason] ?? 400, result.reason);
      return send(res, 201, result);
    }
    const file = /^\/api\/files\/([0-9a-f-]{36})(?:\/passages\/(\d{1,7}))?$/.exec(pathname);
    if (file?.[2] && req.method === 'GET') {
      const passage = knowledge.passage(user.id, file[1], Number(file[2]));
      if (!passage) throw new HttpError(404, 'not_found');
      return send(res, 200, passage);
    }
    if (file && !file[2] && req.method === 'DELETE') {
      if (!knowledge.remove(user.id, file[1])) throw new HttpError(404, 'not_found');
      return send(res, 200, {ok: true});
    }

    if (key === 'GET /api/reports') return send(res, 200, {reports: reports.list(user.id)});
    if (key === 'POST /api/reports') {
      const {topic, model} = await readJson(req);
      if (typeof topic !== 'string' || !topic.trim()) throw new HttpError(400, 'empty_message');
      if (estimateTokens(topic) > 500) throw new HttpError(413, 'message_too_long');
      if (!(await ai.models()).includes(model)) throw new HttpError(503, 'model_unavailable');
      const started = reports.start(user, plan, {topic: topic.trim(), model});
      if (!started.ok) throw new HttpError(started.reason === 'no_files' ? 400 : started.reason === 'report_running' ? 409 : 429,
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

    const match = /^\/api\/conversations\/([0-9a-f-]{36})(\/messages)?$/.exec(pathname);
    if (match) {
      const conversation = chats.get(user.id, match[1]);
      if (!conversation) throw new HttpError(404, 'not_found');
      if (match[2] && req.method === 'POST') return answer(req, res, user, plan, conversation.id);
      if (!match[2] && req.method === 'GET') return send(res, 200, conversation);
      if (!match[2] && req.method === 'DELETE') {
        if (busy.has(conversation.id)) throw new HttpError(409, 'conversation_busy');
        chats.remove(user.id, conversation.id);
        return send(res, 200, {ok: true});
      }
    }
    throw new HttpError(404, 'not_found');
  }

  async function addPdf(res, token, user, name, bytes) {
    const stop = new AbortController(), onClose = () => stop.abort();
    res.on('close', onClose);
    try {
      const read = await readPdf(bytes, {signal: stop.signal});
      if (read.error) return {ok: false, reason: read.error};
      // The account may have been deleted while the PDF was being read.
      if (!auth.user(token)) throw new HttpError(401, 'unauthenticated');
      return knowledge.addPages(user.id, name, read.pages);
    } finally { res.off('close', onClose); }
  }

  async function answer(req, res, user, plan, conversationId) {
    const {requestId, content, model, useFiles = false} = await readJson(req);
    if (typeof requestId !== 'string' || !/^[\w-]{8,100}$/.test(requestId)) throw new HttpError(400, 'invalid_request_id');
    if (typeof content !== 'string' || !content.trim()) throw new HttpError(400, 'empty_message');
    if (typeof useFiles !== 'boolean') throw new HttpError(400, 'invalid_request');
    if (estimateTokens(content) > maxQuestionTokens) throw new HttpError(413, 'message_too_long');
    if (!(await ai.models()).includes(model)) throw new HttpError(503, 'model_unavailable');
    if (busy.has(conversationId)) throw new HttpError(409, 'conversation_busy');
    // Read after the awaits above so the context cannot miss a turn that just finished.
    const conversation = chats.get(user.id, conversationId);
    if (!conversation) throw new HttpError(404, 'not_found');

    // Local inference has no provider charge, so only quota units are held.
    const hold = ledger.reserve({accountId: user.id, requestId, maxCostMicroUsd: 0, plan, ttlMs: requestTimeoutMs + 30_000});
    if (!hold.ok) throw new HttpError(hold.reason === 'duplicate_request' ? 409 : 429, hold.reason,
      hold.resetsAt ? {resetsAt: hold.resetsAt} : {});

    busy.add(conversationId);
    // One plain controller: AbortSignal.any() and timeout() can be garbage collected before they fire.
    const stop = new AbortController(), {signal} = stop;
    let timedOut = false;
    const onClose = () => stop.abort();
    res.on('close', onClose);
    const timer = setTimeout(() => { timedOut = true; stop.abort(); }, requestTimeoutMs);
    let text = '', end = null, failure = null, sources = null;
    try {
      ledger.markDispatched(user.id, requestId);
      res.writeHead(200, {'content-type': 'application/x-ndjson; charset=utf-8', 'x-accel-buffering': 'no'});
      res.flushHeaders();
      // Files may fill at most half the input, and never push the question itself out.
      const passages = useFiles ? knowledge.search(user.id, content, {
        maxTokens: Math.min(inputTokens / 2, maxQuestionTokens - estimateTokens(content) - PASSAGE_PROMPT_TOKENS)}) : [];
      if (useFiles) {
        sources = passages.map(({documentId, name, position, startLine, endLine, page}) => ({documentId, name, position, startLine, endLine, page}));
        res.write(JSON.stringify({type: 'sources', sources}) + '\n');
      }
      const messages = buildContext({system: SYSTEM_PROMPT, history: conversation.messages,
        question: questionWithPassages(content, passages), maxTokens: inputTokens});
      try {
        for await (const part of ai.chat({model, messages, signal})) {
          if (part.done) end = part;
          else { text += part.text; res.write(JSON.stringify({type: 'delta', text: part.text}) + '\n'); }
        }
      } catch (error) {
        failure = error;
        if (!signal.aborted) log(error);
      }
      // A partial answer is worth keeping when the user stopped it or time ran out,
      // but a model-server crash is a failure and must not use up quota.
      const keep = text.trim() && (end || signal.aborted);
      if (!keep) {
        ledger.cancel(user.id, requestId);
        return finish(res, {type: 'error', error: timedOut ? 'timeout'
          : failure ? 'model_failed' : 'empty_answer'});
      }
      const truncated = !end || end.finishReason === 'length';
      const saved = tx(db, () => {
        ledger.settle(user.id, requestId, {actualCostMicroUsd: 0,
          inputTokens: end?.inputTokens ?? null, outputTokens: end?.outputTokens ?? null});
        return chats.addTurn(user.id, conversationId, {question: content, answer: text, model, truncated, sources});
      });
      return finish(res, {type: 'done', truncated, title: saved?.title});
    } catch (error) {
      ledger.cancel(user.id, requestId);
      throw error;
    } finally {
      clearTimeout(timer);
      res.off('close', onClose);
      busy.delete(conversationId);
    }
  }

  function startSession(req, res, userId, status) {
    const {token, maxAgeSeconds} = auth.createSession(userId);
    res.setHeader('set-cookie', cookie(req, token, maxAgeSeconds));
    return send(res, status, {ok: true});
  }

  function cookie(req, value, maxAge) {
    const secure = publicUrl?.protocol === 'https:' && req.headers.host === publicUrl.host;
    return `${COOKIE}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${secure ? '; Secure' : ''}`;
  }

  server.stopReports = () => reports.stopAll();
  return server;
}

function send(res, status, body) {
  res.writeHead(status, {'content-type': 'application/json; charset=utf-8'});
  res.end(JSON.stringify(body));
}

function finish(res, event) {
  if (!res.destroyed) res.end(JSON.stringify(event) + '\n');
}

async function readBody(req, limit) {
  const parts = [];
  let size = 0;
  for await (const part of req) {
    size += part.length;
    if (size > limit) throw new HttpError(413, 'body_too_large');
    parts.push(part);
  }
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
