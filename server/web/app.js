import {hosted, language, setLanguage, t, translatePage} from './i18n.js';
import {wrongSums} from './arithmetic.js';
import {keepFocus} from './focus.js';
import {CALCULATED, calculationText, chatMarkdown, CHECKED_BY, citedSources, FILE_DAY, FILE_SUM, fileName, parseInline, parseMarkdown, readable, ONLY_AN_OPINION, SAW_PART, sawPartOfTable, WRONG_DAYS, WRONG_SUM} from './markdown.js';

translatePage();
keepFocus();
const $ = id => document.getElementById(id);
const FEW = {chatCount: 200, reportCount: 3}; // reports stand above the chats, so only a few are shown at first
const state = {...FEW, tasks: [], project: null, projects: [], conversation: null, temporary: false, conversations: [], models: [], files: [], skills: [], reports: [], cloud: [], writers: [], billing: {available: false}, report: null, poll: null, abort: null, registering: false, asked: {}};

const ERRORS = {
  invalid_email: 'Enter a valid email address.',
  invalid_password: 'Use a password with at least 12 characters.',
  email_taken: 'An account with this email already exists. Sign in instead.',
  invalid_credentials: 'That email and password do not match an account.',
  terms_required: 'Tick the box to accept the terms of service. If there is none, load the page again.',
  link_expired: 'This link has expired or was already used. Ask for a new one.',
  confirm_first: 'Confirm your email address first. Open the link we sent you, then try again.',
  too_many_letters: 'We have already sent you three letters. Look in your spam folder too, or try again in an hour.',
  mail_failed: 'The letter could not be sent. Try again later.',
  too_many_attempts: 'Too many attempts. Wait 15 minutes, then try again.',
  message_too_long: 'This message is too long for the model. Shorten it and send again.',
  body_too_large: 'This message is too long for the model. Shorten it and send again.',
  model_unavailable: 'That model is not running. Start your local model server, then send again.',
  model_failed: 'The model stopped before finishing. Nothing was counted. Send again to retry.',
  empty_answer: 'The model returned an empty answer. Nothing was counted. Try rephrasing your message.',
  file_elsewhere: 'you already have a file with this name outside this project. Move that one here, or give this one another name.',
  file_exists: 'a file with this name is already here. Delete it first to replace it.',
  heic_photo: 'this browser cannot open photos in the format HEIC. Save the photo as JPEG and add that. On an iPhone: Settings, Camera, Formats, Most Compatible.',
  not_a_text_file: 'this file type is not supported. Use text, PDF, Word, PowerPoint, Excel, PNG or JPEG files.',
  ocr_not_installed: 'reading pictures is not installed. Run “npm install” where the server is, then try again.',
  too_many_uploads: 'three of your files are being sent already. Wait until one is done.',
  too_many_scans: 'ten of your files are still being read. Wait until some are done.',
  word_password: 'this Word file needs a password. Save a copy without one, then add that.',
  word_old_format: 'this is an old Word format. Open it in a word processor, save it as .docx, then add that.',
  word_without_text: 'no text was found in this Word file.',
  word_unreadable: 'this Word file is damaged or cannot be read.',
  word_too_large: 'this Word file has too much text. Split it first.',
  slides_password: 'this PowerPoint file needs a password. Save a copy without one, then add that.',
  slides_old_format: 'this is an old PowerPoint format. Open it in a presentation program, save it as .pptx, then add that.',
  slides_without_text: 'no text was found in this PowerPoint file.',
  slides_unreadable: 'this PowerPoint file is damaged or cannot be read.',
  slides_too_large: 'this PowerPoint file has too many slides or too much text. Split it first.',
  sheets_password: 'this Excel file needs a password. Save a copy without one, then add that.',
  sheets_old_format: 'this Excel format (.xls or .xlsb) cannot be read. Open it in a spreadsheet program, save it as .xlsx, then add that.',
  sheets_without_text: 'no filled cells were found in this Excel file.',
  sheets_unreadable: 'this Excel file is damaged or cannot be read.',
  sheets_too_large: 'this Excel file has too many cells. Keep the part you need and add that.',
  pdf_password: 'this PDF needs a password. Save a copy without one, then add that.',
  pdf_without_text: 'no text was found in this PDF. Its pages are pictures, and reading those is not installed. Run “npm install” where the server is, then try again.',
  pdf_unreadable: 'this PDF is damaged or cannot be read.',
  pdf_too_large: 'this PDF has more than 1,000 pages or too much text. Split it first.',
  pdf_too_complex: 'reading this PDF took too long. Split it and try again.',
  pdf_not_installed: 'PDF support is not installed. Run “npm install” where the server is, then try again.',
  file_too_complex: 'reading this file took too long. Split it and try again.',
  file_unreadable: 'this file is damaged or cannot be read.',
  server_busy: 'too many files are being read. Try again in a moment.',
  empty_file: 'this file is empty.',
  file_storage_full: 'your file storage is full. Delete a file first.',
  invalid_file_name: 'the file name contains characters that are not allowed.',
  invalid_recovery_code: 'This email and recovery code do not match.',
  same_password: 'The new password is the same as the current one.',
  wrong_password: 'That password is not correct.',
  timeout: 'The model took too long. No messages were counted. Try a smaller model.',
  conversation_busy: 'This chat is still answering. Wait for it to finish.',
  too_many_active_requests: 'Two requests are already in progress. Wait for one to finish.',
  report_running: 'A report is already being written. Wait for it to finish or cancel it.',
  invalid_project_name: 'Enter a name of up to 60 characters.',
  project_instructions_too_long: 'The instructions are too long. Use at most 500 characters.',
  project_exists: 'You already have a project with this name.',
  project_not_found: 'This project has been deleted.',
  project_busy: 'A report is still being written in this project. Wait for it to finish or cancel it.',
  too_many_projects: 'You have 50 projects. Delete one first.',
  skill_exists: 'A skill with this name already exists.',
  skill_incomplete: 'A skill needs a name, a description and instructions.',
  skill_invalid: 'The name or description is too long or contains line breaks.',
  skill_too_long: 'The instructions are too long. Shorten them to about 500 words.',
  too_many_skills: 'You have 50 skills. Delete one first.',
  not_a_skill_file: 'This is not a SKILL.md file. It must start with a name and a description between lines of ---.',
  skill_not_found: 'This skill has been deleted. Choose another one.',
  memory_full: 'Memory is full. Shorten or delete a note first.',
  memory_too_long: 'A note can have at most 300 characters.',
  memory_empty: 'Write something first.',
  no_files: 'Add files first. Reports are written only from your files.',
  nothing_in_time: 'Nothing in your files could be confirmed for the time in your request. No messages were counted. Try exact dates, or leave the time out.',
  nothing_confirmed: 'Nothing the model wrote could be confirmed in your files. No messages were counted. Try a more specific request or a larger model.',
  interrupted: 'The server stopped while this report was being written. No messages were counted.',
  cancelled: 'You cancelled this report. No messages were counted.',
  trial_unavailable: 'The free trial is not available right now. Cloud models are part of the paid plans.',
  insufficient_credit: 'You do not have enough credit for this. Add credit to go on.',
  paid_usage_disabled: 'Cloud models are switched off at the moment. Try again later.',
  platform_limit: 'Cloud models have reached their limit for this month. Try again next month.',
  pictures_need_plan: 'Pictures are part of the paid plans.',
  tasks_need_plan: 'Tasks at a set time are part of the paid plans.',
  too_many_tasks: 'You have 10 tasks. Delete one first.',
  task_not_found: 'This task was changed or deleted in another window. Save again to add it as a new one.',
  price_changed: 'The cost has changed. Check the new limit, then save again.',
  picture_running: 'Your last picture is still being made. Wait until it is finished.',
  pictures_full: 'Your space for pictures is full. Download pictures you want to keep, then delete some.',
  pictures_declined: 'Too many of your descriptions were declined. You can make pictures again tomorrow.',
  cloud_failed: 'The cloud model did not answer. No credit was used. Try again later.',
  cloud_failed_prepared: 'The cloud model did not answer. Only what was needed before, such as choosing a skill or a calculation, was taken from your credit. Try again later.',
  cloud_failed_charged: 'The cloud model stopped before finishing. It may have been billed, so its highest possible cost was taken from your credit. Try again, or use another model.',
  cloud_declined: 'The provider of the cloud model declined this message, so there is no answer. No credit was used. Try other words or another model.',
  cloud_declined_charged: 'The provider of the cloud model declined this message, so there is no answer. The provider charges for what was read and written until then, so this was taken from your credit. Try other words or another model.',
  report_declined: 'The provider of the cloud model declined a part of this report. Try another topic or another model.',
  cloud_empty_charged: 'The cloud model finished without writing an answer. What it used was taken from your credit. Try again, or use another model.',
  cloud_stopped: 'The cloud model stopped before the report was finished. Try again later.',
  cost_changed: 'Your files have changed, and with them the most this report can cost. Check the cost above, then start again.',
  report_cost_limit: 'This report would have become more expensive than its limit, so it was stopped. Try a narrower request.',
  subscription_running: 'Your subscription is still running. Cancel it first, then tick the box.',
  invalid_title: 'Enter a name of up to 200 characters.',
  invalid_query: 'Enter up to 200 characters.',
  assist_failed: 'The model could not do this. Try again, or continue without it.',
  assist_busy: 'The model is still working on your last request. Wait a moment, then try again.',
  web_failed: 'The web search did not work, so no answer was written. No credit was used. Try again, or get an answer without the web.',
  web_failed_charged: 'The web search did not work, so no answer was written. What was used until then was taken from your credit. Try again, or get an answer without the web.',
  web_nothing: 'The web search for “{0}” found nothing, so no answer was written. The search was taken from your credit. Try other words, or get an answer without the web.',
  web_unavailable: 'Web search is not available with this model.',
  sources_changed: 'A file this answer uses was deleted. Try again to get a new answer.',
  offline: 'Cannot reach the server. Check that it is running, then try again.',
  not_answered: 'The connection was lost before your message arrived. Send it again.',
  not_arrived: 'The connection was lost before your request arrived. Send it again.',
};
const PAID_PROBLEMS = new Set(['insufficient_credit', 'trial_unavailable', 'paid_usage_disabled', 'platform_limit']);
const message = error => [problem(error), ...(PAID_PROBLEMS.has(error.code) && state.models.length ? [t('You can also use a model that needs no credit.')] : []), ...(error.searchKept ? [t('If you send the same message again within 10 minutes, the web search is not paid for twice.')] : [])].join(language === 'ja' ? '' : ' ');
const problem = error => {
  if (/_quota_exceeded$/.test(error.code))
    return t(`You have used all your messages for this ${error.code.startsWith('weekly') ? 'week' : 'month'}. More are available {0}.`, formatDate(error.resetsAt));
  if (error.code === 'insufficient_credit' && state.billing.trial?.started)
    return t('What is left of your free trial is not enough for this. You can go on with a paid plan.');
  if (error.code === 'insufficient_credit' && !state.billing.paidUntil && !state.billing.balanceMicroUsd)
    return t('Cloud models are part of the paid plans.');
  if (error.code === 'insufficient_credit' && error.maxCostMicroUsd)
    return t('This message can cost up to {0}, but your credit is {1}. Long chats and files cost more. Add credit or start a new chat.',
      usd(error.maxCostMicroUsd / 1e6, 4), usd(error.balanceMicroUsd / 1e6, 4));
  return t(ERRORS[error.code] ?? 'Something went wrong. Try again.', error.query ?? '');
};
const timeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
const formatDays = ({from, to}) => new Intl.DateTimeFormat(language, {dateStyle: 'long', timeZone: 'UTC'}).formatRange(new Date(from), new Date(to));
const fullDay = date => new Intl.DateTimeFormat(language, {dateStyle: 'full', timeZone: 'UTC'}).format(new Date(date));
const formatDay = iso => new Intl.DateTimeFormat(language, {dateStyle: 'medium'}).format(new Date(iso));
const formatDate = iso => new Intl.DateTimeFormat(language, {dateStyle: 'medium', timeStyle: 'short'}).format(new Date(iso));

/** Sends a file and says how much of it has left, in steps of a tenth. fetch() cannot say that. */
const sendFile = (path, file, progress) => new Promise((resolve, reject) => {
  const sending = new XMLHttpRequest();
  let tenths = 0;
  sending.open('POST', path);
  sending.upload.onprogress = ({loaded, total}) => { const now = Math.floor(10 * loaded / total); if (now > tenths) progress((tenths = now) * 10); };
  sending.onload = () => resolve(new Response(sending.responseText, {status: sending.status}));
  sending.onerror = () => reject(new Error('offline'));
  sending.send(file);
});

async function request(method, path, body, signal, progress) {
  let response;
  try {
    response = body instanceof Blob ? await sendFile(path, body, progress)
      : await fetch(path, {method, signal, headers: body ? {'content-type': 'application/json'} : {}, body: body && JSON.stringify(body)});
  } catch (cause) {
    if (cause.name === 'AbortError') throw cause;
    throw Object.assign(new Error('offline'), {code: 'offline'});
  }
  if (response.ok) return response;
  const detail = await response.json().catch(() => ({}));
  if (detail.error === 'unauthenticated') showAuth();
  if (detail.error === 'project_not_found') loadProjects().catch(() => {}); // deleted in another window
  throw Object.assign(new Error(detail.error), {...detail, code: detail.error});
}
const api = async (...args) => (await request(...args)).json();

/** No answer, or one that is not from the app but from something before it, such as a proxy. */
const unreachable = error => !error.code || error.code === 'offline';

/** Starts a report or a picture once, also if the connection breaks and it is asked for again: the server knows the id. */
async function startOnce(path, body, line) {
  const key = JSON.stringify(body);
  if (state.asked[path]?.key !== key) state.asked[path] = {key, id: crypto.randomUUID()};
  const {id} = state.asked[path], list = path.split('?')[0].split('/').pop();
  try { await api('POST', path, {...body, id}); }
  catch (error) {
    if (!unreachable(error)) throw error;
    const lost = t('Connection lost. As soon as you are connected again, this page checks whether your request arrived.');
    let known = null;
    while (!known) {
      if (line.textContent !== lost) line.textContent = lost; // said once to a screen reader
      await new Promise(resolve => setTimeout(resolve, 2000));
      try { known = (await api('GET', path))[list]; } catch (again) { if (!unreachable(again)) throw again; }
    }
    if (!known.some(job => job.id === id)) throw Object.assign(new Error('not_arrived'), {code: 'not_arrived'});
  }
  delete state.asked[path];
  return id;
}

/** Help before a message, done and paid for once, however often the connection breaks. Only `signal` stops it. */
async function helpOnce(path, body, signal, line) {
  const requestId = crypto.randomUUID(), stop = () => { api('DELETE', `/api/assist/${requestId}`).catch(() => {}); };
  signal.addEventListener('abort', stop);
  try {
    for (;;) {
      try { return await api('POST', path, {...body, requestId}, signal); }
      catch (error) { if (signal.aborted || !unreachable(error)) throw error; }
      line.textContent = t('Connection lost. This goes on as soon as you are connected again.');
      await new Promise(resolve => setTimeout(resolve, 2000));
      signal.throwIfAborted();
    }
  } finally { signal.removeEventListener('abort', stop); }
}

// ---- Sign in ----
/** The page is loaded again, so nothing of this account can be left in it for the next person. */
function leave(note = '') {
  for (const form of document.forms) form.reset(); // some browsers fill them in again after loading
  sessionStorage.removeItem('paying');
  if (note) sessionStorage.setItem('auth-note', note);
  location.reload();
}

function showAuth() {
  if (!$('auth').hidden) return; // several requests can be refused at once
  // Who is signed out in the middle of something comes back to it.
  const back = state.email ? {conversation: state.conversation?.id, report: state.report?.id,
    dialog: ['report-dialog', 'pictures', 'memory', 'skills', 'tasks'].find(id => $(id).open)} : null;
  state.abort?.abort();
  state.suggest?.abort();
  state.searching?.abort();
  clearTimeout(state.typing);
  clearTimeout(state.poll);
  $('search').value = '';
  $('search-status').hidden = true;
  Object.assign(state, {...FEW, found: null, project: null, projects: [], conversation: null, conversations: [], listed: undefined, reports: [], report: null, back});
  for (const id of ['messages', 'report']) $(id).replaceChildren();
  $('title').textContent = '';
  renderConversations();
  renderReports();
  for (const dialog of document.querySelectorAll('dialog[open]')) dialog.close();
  $('workspace').hidden = true;
  $('auth').hidden = false;
  $('recovery-new').replaceChildren();
  // Who was never here wants an account, not a form to sign in.
  setAuthMode(localStorage.getItem('known') ? 'login' : 'register');
  showOffer();
  if (back) {
    $('auth-form').email.value = state.email;
    $('auth-form').password.focus();
  }
  const note = back ? 'You have been signed out. This happens after 30 days, after two weeks without use, and when you change your password or sign out all other devices. Sign in again to go on. What you wrote is still here.' : sessionStorage.getItem('auth-note');
  sessionStorage.removeItem('auth-note');
  if (note) $('auth-note').textContent = t(note);
}

/** What a visitor should know before giving an address: what can be tried, and what it costs afterwards. */
async function showOffer() {
  const {trialMessages, fromCents, terms = null, contact = null, mail = false} = await api('GET', '/api/welcome').catch(() => ({}));
  Object.assign(state, {terms, mail});
  showLegal(contact);
  setAuthMode(state.authMode, true);
  $('offer').replaceChildren(...[
    trialMessages && t('Try it free: about {0} short {0:message|messages}, no card needed.', new Intl.NumberFormat(language).format(trialMessages)),
    fromCents && t('Plans from {0} a month. When the credit is used up, the AI stops: it never costs more than you chose.', usd(fromCents / 100).replace('.00', '')),
  ].filter(Boolean).map(text => element('li', '', text)));
  $('offer').hidden = state.authMode !== 'register' || !$('offer').children.length;
}

/** Links to the pages about the service, if it is one with a seller. */
function showLegal(contact) {
  for (const links of document.querySelectorAll('.legal-links')) links.hidden = !contact;
  for (const link of document.querySelectorAll('[data-page]')) link.href = `/${link.dataset.page}${language === 'ja' ? '/ja' : ''}`;
  if (contact) for (const link of document.querySelectorAll('[data-contact]')) link.href = `mailto:${contact}`;
}

/** login, register, forgot (asks for a letter), reset (came with its link) or recover (with a recovery code). same: only what is known of the service has changed. */
function setAuthMode(mode, same = false) {
  state.authMode = mode;
  const label = {login: 'Sign in', register: 'Create account', forgot: 'Send me a link', recover: 'Set a new password', reset: 'Set a new password'}[mode], form = $('auth-form');
  if (!same) $('auth-note').textContent = '';
  $('offer').hidden = mode !== 'register' || !$('offer').children.length;
  $('auth-title').textContent = $('auth-submit').textContent = t(label);
  $('auth-switch').textContent = t({login: 'Create an account', register: 'I already have an account'}[mode] ?? 'Back to sign in');
  $('auth-forgot').hidden = mode !== 'login';
  $('auth-code').hidden = $('forgot-hint').hidden = mode !== 'forgot';
  $('recovery-code').hidden = mode !== 'recover';
  $('recover-hint').hidden = mode !== 'recover' || state.mail;
  $('recover-hint-mail').hidden = mode !== 'recover' || !state.mail;
  form.code.required = mode === 'recover';
  $('auth-email').hidden = mode === 'reset'; // the link says whose password it is
  form.email.required = mode !== 'reset';
  $('auth-password').hidden = mode === 'forgot';
  form.password.required = mode !== 'forgot';
  $('agree').hidden = !(mode === 'register' && state.terms);
  form.agree.required = !$('agree').hidden;
  if (!same) form.code.value = '';
  $('password-label').textContent = t(['recover', 'reset'].includes(mode) ? 'New password' : 'Password');
  $('password-hint').hidden = ['login', 'forgot'].includes(mode);
  form.password.autocomplete = mode === 'login' ? 'current-password' : 'new-password';
  if (!same) $('auth-error').textContent = '';
}
$('auth-switch').onclick = () => setAuthMode(state.authMode === 'login' ? 'register' : 'login');
$('auth-forgot').onclick = () => { setAuthMode(state.mail ? 'forgot' : 'recover'); $('auth-form').password.value = ''; };
$('auth-code').onclick = () => setAuthMode('recover');
$('auth-form').onsubmit = async event => {
  event.preventDefault();
  const form = event.target;
  $('auth-submit').disabled = true;
  $('auth-error').textContent = '';
  try {
    if (state.authMode === 'forgot') {
      await api('POST', '/api/forgot', {email: form.email.value, language});
      setAuthMode('login');
      $('auth-note').textContent = t('If there is an account with this address, a letter with a link is on its way. The link works for an hour. Look in your spam folder too.');
      $('auth-submit').disabled = false;
      return;
    }
    const recovering = state.authMode === 'recover', resetting = state.authMode === 'reset', email = form.email.value, password = form.password.value;
    if (resetting) await api('POST', '/api/reset', {token: state.resetToken, newPassword: password});
    else if (recovering) await api('POST', '/api/recover', {email, code: form.code.value, newPassword: password});
    else if (state.authMode === 'register') await api('POST', '/api/register', {email, password, language, ...(form.agree.checked && {terms: state.terms})});
    else await api('POST', '/api/login', {email, password});
    form.reset();
    await start();
    if (resetting) { state.resetToken = null; news(t('Your new password is set. You are signed out on all other devices.')); }
    if (recovering) news(t('Your new password is set, and the recovery code is used up. Create a new one under Account.'));
  } catch (error) { $('auth-error').textContent = message(error); }
  $('auth-submit').disabled = false;
};
$('sign-out').onclick = async () => {
  try { await endTemporary(); await api('POST', '/api/logout'); leave(); } catch (error) { notice(message(error)); }
};

// Another person may have signed in meanwhile in another window of this browser, or this one was signed out: better known before writing.
document.addEventListener('visibilitychange', async () => {
  if (document.hidden || $('workspace').hidden) return;
  const me = await api('GET', '/api/me').catch(() => null);
  if (me && me.email !== state.email) return leave();
  if (me && state.unconfirmed !== me.unconfirmed) { state.unconfirmed = me.unconfirmed; renderEmpty(); } // the link was opened in another window
});

// ---- Workspace ----
async function start() {
  const me = await api('GET', '/api/me'), {back} = state;
  if (state.email && state.email !== me.email) return leave();
  Object.assign(state, {email: me.email, back: null, newTerms: me.newTerms, unconfirmed: me.unconfirmed});
  showLegal(me.contact);
  localStorage.setItem('known', '1');
  const draft = state.editing ? input.value : '';
  $('email').textContent = me.email;
  showRecoveryState(me.hasRecoveryCode);
  $('auth').hidden = true;
  $('workspace').hidden = false;
  $('use-web').checked = false; // it costs more, so nobody inherits it from the last person
  open(null);
  if (draft) input.value = draft;
  resize(); // while it was hidden it had no height
  // Also the project is known before the first message, or its chat would end up outside.
  const inProject = loadProjects(localStorage.getItem('project'));
  state.starting = Promise.all([inProject, loadBilling().then(loadModels)]);
  await Promise.all([state.starting, inProject.then(loadContents), loadUsage(), loadSkills(), loadMemory(), loadPictures(), Promise.all([state.starting, inProject]).then(loadTasks)]);
  if (back?.report) await showReport(back.report);
  else if (back?.conversation) await openById(back.conversation);
  if (back?.dialog) $(back.dialog).showModal(); else input.focus();
  followPayment();
}

async function loadModels() {
  const {models, preferred, cloud, webSearch, assistMicroUsd, suggestMicroUsd} = await api('GET', '/api/models');
  Object.assign(state, {models, cloudModels: cloud, webSearch, assistMicroUsd, suggestMicroUsd, preferred: preferred ?? models[0], cloud: cloud.map(m => m.id), writers: cloud.filter(m => m.reportLimitMicroUsd)});
  const previous = [$('model').value, localStorage.getItem('model'), preferred].find(id => id && [...models, ...state.cloud].includes(id));
  const local = models.map(id => new Option(id, id));
  if (cloud.length) {
    const group = (label, options) => { const g = document.createElement('optgroup'); g.label = label; g.append(...options); return g; };
    $('model').replaceChildren(...(local.length ? [group(t('On this computer (free)'), local)] : []),
      group(t('Cloud (uses credit)'), cloud.map(({id, name}) => new Option(name, id))));
  } else $('model').replaceChildren(...local);
  if (previous) $('model').value = previous;
  renderEmpty();
}
const isCloud = () => state.cloud.includes($('model').value);
$('model').onchange = () => { localStorage.setItem('model', $('model').value); renderEmpty(); showLastActions(); };
$('use-web').onchange = renderEmpty;
$('cloud-note').open = !localStorage.getItem('cloud-note'); // in full until the first message, then one line
$('use-files').onchange = renderEmpty;

const usd = (value, digits = 2) => new Intl.NumberFormat(language, {style: 'currency', currency: 'USD', maximumFractionDigits: digits}).format(value);
const roundedUp = microUsd => usd(Math.ceil(microUsd / 100) / 1e4, 4);
const DAYS = 31; // of the longest month, so that nothing is promised that a month does not hold
const nextPaymentText = ({at, cents} = state.billing.nextPayment) => cents === null
  ? t('Your next payment is on {0}. Its amount is shown under “Manage or cancel”.', formatDay(at)) : t('Your next payment of {0} is on {1}.', usd(cents / 100), formatDay(at));

async function loadBilling() {
  const billing = state.billing = await api('GET', '/api/billing');
  $('open-billing').hidden = !billing.available;
  const running = billing.subscription === 'running';
  $('cancel-first').hidden = !running;
  $('delete-account').cancelled.required = running;
  $('credit-lost').hidden = !(billing.balanceMicroUsd > 0);
  if (!billing.available) return;
  const {paidUntil, nextPayment, topUp, canBuy, trial} = billing, credit = usd(billing.balanceMicroUsd / 1e6, 4);
  $('billing-balance').textContent = credit;
  $('billing-plan').textContent = paidUntil
    ? t(running ? nextPayment ? 'You have the {0} plan.' : 'You have the {0} plan until {1}. Each monthly payment extends it.'
      : 'Your subscription is cancelled, so there are no further monthly payments. You keep the {0} plan until {1}. Credit that is left stays usable.', billing.plan?.name, formatDay(paidUntil))
    : t(running ? 'Your subscription is running, but its last payment is missing or was refunded, so you have the free plan. Check it under “Manage or cancel”.' : 'You have the free plan.');
  $('billing-next').hidden = !nextPayment;
  if (nextPayment) $('billing-next').textContent = `${nextPaymentText()} ${t('If you do not want it, cancel before that day under “Manage or cancel”.')}`;
  const many = n => new Intl.NumberFormat(language).format(n);
  const card = (name, priceCents, messages, current, ...details) => {
    const item = element('li'), limits = element('p', 'free-models', t('Models without credit: {0} {0:message|messages} a week, {1} a month', many(messages.weekly), many(messages.monthly)));
    if (current) item.setAttribute('aria-current', 'true');
    item.append(element('h3', '', current ? t('{0} (your plan)', name) : name), element('span', 'price', t('{0} a month', usd(priceCents / 100).replace('.00', ''))), ...details, limits);
    return item;
  };
  // People know how much they write on a day, not in a month. The numbers are for the model they would use.
  const chosen = models => models.find(m => m.id === $('model').value) ?? models[0], day = n => many(Math.floor(n / DAYS));
  const free = card(t('Free'), 0, billing.freeMessages, !billing.plan);
  const opened = new Set([...document.querySelectorAll('#plans details[open]')].map(d => d.dataset.plan)); // this runs again while somebody reads
  free.classList.add('free-models'); // without a model that needs no credit it would be an empty promise
  $('plans').replaceChildren(free, ...billing.plans.map(({id, name, priceCents, creditMicroUsd, messages, paymentLink, enoughFor, pictures}) => {
    const {short, longest} = chosen(enoughFor), daily = short < 2 * DAYS ? '' : !longest ? t('About {0} short messages a day', day(short)) : longest < 2 * DAYS
      ? t('About {0} short messages a day, or {1} a month in very long chats', day(short), many(longest))
      : t('About {0} short messages a day, or {1} in very long chats', day(short), day(longest));
    const month = element('details', 'hint');
    month.dataset.plan = id;
    month.open = !daily || opened.has(id);
    month.append(element('summary', '', t('{0} of credit for cloud models a month', usd(creditMicroUsd / 1e6))), ...enoughFor.map(({name, short, longest, reports}) => element('p', 'hint', `${name}: ${[t('about {0} short {0:message|messages}', many(short)), longest && t('about {0} {0:message|messages} in very long chats', many(longest)),
        reports && t('at least {0} {0:report|reports}', many(reports))].filter(Boolean).join(t(', or '))}`)),
      ...(pictures ? [element('p', 'hint', t('Pictures: at least {0}', many(pictures)))] : []));
    const item = card(name, priceCents, messages, billing.plan?.id === id, element('p', '', daily), month);
    if (paymentLink) {
      const buy = element('a', 'button primary', t('Subscribe to {0}', name));
      Object.assign(buy, {href: paymentLink, target: '_blank', rel: 'noopener'});
      item.append(buy);
    }
    return item;
  }));
  $('plans-model').textContent = t('Messages a day: estimated for {0}.', chosen(billing.plans[0].enoughFor).name);
  $('plans-model').hidden = !document.querySelector('#plans li > p:not(.free-models, :empty)');
  $('billing-change').hidden = !(billing.planChanges && running && paidUntil);
  $('billing-before').hidden = !canBuy; // whoever can subscribe reads it before the buttons
  $('billing-refund').hidden = canBuy;
  $('billing-closed').hidden = canBuy || running || Boolean(paidUntil);
  $('billing-more').hidden = $('billing-topup').hidden = !topUp;
  if (topUp) {
    $('billing-more').href = topUp.paymentLink;
    $('topup-price').textContent = t('Used up your credit? {0} once adds {1} of credit.', usd(topUp.priceCents / 100), usd(topUp.creditMicroUsd / 1e6));
  }
  $('billing-portal').href = billing.portalLink;
  $('billing-portal').hidden = !billing.isCustomer;
  $('plan').hidden = false;
  $('plan-name').textContent = paidUntil ? t('{0} plan, credit {1}', billing.plan?.name, credit) : trial?.started ? t('Free trial, credit {0}', credit) : t('Free plan');
  $('billing-trial').hidden = !trial;
  if (trial) $('billing-trial').textContent = trial.started ? t('This credit is your free trial. You get it once.')
    : t('You can try the cloud models free, once, with {0} of credit. It starts with your first message to one.', usd(trial.creditMicroUsd / 1e6));
  $('plan-open').hidden = !canBuy;
  $('credit-low').firstElementChild.textContent = t('Your credit is low: {0}.', credit);
  $('credit-low').lastElementChild.textContent = t(topUp ? 'Add credit' : 'See the paid plans');
  $('credit-low').lastElementChild.hidden = !topUp && !canBuy;
  if ($('report-dialog').open) showReportShort();
  if ($('pictures').open && state.pictures) showPictureCost();
  if ($('tasks').open) showTaskPrice();
  renderEmpty();
}
const CHANGES = {chat: 'Chat', task: 'Task at a set time', report: 'Report', picture: 'Picture', trial: 'Free trial', credit: 'Credit from a payment', refund: 'Refunded or disputed payment'};
async function loadHistory() {
  const {entries, more} = await api('GET', '/api/billing/history'), box = $('billing-history');
  const amount = new Intl.NumberFormat(language, {style: 'currency', currency: 'USD', maximumFractionDigits: 6, signDisplay: 'exceptZero'});
  const time = new Intl.DateTimeFormat(language, {dateStyle: 'medium', timeStyle: 'short'});
  box.querySelector('tbody').replaceChildren(...entries.map(({at, kind, model, amountMicroUsd, highest}) => {
    const row = element('tr'), what = element('td', '', t(CHANGES[kind]));
    if (model) what.append(element('small', '', model));
    if (highest) what.append(element('small', '', t('Highest possible cost, because the real one was not reported.')));
    row.append(element('td', '', time.format(new Date(at))), what, element('td', '', amount.format(amountMicroUsd / 1e6)));
    return row;
  }));
  box.querySelector('.table').hidden = !entries.length;
  $('history-empty').textContent = t('Nothing yet.');
  $('history-empty').hidden = entries.length > 0;
  $('history-more').hidden = !more;
}
$('billing-history').ontoggle = event => { if (event.target.open) loadHistory().catch(error => {
  $('history-empty').textContent = message(error); // a notice would be behind the dialog
  $('history-empty').hidden = false;
}); };

/** Stands at the button that was pressed, because the reason was there before and nothing else would change. */
const NOT_STARTED = 'Not started yet. The reason is above.';

/** Says in a form that the credit is too small for this, before somebody has filled it in, and leads to more. True when it is. */
function showShort(id, costMicroUsd, text) {
  const {available, trial, balanceMicroUsd, paidUntil, canBuy, topUp} = state.billing, left = trial && !trial.started ? trial.creditMicroUsd : balanceMicroUsd;
  const short = available && costMicroUsd > left, [words, button] = $(id).children;
  $(id).hidden = !short;
  if (!short) {
    const line = $(id.replace('short', 'error'));
    if (line.textContent === t(NOT_STARTED)) line.textContent = '';
    return false;
  }
  words.textContent = left || paidUntil ? text(usd(left / 1e6, 4), Boolean(trial)) : t('Cloud models are part of the paid plans.');
  button.hidden = !canBuy && !topUp;
  button.textContent = t(canBuy ? 'See the paid plans' : 'Add credit');
  return true;
}
// The plans open above the form, so what was written stays.
for (const id of ['report-short', 'picture-short', 'task-short']) $(id).lastElementChild.onclick = () => $('open-billing').click();

/** An error that a paid plan or more credit would solve gets a button that leads there. */
function offerPlan(code) {
  const {available, canBuy, topUp} = state.billing, credit = ['insufficient_credit', 'trial_unavailable'].includes(code);
  const label = !available ? null : canBuy && (credit || /_quota_exceeded$/.test(code)) ? 'See the paid plans' : topUp && credit ? 'Add credit' : null;
  $('notice-plan').hidden = !label;
  if (label) $('notice-plan').firstElementChild.textContent = t(label);
}
$('open-billing').onclick = $('plan-open').onclick = $('empty-plan').onclick = $('credit-low').lastElementChild.onclick = $('renewal').children[1].onclick = $('notice-plan').firstElementChild.onclick = async () => {
  toggleMenu(false);
  try { await loadBilling(); $('billing-paying').hidden = !paying() || !$('billing-paying').textContent; $('billing-history').open = false; $('billing').showModal(); } catch (error) { notice(message(error)); }
};

/** From the click on a link to Stripe until the payment arrives here, at most an hour: {payments, at}, otherwise null. */
function paying() {
  const started = JSON.parse(sessionStorage.getItem('paying')); // a phone may load the page again meanwhile
  return started && Date.now() - started.at < 3_600_000 ? started : null;
}
for (const event of ['click', 'auxclick']) $('billing').addEventListener(event, ({target}) => {
  if (!target.closest('#plans a, #billing-more')) return;
  sessionStorage.setItem('paying', JSON.stringify({payments: state.billing.payments, at: Date.now()}));
  $('billing-paying').hidden = true; // of an earlier payment
  $('billing-paying').textContent = '';
});
let payingTimer = null;
/** Stripe reports a payment some moments after it was made. Whoever still sees the old plan then might pay again. */
async function followPayment() {
  if (!paying() || document.hidden || $('workspace').hidden) return;
  const line = $('billing-paying'), {payments} = await api('GET', '/api/billing').catch(() => state.billing), started = paying();
  clearTimeout(payingTimer);
  if (!started) return;
  const arrived = payments > started.payments;
  if (arrived) {
    sessionStorage.removeItem('paying');
    await Promise.all([loadBilling(), loadUsage(), $('billing-history').open && loadHistory()]).catch(() => {});
  } else payingTimer = setTimeout(followPayment, 3000);
  const text = arrived ? t('Your payment has arrived. Your credit is now {0}.', usd(state.billing.balanceMicroUsd / 1e6, 4))
    : t('Stripe has not reported a payment yet. If you have paid, your credit appears here by itself; please do not pay a second time. If you have not paid, nothing was taken.');
  if (arrived) news($('billing').open ? '' : text);
  if (line.textContent === text && !line.hidden) return;
  line.hidden = false;
  line.textContent = text;
  if ($('billing').open) line.scrollIntoView({block: 'nearest'}); // on a phone it may be above
}
document.addEventListener('visibilitychange', followPayment);
// Back from Stripe's page: show the new balance without a reload.
document.addEventListener('visibilitychange', () => { if (!document.hidden && !$('workspace').hidden && (state.billing.available || ['billing', 'report-dialog', 'pictures'].some(id => $(id).open))) Promise.all([loadBilling(), loadUsage(), $('billing-history').open && loadHistory()]).catch(() => {}); });
$('retry-models').onclick = () => loadModels().catch(error => notice(message(error)));

// ---- Projects ----
/** The same path for the project that is open. */
const here = (path, query = '') => { const all = [state.project && `project=${state.project}`, query].filter(Boolean).join('&'); return all ? `${path}?${all}` : path; };
const projectName = (id = state.project) => state.projects.find(p => p.id === id)?.name ?? t('No project');
const projectOptions = () => [new Option(t('No project'), ''), ...state.projects.map(p => new Option(p.name, p.id))];
const loadContents = () => Promise.all([loadConversations(), loadReports(), loadFiles()]);

/** wanted: the project to open; if it is gone, none. */
async function loadProjects(wanted = state.project) {
  ({projects: state.projects, full: state.projectsFull} = await api('GET', '/api/projects'));
  const before = state.project;
  state.project = state.projects.some(p => p.id === wanted) ? wanted : null;
  $('project').replaceChildren(...projectOptions());
  $('project-label').hidden = !state.projects.length;
  $('rename-chat').textContent = t(state.projects.length ? 'Rename or move' : 'Rename');
  showProject();
  drawProjects();
  if (!state.projects.length && $('project-form').hidden) showProjects(); // before the wait below
  if (before && before !== state.project) await loadContents();
}
function showProject() {
  const some = state.projects.length > 0;
  $('project').value = state.project ?? '';
  $('files-project').hidden = !some;
  $('files-project').textContent = state.project ? t('These files belong to “{0}”. Chats and reports outside this project do not use them.', projectName())
    : t('These files are in no project. Chats and reports in a project do not use them.');
  $('report-files').textContent = state.project ? t('The report uses the files of “{0}”.', projectName()) : t(some ? 'The report uses the files that are in no project.' : 'The report uses all your files.');
}
async function openProject(id) {
  if (id === state.project) return;
  state.project = id;
  if (id) localStorage.setItem('project', id); else localStorage.removeItem('project');
  showProject();
  await loadContents();
}
/** A chat or a report was opened that may be in another project. */
async function followProject(id) {
  if (id && !state.projects.some(p => p.id === id)) await loadProjects();
  await openProject(id);
}
$('project').onchange = async () => {
  if (state.abort) { showProject(); return notice(t(ERRORS.conversation_busy)); }
  const id = $('project').value || null, onPhone = document.body.classList.contains('menu-open');
  open(null);
  toggleMenu(onPhone); // stays, to show the chats of this project
  try { await openProject(id); } catch (error) { notice(message(error)); }
};

let editingProject = null;
/** What the instructions add to a message with the model that is chosen. An estimate, like all counts of tokens here. */
function showProjectCost() {
  const model = state.cloudModels?.find(m => m.id === $('model').value), text = $('project-form').elements.instructions.value.trim();
  const tokens = [...text].reduce((sum, c) => sum + (c.codePointAt(0) < 128 ? 0.25 : 1), 0);
  $('project-cost').textContent = !text ? '' : model ? t('Sent with every message in this project. With {0} that adds about {1} to each.', model.name, roundedUp(tokens * model.inputUsdPerMillion))
    : t('Sent with every message in this project.');
}
$('project-form').elements.instructions.oninput = showProjectCost;
function editProject({name = '', instructions = '', id = null} = {}) {
  editingProject = id;
  $('project-form').elements.name.value = name;
  $('project-form').elements.instructions.value = instructions;
  showProjectCost();
  $('project-form-label').textContent = t(id ? 'Name of the project' : 'Name of a new project');
  $('save-project').textContent = t(id ? 'Save' : 'Create project');
  $('projects-error').textContent = '';
}
function openProjectForm(project) {
  editProject(project);
  showForm('project', true, state.projects.length > 0);
  $('project-form').elements.name.select();
}
/** The list, or the form when there is none. */
function showProjects() {
  const some = state.projects.length > 0;
  editProject();
  showForm('project', !some, some);
}
function drawProjects() {
  $('project-list').replaceChildren(...(state.projects.length ? state.projects.map(project => {
    const {id, name, instructions} = project, item = element('li'), text = element('span', '', name);
    text.dir = 'auto';
    item.dataset.id = id;
    item.dataset.words = `${name} ${instructions}`;
    if (instructions) text.append(element('small', 'hint', instructions.length > 100 ? `${instructions.slice(0, 99).toWellFormed()}…` : instructions));
    const action = (label, run) => {
      const button = element('button', 'link', t(label));
      button.setAttribute('aria-label', `${t(label)} ${name}`);
      button.onclick = run;
      return button;
    };
    item.append(text, action('Edit', () => openProjectForm(project)), action('Delete', async () => {
      if (!confirm(t('Delete the project “{0}”? Its chats, files and reports are kept. You find them under “No project”.', name))) return;
      $('projects-error').textContent = '';
      try {
        await api('DELETE', `/api/projects/${id}`);
        await loadProjects();
        if (!state.project) await loadContents(); // what was in it is here now
      } catch (error) { $('projects-error').textContent = message(error); }
    }));
    return item;
  }) : [element('li', 'hint', t('No projects yet.'))]));
  filterList('project');
}
$('open-projects').onclick = () => {
  toggleMenu(false);
  $('project-search').value = '';
  showProjects();
  $('projects').showModal();
  loadProjects().then(() => { if ($('project-form').hidden !== state.projects.length > 0) showProjects(); }).catch(error => { $('projects-error').textContent = message(error); });
};
$('new-project').onclick = () => { if (hasRoom(state.projectsFull, 'too_many_projects', $('projects-error'))) openProjectForm(); };
$('cancel-project').onclick = () => { const id = editingProject; showProjects(); showLine('project', id); };
$('project-form').onsubmit = async event => {
  event.preventDefault();
  const renamed = editingProject;
  $('save-project').disabled = true;
  try {
    const {id, name} = await api(renamed ? 'PUT' : 'POST', renamed ? `/api/projects/${renamed}` : '/api/projects', {name: event.target.elements.name.value, instructions: event.target.elements.instructions.value});
    await loadProjects();
    showProjects();
    showLine('project', id);
    renderEmpty();
    if (!renamed && !state.abort) {
      open(null);
      await openProject(id);
      $('projects').close();
      news(t('You are now in “{0}”. New chats, files and reports belong to it.', name));
      input.focus();
    }
  } catch (error) { $('projects-error').textContent = message(error); }
  $('save-project').disabled = false;
};

/** newest: after an answer only the first few can have changed, and a list of hundreds would take more than the answer. */
async function loadConversations(newest = null) {
  const {project} = state, part = newest && state.listed === project;
  let {conversations, more} = await api('GET', here('/api/conversations', `count=${part ? newest : state.chatCount}`));
  if (project !== state.project) return; // another one was opened meanwhile
  if (part && more) {
    conversations = [...conversations, ...state.conversations.filter(c => !conversations.some(n => n.id === c.id))];
    more = state.moreChats || conversations.length > state.chatCount;
  }
  Object.assign(state, {conversations: conversations.slice(0, state.chatCount), moreChats: more, listed: project});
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
  const {found} = state, shown = found?.conversations ?? state.conversations;
  $('search').hidden = !state.conversations.length && !state.reports.length && !state.projects.length && !found;
  $('chats-group').hidden = !shown.length;
  $('skip-list').hidden = shown.length <= 10;
  $('more-chats').hidden = !state.moreChats || Boolean(found);
  $('conversations').replaceChildren(...shown.map(({id, title, excerpt, project, unread}) => {
    const [, date, request] = /^(\d{4}-\d\d-\d\d) (.+)$/s.exec(title) ?? []; // an answer of a task: the date would take the place of the words
    const day = Date.parse(date); // NaN if it only looks like one
    const button = element('button', unread ? 'unread' : '', title === 'New chat' ? t(title) : day ? request : title);
    if (unread) button.prepend(element('span', 'visually-hidden', `${t('New')}: `));
    if (day) button.append(element('span', 'excerpt', new Intl.DateTimeFormat(language, {dateStyle: 'medium', timeZone: 'UTC'}).format(day)));
    if (excerpt) button.append(element('span', 'excerpt', excerpt));
    if (found && project !== state.project) button.append(element('span', 'excerpt', projectName(project))); // all chats are searched
    if (id === state.conversation?.id) button.setAttribute('aria-current', 'true');
    button.onclick = () => openById(id);
    const item = element('li');
    item.append(button);
    return item;
  }));
}

/** Shows more of a list and goes on at its first new entry. */
async function showMore(list, load) {
  const before = $(list).children.length;
  try { await load(); } catch (error) { return notice(message(error)); }
  $(list).children[before]?.firstElementChild.focus();
}
$('skip-list').onclick = () => { [$('plan-open'), $('open-projects')].find(b => b.checkVisibility()).focus(); };
$('more-chats').onclick = () => { state.chatCount += 200; showMore('conversations', loadConversations); };
$('more-reports').onclick = () => {
  if (state.found) return showMore('reports', () => { state.found.all = true; renderReports(); });
  state.reportCount += 100;
  showMore('reports', loadReports);
};

$('search').oninput = () => {
  clearTimeout(state.typing);
  state.searching?.abort();
  const query = $('search').value.trim();
  if (query) { state.typing = setTimeout(() => search(query), 250); return; }
  state.found = null;
  $('search-status').hidden = true;
  renderConversations();
  renderReports();
};
async function search(query) {
  const abort = state.searching = new AbortController();
  $('search-status').hidden = false;
  try {
    const {conversations, more, reports, moreReports} = await api('POST', '/api/conversations/search', {query}, abort.signal), [c, r] = [conversations.length, reports.length];
    if (abort.signal.aborted) return;
    state.found = {conversations, reports};
    $('search-status').textContent = more || moreReports ? t('Only the newest are shown. Add a word to find older ones.') : c && r ? t('{0} {0:chat|chats} and {1} {1:report|reports} found', c, r)
      : c ? t('{0} {0:chat|chats} found', c) : r ? t('{0} {0:report|reports} found', r) : t('No chat or report has all of these words.');
    renderConversations();
    renderReports();
    document.querySelector('#sidebar nav').scrollTop = 0; // the list may have been scrolled before
  } catch (error) { if (!abort.signal.aborted) $('search-status').textContent = message(error); }
}

$('chat-actions').addEventListener('click', () => { if ($('chat-actions').matches(':popover-open')) $('chat-actions').hidePopover(); });
$('rename-chat').onclick = () => {
  $('rename-error').textContent = '';
  $('rename-form').elements.title.value = state.conversation.title === 'New chat' ? '' : state.conversation.title;
  $('rename-project').hidden = !state.projects.length;
  $('rename-form').elements.project.replaceChildren(...projectOptions());
  $('rename-form').elements.project.value = state.conversation.project ?? '';
  $('rename').showModal();
  $('rename-form').elements.title.select();
};
$('rename-form').onsubmit = async event => {
  event.preventDefault();
  const {conversation} = state, project = event.target.elements.project.value || null;
  try {
    const {title} = await api('PUT', `/api/conversations/${conversation.id}`, {title: event.target.elements.title.value, ...(project !== conversation.project && {project})});
    conversation.title = title;
    for (const list of [state.conversations, state.found?.conversations ?? []]) for (const c of list) if (c.id === conversation.id) c.title = title;
    if (state.conversation === conversation) $('title').textContent = title;
    renderConversations();
    $('rename').close();
    if (project === conversation.project) return;
    conversation.project = project;
    if (state.conversation === conversation) await followProject(project); else await loadConversations();
  } catch (error) { $('rename-error').textContent = message(error); }
};

async function openById(id) {
  if (state.abort) return notice(t(ERRORS.conversation_busy));
  try {
    const conversation = await api('GET', `/api/conversations/${id}`);
    await followProject(conversation.project);
    const listed = state.conversations.find(c => c.id === id);
    if (listed?.unread) { delete listed.unread; loadTasks().catch(() => {}); }
    open(conversation);
  } catch (error) { notice(message(error)); }
}

const titleOf = conversation => conversation?.temporary || (!conversation && state.temporary) ? t('Temporary chat') : conversation?.title ?? t('New chat');

/** A temporary chat ends when it is left. If this fails, the server deletes it a day after its last message. */
async function endTemporary() {
  const {conversation} = state;
  if (!conversation?.temporary) return;
  state.conversation = null;
  await fetch(`/api/conversations/${conversation.id}`, {method: 'DELETE', keepalive: true}).catch(() => {}); // keepalive: also while the page is closed
}
addEventListener('pagehide', event => { if (!event.persisted) endTemporary(); });
$('temporary').onclick = () => {
  state.temporary = !state.temporary;
  $('title').textContent = titleOf(null);
  renderEmpty();
  input.focus();
};

function open(conversation) {
  clearTimeout(state.poll);
  setEditing(null);
  if (state.conversation?.id !== conversation?.id) endTemporary();
  Object.assign(state, {conversation, temporary: Boolean(conversation?.temporary), report: null, options: null});
  $('report').hidden = true;
  $('messages').hidden = $('composer').hidden = false;
  $('title').textContent = titleOf(conversation);
  $('delete-chat').hidden = $('save-chat').hidden = !conversation;
  $('rename-chat').hidden = !conversation || state.temporary;
  $('messages').replaceChildren(...(conversation?.messages ?? []).map(m =>
    m.role === 'user' ? element('li', 'user', m.content) : answerItem(m)));
  showLastActions();
  notice('');
  renderEmpty();
  renderConversations();
  renderReports();
  toggleMenu(false);
  $('scroll').scrollTop = $('scroll').scrollHeight;
  if (conversation?.answering) waitForAnswer(conversation).catch(error => notice(message(error)));
}

function renderEmpty() {
  const ready = state.models.length + state.cloud.length > 0;
  $('cloud-note').hidden = !isCloud() || Boolean(state.report);
  $('credit-low').hidden = $('cloud-note').hidden || !state.billing?.creditLow;
  // Nobody should be surprised by a payment. Said a week before, until the person has read it.
  const next = state.billing?.nextPayment;
  $('confirm-note').hidden = !state.unconfirmed;
  $('confirm-note').firstElementChild.textContent = t('We sent a link to {0}. Open it to confirm that the address is yours: the free trial and a new password need it.', state.email);
  $('new-terms').hidden = !state.newTerms;
  if (state.newTerms) $('new-terms').firstElementChild.textContent = t(new Date(state.newTerms) > new Date() ? 'New terms of service apply from {0}.' : 'The terms of service have changed on {0}.', new Intl.DateTimeFormat(language, {dateStyle: 'long', timeZone: 'UTC'}).format(new Date(state.newTerms)));
  const stopped = stoppedTasks();
  $('tasks-paused').hidden = !stopped.length || Boolean(state.report) || localStorage.getItem('tasks-paused') === stoppedKey(stopped);
  if (stopped.length) $('tasks-paused').firstElementChild.textContent = `${t('“{0}” no longer runs.', shortened(stopped[0].content, 60))} ${t(TASK_PAUSES[stopped[0].paused])}`;
  $('renewal').hidden = !next || Boolean(state.report) || new Date(next.at) - Date.now() > 7 * 86_400_000 || localStorage.getItem('renewal') === next.at;
  if (next) $('renewal').firstElementChild.textContent = nextPaymentText();
  // Nor by a model that has become dearer. Said until it was read, because the next message is the first at the new price.
  const percent = !state.report && state.billing?.dearer?.[$('model').value];
  $('dearer').hidden = !percent;
  if (percent) $('dearer').firstElementChild.textContent = t('{0} has become dearer since you last used it: a message can cost up to {1}% more.', $('model').selectedOptions[0].text, percent);
  $('use-web-label').hidden = !(isCloud() && state.webSearch);
  $('web-note').hidden = $('use-web-label').hidden || !$('use-web').checked;
  if (state.webSearch) $('web-note').textContent = t('For a web search, a short query also goes to a search service. Each search costs {0} more.', usd(state.webSearch.costMicroUsd / 1e6, 4));
  $('files-note').hidden = !(isCloud() && state.findMicroUsd && $('use-files').checked && !state.report);
  $('files-note').textContent = t('With “Use my files”, a small cloud model first reads the main words of your files to find the right passages. That costs at most {0} more.', roundedUp(state.findMicroUsd ?? 0));
  // Without a model that can choose, "Automatic" would do nothing.
  const automatic = [...$('skill').options].find(o => o.value === 'auto'), choosing = $('skill').value === 'auto' || (!$('skill').value && localStorage.getItem('skill') === 'auto');
  if (automatic) automatic.hidden = automatic.disabled = isCloud() && state.choiceMicroUsd === null;
  if (automatic?.disabled && choosing) $('skill').value = ''; // comes back with a model for which it works
  else if (automatic && !automatic.disabled && !$('skill').value && localStorage.getItem('skill') === 'auto') $('skill').value = 'auto';
  $('skill-note').hidden = !(isCloud() && state.choiceMicroUsd && choosing && !state.report);
  $('skill-note').textContent = t('A small cloud model chooses the skill first. That costs at most {0} more.', roundedUp(state.choiceMicroUsd ?? 0));
  $('empty').hidden = Boolean(state.report) || $('messages').children.length > 0;
  $('empty-project').hidden = !state.project; // on a phone the menu that names it is closed
  $('empty-project').textContent = state.projects.find(p => p.id === state.project)?.instructions ? t('Project: {0}. Its instructions apply to every answer.', projectName()) : t('Project: {0}', projectName());
  $('empty-title').textContent = t(ready ? 'What are you working on?' : 'Connect a local model');
  $('empty-text').textContent = t(isCloud() ? 'Answers come from a cloud model.' : ready
    ? 'Answers come from a model on the computer that runs this app. Your messages stay there.'
    : 'No model server was found on this computer. Install Ollama, then download a model:');
  $('empty-command').hidden = ready || hosted;
  $('retry-models').hidden = ready;
  document.body.classList.toggle('cloud-only', ready && !state.models.length);
  // Without a free model or a trial, nothing can be sent before a payment. Say so before somebody has written a message.
  const trial = state.billing?.trial, many = new Intl.NumberFormat(language).format(trial?.messages ?? 0);
  const mustPay = ready && !state.models.length && Boolean(state.billing?.canBuy) && !(trial ? trial.messages : state.billing.balanceMicroUsd);
  if (isCloud() && trial?.messages) $('empty-text').textContent = trial.started
    ? t('Answers come from a cloud model. Your free trial is enough for about {0} more short {0:message|messages}.', many)
    : t('Answers come from a cloud model. You can try it free, with about {0} short {0:message|messages}.', many);
  if (mustPay) $('empty-text').textContent = t(trial ? 'Your free trial is used up. Answers come from a cloud model, which is part of the paid plans.' : 'Answers come from a cloud model, which is part of the paid plans.');
  $('empty-plan').hidden = !mustPay;
  $('starts').hidden = !ready || state.temporary;
  $('temporary').hidden = !ready;
  $('temporary').textContent = t(state.temporary ? 'Make it a normal chat' : 'Start a temporary chat');
  $('temporary-note').hidden = !state.temporary || Boolean(state.report);
  $('temporary-note').textContent = `${t('This chat is not in your list and does not use your memory. It is deleted when you leave it or load the page again, at the latest a day after its last message.')}${isCloud()
    ? ` ${t('Its cost stays in your list of costs, without the text. Messages still go to the provider of the cloud model, which has its own rules for keeping them.')}` : ''}`;
  $('model-label').hidden = !ready;
  $('send').disabled = !ready;
  const paidHelp = paysForHelp();
  $('describe').hidden = !state.models.length && !paidHelp;
  $('ask-first').hidden = $('describe').hidden || $('messages').children.length > 0; // later messages already have a context
  $('ask-note').hidden = !paidHelp || $('ask-first').hidden;
  $('describe-note').hidden = !paidHelp;
  $('suggest-memory').parentElement.hidden = !state.models.length;
  $('suggest-paid').parentElement.hidden = !paidHelp;
  if (paidHelp) $('suggest-paid-text').textContent = t('After an answer, a small cloud model suggests what to remember. This costs at most {0} each time.', roundedUp(state.suggestMicroUsd));
  if (paidHelp) $('ask-note').textContent = t('“Ask me first” uses a small cloud model and costs at most {0}.', roundedUp(state.assistMicroUsd));
  // The one line that is always there names the price of everything that is switched on.
  const extra = [['skill-note', 'skill choice at most {0}', state.choiceMicroUsd], ['web-note', 'web search {0}', state.webSearch?.costMicroUsd],
    ['files-note', 'files at most {0}', state.findMicroUsd], ['ask-note', '“Ask me first” at most {0}', state.assistMicroUsd]].filter(([id]) => !$(id).hidden);
  $('cloud-extra').textContent = extra.length ? t('Extra: {0}.', extra.map(([, text, cost]) => t(text, roundedUp(cost))).join(' · ')) : '';
  if (paidHelp) $('describe-note').textContent = t('A small cloud model reads your instructions for this. That costs at most {0}.', roundedUp(state.assistMicroUsd));
  showOptions();
}

/** On a phone the choices around a message take one line that names them, so that the chat is seen. An empty chat has room for all, but not on a phone on its side. */
const onItsSide = matchMedia('(min-width: 35em) and (max-width: 66.875em) and (max-height: 29.99em)');
onItsSide.onchange = showOptions;
function showOptions() {
  const open = state.options ?? (!$('empty').hidden && !onItsSide.matches), chosen = select => select.selectedOptions[0]?.text, on = id => $(id).checked && !$(`${id}-label`).hidden;
  const now = [chosen($('model')), $('skill').value && t('Skill: {0}', chosen($('skill'))), on('use-files') && t('Files'), on('use-web') && t('Web')].filter(Boolean).join(' · ');
  $('composer').classList.toggle('options-open', open);
  $('options-toggle').hidden = $('model-label').hidden;
  $('options-toggle').setAttribute('aria-expanded', open);
  $('options-toggle').setAttribute('aria-label', t('Options: {0}', now));
  $('options-toggle').firstElementChild.textContent = now;
}
$('options-toggle').onclick = () => { state.options = !$('composer').classList.contains('options-open'); showOptions(); };

$('new-chat').onclick = () => {
  if (state.abort) return notice(t(ERRORS.conversation_busy));
  open(null);
  $('input').focus();
};
$('save-chat').onclick = async () => {
  if (state.abort) return notice(t(ERRORS.conversation_busy));
  try {
    const chat = await api('GET', `/api/conversations/${state.conversation.id}`), link = element('a');
    link.href = URL.createObjectURL(new Blob([chatMarkdown(chat, {t, placeOf, fullDay})], {type: 'text/markdown'}));
    link.download = fileName(chat.title);
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
  } catch (error) { notice(message(error)); }
};
$('delete-chat').onclick = async () => {
  if (state.abort) return notice(t(ERRORS.conversation_busy));
  const {report, conversation} = state;
  if (!confirm(t('Delete “{0}”? This cannot be undone.', report ? reportTitle(report) : titleOf(conversation)))) return;
  try {
    if (conversation?.temporary) state.conversation = null; // it is deleted here already
    await api('DELETE', report ? `/api/reports/${report.id}` : `/api/conversations/${conversation.id}`);
    if (state.found) for (const list of ['conversations', 'reports']) state.found[list] = state.found[list].filter(x => x.id !== (report ?? conversation).id);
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
  clearTimeout(state.meaningPoll);
  const {project} = state, {files, meaning, findMicroUsd, reportLimits} = await api('GET', here('/api/files')), had = state.files.length > 0;
  if (project !== state.project) return;
  Object.assign(state, {files, findMicroUsd, reportLimits});
  if ($('report-dialog').open) showReportShort();
  $('meaning-command').hidden = meaning.available || hosted || Boolean(findMicroUsd);
  $('meaning').textContent = findMicroUsd || (hosted && state.assistMicroUsd) ? t('Files are searched by their words and, with a cloud model, by meaning and across languages.') : !meaning.available ? t('Search finds files by their words. To also find them by meaning and across languages, download this free model:')
    : meaning.pending ? t('Preparing search by meaning: {0} {0:passage|passages} left. You can already ask questions.', meaning.pending)
      : t('Search finds files by words and by meaning, also across languages.');
  if ((meaning.available && meaning.pending || files.some(f => f.scan?.waiting)) && $('files').open) state.meaningPoll = setTimeout(() => loadFiles().catch(() => {}), 2000);
  const has = state.files.length > 0;
  $('use-files-label').hidden = !has;
  if (!has) $('use-files').checked = false;
  else if (!had) $('use-files').checked = true;
  renderEmpty();
  $('file-list').replaceChildren(...(has ? state.files.map(file => {
    const item = element('li');
    item.dataset.words = file.name;
    const remove = element('button', 'link', t('Delete'));
    remove.setAttribute('aria-label', `${t('Delete')} ${file.name}`);
    remove.onclick = async () => {
      if (!confirm(t('Delete “{0}”? This cannot be undone.', file.name))) return;
      try { await api('DELETE', `/api/files/${file.id}`); await loadFiles(); }
      catch (error) { $('files-error').textContent = message(error); }
    };
    const label = element('span', '', file.name), {total, waiting, found} = file.scan ?? {};
    if (total) label.append(element('small', 'hint', waiting === total ? t('The text is being read from the picture. You can ask about it when that is done.')
      : waiting ? t('Reading pictures of pages: {0} of {1} done. You can already ask about these.', total - waiting, total)
      : found === total ? t('Text was read from pictures. It can contain mistakes.')
        : t('{0} of {1} {1:picture|pictures} of pages gave no reliable text, so {0:it is|they are} not used.', total - found, total)));
    item.append(label);
    if (state.projects.length) {
      const place = element('select');
      place.setAttribute('aria-label', t('Project of {0}', file.name));
      place.append(...projectOptions());
      place.value = file.project ?? '';
      place.onchange = async () => {
        const to = place.value || null;
        let moved = false;
        $('files-error').textContent = '';
        try {
          await api('PUT', `/api/files/${file.id}`, {project: to});
          moved = true;
        } catch (error) { $('files-error').textContent = message(error); }
        await loadFiles().catch(() => {});
        if (moved) $('files-status').textContent = t('“{0}” is now in: {1}', file.name, projectName(to)); // when the list shows it too
        $('add-files').focus(); // the line with the choice is gone
      };
      item.append(place);
    }
    item.append(remove);
    return item;
  }) : [element('li', 'hint', t(state.project ? 'No files in this project yet. To bring in files that you already have, choose “No project” in the menu, open Files and choose this project there.' : 'No files yet. Add some, then ask questions about them.'))]));
  filterList('file');
}
/** With more than ten lines a list can be cut down to those that have all the words. name: 'file', 'skill', … */
function filterList(name) {
  const input = $(`${name}-search`), status = $(`${name}-search-status`), lines = [...$(`${name}-list`).children], plain = text => text.normalize('NFKC').toLowerCase();
  input.hidden = lines.length <= 10;
  if (input.hidden) input.value = '';
  const words = plain(input.value).split(/\s+/).filter(Boolean);
  for (const line of lines) line.hidden = !words.every(w => plain(line.dataset.words ?? '').includes(w));
  const text = words.length ? t(name === 'file' ? '{0} of {1} files shown' : '{0} of {1} shown', lines.filter(line => !line.hidden).length, lines.length) : '';
  if (status.textContent !== text) status.textContent = text; // read out once, not at every look for new files
}
for (const name of ['file', 'skill', 'memory', 'project', 'picture']) $(`${name}-search`).oninput = () => filterList(name);
/** In a long list, what was just saved comes into sight, also if the search was for something else. */
function showLine(name, id) {
  const line = [...$(`${name}-list`).children].find(line => line.dataset.id === id);
  if (line?.hidden) {
    $(`${name}-search`).value = '';
    filterList(name);
  }
  line?.scrollIntoView({block: 'nearest'});
}
/** A window shows its list or the form for one entry. Without any entry it shows both. name: 'skill', 'project' or 'task' */
function showForm(name, shown, some = true) {
  $(`${name}-form`).hidden = !shown;
  $(`${name}-all`).hidden = shown && some;
  $(`${name}-actions`).hidden = shown;
  $(`cancel-${name}`).hidden = !some;
  const close = $(`${name}-form`).querySelector('[data-close]');
  if (close) close.hidden = some;
}
/** Whoever cannot add one is told before the work, not after it. */
function hasRoom(full, code, line) {
  line.textContent = full ? message({code}) : '';
  return !full;
}
$('open-files').onclick = () => { $('file-search').value = ''; toggleMenu(false); $('files-status').textContent = $('files-error').textContent = ''; $('files').showModal(); loadFiles().catch(() => {}); };
$('open-account').onclick = () => { toggleMenu(false); $('elsewhere-state').textContent = $('elsewhere-error').textContent = ''; $('sign-out-others').hidden = true; showElsewhere().catch(error => { $('elsewhere-error').textContent = message(error); }); $('change-password').reset(); $('account-error').textContent = $('password-error').textContent = $('password-status').textContent = $('recovery-error').textContent = ''; $('recovery').reset(); $('recovery-new').replaceChildren(); $('account').showModal(); };
for (const button of document.querySelectorAll('[data-opens]')) button.onclick = () => $(button.dataset.opens).click();
for (const button of document.querySelectorAll('[data-close]')) button.onclick = () => button.closest('dialog').close();
$('add-files').onclick = () => $('file-input').click();
const isHeic = ({name, type}) => /\.hei[cf]$/i.test(name) || /^image\/hei[cf]/.test(type);
const PHOTO_PIXELS = 8_000_000; // as many as are used for reading (server/ocr-worker.mjs)
/** A photo no larger than its text needs, which also leaves out where it was taken. Other pictures that the browser can open become JPEG. */
async function readyToSend(file) {
  if (!/^image\//.test(file.type) || file.type === 'image/png') return file;
  try {
    const photo = await createImageBitmap(file), scale = Math.min(1, Math.sqrt(PHOTO_PIXELS / (photo.width * photo.height)));
    if (scale === 1 && file.type === 'image/jpeg') return file;
    const canvas = Object.assign(document.createElement('canvas'), {width: Math.round(photo.width * scale), height: Math.round(photo.height * scale)}), draw = canvas.getContext('2d');
    draw.fillStyle = 'white'; // behind transparent pictures
    draw.fillRect(0, 0, canvas.width, canvas.height);
    draw.imageSmoothingQuality = 'high';
    draw.drawImage(photo, 0, 0, canvas.width, canvas.height);
    photo.close();
    const smaller = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.8));
    return smaller ? new File([smaller], file.name.replace(/(\.\w+)?$/, end => /^\.jpe?g$/i.test(end) ? end : '.jpg'), {type: 'image/jpeg'}) : file;
  } catch { return file; } // the server says what is wrong with it
}

/** Sends a file again when the connection was lost. The server knows a file that did arrive. */
async function sendUntilThere(file, project, say) {
  for (let lost = 0; ; lost++) {
    say(t('Sending “{0}”: {1}%', file.name, 0));
    try {
      return await api('POST', `/api/files?${new URLSearchParams({name: file.name, project})}`, file, undefined,
        percent => say(percent < 100 ? t('Sending “{0}”: {1}%', file.name, percent) : t('Reading “{0}”…', file.name)));
    } catch (error) {
      if (lost && error.same) return {};
      if (!unreachable(error) || lost === 2) throw error;
    }
    say(t('Connection lost. “{0}” is sent again as soon as you are connected.', file.name));
    for (let away = true; away;) {
      await new Promise(resolve => setTimeout(resolve, 2000));
      try { await api('GET', '/api/me'); away = false; } catch (error) { if (!unreachable(error)) throw error; }
    }
  }
}
$('file-input').onchange = async event => {
  const files = [...event.target.files], project = state.project ?? '';
  event.target.value = $('file-search').value = ''; // so that the new ones are seen
  $('files-error').textContent = '';
  const failures = [];
  $('add-files').disabled = true;
  for (const chosen of files) {
    const file = await readyToSend(chosen), megabytes = /\.(?:pdf|do[ct][xm]?|p[po][ts][xm]?|xl[st][xmb]?|png|jpe?g)$/i.test(file.name) ? 20 : 1;
    if (isHeic(file)) { failures.push(`${file.name}: ${message({code: 'heic_photo'})}`); continue; }
    if (file.size > megabytes * 1024 * 1024) { failures.push(`${file.name}: ${t('this file is larger than {0} MB.', megabytes)}`); continue; }
    try {
      const {pages, unreadPages} = await sendUntilThere(file, project, text => { $('files-status').textContent = text; });
      if (unreadPages && isSheets(file.name)) continue; // an empty sheet is normal
      if (unreadPages && isSlides(file.name)) failures.push(`${file.name}: ${t('added. {0} of {1} {1:slide|slides} {0:has|have} no text, for example only a picture.', unreadPages, pages)}`);
      else if (unreadPages) failures.push(`${file.name}: ${t('added, but {0} of {1} {1:page|pages} {0:has|have} no readable text, so {0:it|they} will not be used.', unreadPages, pages)}`);
    }
    catch (error) { failures.push(`${file.name}: ${message(error)}`); }
  }
  $('add-files').disabled = false;
  $('files-status').textContent = '';
  $('files-error').textContent = failures.join('\n');
  await loadFiles().catch(() => {});
};
function showRecoveryState(exists) {
  $('recovery-state').textContent = t(exists ? 'You have a recovery code. A new one replaces it.'
    : 'If you forget your password, this code lets you set a new one. Without it, the account cannot be opened again.');
}
$('recovery').onsubmit = async event => {
  event.preventDefault();
  const form = event.target, button = form.querySelector('button');
  button.disabled = true;
  $('recovery-error').textContent = '';
  $('recovery-new').replaceChildren();
  try {
    const {code} = await api('POST', '/api/me/recovery', {password: form.password.value});
    form.reset();
    showRecoveryState(true);
    $('recovery-new').append(element('p', '', t('Write this down or save it in a password manager. It is shown only once and works once.')),
      element('code', 'recovery', code), ' ', copyButton(code));
  } catch (error) { $('recovery-error').textContent = message(error); }
  button.disabled = false;
};
async function showElsewhere(method = 'GET') {
  const {others} = await api(method, '/api/me/sessions');
  $('sign-out-others').hidden = !others;
  $('elsewhere-state').textContent = others ? t('Other devices or browsers where you are signed in: {0}', others)
    : t(method === 'DELETE' ? 'Done. You are now signed in only here.' : 'You are signed in only here.');
}
$('sign-out-others').querySelector('button').onclick = async event => {
  event.target.disabled = true;
  $('elsewhere-error').textContent = '';
  try { await showElsewhere('DELETE'); } catch (error) { $('elsewhere-error').textContent = message(error); }
  event.target.disabled = false;
};
$('change-password').onsubmit = async event => {
  event.preventDefault();
  const form = event.target, button = form.querySelector('button');
  button.disabled = true;
  $('password-error').textContent = $('password-status').textContent = '';
  try {
    await api('POST', '/api/me/password', {password: form.password.value, newPassword: form.newPassword.value});
    form.reset();
    $('password-status').textContent = t('Password changed.');
    showElsewhere().catch(() => {});
  } catch (error) { $('password-error').textContent = message(error); }
  button.disabled = false;
};
$('delete-account').onsubmit = async event => {
  event.preventDefault();
  const form = event.target;
  try {
    await api('DELETE', '/api/me', {password: form.password.value, subscriptionCancelled: form.cancelled.checked});
    leave('Your account and everything in it were deleted.');
  } catch (error) {
    $('account-error').textContent = message(error);
    if (error.code === 'subscription_running') loadBilling().catch(() => {}); // shows the box to tick
  }
};
/** Office files: lines with tabs are the rows of a table. Elsewhere, for example in code, a tab is only space. */
function withTables(name, text) {
  if (!/\.(?:do[ct]|p[po][ts]|xl[st])[xmb]?$|\.[ct]sv$/i.test(name)) return [text];
  return text.split(/((?:^|(?<=\n))[^\n]*\t[^\n]*(?:\n[^\n]*\t[^\n]*)*\n?)/).filter(Boolean).map(part => {
    if (!part.includes('\t')) return part;
    const rows = part.replace(/\n$/, '').split('\n').map(line => line.split('\t')), columns = Math.max(...rows.map(r => r.length));
    const box = element('div', 'table'), table = element('table');
    table.append(...rows.map(cells => {
      const row = element('tr');
      row.append(...Array.from({length: columns}, (_, i) => element('td', '', cells[i] ?? '')));
      return row;
    }));
    box.append(table);
    return box;
  });
}

async function openPassage({documentId, position, name, rows}) {
  try {
    const passage = await api('GET', `/api/files/${documentId}/passages/${position}`);
    $('passage-title').textContent = passage.name;
    $('passage-lines').textContent = placeOf({...passage, rows});
    $('passage-scanned').hidden = !passage.scanned;
    $('passage-text').replaceChildren(...withTables(passage.name, passage.content.trim()));
    $('passage').showModal();
  } catch (error) {
    notice(error.code === 'not_found' ? t('“{0}” has been deleted.', name) : message(error));
  }
}
const isSlides = name => /\.p[po][ts][xm]?$/i.test(name);
const isSheets = name => /\.xl[st][xmb]?$/i.test(name), isCsv = name => /\.[ct]sv$/i.test(name);
const placeOf = ({name, page, startLine, endLine, rows}) => page ? isSlides(name) ? t('slide {0}', page) : isSheets(name) ? rows ? t('sheet {0}, rows {1}–{2}', page, ...rows) : t('sheet {0}', page) : isCsv(name) ? rows ? t('rows {0}–{1}', ...rows) : t('table') : t('page {0}', page) : startLine === endLine ? t('line {0}', startLine) : t('lines {0}–{1}', startLine, endLine);

// ---- Skills ----
const skillName = ({name, builtIn}) => builtIn ? t(name) : name;
async function loadSkills() {
  ({skills: state.skills, full: state.skillsFull, choiceMicroUsd: state.choiceMicroUsd} = await api('GET', '/api/skills'));
  const previous = $('skill').value || localStorage.getItem('skill') || 'none';
  $('skill').replaceChildren(new Option(t('No skill'), ''), new Option(t('Automatic'), 'auto'),
    ...state.skills.map(s => new Option(skillName(s), s.id)));
  $('skill').value = previous === 'none' ? '' : previous;
  if ($('skill').selectedIndex < 0) $('skill').value = '';
  renderEmpty();
  const total = state.skills.reduce((n, s) => n + s.tokens, 0), largest = Math.max(...state.skills.map(s => s.tokens));
  $('skills-saving').textContent = t('All {0} skills together are about {1} tokens. A message carries at most {2} of them.', state.skills.length, total, largest);
  $('skill-list').replaceChildren(...state.skills.map(skill => {
    const item = element('li'), text = element('span'), name = element('strong', '', skillName(skill));
    text.append(name, element('br'), skill.builtIn ? t(skill.description) : skill.description);
    item.dataset.id = skill.id;
    item.dataset.words = text.textContent;
    const action = (label, run) => {
      const button = element('button', 'link', t(label));
      button.setAttribute('aria-label', `${t(label)} ${skillName(skill)}`);
      button.onclick = run;
      return button;
    };
    const download = element('a', '', t('Download'));
    download.href = `/api/skills/${skill.id}.md`;
    download.setAttribute('download', '');
    download.setAttribute('aria-label', `${t('Download')} ${skillName(skill)}`);
    item.append(text, download, ...(skill.builtIn ? [action('Copy and edit', () => editSkill({...skill, id: null, name: `${skillName(skill)} 2`}))]
      : [action('Edit', () => editSkill(skill)), action('Delete', async () => {
        if (!confirm(t('Delete “{0}”? This cannot be undone.', skill.name))) return;
        $('skills-error').textContent = '';
        try { await api('DELETE', `/api/skills/${skill.id}`); await loadSkills(); }
        catch (error) { $('skills-error').textContent = message(error); }
      })]));
    return item;
  }));
  filterList('skill');
}
let editing = null;
const roomForSkill = () => hasRoom(state.skillsFull, 'too_many_skills', $('skills-error'));
function editSkill(skill) {
  if (!skill?.id && !roomForSkill()) return;
  editing = skill?.id ?? null;
  const form = $('skill-form');
  form.reset();
  state.draft?.abort();
  $('describe-status').textContent = '';
  for (const field of ['name', 'description', 'instructions']) form.elements[field].value = skill?.[field] ?? '';
  showSkillForm(true);
  form.elements.instructions.focus();
}
function showSkillForm(shown) {
  if (!shown) state.draft?.abort();
  showForm('skill', shown);
  $('skills-error').textContent = '';
}
$('dearer').lastElementChild.onclick = async () => {
  try {
    await api('POST', '/api/models/price-read', {model: $('model').value});
    await loadBilling();
    input.focus();
  } catch (error) { notice(message(error)); }
};
$('confirm-note').lastElementChild.onclick = async event => {
  event.target.disabled = true;
  try { await api('POST', '/api/me/confirm', {language}); news(t('Sent. Look in your spam folder too.')); } catch (error) { notice(message(error)); }
  event.target.disabled = false;
};
$('new-terms').lastElementChild.onclick = async () => {
  try { await api('POST', '/api/me/terms', {terms: state.newTerms}); state.newTerms = null; renderEmpty(); input.focus(); } catch (error) { notice(message(error)); }
};
$('renewal').lastElementChild.onclick = () => { localStorage.setItem('renewal', state.billing.nextPayment.at); renderEmpty(); input.focus(); };
$('skill').onchange = () => { localStorage.setItem('skill', $('skill').value || 'none'); renderEmpty(); };
$('open-skills').onclick = () => { toggleMenu(false); showSkillForm(false); $('skill-search').value = ''; filterList('skill'); $('skills').showModal(); };
$('new-skill').onclick = () => editSkill(null);
$('cancel-skill').onclick = () => { showSkillForm(false); showLine('skill', editing); };
$('import-skill').onclick = () => { if (roomForSkill()) $('skill-file').click(); };
$('skill-file').onchange = async event => {
  const [file] = event.target.files;
  event.target.value = '';
  if (!file) return;
  $('skills-error').textContent = '';
  try {
    const {id} = await api('POST', '/api/skills', {markdown: await file.text()});
    await loadSkills();
    showLine('skill', id);
  }
  catch (error) { $('skills-error').textContent = message(error); }
};
$('skill-form').onsubmit = async event => {
  event.preventDefault();
  const {name, description, instructions} = event.target.elements;
  try {
    const {id} = await api(editing ? 'PUT' : 'POST', editing ? `/api/skills/${editing}` : '/api/skills',
      {name: name.value, description: description.value, instructions: instructions.value});
    showSkillForm(false);
    await loadSkills();
    showLine('skill', id);
  } catch (error) { $('skills-error').textContent = message(error); }
};

const localModel = () => isCloud() ? state.preferred : $('model').value;
/** Help before the work is free with a local model. Without any, a cloud model does it if the operator has chosen one for it. */
const paysForHelp = () => !state.models.length && isCloud() && state.assistMicroUsd !== null;
const helpModel = () => localModel() ?? $('model').value;
/** After help that may have cost something: the new credit, and what it was. */
function helpCost(costMicroUsd) {
  if (costMicroUsd === undefined) return '';
  loadBilling().catch(() => {});
  return costMicroUsd ? t('This took {0} of your credit.', usd(costMicroUsd / 1e6, 6)) : '';
}
/** Whoever closes the window early still pays for what was used until then. */
const helpStopped = () => { if (paysForHelp()) loadBilling().then(creditAfterStop).catch(() => {}); };
$('skills').addEventListener('close', () => state.draft?.abort());
$('describe-skill').onclick = async () => {
  const {name, description, instructions} = $('skill-form').elements, content = instructions.value.trim();
  if (!content) return instructions.focus();
  const abort = state.draft = new AbortController();
  $('describe-skill').disabled = true;
  $('skills-error').textContent = '';
  $('describe-status').textContent = t('Reading your instructions…');
  try {
    const skill = await helpOnce('/api/assist/skill', {content, model: helpModel()}, abort.signal, $('describe-status'));
    const cost = helpCost(skill.costMicroUsd);
    if (abort.signal.aborted) return;
    name.value = skill.name;
    description.value = skill.description;
    $('describe-status').textContent = `${t('Done. Check both fields, then save.')} ${cost}`;
  } catch (error) {
    if (abort.signal.aborted) return helpStopped();
    $('describe-status').textContent = helpCost(error.costMicroUsd);
    $('skills-error').textContent = message(error);
  } finally { $('describe-skill').disabled = false; }
};

// ---- Memory ----
const SWITCHES = {use: 'use-memory', suggest: 'suggest-memory', suggestPaid: 'suggest-paid'}; // stored in the account, so they hold on every device
for (const [name, id] of Object.entries(SWITCHES)) $(id).onchange = async () => {
  $(id).disabled = true;
  $('memory-error').textContent = '';
  try { await api('PUT', '/api/memories/settings', {[name]: $(id).checked}); }
  catch (error) { $(id).checked = !$(id).checked; $('memory-error').textContent = message(error); }
  finally { $(id).disabled = false; $(id).focus(); }
};
async function loadMemory() {
  // Up to 0.32 the browser kept these. Someone who switched memory off must not find it on again.
  for (const [name, id] of Object.entries(SWITCHES)) {
    if (localStorage.getItem(id) === 'no') await api('PUT', '/api/memories/settings', {[name]: false});
    localStorage.removeItem(id);
  }
  const {memories, usedTokens, maxTokens, ...settings} = await api('GET', '/api/memories');
  for (const [name, id] of Object.entries(SWITCHES)) $(id).checked = settings[name];
  $('memory-space').textContent = t('{0}% of the space is used. All notes are sent with each message.', Math.round(usedTokens / maxTokens * 100));
  $('memory-list').replaceChildren(...(memories.length ? memories.map(note => {
    const item = element('li');
    const action = (label, run) => {
      const button = element('button', 'link', t(label));
      button.setAttribute('aria-label', `${t(label)} ${note.text}`);
      button.onclick = run;
      return button;
    };
    const text = element('span', '', note.text);
    text.dir = 'auto';
    item.dataset.id = note.id;
    item.dataset.words = note.text;
    item.append(text, action('Edit', () => editMemory(note.text, note.id)), action('Delete', async () => {
      if (!confirm(t('Delete “{0}”? This cannot be undone.', note.text))) return;
      $('memory-error').textContent = '';
      try { await api('DELETE', `/api/memories/${note.id}`); if (editingNote === note.id) editMemory(''); await loadMemory(); }
      catch (error) { $('memory-error').textContent = message(error); }
    }));
    return item;
  }) : [element('li', 'hint', t('Nothing is remembered yet.'))]));
  filterList('memory');
}
let editingNote = null;
function editMemory(text, id = null) {
  editingNote = id;
  $('memory-form').text.value = text;
  $('memory-label').textContent = t(id ? 'Change the note' : 'Add a note');
  $('cancel-memory').hidden = !id;
  $('memory-error').textContent = '';
  if (text) $('memory-form').text.focus();
}
function openMemory(text = '') {
  toggleMenu(false);
  $('memory-search').value = '';
  $('memory').showModal();
  editMemory(text);
  loadMemory().catch(error => { $('memory-error').textContent = message(error); });
}
$('open-memory').onclick = () => openMemory();
$('cancel-memory').onclick = () => editMemory('');
$('memory-form').onsubmit = async event => {
  event.preventDefault();
  const text = event.target.text.value;
  try {
    const {id} = await api(editingNote ? 'PUT' : 'POST', editingNote ? `/api/memories/${editingNote}` : '/api/memories', {text});
    editMemory('');
    await loadMemory();
    showLine('memory', id);
  } catch (error) { $('memory-error').textContent = message(error); }
};

// ---- Pictures ----
const PICTURE_PROBLEMS = {
  declined: 'The provider declined this description. No credit was used. Try other words.',
  failed: 'The picture service did not make a picture. No credit was used. Try again later.',
  charged: 'No picture came back. The service may have charged for it, so the cost was taken from your credit.',
  interrupted: 'The server stopped while this picture was being made. It may have been billed, so its highest possible cost was taken from your credit.',
};
let picturesTimer = null;
async function loadPictures() {
  clearTimeout(picturesTimer);
  const data = state.pictures = await api('GET', '/api/pictures');
  $('open-pictures').hidden = !data.available;
  if (!data.available) return;
  const {pictures, isCustomer} = data, making = pictures.some(p => p.state === 'making');
  $('pictures-note').textContent = isCustomer ? t('{0} makes the picture at a cloud provider. Your description is sent there with a code in place of your name. People, text and details in the pictures can be wrong.', data.name)
    : t('Pictures are part of the paid plans.');
  $('picture-form').hidden = !isCustomer;
  $('pictures-plan').hidden = isCustomer;
  $('make-picture').disabled = making || picturesFull();
  $('pictures-actions').hidden = !pictures.length; // with many of them the button to close is always at hand
  for (const close of document.querySelectorAll('#pictures :is(form, #pictures-plan) [data-close]')) close.hidden = pictures.length > 0;
  showPictureCost();
  $('picture-list').replaceChildren(...pictures.map(pictureItem));
  filterList('picture');
  $('pictures-space').hidden = !pictures.length;
  $('pictures-save').hidden = $('account-pictures').hidden = !pictures.some(p => p.state === 'done');
  $('pictures-space').textContent = t('{0}% of your space for pictures is used.', Math.min(100, Math.ceil(data.usedBytes / data.maxBytes * 100)));
  if (making) followPictures();
}
const picturesFull = () => state.pictures.usedBytes >= state.pictures.maxBytes;
function followPictures() {
  picturesTimer = setTimeout(() => loadPictures().then(() => state.pictures.pictures.some(p => p.state === 'making') || loadBilling())
    .catch(() => { if (!$('workspace').hidden) followPictures(); }), 2000); // it is made without the connection
}
function showPictureCost() {
  const {perPictureMicroUsd, perByteMicroUsd} = state.pictures, bytes = new TextEncoder().encode($('picture-form').prompt.value.trim()).length;
  const cost = perPictureMicroUsd + Math.ceil(bytes * perByteMicroUsd);
  $('picture-cost').hidden = showShort('picture-short', $('make-picture').disabled ? 0 : cost, left => t('This picture can cost up to {0}, but your credit is {1}.', roundedUp(cost), left));
  $('picture-cost').textContent = picturesFull() ? t(ERRORS.pictures_full) : $('make-picture').disabled ? t('Your picture is being made. This can take two minutes. You can close this page meanwhile.')
    : t('Costs at most {0} of your credit. Only the real cost is taken.', roundedUp(cost));
}
function pictureItem({id, prompt, state: progress, error, costMicroUsd, createdAt, model}) {
  const item = element('li'), text = element('p', '', prompt), actions = element('div', 'actions');
  text.dir = 'auto';
  item.dataset.words = prompt;
  if (progress === 'done') {
    const image = element('img');
    Object.assign(image, {src: `/api/pictures/${id}`, alt: t('AI picture: {0}', prompt), loading: 'lazy'});
    const save = element('a', 'button', t('Download'));
    Object.assign(save, {href: image.src, download: `ai-picture-${id.slice(0, 8)}`});
    item.append(image);
    actions.append(save);
  }
  item.append(text, element('p', 'hint', progress === 'making' ? t('Being made…') : `${formatDate(createdAt)} · ${model} · ${usd(costMicroUsd / 1e6, 4)}`));
  if (error) item.append(element('p', 'error', t(PICTURE_PROBLEMS[error])));
  if (progress === 'making') return item;
  const button = (label, run) => {
    const b = element('button', '', t(label));
    b.setAttribute('aria-label', `${t(label)} ${prompt}`);
    b.onclick = () => run().catch(problem => { $('picture-error').textContent = message(problem); });
    actions.append(b);
  };
  button('Use this description', async () => {
    $('picture-form').prompt.value = prompt;
    showPictureCost();
    $('picture-form').prompt.focus();
  });
  button('Delete', async () => {
    if (!confirm(t('Delete “{0}”? This cannot be undone.', prompt.slice(0, 80)))) return;
    $('picture-error').textContent = '';
    await api('DELETE', `/api/pictures/${id}`);
    await loadPictures();
  });
  item.append(actions);
  return item;
}
$('open-pictures').onclick = () => {
  toggleMenu(false);
  $('picture-error').textContent = $('picture-search').value = '';
  $('pictures').showModal();
  loadPictures().catch(error => { $('picture-error').textContent = message(error); });
};
$('pictures-see-plans').onclick = () => { $('pictures').close(); $('open-billing').click(); };
$('picture-form').prompt.oninput = showPictureCost;
$('picture-form').onsubmit = async event => {
  event.preventDefault();
  const form = event.target;
  $('make-picture').disabled = true;
  $('picture-error').textContent = '';
  const prompt = form.prompt.value;
  try {
    await startOnce('/api/pictures', {prompt, shape: form.shape.value}, $('picture-error'));
    $('picture-error').textContent = '';
    if (form.prompt.value === prompt) form.prompt.value = '';
    await loadBilling().catch(() => {}); // it may be finished already
  }
  catch (error) {
    $('picture-error').textContent = pictureProblem(error);
    if (error.code === 'insufficient_credit') await loadBilling().catch(() => {});
  }
  await loadPictures().catch(() => { $('make-picture').disabled = false; });
  if (!$('picture-short').hidden) $('picture-error').textContent = t(NOT_STARTED); // the way on is there, too
};
const pictureProblem = error => error.code === 'insufficient_credit' ? t('This picture can cost up to {0}, but your credit is {1}.', usd(error.maxCostMicroUsd / 1e6, 4), usd(error.balanceMicroUsd / 1e6, 4)) : problem(error);

// ---- Tasks at a set time ----
const TASK_PAUSES = {
  user: 'Paused.',
  insufficient_credit: 'Paused, because your credit was not enough for a run.',
  over_limit: 'Paused, because a run can now cost more than the limit you saved. “Edit” shows the new one.',
  failed: 'Paused after three failed runs.',
  unread: 'Paused, because seven answers were not read.',
};
const shortened = (text, most) => text.length > most ? `${text.slice(0, most - 1).toWellFormed()}…` : text;
const stoppedTasks = () => state.tasks.filter(task => task.paused && task.paused !== 'user');
const stoppedKey = tasks => tasks.map(({id, paused, lastAt}) => `${id} ${paused} ${lastAt}`).join();
const unreadAnswers = () => state.tasks.reduce((sum, task) => sum + task.unread, 0);
const dayName = (day, style) => new Intl.DateTimeFormat(language, {weekday: style, timeZone: 'UTC'}).format(Date.UTC(2023, 0, 1 + Number(day))); // a Sunday

function timesOf({days, minutes, timeZone: zone}) {
  const time = new Intl.DateTimeFormat(language, {timeStyle: 'short', timeZone: 'UTC'}).format(minutes * 60_000) + (zone === timeZone() ? '' : ` (${zone})`);
  if (days === '0123456') return t('Every day at {0}', time);
  if (days === '12345') return t('Monday to Friday at {0}', time);
  return t('{0} at {1}', new Intl.ListFormat(language).format([...days].map(day => dayName(day, days.length > 2 ? 'short' : 'long'))), time);
}

async function loadTasks() {
  ({tasks: state.tasks, full: state.tasksFull} = await api('GET', '/api/tasks'));
  const unread = unreadAnswers();
  $('open-tasks').replaceChildren(t('Tasks'), ...(unread ? [' ', element('span', 'badge', unread)] : []));
  if (unread) $('open-tasks').setAttribute('aria-label', t('Tasks, unread answers: {0}', unread)); else $('open-tasks').removeAttribute('aria-label');
  $('task-list').replaceChildren(...state.tasks.map(taskItem));
  renderEmpty();
}
/** Answers arrive while the page is open, too. */
async function refreshTasks() {
  if (document.hidden || $('workspace').hidden || !state.tasks.some(task => task.nextAt || task.lastResult === 'running')) return;
  const before = JSON.stringify(state.tasks);
  await loadTasks();
  if (JSON.stringify(state.tasks) !== before) await Promise.all([loadConversations(), loadBilling()]);
}
document.addEventListener('visibilitychange', () => refreshTasks().catch(() => {}));
setInterval(() => refreshTasks().catch(() => {}), 3 * 60_000);

function lastRun({paused, lastAt, lastResult}) {
  if (!lastAt || ['insufficient_credit', 'over_limit'].includes(paused)) return [];
  if (lastResult === 'running') return [t('Running now.')];
  if (lastResult === 'done') return [t('Last run: {0}', formatDate(lastAt))];
  return [t('Last run: {0}', formatDate(lastAt)), t(lastResult === 'interrupted' ? 'It was cut off, because the server stopped.' : /_quota_exceeded$/.test(lastResult) ? 'Your messages were used up.' : ERRORS[lastResult] ?? 'Something went wrong. Try again.')];
}
function taskItem(task) {
  const item = element('li'), text = element('strong', '', shortened(task.content, 200)), actions = element('div', 'actions');
  text.dir = 'auto';
  item.dataset.id = task.id;
  const model = state.cloudModels?.find(m => m.id === task.model)?.name ?? task.model;
  const line = parts => element('p', 'hint', parts.join(' · '));
  item.append(text, line([timesOf(task), model, ...(task.useWeb ? [t('Search the web')] : []), ...(state.projects.length ? [projectName(task.project)] : []), ...(task.limitMicroUsd ? [t('at most {0} each time', usd(task.limitMicroUsd / 1e6))] : [])]),
    task.paused ? element('p', '', t(TASK_PAUSES[task.paused])) : line([t('Next run: {0}', formatDate(task.nextAt))]));
  const last = lastRun(task);
  if (last.length) item.append(element('p', 'hint', last.join(language === 'ja' ? '。' : '. ')));
  const action = (label, run) => {
    const button = element('button', 'link', t(label));
    button.setAttribute('aria-label', `${t(label)}: ${shortened(task.content, 60)}`);
    button.onclick = () => {
      $('task-error').textContent = $('task-saved').textContent = '';
      run().catch(async error => { $('task-error').textContent = message(error); await loadTasks().catch(() => {}); });
    };
    actions.append(button);
  };
  if (task.lastChat) action(task.unread ? 'Read the new answer' : 'Open the last answer', async () => { $('tasks').close(); await openById(task.lastChat); });
  if (task.paused !== 'over_limit') action(task.paused ? 'Go on' : 'Pause', async () => { await api('PUT', `/api/tasks/${task.id}`, {paused: !task.paused}); await loadTasks(); });
  action('Edit', async () => openTaskForm(task));
  action('Delete', async () => {
    if (!confirm(t('Delete the task “{0}”? Its answers are kept as chats.', shortened(task.content, 80)))) return;
    await api('DELETE', `/api/tasks/${task.id}`);
    await loadTasks();
    if (!state.tasks.length) showTasks();
  });
  item.append(actions);
  return item;
}

let editingTask = null, taskPrice = null, taskTimer = null; // taskPrice: {key, limitMicroUsd}, what was shown last
for (const day of '1234560') {
  const label = element('label'), box = element('input');
  Object.assign(box, {type: 'checkbox', name: 'day', value: day});
  label.append(box, dayName(day, 'short'));
  $('task-days').append(label);
}
function editTask(task = null) {
  const form = $('task-form');
  editingTask = task;
  form.reset();
  form.model.replaceChildren(...[...$('model').children].map(option => option.cloneNode(true)));
  form.model.value = task?.model ?? $('model').value;
  if (!form.model.value) form.model.selectedIndex = 0; // the model of the task is gone
  if (task) {
    form.content.value = task.content;
    form.web.checked = task.useWeb;
    form.when.value = ['0123456', '12345'].includes(task.days) ? task.days : '';
    for (const box of form.day) box.checked = task.days.includes(box.value);
    form.time.value = `${String(Math.floor(task.minutes / 60)).padStart(2, '0')}:${String(task.minutes % 60).padStart(2, '0')}`;
  }
  $('task-form-title').textContent = t(task ? 'Change the task' : 'New task');
  $('task-project').hidden = !state.projects.length;
  $('task-project').textContent = t('Project: {0}', projectName(task ? task.project : state.project));
  $('task-zone').textContent = t('Time zone: {0}', timeZone());
  $('task-error').textContent = '';
  taskChanged();
}
function openTaskForm(task) {
  editTask(task);
  showForm('task', true, state.tasks.length > 0);
  $('task-form').content.focus();
}
/** The list, or the form when there is none, or what is needed first. */
function showTasks() {
  const some = state.tasks.length > 0, needsPlan = state.billing.available && !state.billing.isCustomer;
  editTask();
  showForm('task', !some && !needsPlan, some);
  $('tasks-plan').hidden = !needsPlan;
  if (needsPlan) $('task-actions').hidden = true;
}
const taskPath = path => { const project = editingTask ? editingTask.project : state.project; return project ? `${path}?project=${project}` : path; };
function taskOf(form) {
  const [hours, minutes] = form.time.value.split(':').map(Number), useWeb = form.web.checked && !$('task-web').hidden;
  return {content: form.content.value.trim(), model: form.model.value, useWeb, days: form.when.value || [...form.day].filter(box => box.checked).map(box => box.value).sort().join(''), minutes: hours * 60 + minutes, timeZone: timeZone()};
}
const priceKey = ({content, model, useWeb}) => JSON.stringify([content, model, useWeb, taskPath('')]);
function taskChanged() {
  const form = $('task-form');
  $('task-web').hidden = !state.webSearch || !state.cloud.includes(form.model.value);
  $('task-days').hidden = form.when.value !== '';
  clearTimeout(taskTimer);
  $('task-error').textContent = '';
  const task = taskOf(form);
  if (taskPrice?.key === priceKey(task)) return showTaskPrice();
  $('task-cost').textContent = '';
  $('task-short').hidden = true;
  if (task.content) taskTimer = setTimeout(() => askTaskPrice().catch(error => { $('task-error').textContent = message(error); }), 500);
}
/** The limit is worked out by the server, which holds each run to it. */
async function askTaskPrice() {
  const task = taskOf($('task-form')), key = priceKey(task);
  const {limitMicroUsd} = await api('POST', taskPath('/api/tasks/price'), {...task, days: '0', minutes: 0});
  if (key !== priceKey(taskOf($('task-form')))) return;
  taskPrice = {key, limitMicroUsd};
  showTaskPrice();
}
function showTaskPrice() {
  const task = taskOf($('task-form'));
  if (taskPrice?.key !== priceKey(task)) return;
  const {limitMicroUsd} = taskPrice, days = task.days.length, most = 4 * days + Math.min(days, 3); // in a month of 31 days
  $('task-cost').textContent = !limitMicroUsd ? t('This model uses no credit. Each run counts as one message.') : !days ? t('Each run costs at most {0} of your credit. Only the real cost is taken.', usd(limitMicroUsd / 1e6))
    : t('Each run costs at most {0} of your credit, so at most {1} a month. Only the real cost is taken.', usd(limitMicroUsd / 1e6), usd(limitMicroUsd * most / 1e6));
  showShort('task-short', limitMicroUsd, left => t('One run can cost up to {0}, but your credit is {1}.', usd(limitMicroUsd / 1e6), left));
}
$('task-form').oninput = taskChanged;
$('new-task').onclick = () => {
  $('task-saved').textContent = '';
  if (hasRoom(state.tasksFull, 'too_many_tasks', $('task-error'))) openTaskForm();
};
$('cancel-task').onclick = () => { const id = editingTask?.id; showTasks(); showLine('task', id); };
$('open-tasks').onclick = $('tasks-paused').children[1].onclick = ({currentTarget}) => {
  const stopped = currentTarget === $('open-tasks') ? null : stoppedTasks()[0]?.id;
  toggleMenu(false);
  $('task-saved').textContent = '';
  showTasks();
  $('tasks').showModal();
  loadTasks().then(() => {
    if ($('tasks-plan').hidden && $('task-form').hidden !== state.tasks.length > 0) showTasks();
    showLine('task', stopped);
  }).catch(error => { $('task-error').textContent = message(error); });
};
$('tasks-paused').lastElementChild.onclick = () => { localStorage.setItem('tasks-paused', stoppedKey(stoppedTasks())); renderEmpty(); input.focus(); };
$('tasks-see-plans').onclick = () => { $('tasks').close(); $('open-billing').click(); };
$('task-form').onsubmit = async event => {
  event.preventDefault();
  const task = taskOf(event.target), line = $('task-error');
  line.textContent = $('task-saved').textContent = '';
  if (!task.days) { line.textContent = t('Choose at least one day.'); return; }
  $('save-task').disabled = true;
  try {
    if (taskPrice?.key !== priceKey(task)) { // nobody agrees to a price that was not on the screen
      clearTimeout(taskTimer);
      await askTaskPrice();
      if (taskPrice?.limitMicroUsd) line.textContent = t('Check the cost above, then save.');
    }
    if (!line.textContent) {
      const id = await startOnce(taskPath('/api/tasks'), {...task, limitMicroUsd: taskPrice.limitMicroUsd, replaces: editingTask?.id ?? null}, line);
      await loadTasks();
      showTasks();
      showLine('task', id);
      const saved = state.tasks.find(x => x.id === id);
      if (saved?.nextAt) $('task-saved').textContent = t('Saved. It runs next on {0}.', formatDate(saved.nextAt));
    }
  } catch (error) {
    line.textContent = message(error);
    if (error.code === 'price_changed') { taskPrice = {key: priceKey(task), limitMicroUsd: error.limitMicroUsd}; showTaskPrice(); }
    if (error.code === 'task_not_found') { editingTask = null; await loadTasks().catch(() => {}); }
  }
  $('save-task').disabled = false;
};

// Asks only after the answer is complete, and gives way to the next message.
async function suggestMemory(content, item, requestId) {
  const model = helpModel(), wanted = paysForHelp() ? 'suggest-paid' : 'suggest-memory';
  if (!$(wanted).checked || !$('use-memory').checked || !model || state.temporary) return;
  const abort = state.suggest = new AbortController();
  try {
    const {text} = await api('POST', '/api/memories/suggest', {content, model, requestId}, abort.signal);
    if (paysForHelp()) loadBilling().catch(() => {});
    if (!text || abort.signal.aborted || !item.isConnected) return;
    const box = element('div', 'suggestion'), close = () => box.remove();
    const button = (label, run) => { const b = element('button', '', t(label)); b.onclick = run; return b; };
    const quote = element('q', '', text), actions = element('div');
    quote.dir = 'auto';
    actions.append(button('Remember', async () => {
      try { await api('POST', '/api/memories', {text}); await loadMemory(); box.replaceChildren(t('Saved to memory.')); }
      catch (error) { notice(message(error)); }
    }), button('Edit first', () => { close(); openMemory(text); }), button('No', close));
    box.setAttribute('role', 'status');
    box.append(element('span', '', t('Remember this for all chats?')), quote, actions);
    follow(() => item.append(box));
  } catch { /* a suggestion is optional */ }
}

// ---- Reports ----
const reportTitle = r => r.result?.title ?? r.topic;

async function loadReports() {
  const {project} = state, {reports, more} = await api('GET', here('/api/reports', `count=${state.reportCount}`));
  if (project !== state.project) return;
  Object.assign(state, {reports, moreReports: more});
  renderReports();
}

function renderReports() {
  const {found} = state, shown = !found ? state.reports : found.all ? found.reports : found.reports.slice(0, FEW.reportCount);
  $('search').hidden &&= !state.reports.length;
  $('reports-group').hidden = !shown.length;
  $('more-reports').hidden = found ? shown.length === found.reports.length : !state.moreReports;
  $('reports').replaceChildren(...shown.map(({id, topic, state: status, excerpt, project}) => {
    const button = element('button', '', status === 'running' ? `⏳ ${topic}` : topic);
    if (id === state.report?.id) button.setAttribute('aria-current', 'true');
    if (excerpt) button.append(element('span', 'excerpt', excerpt));
    if (found && project !== state.project) button.append(element('span', 'excerpt', projectName(project)));
    button.onclick = () => showReport(id);
    const item = element('li');
    item.append(button);
    return item;
  }));
}

const reportMost = writer => state.reportLimits?.[writer.id] ?? writer.reportLimitMicroUsd; // less for short files
const reportCost = writer => usd(Math.ceil(reportMost(writer) / 1e4) / 100);
const writerOf = form => state.writers.find(m => m.id === form.writer.value);
function showReportShort() {
  const writer = writerOf($('report-form'));
  const short = showShort('report-short', writer ? reportMost(writer) : 0, (left, trial) => t(trial ? 'This report can cost up to {0}, but your free trial has {1} left.' : 'This report can cost up to {0}, but your credit is {1}.', reportCost(writer), left));
  $('report-cost').hidden = !writer || short;
  $('report-cost').textContent = writer ? t('This report costs at most {0} of your credit.', reportCost(writer)) : '';
  return short;
}
$('new-report').onclick = () => {
  toggleMenu(false);
  if (!state.files.length) { $('open-files').click(); $('files-error').textContent = t(ERRORS.no_files); return; }
  $('report-error').textContent = '';
  const {writer} = $('report-form');
  writer.replaceChildren(...(state.models.length ? [new Option(t('{0} (counts as {1} messages)', localModel(), 10), '')] : []),
    ...state.writers.map(m => new Option(m.name, m.id)));
  if (state.writers.some(m => m.id === $('model').value)) writer.value = $('model').value;
  $('report-writer').hidden = !state.writers.length;
  writer.onchange();
  $('report-dialog').showModal();
};
$('report-form').writer.onchange = () => {
  const cloud = Boolean($('report-form').writer.value);
  $('report-cloud-note').hidden = !cloud;
  $('report-units').hidden = cloud;
  $('report-error').textContent = '';
  showReportShort();
};
$('report-form').onsubmit = async event => {
  event.preventDefault();
  const form = event.target, button = form.querySelector('button.primary');
  if (button.disabled) return;
  button.disabled = true;
  try {
    const id = await startOnce(here('/api/reports'), {topic: form.topic.value, model: form.writer.value || localModel(), timeZone: timeZone(), ...(writerOf(form) && {limitMicroUsd: reportMost(writerOf(form))})}, $('report-error'));
    const waiting = $('report-dialog').open; // whoever closed it meanwhile does something else
    form.reset();
    $('report-error').textContent = '';
    $('report-dialog').close();
    await Promise.all([loadReports(), loadUsage(), state.billing.available && loadBilling()]); // it may be finished already
    if (waiting) await showReport(id);
  } catch (error) {
    if (error.code === 'insufficient_credit') await loadBilling().catch(() => {});
    if (error.code === 'cost_changed') await loadFiles().catch(() => {});
    const above = error.code === 'insufficient_credit' && showReportShort();
    $('report-error').textContent = above ? t(NOT_STARTED) : message(error);
    if (above) $('report-short').scrollIntoView({block: 'nearest'}); // on a phone it may be out of sight
  }
  button.disabled = false;
};

async function showReport(id) {
  if (state.abort) return notice(t(ERRORS.conversation_busy));
  try {
    const report = await api('GET', `/api/reports/${id}`);
    await followProject(report.project);
    open(null);
    state.report = report;
    drawReport();
    $('scroll').scrollTop = 0;
  } catch (error) { notice(message(error)); }
}

/** What a report by a cloud model took from the credit, also when it failed. */
const costOf = ({costMicroUsd}) => costMicroUsd === undefined ? [] : [element('p', 'hint', t('AI cost taken from your credit: {0}.', usd(costMicroUsd / 1e6, 4)))];

function drawReport() {
  const {report} = state, {result} = report, box = $('report');
  $('messages').hidden = $('composer').hidden = $('empty').hidden = $('cloud-note').hidden = $('credit-low').hidden = $('renewal').hidden = $('dearer').hidden = $('tasks-paused').hidden = true;
  box.hidden = false;
  $('title').textContent = reportTitle(report);
  $('rename-chat').hidden = $('save-chat').hidden = true;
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
    const passed = element('span', '', t('{0} s', report.seconds)), hint = element('p', 'hint', total ? `${t('Section {0} of {1}', done + 1, total)} · ` : '');
    passed.setAttribute('aria-hidden', 'true'); // a screen reader should not count along
    hint.append(passed);
    const onCancel = box.contains(document.activeElement); // the page is drawn again while the keyboard may be on the button
    box.replaceChildren(element('h2', '', report.topic), status, bar, hint, cancel);
    if (onCancel) cancel.focus();
    state.poll = setTimeout(() => refreshReport(report.id), 1500);
    return;
  }
  if (report.state === 'failed') {
    const retry = element('button', '', t('Try again'));
    retry.onclick = () => { $('new-report').click(); $('report-form').topic.value = report.topic; };
    box.replaceChildren(element('h2', '', report.topic), element('p', 'error', message({code: report.error})), ...costOf(report), retry);
    return;
  }
  const rejected = result.sections.flatMap(s => s.rejected);
  const shown = result.sections.flatMap(s => s.claims), quotes = shown.filter(c => c.quote).length;
  const meta = element('div', 'meta', t('{0} {0:sentence|sentences} confirmed, {1} quoted from your files, {2} left out', shown.length - quotes, quotes, rejected.length));
  const download = element('a', '', t('Download (.md)'));
  download.href = `/api/reports/${report.id}.md`;
  download.setAttribute('download', '');
  meta.append(download);
  box.replaceChildren(element('h2', '', result.title), meta);
  if (result.periods) box.append(element('p', 'hint', [...result.periods.map(p => p.words ? t('“{0}” was read as {1}.', p.words, formatDays(p)) : `${formatDays(p)}.`),
    ...(result.otherTimes ? [t('Sentences about other times that were not used: {0}.', result.otherTimes)] : [])].join(' ')));
  if (result.offTopic) box.append(element('p', 'warning', t('Your files may not cover this request. Check that this report answers it.')));
  if (result.notFound) box.append(element('p', 'warning', t('The AI found nothing in your files about these parts of your request: {0}. It can overlook something.', result.notFound.join('; '))));
  const {full, aside, missing} = readable(result.sections);
  const write = (section, into, level) => {
    into.append(element(level, '', section.heading));
    for (const claim of section.claims) {
      const paragraph = claim.quote ? element('blockquote', '', `“${claim.text}”`) : element('p', '', claim.text);
      for (const n of claim.sources) {
        const cite = element('button', 'link cite', `[${n}]`);
        const source = result.sources[n - 1];
        cite.setAttribute('aria-label', `[${n}] ${source.name}, ${placeOf(source)}`);
        cite.onclick = () => openPassage(source);
        paragraph.append(cite);
      }
      into.append(paragraph);
      for (const {sum, right, wrong} of claim.mistakes?.sums ?? []) into.append(element('p', 'warning', t(FILE_SUM, sum, right, wrong)));
      for (const {written, date} of claim.mistakes?.weekdays ?? []) into.append(element('p', 'warning', t(FILE_DAY, written, fullDay(date))));
    }
  };
  for (const section of full) write(section, box, 'h3');
  if (missing.length) box.append(element('p', 'hint', t('Planned, but nothing could be confirmed in your files: {0}.', missing.join('; '))));
  if (aside.length) {
    const details = element('details');
    details.append(element('summary', '', `${t('Probably not about your request')} (${aside.length})`));
    for (const section of aside) write(section, details, 'h4');
    box.append(details);
  }
  for (const [name, why, texts] of [['Left out', 'These sentences were written but could not be confirmed in your files.', rejected],
    ['Replaced by sentences from your files', 'The wording of the AI could not be confirmed, so the report has the sentence of your file instead.', result.sections.flatMap(s => s.replaced ?? [])]]) {
    if (!texts.length) continue;
    const details = element('details'), list = element('ul');
    list.append(...texts.map(text => element('li', '', text)));
    details.append(element('summary', '', `${t(name)} (${texts.length})`), element('p', 'hint', t(why)), list);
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
  if (sawPartOfTable(result.sources)) box.append(element('p', 'warning', t('This report saw only some rows of a longer table. Do not rely on its sums, counts or comparisons.')));
  box.append(list, element('p', 'hint', t('AI checks can be wrong. Verify important facts in the sources.')), ...costOf(report));
}

async function refreshReport(id) {
  clearTimeout(state.poll);
  try {
    const report = await api('GET', `/api/reports/${id}`);
    if (state.report?.id !== id) return;
    state.report = report;
    if ($('notice').textContent === t(ERRORS.offline)) notice('');
    drawReport();
    if (report.state !== 'running') await Promise.all([loadReports(), loadUsage(), state.billing.available && loadBilling()]);
  } catch (error) {
    if (state.report?.id !== id) return;
    notice(unreachable(error) ? t(ERRORS.offline) : message(error));
    if (unreachable(error)) state.poll = setTimeout(() => refreshReport(id), 3000);
  }
}

// ---- Chat ----
const input = $('input');
const resize = () => { input.style.height = 'auto'; input.style.height = `${input.scrollHeight}px`; };
input.oninput = () => { resize(); getReady(); };

// The model is loaded while the person types. The server ignores this when it was used a moment ago.
function getReady() {
  const model = $('model').value;
  if (!input.value.trim() || !model || isCloud() || state.abort || Date.now() < state.readyUntil?.[model]) return;
  state.readyUntil = {...state.readyUntil, [model]: Date.now() + 60_000};
  api('POST', '/api/models/ready', {model}).catch(() => {});
}
input.onkeydown = event => {
  // isComposing: Enter confirms an IME candidate (Japanese, Chinese, Korean) and must not send.
  if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) { event.preventDefault(); $('composer').requestSubmit(); }
};
// A lost connection stops nothing on the server, so it has to be told.
$('stop').onclick = () => {
  if (state.requestId) state.stopping = api('DELETE', `/api/answers/${state.requestId}`).catch(() => {});
  state.abort?.abort();
};

// The model asks for what is missing, so nobody has to know how to write a good prompt.
$('ask-first').onclick = async () => {
  const content = input.value.trim();
  if (!content) return input.focus();
  if (state.abort) return;
  state.suggest?.abort();
  state.ask?.abort();
  const abort = state.ask = new AbortController();
  $('ask-questions').replaceChildren();
  $('ask-error').textContent = '';
  $('ask-send').hidden = true;
  $('ask-status').textContent = t('Reading your request…');
  $('ask').showModal();
  try {
    const {questions, costMicroUsd} = await helpOnce(here('/api/assist/questions'), {content, model: helpModel(), temporary: state.temporary}, abort.signal, $('ask-status'));
    const cost = helpCost(costMicroUsd);
    if (abort.signal.aborted) return;
    $('ask-status').textContent = `${t(questions.length ? 'Pick or write what fits, and leave the rest empty.' : 'Your request is clear. There is nothing to ask.')} ${cost}`;
    $('ask-questions').replaceChildren(...questions.map(({question, options}) => {
      const group = element('fieldset'), choices = element('div', 'choices'), own = element('input');
      group.dataset.question = question;
      const legend = element('legend', '', question);
      legend.dir = 'auto';
      choices.append(...options.map(option => {
        const label = element('label'), box = element('input');
        Object.assign(box, {type: 'checkbox', value: option});
        label.dir = 'auto';
        label.append(box, option);
        return label;
      }));
      Object.assign(own, {maxLength: 500, placeholder: t('Your own answer'), dir: 'auto'});
      own.setAttribute('aria-label', `${t('Your own answer')}: ${question}`);
      group.append(legend, choices, own);
      return group;
    }));
  } catch (error) {
    if (abort.signal.aborted) return helpStopped();
    $('ask-status').textContent = helpCost(error.costMicroUsd);
    $('ask-error').textContent = message(error);
  }
  $('ask-send').hidden = false;
  $('ask-send').textContent = t($('ask-questions').children.length ? 'Send with my answers' : 'Send');
};
$('ask').addEventListener('close', () => state.ask?.abort());
$('ask-form').onsubmit = event => {
  event.preventDefault();
  const answers = [...$('ask-questions').children].flatMap(group => {
    const given = [...group.querySelectorAll('input')].filter(i => i.type !== 'checkbox' || i.checked).map(i => i.value.trim()).filter(Boolean);
    return given.length ? [`- ${group.dataset.question} ${given.join(', ')}`] : [];
  });
  // The answers become a plain part of the message, so the user can see exactly what was sent.
  if (answers.length) { input.value = `${input.value.trim()}\n\n${answers.join('\n')}`; resize(); }
  $('ask').close();
  $('composer').requestSubmit();
};

$('composer').onsubmit = async event => {
  event.preventDefault();
  if (!$('model').value) await state.starting?.catch(() => {}); // Enter right after the page has opened: the models are not known yet
  state.options = null;
  sendMessage(input.value.trim(), state.editing);
};

/** Puts the newest question back into the composer; null leaves that state again. */
function setEditing(question) {
  if (question !== null && !state.editing) state.unsent = input.value;
  if (question === null && !state.editing) return;
  state.editing = question !== null;
  input.value = question ?? state.unsent;
  $('editing').hidden = question === null;
  resize();
}
$('cancel-edit').onclick = () => { setEditing(null); input.focus(); };

// Only the newest answer can be made again; older ones have messages that build on them.
function showLastActions() {
  for (const old of document.querySelectorAll('.last-actions')) old.remove();
  const [question, answer] = [...$('messages').children].slice(-2), meta = answer?.querySelector('.meta');
  if (state.abort || !meta || !question.classList.contains('user')) return;
  const box = element('span', 'last-actions'), content = question.textContent;
  const action = (label, run) => { const button = element('button', 'link', t(label)); button.onclick = run; box.append(button); };
  if (answer.saved.truncated) action('Write the rest', () => { setEditing(null); sendMessage(content, true, answer.saved); });
  action('Try again', () => { setEditing(null); sendMessage(content, true); });
  if (state.models.length + state.cloud.length > 1) action('Check with another model', () => openCheck(answer));
  action('Edit question', () => { setEditing(content); input.focus(); });
  meta.append(box);
}

/** Another model looks for mistakes in the newest answer; what it says stays below that answer. */
async function openCheck(answer) {
  const form = $('check-form'), {model} = form.elements, button = form.querySelector('.primary');
  for (const id of ['check-cost', 'check-status', 'check-error']) $(id).textContent = '';
  model.replaceChildren();
  button.disabled = true;
  $('check').answer = answer;
  $('check').showModal();
  try {
    const {models} = await api('GET', `/api/conversations/${state.conversation.id}/check`);
    model.replaceChildren(...models.map(m => new Option(m.name, m.id)));
    model.onchange = () => {
      const most = models.find(m => m.id === model.value)?.mostMicroUsd;
      $('check-cost').textContent = most ? t('This check costs at most {0} of your credit.', roundedUp(most)) : models.length ? t('This check is free.') : '';
    };
    model.onchange();
    if (!models.length) $('check-error').textContent = t('No other model has room for this answer and what it was written from.');
    button.disabled = !models.length;
  } catch (error) { $('check-error').textContent = message(error); }
}
$('check-form').onsubmit = async event => {
  event.preventDefault();
  const form = $('check-form'), button = form.querySelector('.primary'), {answer} = $('check'), model = form.elements.model.value;
  const abort = state.check = new AbortController(), {id} = state.conversation;
  button.disabled = true;
  $('check-error').textContent = '';
  $('check-status').textContent = t('The other model is reading the answer…');
  try {
    const {checked, costMicroUsd} = await helpOnce(`/api/conversations/${id}/check`, {model}, abort.signal, $('check-status'));
    const cost = helpCost(costMicroUsd);
    if (abort.signal.aborted || !answer.isConnected) return;
    const item = answerItem({...answer.saved, checked});
    answer.replaceWith(item);
    $('check').close();
    showLastActions();
    $('status').textContent = t('The check is below the answer.');
    const box = item.querySelector('.checked');
    if (cost) box.append(element('p', 'hint', cost));
    box.scrollIntoView({block: 'nearest'});
  } catch (error) {
    if (abort.signal.aborted) { if (state.cloud.includes(model)) loadBilling().then(creditAfterStop).catch(() => {}); return; }
    $('check-status').textContent = helpCost(error.costMicroUsd);
    $('check-error').textContent = message(error);
  } finally { button.disabled = false; }
};
$('check').addEventListener('close', () => state.check?.abort());

/** replaceLast: in place of the newest question and answer, which stay if this fails. unfinished: the answer to go on with. */
async function sendMessage(content, replaceLast = false, unfinished = null) {
  const requestId = crypto.randomUUID(), model = $('model').value, modelName = $('model').selectedOptions[0]?.text;
  if (!content || state.abort || !model) return;
  state.suggest?.abort();
  notice('');
  const abort = startAnswering(requestId);
  const wasEditing = state.editing, replaced = replaceLast ? [...$('messages').children].slice(-2) : [];
  if (wasEditing) setEditing(null);
  else if (!replaceLast) { input.value = ''; resize(); }
  showLastActions();
  if (isCloud() && !localStorage.getItem('cloud-note')) { localStorage.setItem('cloud-note', 'read'); $('cloud-note').open = false; }
  const question = element('li', 'user', content);
  const reply = element('li', 'assistant');
  const body = element('div', 'answer-text'), wait = waitingLine();
  if (unfinished) {
    renderAnswer(body, unfinished.content);
    if (unfinished.sources) reply.append(sourceList(unfinished.content, unfinished.sources));
  }
  body.append(wait.line);
  reply.prepend(body);
  const before = $('messages').children.length;
  for (const old of replaced) old.remove();
  $('messages').append(question, reply);
  renderEmpty();
  $('scroll').scrollTop = $('scroll').scrollHeight;

  let text = unfinished?.content ?? '', answered = null, sources = unfinished?.sources ?? null, skill = unfinished?.skill ?? null, result = null, failure = null, made = false, sent = false, arrived = false, watch = null;
  const drawing = sparingly(() => follow(() => renderAnswer(body, text))), connection = new AbortController();
  abort.signal.addEventListener('abort', () => connection.abort());
  try {
    if (!state.conversation) {
      const path = here('/api/conversations');
      state.conversation = await api('POST', state.temporary ? `${path}${path.includes('?') ? '&' : '?'}temporary=1` : path);
      made = true;
      $('delete-chat').hidden = $('save-chat').hidden = false;
      $('rename-chat').hidden = state.temporary;
    }
    sent = true;
    let heard = Date.now();
    // A phone that changes its network is not told that the old connection is dead.
    watch = setInterval(async () => {
      if (Date.now() - heard < 15_000) return;
      const end = await api('GET', `/api/answers/${requestId}`).catch(error => error);
      if (end.type !== 'running' && Date.now() - heard >= 15_000) connection.abort();
    }, 5000);
    const response = await request('POST', `/api/conversations/${state.conversation.id}/messages`,
      {requestId, model, ...(unfinished ? {goOn: true} : {content, useFiles: $('use-files').checked, useWeb: !$('use-web-label').hidden && $('use-web').checked, skill: $('skill').value || null, replaceLast: Boolean(replaceLast)}), timeZone: timeZone()}, connection.signal);
    arrived = true;
    for await (const part of ndjson(response.body)) {
      heard = Date.now();
      if (part.type === 'delta') { wait.stop(); text += part.text; drawing.ask(); }
      else if (part.type === 'skill') { skill = part.name; $('status').textContent = t('Using skill: {0}', t(skill)); }
      else if (part.type === 'sources') {
        sources = part.sources;
        // Reading them takes a small computer many seconds, so the person can look at them meanwhile.
        const web = sources.some(s => s.web);
        if (sources.length) { wait.say(web ? 'Reading what was found…' : 'Reading what was found in your files…'); follow(() => reply.append(sourceBox(web ? 'Found:' : 'Found in your files:', sources))); }
      }
      else if (part.type === 'searching') wait.say('Searching the web for “{0}”…', part.query);
      else if (part.type === 'calculating') wait.say('Working with the table…');
      else if (part.type === 'finding') wait.say('Looking through your files…');
      else if (part.type === 'error') throw Object.assign(new Error(part.error), part, {code: part.error});
      else result = part;
    }
    if (!result) throw Object.assign(new Error('offline'), {code: 'offline'});
  } catch (error) { failure = error; }
  clearInterval(watch);
  wait.stop();
  drawing.stop();
  // Nothing was refused: the connection broke, and the answer is written to its end without it.
  if (sent && failure && (typeof failure.code !== 'string' || failure.code === 'offline') && !abort.signal.aborted) { // a DOMException has a number
    const again = waitingLine();
    follow(() => { renderAnswer(body, text); body.append(again.line); });
    try {
      const {end, messages} = await howItEnded(requestId, state.conversation.id, abort.signal, again, arrived), last = messages?.at(-1);
      if (end?.type === 'done' || (!end && last && !replaceLast && messages.length > before)) {
        ({content: text, sources, skill} = last);
        result = end ?? last;
        failure = null;
      } else failure = {...end, code: end?.error ?? 'not_answered'};
    } catch (error) { failure = error; }
    again.stop();
  }

  const stopped = abort.signal.aborted;
  if (result || (stopped && (unfinished ? text !== unfinished.content : text.trim() && !replaceLast))) {
    answered = answerItem({content: text, model: unfinished && !unfinished.model.split(' + ').includes(modelName) ? `${unfinished.model} + ${modelName}` : unfinished?.model ?? modelName, sources, skill, shortened: result?.shortened, weekdays: result?.weekdays, truncated: stopped || result.truncated});
    follow(() => reply.replaceWith(answered));
    if (result?.title && state.conversation) state.conversation.title = result.title;
    $('title').textContent = titleOf(state.conversation);
  } else {
    // Nothing was saved: put the message back so it is not lost.
    question.remove(); reply.remove();
    $('messages').append(...replaced);
    if (wasEditing) setEditing(content);
    else if (!replaceLast && !input.value && !(arrived && $('workspace').hidden)) { input.value = content; resize(); } // signed out: the answer is written all the same
    if (!stopped) {
      notice(message(failure)); offerPlan(failure.code);
      $('notice-web').hidden = !/^web_(nothing|failed)/.test(failure.code);
      $('notice-web').firstElementChild.onclick = () => {
        $('use-web').checked = false; // so everybody sees what the next message does
        if (replaceLast && !wasEditing) sendMessage(content, true); else $('composer').requestSubmit();
      };
      if (made && typeof failure.code === 'string' && failure.code !== 'offline') await dropEmpty();
    }
  }
  endAnswering(result ? 'Answer complete' : 'Stopped');
  showLastActions();
  renderEmpty();
  if (!$('workspace').hidden) {
    input.focus();
    // After a stop the server saves the partial answer.
    if (stopped) { await state.stopping; await new Promise(resolve => setTimeout(resolve, 300)); }
    await Promise.all([loadConversations(10), loadUsage(), state.billing.available && loadBilling()]).catch(() => {});
    const current = state.conversations.find(c => c.id === state.conversation?.id);
    if (current) $('title').textContent = state.conversation.title = current.title;
    // The same message is not read a second time.
    if (result && !state.abort && (!replaceLast || wasEditing)) suggestMemory(content, answered, requestId);
    if (stopped) creditAfterStop();
  }
}

/** A chat whose first message was refused holds nothing, so it does not stay in the list. The server deletes it only if that is true. */
async function dropEmpty() {
  const {id} = state.conversation;
  try { await api('DELETE', `/api/conversations/${id}?empty=1`); } catch { return; }
  state.conversation = null;
  $('delete-chat').hidden = $('save-chat').hidden = $('rename-chat').hidden = true;
  $('title').textContent = titleOf(null);
}

function startAnswering(requestId) {
  Object.assign(state, {abort: new AbortController(), requestId, stopping: null});
  $('send').hidden = true; $('stop').hidden = false;
  $('status').textContent = t('Answering');
  return state.abort;
}
function endAnswering(status) {
  Object.assign(state, {abort: null, requestId: null});
  $('send').hidden = false; $('stop').hidden = true;
  $('status').textContent = t(status);
}

/** Waits, however long there is no connection, until the server knows how an answer ended: {end, messages}. end is null if it knows nothing of it. */
async function howItEnded(requestId, conversationId, signal, wait, arrived = true) {
  const say = text => { wait.say(text); $('status').textContent = t(text); };
  while (!signal.aborted) {
    try {
      const end = await api('GET', `/api/answers/${requestId}`, undefined, signal).catch(error => { if (error.code === 'not_found') return null; throw error; });
      if (end?.type !== 'running') return {end, ...await api('GET', `/api/conversations/${conversationId}`, undefined, signal)};
      arrived = true;
      say('The answer is still being written. It will appear here.');
    } catch (error) {
      if (['unauthenticated', 'not_found'].includes(error.code)) throw error;
      if (!signal.aborted) say(arrived ? 'Connection lost. The answer goes on without it and appears here once you are connected again.'
        : 'Connection lost. If your message arrived, its answer appears here once you are connected again.');
    }
    await new Promise(resolve => {
      const done = () => { clearTimeout(timer); signal.removeEventListener('abort', done); window.removeEventListener('online', done); resolve(); };
      const timer = setTimeout(done, 2000);
      signal.addEventListener('abort', done); window.addEventListener('online', done);
    });
  }
  return {end: null};
}

/** For a chat that is opened while its answer is being written, such as after the page was closed. */
async function waitForAnswer({id, answering: {requestId, question}}) {
  const abort = startAnswering(requestId), reply = element('li', 'assistant'), wait = waitingLine();
  reply.append(wait.line);
  $('messages').append(...(question === null ? [] : [element('li', 'user', question)]), reply);
  showLastActions();
  renderEmpty();
  $('scroll').scrollTop = $('scroll').scrollHeight;
  let end = null;
  try { ({end} = await howItEnded(requestId, id, abort.signal, wait)); }
  finally { wait.stop(); endAnswering(end?.type === 'done' ? 'Answer complete' : 'Stopped'); }
  if ($('workspace').hidden || state.conversation?.id !== id) return;
  if (abort.signal.aborted) { await state.stopping; await new Promise(resolve => setTimeout(resolve, 300)); }
  await openById(id);
  if (end?.type === 'error') {
    if (question !== null && !input.value) { input.value = question; resize(); }
    notice(message({...end, code: end.error}));
  }
  await Promise.all([loadConversations(10), loadUsage(), state.billing.available && loadBilling()]).catch(() => {});
}

/** The real cost of a stopped cloud answer is known when the model has finished it; until then its highest one is held. */
async function creditAfterStop() {
  for (let i = 0; i < 40 && state.billing.heldMicroUsd > 0 && !state.abort; i++) {
    await new Promise(resolve => setTimeout(resolve, 3000));
    if ($('workspace').hidden) return;
    await loadBilling().catch(() => {});
  }
}

/** Says what is going on until the first words arrive, with the seconds once it takes long. */
function waitingLine() {
  const line = element('p', 'pending'), label = element('span'), seconds = element('span'), started = Date.now();
  seconds.setAttribute('aria-hidden', 'true'); // a screen reader should not count along
  line.append(label, seconds);
  const say = (key, ...values) => { label.textContent = t(key, ...values); };
  say('Thinking…');
  const timer = setInterval(() => {
    const passed = Math.round((Date.now() - started) / 1000);
    if (passed >= 3) seconds.textContent = ` ${t('{0} s', passed)}`;
  }, 1000);
  return {line, say, stop: () => clearInterval(timer)};
}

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

/** Draws at most a fifth of the time. Every piece of an answer draws all of it again, and a fast model writes hundreds a second. */
function sparingly(draw) {
  let timer = null, next = 0;
  const run = () => {
    timer = null;
    const started = performance.now();
    draw();
    next = performance.now() + Math.max(30, 4 * (performance.now() - started));
  };
  return {ask() { timer ??= setTimeout(run, next - performance.now()); }, stop() { clearTimeout(timer); }};
}

/** Keeps the view pinned to the end unless the reader has scrolled up. */
function follow(update) {
  const box = $('scroll');
  const pinned = box.scrollHeight - box.scrollTop - box.clientHeight < 80;
  update();
  if (pinned) box.scrollTop = box.scrollHeight;
}

function answerItem({content, model, truncated, sources, skill, shortened, weekdays = [], checked = null}) {
  const item = element('li', 'assistant');
  item.saved = {content, model, truncated, sources, skill, shortened, weekdays};
  renderAnswer(item, content);
  for (const {sum, right, wrong} of wrongSums(content)) item.append(element('p', 'warning', t(WRONG_SUM, sum, right, wrong)));
  if (weekdays.length) {
    const box = element('div', 'warning', t(WRONG_DAYS)), list = element('ul');
    list.append(...weekdays.map(({written, date}) => element('li', '', `${written} → ${fullDay(date)}`)));
    box.append(list);
    item.append(box);
  }
  const calculated = sources?.find(s => s.calculation);
  if (calculated) item.append(calculationBox(calculated));
  if (sources) item.append(sourceList(content, sources));
  if (sources && !calculated && sawPartOfTable(sources)) item.append(element('p', 'warning', t(SAW_PART)));
  if (checked) item.append(checkBox(checked));
  const meta = element('div', 'meta', [model, skill && t('Skill: {0}', t(skill)), truncated && t('Incomplete answer'),
    shortened && t('Long chat: some older answers were left out')].filter(Boolean).join(' · '));
  meta.append(copyButton(content));
  if (!state.temporary) meta.append(copyChatButton(item));
  item.append(meta);
  return item;
}

/** What another model said about the answer. */
function checkBox({model, text, truncated}) {
  const box = element('section', 'checked'), said = element('div', 'answer-text');
  box.setAttribute('aria-label', t(CHECKED_BY, model));
  renderAnswer(said, text);
  box.append(element('p', 'hint', t(CHECKED_BY, model)), said, element('p', 'hint', `${truncated ? `${t('Incomplete answer')}. ` : ''}${t(ONLY_AN_OPINION)}`));
  return box;
}

/** The exact result and how it came about, so that a wrong choice by the AI can be seen. */
function calculationBox(source) {
  const {what, results, more, place} = calculationText(source, {t, placeOf}), box = element('div', 'calculation');
  box.append(element('p', 'hint', t(CALCULATED)), element('p', '', what));
  if (source.calculation.groups) {
    const list = element('ol');
    list.append(...results.map(text => element('li', '', text)));
    box.append(list);
    if (more) box.append(element('p', 'hint', more));
  } else box.append(element('p', 'result', results[0]));
  box.append(element('p', 'hint', place));
  return box;
}

// Says plainly whether the answer cited the passages, was only given them, or had none.
function sourceList(content, sources) {
  if (!sources.length) return element('div', 'sources', t('Nothing in your files matched, so this answer does not use them.'));
  const cited = citedSources(content, sources);
  return sourceBox(cited.length ? 'Sources' : 'The answer cites no source. Passages it was given:', cited.length ? cited : sources);
}

function sourceBox(label, sources) {
  const box = element('div', 'sources', t(label)), list = element('ul');
  for (const [i, source] of sources.entries()) {
    const open = element(source.web ? 'a' : 'button', 'link', `[${source.number ?? i + 1}] ${source.name}, ${source.web ? new URL(source.url).hostname : placeOf(source)}`);
    if (source.web) Object.assign(open, {href: source.url, target: '_blank', rel: 'noopener noreferrer nofollow', title: source.url});
    else open.onclick = () => openPassage(source);
    const item = element('li');
    item.append(open);
    list.append(item);
  }
  box.append(list);
  return box;
}

// Model output is untrusted: it only ever becomes text nodes and links to websites, never HTML or pictures.
function renderAnswer(target, text) {
  const blocks = parseMarkdown(text), top = Math.min(...blocks.filter(b => b.type === 'heading').map(b => b.level));
  // The title of the chat is h1. Screen readers jump by level, so an answer begins at h2 whatever sign it begins with.
  fill(target, blocks.map(b => renderBlock(b.type === 'heading' ? {...b, level: b.level - top + 1} : b)));
}

/** Puts all parts in at once. Under dir="auto" the browser looks for the direction again after each part, which took 14 seconds for 25,000. */
function fill(node, parts) {
  const auto = node.closest('[dir="auto"]');
  auto?.removeAttribute('dir');
  node.replaceChildren(...parts);
  if (auto) auto.dir = 'auto';
  return node;
}

function renderBlock(block) {
  const {type} = block;
  if (type === 'heading') return withInline(element(`h${Math.min(block.level + 1, 6)}`), block.text);
  if (type === 'paragraph') return withInline(element('p'), block.text);
  if (type === 'rule') return element('hr');
  if (type === 'quote') {
    const quote = element('blockquote');
    return fill(quote, block.children.map(renderBlock));
  }
  if (type === 'code') {
    const box = element('div', 'code'), pre = element('pre');
    pre.tabIndex = 0; // so that the keyboard can scroll it
    pre.append(element('code', '', block.text));
    box.append(copyButton(block.text), pre);
    return box;
  }
  if (type === 'list') {
    const list = element(block.ordered ? 'ol' : 'ul');
    list.dir = 'auto'; // the items follow the list, so that numbers and text stay on the same side
    if (block.ordered && block.start !== 1) list.start = block.start;
    return fill(list, block.items.map(item => {
      const node = withInline(element('li'), item.text);
      node.removeAttribute('dir');
      node.append(...item.children.map(renderBlock));
      return node;
    }));
  }
  const box = element('div', 'table'), table = element('table'), head = element('thead'), body = element('tbody');
  const row = (tag, texts) => {
    const tr = element('tr');
    tr.append(...texts.map(text => withInline(element(tag), text)));
    return tr;
  };
  box.tabIndex = 0;
  box.dir = 'auto'; // the columns run the way the text does
  head.append(row('th', block.head));
  body.append(...block.rows.map(texts => {
    const tr = row('td', texts), missing = block.head.length - texts.length;
    if (missing) { const rest = element('td'); rest.colSpan = missing; tr.append(rest); }
    return tr;
  }));
  table.append(head, body);
  box.append(table);
  return box;
}

function withInline(node, text) {
  const nodes = parts => parts.flatMap(part => {
    if (part.type === 'text') return part.text;
    if (part.type === 'code') return element('code', '', part.text);
    if (part.type === 'link') {
      const link = element('a', '', part.text), {hostname} = new URL(part.url);
      Object.assign(link, {href: part.url, target: '_blank', rel: 'noopener noreferrer nofollow', title: part.url});
      // The text of a link can claim anything, so the real website is always visible.
      return part.text.includes(hostname) && part.url.startsWith(part.text) ? link : [link, ` (${hostname})`];
    }
    const wrapped = element(part.type);
    wrapped.append(...nodes(part.children));
    return wrapped;
  });
  return fill(node, nodes(parseInline(text)));
}

/** Goes on from this answer in a new chat, so that another way can be tried and nothing is lost. */
function copyChatButton(item) {
  const button = element('button', 'link', t('New chat from here'));
  let id = null; // the same one until it has worked, so that a lost connection leaves no second copy
  button.type = 'button';
  button.onclick = async () => {
    if (state.abort) return notice(t(ERRORS.conversation_busy));
    button.disabled = true;
    try {
      ({id} = await api('POST', `/api/conversations/${state.conversation.id}/copy`, {id: id ??= crypto.randomUUID(), messages: [...$('messages').children].indexOf(item) + 1}));
      await openById(id);
      id = null;
      await loadConversations();
      $('status').textContent = t('This is a new chat with everything up to that answer. The other one has not changed.');
      input.focus();
    } catch (error) { notice(message(error)); } finally { button.disabled = false; }
  };
  return button;
}

function copyButton(text) {
  const copy = element('button', 'link', t('Copy'));
  copy.type = 'button';
  copy.onclick = async () => {
    try { await navigator.clipboard.writeText(text); copy.textContent = $('status').textContent = t('Copied'); }
    catch { copy.textContent = $('status').textContent = t('Copy failed'); }
  };
  return copy;
}

function element(tag, className = '', text = '') {
  const node = document.createElement(tag);
  if (className) node.className = className;
  // Lets the browser pick left-to-right or right-to-left from the text itself.
  if (/^(p|li|blockquote|h[1-6]|button|span|summary)$/.test(tag)) node.dir = 'auto';
  if (text) node.textContent = text;
  return node;
}
/** What went wrong or cannot be done now. */
function notice(text) { $('notice').textContent = text; $('news').textContent = ''; $('notice-plan').hidden = $('notice-web').hidden = true; }
/** What went well. */
function news(text) { notice(''); $('news').textContent = text; }

const LINK = /^#(confirm|reset)=([\w-]{20,100})$/;
// Put into the address of a page that is already open, it does not load the page by itself.
addEventListener('hashchange', () => { if (LINK.test(location.hash)) location.reload(); });
/** A link from a letter. What stands behind # is taken out of the address at once, so that it does not stay in the history. */
async function openLink() {
  const [, kind, token] = LINK.exec(location.hash) ?? [];
  if (!kind) return start();
  history.replaceState(null, '', '/');
  if (kind === 'reset') {
    state.resetToken = token;
    showAuth();
    return setAuthMode('reset');
  }
  let said, failed;
  try { await api('POST', '/api/confirm', {token}); said = t('Your email address is confirmed.'); } catch (error) { failed = message(error); }
  try { await start(); if (failed) notice(failed); else news(said); } catch (error) {
    if (error.code !== 'unauthenticated') throw error;
    $('auth-note').textContent = said ?? '';
    $('auth-error').textContent = failed ?? '';
  }
}
openLink().catch(error => { if (error.code !== 'unauthenticated') { showAuth(); $('auth-error').textContent = message(error); } });
