import {language, setLanguage, t, translatePage} from './i18n.js';

translatePage();
const $ = id => document.getElementById(id);
const state = {conversation: null, conversations: [], models: [], files: [], reports: [], report: null, poll: null, abort: null, registering: false};

const ERRORS = {
  invalid_email: 'Enter a valid email address.',
  invalid_password: 'Use a password with at least 12 characters.',
  email_taken: 'An account with this email already exists. Sign in instead.',
  invalid_credentials: 'That email and password do not match an account.',
  too_many_attempts: 'Too many attempts. Wait 15 minutes, then try again.',
  message_too_long: 'This message is too long for the model. Shorten it and send again.',
  body_too_large: 'This message is too long for the model. Shorten it and send again.',
  model_unavailable: 'That model is not running. Start your local model server, then send again.',
  model_failed: 'The local model stopped before finishing. Nothing was counted. Send again to retry.',
  empty_answer: 'The model returned an empty answer. Nothing was counted. Try rephrasing your message.',
  file_exists: 'a file with this name is already here. Delete it first to replace it.',
  not_a_text_file: 'this file type is not supported. Use text files or PDF.',
  pdf_password: 'this PDF needs a password. Save a copy without one, then add that.',
  pdf_without_text: 'no text was found in this PDF. Scanned pages are pictures and cannot be read yet.',
  pdf_unreadable: 'this PDF is damaged or cannot be read.',
  pdf_too_large: 'this PDF has more than 1,000 pages or too much text. Split it first.',
  pdf_too_complex: 'reading this PDF took too long. Split it and try again.',
  pdf_not_installed: 'PDF support is not installed. Run “npm install” where the server is, then try again.',
  server_busy: 'too many PDFs are being read. Try again in a moment.',
  empty_file: 'this file is empty.',
  file_storage_full: 'your file storage is full. Delete a file first.',
  invalid_file_name: 'the file name contains characters that are not allowed.',
  wrong_password: 'That password is not correct.',
  timeout: 'The model took too long. Nothing was counted. Try a smaller model.',
  conversation_busy: 'This chat is still answering. Wait for it to finish.',
  too_many_active_requests: 'Two requests are already in progress. Wait for one to finish.',
  report_running: 'A report is already being written. Wait for it to finish or cancel it.',
  no_files: 'Add files first. Reports are written only from your files.',
  nothing_confirmed: 'Nothing the model wrote could be confirmed in your files. Nothing was counted. Try a more specific request or a larger model.',
  interrupted: 'The server stopped while this report was being written. Nothing was counted.',
  cancelled: 'You cancelled this report. Nothing was counted.',
  offline: 'Cannot reach the server. Check that it is running, then try again.',
};
const message = error => {
  if (/_quota_exceeded$/.test(error.code))
    return t(`You have used all your messages for this ${error.code.startsWith('weekly') ? 'week' : 'month'}. More are available {0}.`, formatDate(error.resetsAt));
  return t(ERRORS[error.code] ?? 'Something went wrong. Try again.');
};
const formatDate = iso => new Intl.DateTimeFormat(language, {dateStyle: 'medium', timeStyle: 'short'}).format(new Date(iso));

async function request(method, path, body, signal) {
  let response;
  try {
    response = await fetch(path, {method, signal, headers: body && !(body instanceof Blob) ? {'content-type': 'application/json'} : {},
      body: body instanceof Blob ? body : body && JSON.stringify(body)});
  } catch (cause) {
    if (cause.name === 'AbortError') throw cause;
    throw Object.assign(new Error('offline'), {code: 'offline'});
  }
  if (response.ok) return response;
  const detail = await response.json().catch(() => ({}));
  if (detail.error === 'unauthenticated') showAuth();
  throw Object.assign(new Error(detail.error), {code: detail.error, resetsAt: detail.resetsAt});
}
const api = async (...args) => (await request(...args)).json();

// ---- Sign in ----
function showAuth() {
  state.abort?.abort();
  clearTimeout(state.poll);
  Object.assign(state, {conversation: null, conversations: [], reports: [], report: null});
  for (const dialog of document.querySelectorAll('dialog[open]')) dialog.close();
  $('workspace').hidden = true;
  $('auth').hidden = false;
  setAuthMode(false);
}

function setAuthMode(registering) {
  state.registering = registering;
  const label = registering ? 'Create account' : 'Sign in';
  $('auth-title').textContent = $('auth-submit').textContent = t(label);
  $('auth-switch').textContent = t(registering ? 'I already have an account' : 'Create an account');
  $('password-hint').hidden = !registering;
  $('auth-form').password.autocomplete = registering ? 'new-password' : 'current-password';
  $('auth-error').textContent = '';
}
$('auth-switch').onclick = () => setAuthMode(!state.registering);
$('auth-form').onsubmit = async event => {
  event.preventDefault();
  const form = event.target;
  $('auth-submit').disabled = true;
  $('auth-error').textContent = '';
  try {
    await api('POST', state.registering ? '/api/register' : '/api/login', {email: form.email.value, password: form.password.value});
    form.reset();
    await start();
  } catch (error) { $('auth-error').textContent = message(error); }
  $('auth-submit').disabled = false;
};
$('sign-out').onclick = async () => {
  try { await api('POST', '/api/logout'); showAuth(); } catch (error) { notice(message(error)); }
};

// ---- Workspace ----
async function start() {
  const me = await api('GET', '/api/me');
  $('email').textContent = me.email;
  $('auth').hidden = true;
  $('workspace').hidden = false;
  open(null);
  await Promise.all([loadModels(), loadConversations(), loadUsage(), loadFiles(), loadReports()]);
  $('input').focus();
}

async function loadModels() {
  state.models = (await api('GET', '/api/models')).models;
  const previous = $('model').value;
  $('model').replaceChildren(...state.models.map(id => new Option(id, id)));
  if (state.models.includes(previous)) $('model').value = previous;
  renderEmpty();
}
$('retry-models').onclick = () => loadModels().catch(error => notice(message(error)));

async function loadConversations() {
  state.conversations = (await api('GET', '/api/conversations')).conversations;
  renderConversations();
}

async function loadUsage() {
  const usage = await api('GET', '/api/usage');
  for (const window of ['weekly', 'monthly']) {
    const {used, limit} = usage[window];
    $(`${window}-text`).textContent = t('{0} / {1} messages', used, limit);
    $(`${window}-bar`).max = limit;
    $(`${window}-bar`).value = used;
  }
  $('resets').textContent = t('Week resets {0}', formatDate(usage.weekly.resetsAt));
}

function renderConversations() {
  $('chats-group').hidden = !state.conversations.length;
  $('conversations').replaceChildren(...state.conversations.map(({id, title}) => {
    const button = element('button', '', title === 'New chat' ? t(title) : title);
    if (id === state.conversation?.id) button.setAttribute('aria-current', 'true');
    button.onclick = () => openById(id);
    const item = element('li');
    item.append(button);
    return item;
  }));
}

async function openById(id) {
  if (state.abort) return notice(t(ERRORS.conversation_busy));
  try { open(await api('GET', `/api/conversations/${id}`)); } catch (error) { notice(message(error)); }
}

function open(conversation) {
  clearTimeout(state.poll);
  Object.assign(state, {conversation, report: null});
  $('report').hidden = true;
  $('messages').hidden = $('composer').hidden = false;
  $('title').textContent = conversation?.title ?? t('New chat');
  $('delete-chat').hidden = !conversation;
  $('messages').replaceChildren(...(conversation?.messages ?? []).map(m =>
    m.role === 'user' ? element('li', 'user', m.content) : answerItem(m)));
  notice('');
  renderEmpty();
  renderConversations();
  renderReports();
  toggleMenu(false);
  $('scroll').scrollTop = $('scroll').scrollHeight;
}

function renderEmpty() {
  const ready = state.models.length > 0;
  $('empty').hidden = Boolean(state.report) || $('messages').children.length > 0;
  $('empty-title').textContent = t(ready ? 'What are you working on?' : 'Connect a local model');
  $('empty-text').textContent = t(ready
    ? 'Answers come from a model on this computer. Your messages stay here.'
    : 'No model server was found on this computer. Install Ollama, then download a model:');
  $('empty-command').hidden = $('retry-models').hidden = ready;
  $('model-label').hidden = !ready;
  $('send').disabled = !ready;
}

$('new-chat').onclick = () => {
  if (state.abort) return notice(t(ERRORS.conversation_busy));
  open(null);
  $('input').focus();
};
$('delete-chat').onclick = async () => {
  if (state.abort) return notice(t(ERRORS.conversation_busy));
  const {report, conversation} = state;
  if (!confirm(t('Delete “{0}”? This cannot be undone.', report ? reportTitle(report) : conversation.title))) return;
  try {
    await api('DELETE', report ? `/api/reports/${report.id}` : `/api/conversations/${conversation.id}`);
    open(null);
    await (report ? loadReports() : loadConversations());
  } catch (error) { notice(message(error)); }
};

function toggleMenu(show) {
  document.body.classList.toggle('menu-open', show);
  $('menu').setAttribute('aria-expanded', String(show));
}
$('menu').onclick = () => { toggleMenu(true); $('new-chat').focus(); };
$('language').value = language;
$('language').onchange = event => setLanguage(event.target.value);
$('scrim').onclick = () => toggleMenu(false);
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && document.body.classList.contains('menu-open')) { toggleMenu(false); $('menu').focus(); }
});

// ---- Files and account ----
async function loadFiles() {
  const had = state.files.length > 0;
  state.files = (await api('GET', '/api/files')).files;
  const has = state.files.length > 0;
  $('use-files-label').hidden = !has;
  if (!has) $('use-files').checked = false;
  else if (!had) $('use-files').checked = true;
  $('file-list').replaceChildren(...(has ? state.files.map(file => {
    const item = element('li');
    const remove = element('button', 'link', t('Delete'));
    remove.setAttribute('aria-label', `${t('Delete')} ${file.name}`);
    remove.onclick = async () => {
      if (!confirm(t('Delete “{0}”? This cannot be undone.', file.name))) return;
      try { await api('DELETE', `/api/files/${file.id}`); await loadFiles(); }
      catch (error) { $('files-error').textContent = message(error); }
    };
    item.append(element('span', '', file.name), remove);
    return item;
  }) : [element('li', 'hint', t('No files yet. Add some, then ask questions about them.'))]));
}
$('open-files').onclick = () => { toggleMenu(false); $('files-error').textContent = ''; $('files').showModal(); };
$('open-account').onclick = () => { toggleMenu(false); $('account-error').textContent = ''; $('account').showModal(); };
for (const button of document.querySelectorAll('[data-close]')) button.onclick = () => button.closest('dialog').close();
$('add-files').onclick = () => $('file-input').click();
$('file-input').onchange = async event => {
  const files = [...event.target.files];
  event.target.value = '';
  const failures = [];
  $('add-files').disabled = true;
  for (const file of files) {
    const megabytes = /\.pdf$/i.test(file.name) ? 20 : 1;
    if (file.size > megabytes * 1024 * 1024) { failures.push(`${file.name}: ${t('this file is larger than {0} MB.', megabytes)}`); continue; }
    $('files-status').textContent = t('Reading “{0}”…', file.name);
    try {
      const {pages, unreadPages} = await api('POST', `/api/files?name=${encodeURIComponent(file.name)}`, file);
      if (unreadPages) failures.push(`${file.name}: ${t('added, but {0} of {1} pages have no readable text, so they will not be used.', unreadPages, pages)}`);
    }
    catch (error) { failures.push(`${file.name}: ${message(error)}`); }
  }
  $('add-files').disabled = false;
  $('files-status').textContent = '';
  $('files-error').textContent = failures.join('\n');
  await loadFiles().catch(() => {});
};
$('delete-account').onsubmit = async event => {
  event.preventDefault();
  const form = event.target;
  try {
    await api('DELETE', '/api/me', {password: form.password.value});
    form.reset();
    showAuth();
  } catch (error) { $('account-error').textContent = message(error); }
};
async function openPassage({documentId, position, name}) {
  try {
    const passage = await api('GET', `/api/files/${documentId}/passages/${position}`);
    $('passage-title').textContent = passage.name;
    $('passage-lines').textContent = placeOf(passage);
    $('passage-text').textContent = passage.content.trim();
    $('passage').showModal();
  } catch (error) {
    notice(error.code === 'not_found' ? t('“{0}” has been deleted.', name) : message(error));
  }
}
const placeOf = ({page, startLine, endLine}) => page ? t('page {0}', page) : startLine === endLine ? t('line {0}', startLine) : t('lines {0}–{1}', startLine, endLine);

// ---- Reports ----
const reportTitle = r => r.result?.title ?? r.topic;

async function loadReports() {
  state.reports = (await api('GET', '/api/reports')).reports;
  renderReports();
}

function renderReports() {
  $('reports-group').hidden = !state.reports.length;
  $('reports').replaceChildren(...state.reports.map(({id, topic, state: status}) => {
    const button = element('button', '', status === 'running' ? `⏳ ${topic}` : topic);
    if (id === state.report?.id) button.setAttribute('aria-current', 'true');
    button.onclick = () => showReport(id);
    const item = element('li');
    item.append(button);
    return item;
  }));
}

$('new-report').onclick = () => {
  toggleMenu(false);
  if (!state.files.length) { notice(t(ERRORS.no_files)); $('open-files').click(); return; }
  $('report-error').textContent = '';
  $('report-dialog').showModal();
};
$('report-form').onsubmit = async event => {
  event.preventDefault();
  const form = event.target;
  try {
    const {id} = await api('POST', '/api/reports', {topic: form.topic.value, model: $('model').value});
    form.reset();
    $('report-dialog').close();
    await Promise.all([loadReports(), loadUsage()]);
    await showReport(id);
  } catch (error) { $('report-error').textContent = message(error); }
};

async function showReport(id) {
  if (state.abort) return notice(t(ERRORS.conversation_busy));
  try {
    const report = await api('GET', `/api/reports/${id}`);
    open(null);
    state.report = report;
    drawReport();
    $('scroll').scrollTop = 0;
  } catch (error) { notice(message(error)); }
}

function drawReport() {
  const {report} = state, {result} = report, box = $('report');
  $('messages').hidden = $('composer').hidden = $('empty').hidden = true;
  box.hidden = false;
  $('title').textContent = reportTitle(report);
  $('delete-chat').hidden = report.state === 'running';
  renderReports();
  if (report.state === 'running') {
    const {step, heading, done = 0, total} = report.progress ?? {step: 'planning'};
    const status = element('p', '', step === 'planning' ? t('Planning sections')
      : step === 'writing' ? t('Writing “{0}”', heading) : t('Checking “{0}” against your files', heading));
    status.setAttribute('role', 'status');
    const bar = element('progress');
    bar.setAttribute('aria-label', t('Reports'));
    if (total) { bar.max = total; bar.value = done + (step === 'checking' ? 0.5 : 0); }
    const cancel = element('button', '', t('Cancel report'));
    cancel.onclick = async () => {
      cancel.disabled = true;
      try { await api('DELETE', `/api/reports/${report.id}`); await refreshReport(report.id); }
      catch (error) { notice(message(error)); }
    };
    box.replaceChildren(element('h2', '', report.topic), status, bar,
      element('p', 'hint', total ? t('Section {0} of {1}', done + 1, total) : ''), cancel);
    state.poll = setTimeout(() => refreshReport(report.id), 1500);
    return;
  }
  if (report.state === 'failed') {
    const retry = element('button', '', t('Try again'));
    retry.onclick = () => { $('new-report').click(); $('report-form').topic.value = report.topic; };
    box.replaceChildren(element('h2', '', report.topic), element('p', 'error', message({code: report.error})), retry);
    return;
  }
  const rejected = result.sections.flatMap(s => s.rejected);
  const confirmed = result.sections.reduce((n, s) => n + s.claims.length, 0);
  const meta = element('div', 'meta', t('{0} sentences confirmed, {1} left out', confirmed, rejected.length));
  const download = element('a', '', t('Download (.md)'));
  download.href = `/api/reports/${report.id}.md`;
  download.setAttribute('download', '');
  meta.append(download);
  box.replaceChildren(element('h2', '', result.title), meta);
  if (result.offTopic) box.append(element('p', 'warning', t('Your files may not cover this request. Check that this report answers it.')));
  for (const section of result.sections) {
    box.append(element('h3', '', section.heading));
    if (!section.claims.length) box.append(element('p', 'hint', t(section.rejected.length
      ? 'Nothing written for this section could be confirmed. See “Left out” below.' : 'Nothing in your files matched this section.')));
    for (const claim of section.claims) {
      const paragraph = element('p', '', claim.text);
      for (const n of claim.sources) {
        const cite = element('button', 'link cite', `[${n}]`);
        const source = result.sources[n - 1];
        cite.setAttribute('aria-label', `[${n}] ${source.name}, ${placeOf(source)}`);
        cite.onclick = () => openPassage(source);
        paragraph.append(cite);
      }
      box.append(paragraph);
    }
  }
  if (rejected.length) {
    const details = element('details'), list = element('ul');
    list.append(...rejected.map(text => element('li', '', text)));
    details.append(element('summary', '', `${t('Left out')} (${rejected.length})`),
      element('p', 'hint', t('These sentences were written but could not be confirmed in your files.')), list);
    box.append(details);
  }
  box.append(element('h3', '', t('Sources')));
  const list = element('ol');
  for (const source of result.sources) {
    const item = element('li'), button = element('button', 'link', `${source.name}, ${placeOf(source)}`);
    button.onclick = () => openPassage(source);
    item.append(button);
    list.append(item);
  }
  box.append(list, element('p', 'hint', t('AI checks can be wrong. Verify important facts in the sources.')));
}

async function refreshReport(id) {
  clearTimeout(state.poll);
  try {
    const report = await api('GET', `/api/reports/${id}`);
    if (state.report?.id !== id) return;
    state.report = report;
    drawReport();
    if (report.state !== 'running') await Promise.all([loadReports(), loadUsage()]);
  } catch (error) {
    if (state.report?.id !== id) return;
    notice(message(error));
    if (error.code === 'offline') state.poll = setTimeout(() => refreshReport(id), 5000);
  }
}

// ---- Chat ----
const input = $('input');
const resize = () => { input.style.height = 'auto'; input.style.height = `${input.scrollHeight}px`; };
input.oninput = resize;
input.onkeydown = event => {
  // isComposing: Enter confirms an IME candidate (Japanese, Chinese, Korean) and must not send.
  if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) { event.preventDefault(); $('composer').requestSubmit(); }
};
$('stop').onclick = () => state.abort?.abort();

$('composer').onsubmit = async event => {
  event.preventDefault();
  const content = input.value.trim(), model = $('model').value;
  if (!content || state.abort || !model) return;
  const abort = state.abort = new AbortController();
  notice('');
  input.value = ''; resize();
  $('send').hidden = true; $('stop').hidden = false;
  $('status').textContent = t('Answering');

  const question = element('li', 'user', content);
  const reply = element('li', 'assistant');
  reply.append(element('p', 'pending', t('Thinking…')));
  $('messages').append(question, reply);
  renderEmpty();
  $('scroll').scrollTop = $('scroll').scrollHeight;

  let text = '', sources = null, result = null, failure = null;
  try {
    if (!state.conversation) {
      state.conversation = await api('POST', '/api/conversations');
      $('delete-chat').hidden = false;
    }
    const response = await request('POST', `/api/conversations/${state.conversation.id}/messages`,
      {requestId: crypto.randomUUID(), content, model, useFiles: $('use-files').checked}, abort.signal);
    for await (const part of ndjson(response.body)) {
      if (part.type === 'delta') { text += part.text; follow(() => renderAnswer(reply, text)); }
      else if (part.type === 'sources') sources = part.sources;
      else if (part.type === 'error') throw Object.assign(new Error(part.error), {code: part.error});
      else result = part;
    }
    if (!result) throw Object.assign(new Error('offline'), {code: 'offline'});
  } catch (error) { failure = error; }

  const stopped = abort.signal.aborted;
  if (result || (stopped && text.trim())) {
    follow(() => reply.replaceWith(answerItem({content: text, model, sources, truncated: stopped || result.truncated})));
    if (result?.title) state.conversation.title = $('title').textContent = result.title;
  } else {
    // Nothing was saved: put the message back so it is not lost.
    question.remove(); reply.remove();
    if (!input.value) { input.value = content; resize(); }
    if (!stopped) notice(message(failure));
  }
  state.abort = null;
  $('send').hidden = false; $('stop').hidden = true;
  $('status').textContent = t(result ? 'Answer complete' : 'Stopped');
  renderEmpty();
  if (!$('workspace').hidden) {
    input.focus();
    // After a stop the server saves the partial answer once it notices the disconnect.
    if (stopped) await new Promise(resolve => setTimeout(resolve, 300));
    await Promise.all([loadConversations(), loadUsage()]).catch(() => {});
    const current = state.conversations.find(c => c.id === state.conversation?.id);
    if (current) $('title').textContent = state.conversation.title = current.title;
  }
};

async function* ndjson(body) {
  const reader = body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = '';
  for (;;) {
    const {done, value} = await reader.read();
    if (done) return;
    buffer += value;
    const lines = buffer.split('\n');
    buffer = lines.pop();
    for (const line of lines) if (line) yield JSON.parse(line);
  }
}

/** Keeps the view pinned to the end unless the reader has scrolled up. */
function follow(update) {
  const box = $('scroll');
  const pinned = box.scrollHeight - box.scrollTop - box.clientHeight < 80;
  update();
  if (pinned) box.scrollTop = box.scrollHeight;
}

function answerItem({content, model, truncated, sources}) {
  const item = element('li', 'assistant');
  renderAnswer(item, content);
  if (sources) item.append(sourceList(content, sources));
  const meta = element('div', 'meta', truncated ? `${model} · ${t('Incomplete answer')}` : model);
  const copy = element('button', 'link', t('Copy'));
  copy.onclick = async () => {
    try { await navigator.clipboard.writeText(content); copy.textContent = t('Copied'); }
    catch { copy.textContent = t('Copy failed'); }
  };
  meta.append(copy);
  item.append(meta);
  return item;
}

// Says plainly whether the answer cited the passages, was only given them, or had none.
function sourceList(content, sources) {
  const box = element('div', 'sources');
  if (!sources.length) {
    box.textContent = t('Nothing in your files matched, so this answer does not use them.');
    return box;
  }
  const numbers = new Set([...content.matchAll(/\[(\d+(?:\s*,\s*\d+)*)\]/g)].flatMap(m => m[1].split(',').map(Number)));
  const numbered = sources.map((source, i) => ({...source, number: i + 1}));
  const cited = numbered.filter(s => numbers.has(s.number));
  box.append(t(cited.length ? 'Sources' : 'The answer cites no source. Passages it was given:'));
  const list = element('ul');
  for (const source of cited.length ? cited : numbered) {
    const button = element('button', 'link', `[${source.number}] ${source.name}, ${placeOf(source)}`);
    button.onclick = () => openPassage(source);
    const item = element('li');
    item.append(button);
    list.append(item);
  }
  box.append(list);
  return box;
}

// Model output is untrusted: it only ever becomes text nodes, never HTML.
function renderAnswer(target, text) {
  target.replaceChildren(...text.split(/^```/m).flatMap((block, index) => {
    if (index % 2) {
      const pre = element('pre');
      pre.append(element('code', '', block.replace(/^[^\n]*\n?/, '').replace(/\n$/, '')));
      return pre;
    }
    return block.split(/\n{2,}/).filter(p => p.trim()).map(p => {
      const paragraph = element('p');
      for (const piece of p.trim().split(/(`[^`\n]+`|\*\*[^*\n]+\*\*)/)) {
        if (/^`.+`$/.test(piece)) paragraph.append(element('code', '', piece.slice(1, -1)));
        else if (/^\*\*.+\*\*$/.test(piece)) paragraph.append(element('strong', '', piece.slice(2, -2)));
        else paragraph.append(piece);
      }
      return paragraph;
    });
  }));
}

function element(tag, className = '', text = '') {
  const node = document.createElement(tag);
  if (className) node.className = className;
  // Lets the browser pick left-to-right or right-to-left from the text itself.
  if (/^(p|li|h[123]|button|span|summary)$/.test(tag)) node.dir = 'auto';
  if (text) node.textContent = text;
  return node;
}
function notice(text) { $('notice').textContent = text; }

start().catch(error => { if (error.code !== 'unauthenticated') { showAuth(); $('auth-error').textContent = message(error); } });
