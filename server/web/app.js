const $ = id => document.getElementById(id);
const state = {conversation: null, conversations: [], models: [], files: [], abort: null, registering: false};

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
  not_a_text_file: 'this is not a text file. PDF and Word files are not supported yet.',
  empty_file: 'this file is empty.',
  file_storage_full: 'your file storage is full. Delete a file first.',
  invalid_file_name: 'the file name contains characters that are not allowed.',
  wrong_password: 'That password is not correct.',
  timeout: 'The model took too long to start answering. Nothing was counted. Try a smaller model.',
  conversation_busy: 'This chat is still answering. Wait for it to finish.',
  too_many_active_requests: 'Two answers are already in progress. Wait for one to finish.',
  offline: 'Cannot reach the server. Check that it is running, then try again.',
};
const message = error => {
  if (/_quota_exceeded$/.test(error.code))
    return `You have used all your messages for this ${error.code.startsWith('weekly') ? 'week' : 'month'}. More are available ${formatDate(error.resetsAt)}.`;
  return ERRORS[error.code] ?? 'Something went wrong. Try again.';
};
const formatDate = iso => new Intl.DateTimeFormat('en', {dateStyle: 'medium', timeStyle: 'short'}).format(new Date(iso));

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
  Object.assign(state, {conversation: null, conversations: []});
  for (const dialog of document.querySelectorAll('dialog[open]')) dialog.close();
  $('workspace').hidden = true;
  $('auth').hidden = false;
  setAuthMode(false);
}

function setAuthMode(registering) {
  state.registering = registering;
  const label = registering ? 'Create account' : 'Sign in';
  $('auth-title').textContent = $('auth-submit').textContent = label;
  $('auth-switch').textContent = registering ? 'I already have an account' : 'Create an account';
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
  await Promise.all([loadModels(), loadConversations(), loadUsage(), loadFiles()]);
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
    $(`${window}-text`).textContent = `${used} / ${limit} messages`;
    $(`${window}-bar`).max = limit;
    $(`${window}-bar`).value = used;
  }
  $('resets').textContent = `Week resets ${formatDate(usage.weekly.resetsAt)}`;
}

function renderConversations() {
  $('conversations').replaceChildren(...state.conversations.map(({id, title}) => {
    const button = element('button', '', title);
    if (id === state.conversation?.id) button.setAttribute('aria-current', 'true');
    button.onclick = () => openById(id);
    const item = element('li');
    item.append(button);
    return item;
  }));
}

async function openById(id) {
  if (state.abort) return notice(ERRORS.conversation_busy);
  try { open(await api('GET', `/api/conversations/${id}`)); } catch (error) { notice(message(error)); }
}

function open(conversation) {
  state.conversation = conversation;
  $('title').textContent = conversation?.title ?? 'New chat';
  $('delete-chat').hidden = !conversation;
  $('messages').replaceChildren(...(conversation?.messages ?? []).map(m =>
    m.role === 'user' ? element('li', 'user', m.content) : answerItem(m)));
  notice('');
  renderEmpty();
  renderConversations();
  toggleMenu(false);
  $('scroll').scrollTop = $('scroll').scrollHeight;
}

function renderEmpty() {
  const ready = state.models.length > 0;
  $('empty').hidden = $('messages').children.length > 0;
  $('empty-title').textContent = ready ? 'What are you working on?' : 'Connect a local model';
  $('empty-text').textContent = ready
    ? 'Answers come from a model on this computer. Your messages stay here.'
    : 'No model server was found on this computer. Install Ollama, then download a model:';
  $('empty-command').hidden = $('retry-models').hidden = ready;
  $('model-label').hidden = !ready;
  $('send').disabled = !ready;
}

$('new-chat').onclick = () => {
  if (state.abort) return notice(ERRORS.conversation_busy);
  open(null);
  $('input').focus();
};
$('delete-chat').onclick = async () => {
  if (state.abort) return notice(ERRORS.conversation_busy);
  if (!confirm(`Delete “${state.conversation.title}”? This cannot be undone.`)) return;
  try {
    await api('DELETE', `/api/conversations/${state.conversation.id}`);
    open(null);
    await loadConversations();
  } catch (error) { notice(message(error)); }
};

function toggleMenu(show) {
  document.body.classList.toggle('menu-open', show);
  $('menu').setAttribute('aria-expanded', String(show));
}
$('menu').onclick = () => { toggleMenu(true); $('new-chat').focus(); };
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
    const remove = element('button', 'link', 'Delete');
    remove.setAttribute('aria-label', `Delete ${file.name}`);
    remove.onclick = async () => {
      if (!confirm(`Delete “${file.name}”? This cannot be undone.`)) return;
      try { await api('DELETE', `/api/files/${file.id}`); await loadFiles(); }
      catch (error) { $('files-error').textContent = message(error); }
    };
    item.append(element('span', '', file.name), remove);
    return item;
  }) : [element('li', 'hint', 'No files yet. Add some, then ask questions about them.')]));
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
    if (file.size > 1024 * 1024) { failures.push(`${file.name}: this file is larger than 1 MB.`); continue; }
    try { await api('POST', `/api/files?name=${encodeURIComponent(file.name)}`, file); }
    catch (error) { failures.push(`${file.name}: ${message(error)}`); }
  }
  $('add-files').disabled = false;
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
    $('passage-lines').textContent = lineRange(passage);
    $('passage-text').textContent = passage.content.trim();
    $('passage').showModal();
  } catch (error) {
    notice(error.code === 'not_found' ? `“${name}” has been deleted.` : message(error));
  }
}
const lineRange = ({startLine, endLine}) => startLine === endLine ? `line ${startLine}` : `lines ${startLine}–${endLine}`;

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
  $('status').textContent = 'Answering';

  const question = element('li', 'user', content);
  const reply = element('li', 'assistant');
  reply.append(element('p', 'pending', 'Thinking…'));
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
  $('status').textContent = result ? 'Answer complete' : 'Stopped';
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
  const meta = element('div', 'meta', truncated ? `${model} · Incomplete answer` : model);
  const copy = element('button', 'link', 'Copy');
  copy.onclick = async () => {
    try { await navigator.clipboard.writeText(content); copy.textContent = 'Copied'; }
    catch { copy.textContent = 'Copy failed'; }
  };
  meta.append(copy);
  item.append(meta);
  return item;
}

// Says plainly whether the answer cited the passages, was only given them, or had none.
function sourceList(content, sources) {
  const box = element('div', 'sources');
  if (!sources.length) {
    box.textContent = 'Nothing in your files matched, so this answer does not use them.';
    return box;
  }
  const numbers = new Set([...content.matchAll(/\[(\d+(?:\s*,\s*\d+)*)\]/g)].flatMap(m => m[1].split(',').map(Number)));
  const numbered = sources.map((source, i) => ({...source, number: i + 1}));
  const cited = numbered.filter(s => numbers.has(s.number));
  box.append(cited.length ? 'Sources' : 'The answer cites no source. Passages it was given:');
  const list = element('ul');
  for (const source of cited.length ? cited : numbered) {
    const button = element('button', 'link', `[${source.number}] ${source.name}, ${lineRange(source)}`);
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
  if (text) node.textContent = text;
  return node;
}
function notice(text) { $('notice').textContent = text; }

start().catch(error => { if (error.code !== 'unauthenticated') { showAuth(); $('auth-error').textContent = message(error); } });
