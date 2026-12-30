// Browser check against a REAL local model server. Not part of `node --test`.
// Usage: node server/e2e/browser.mjs [screenshot-dir]   (needs Playwright and LOCAL_AI_URL or Ollama on :11434)
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtempSync, readFileSync, rmSync} from 'node:fs';
import {createRequire} from 'node:module';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';

const {chromium} = createRequire(import.meta.url)('playwright');
const shots = process.argv[2];
const dir = mkdtempSync(join(tmpdir(), 'e2e-'));
const PORT = 3987, base = `http://localhost:${PORT}`;
const fixture = new URL('../../test/fixtures/knowledge/coffee-machine.txt', import.meta.url);
const pdf = name => new URL(`../../test/fixtures/pdf/${name}`, import.meta.url).pathname;
const fixtureFile = name => new URL(`../../test/fixtures/${name}`, import.meta.url).pathname;
const main = new URL('../main.mjs', import.meta.url).pathname;

const boot = async env => {
  const child = spawn(process.execPath, ['--no-warnings', main],
    {env: {...process.env, PORT, DATABASE_PATH: join(dir, 'e2e.sqlite'), ...env}, stdio: ['ignore', 'ignore', 'inherit']});
  for (let i = 0; i < 100; i++) {
    if (await fetch(`${base}/healthz`).then(r => r.ok, () => false)) return child;
    await new Promise(r => setTimeout(r, 50));
  }
  throw new Error('Server did not start');
};
const halt = child => new Promise(resolve => { child.once('exit', resolve); child.kill('SIGTERM'); });

let server = await boot({LOCAL_AI_URL: 'http://127.0.0.1:9'});
const browser = await chromium.launch();
const page = await browser.newPage({viewport: {width: 1280, height: 800}, deviceScaleFactor: 2});
const shot = name => shots && page.screenshot({path: join(shots, `${name}.png`)});
try {
  const problems = [];
  page.on('pageerror', e => problems.push(e.message));
  page.on('console', m => { if (m.type() === 'error' && !/status of (400|401|404)/.test(m.text())) problems.push(m.text()); });
  const answered = () => page.locator('#send').waitFor({state: 'visible', timeout: 120_000});
  const step = name => console.log(`ok - ${name}`);

  await page.goto(base);
  await page.getByLabel('Email').fill('e2e@example.com');
  await page.locator('#auth-form').getByLabel('Password').fill('correct horse battery');
  await shot('1-sign-up');
  await page.getByRole('button', {name: 'Create account'}).click();
  await page.getByRole('heading', {name: 'Connect a local model'}).waitFor();
  assert.equal(await page.locator('#send').isDisabled(), true);
  await shot('2-no-model');
  step('sign up, and a clear state when no model server runs');

  await halt(server);
  server = await boot({});
  await page.getByRole('button', {name: 'Check again'}).click();
  await page.getByRole('heading', {name: 'What are you working on?'}).waitFor();
  if (process.env.E2E_MODEL) await page.locator('#model').selectOption(process.env.E2E_MODEL);
  step('session survives a server restart and the model is found');

  await page.getByLabel('Message', {exact: true}).fill('Write a short Python function that adds two numbers.');
  await page.keyboard.press('Enter');
  await answered();
  assert.equal(await page.locator('#notice').textContent(), '');
  assert.ok((await page.locator('.assistant').innerText()).length > 20);
  await page.getByText('1 / 200 messages').waitFor();
  await shot('3-answer');
  step('real model answers and usage is counted');

  await page.getByLabel('Message', {exact: true}).fill('Write a very long story about the sea with many chapters.');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.querySelectorAll('.assistant')[1]?.innerText.length > 80, null, {timeout: 120_000});
  await page.getByRole('button', {name: 'Stop'}).click();
  await page.getByText('Incomplete answer').waitFor();
  step('stop keeps the partial answer');

  await page.reload();
  await page.locator('#conversations button').first().click();
  await page.waitForFunction(() => document.querySelectorAll('.assistant').length === 2);
  assert.equal(await page.getByText('Incomplete answer').count(), 1);
  await page.getByText('2 / 200 messages').waitFor();
  step('history survives reload');

  await page.setViewportSize({width: 375, height: 740});
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await page.waitForTimeout(300);
  await shot('4-mobile');
  await page.getByRole('button', {name: 'Show conversations'}).click();
  await page.waitForTimeout(300);
  await shot('5-mobile-menu');
  await page.keyboard.press('Escape');
  await page.setViewportSize({width: 1280, height: 800});
  await page.emulateMedia({colorScheme: 'dark'});
  await shot('6-dark');
  step('no horizontal overflow at 375px');

  await page.getByRole('button', {name: 'New chat', exact: true}).click();
  await page.getByLabel('Message', {exact: true}).fill('Tell me a long tale of mountains.');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.querySelector('.assistant')?.innerText.length > 40, null, {timeout: 120_000});
  await page.getByRole('button', {name: 'Stop'}).click();
  await page.locator('#conversations').getByText('Tell me a long tale').waitFor();
  assert.equal(await page.locator('#title').textContent(), 'Tell me a long tale of mountains.');
  await page.locator('#conversations button').nth(1).click();
  await page.waitForFunction(() => document.querySelectorAll('.assistant').length === 2);
  step('a stopped first message still names the chat');

  await page.getByRole('button', {name: 'New chat', exact: true}).click();
  await page.getByRole('button', {name: 'Files', exact: true}).click();
  await page.getByText('No files yet').waitFor();
  await page.locator('#file-input').setInputFiles([{name: 'coffee-machine.txt', mimeType: 'text/plain', buffer: readFileSync(fixture)},
    {name: 'photo.png', mimeType: 'image/png', buffer: Buffer.from([0x89, 0x50, 0, 0])}]);
  await page.getByText('photo.png: this file type is not supported').waitFor();
  await page.locator('#file-list').getByText('coffee-machine.txt').waitFor();
  const installed = await page.locator('#meaning-command').isHidden(); // with embeddinggemma the preparation has to finish
  await page.locator('#meaning').getByText(installed ? 'by words and by meaning' : 'download this free model').waitFor();
  await shot('7-files');
  await page.getByRole('button', {name: 'Close'}).click();
  assert.equal(await page.getByLabel('Use my files').isChecked(), true);
  await page.getByLabel('Message', {exact: true}).fill('What does error E4 on the coffee machine mean?');
  await page.keyboard.press('Enter');
  await answered();
  await page.locator('.sources').waitFor();
  await shot('8-sources');
  await page.locator('.sources button').first().click();
  await page.locator('#passage-text').getByText('water tank is empty').waitFor();
  await shot('9-passage');
  await page.getByRole('button', {name: 'Close'}).click();
  await page.getByLabel('Message', {exact: true}).fill('Who won the 1998 football world cup?');
  await page.keyboard.press('Enter');
  await answered();
  await page.getByText('Nothing in your files matched').waitFor();
  step('files: upload, refusal of a damaged picture, sources, passage view, honest no-match');

  await page.getByRole('button', {name: 'Files', exact: true}).click();
  await page.getByLabel('Choose files').setInputFiles(['supplier-agreement.pdf', 'scanned.pdf', 'partly-scanned.pdf'].map(pdf));
  await page.locator('#file-list').getByText('supplier-agreement.pdf').waitFor();
  await shot('17-pdf-files');
  await page.locator('#files').getByRole('button', {name: 'Close'}).click();
  await page.getByRole('button', {name: 'New chat', exact: true}).click();
  await page.getByLabel('Message', {exact: true}).fill('How many days of written notice end the supplier agreement?');
  await page.keyboard.press('Enter');
  await answered();
  await shot('18-pdf-answer');
  await page.locator('.sources').getByRole('button', {name: 'supplier-agreement.pdf, page 2'}).first().click();
  await page.locator('#passage-text').getByText('ninety days of written notice').waitFor();
  await page.locator('#passage').getByRole('button', {name: 'Close'}).click();
  step('PDF: upload, answer cites the page');

  await page.getByRole('button', {name: 'Files', exact: true}).click();
  await page.getByLabel('Choose files').setInputFiles([fixtureFile('word/rental-agreement.docx'), fixtureFile('scans/lease-photo.jpg')]);
  await page.locator('#file-list').getByText('Reading pictures of pages').first().waitFor();
  await page.locator('#file-list li', {hasText: 'lease-photo.jpg'}).getByText('Text was read from pictures').waitFor();
  await page.waitForFunction(() => !document.querySelector('#file-list').textContent.includes('Reading pictures') && !document.querySelector('#meaning').textContent.includes('Preparing'));
  await shot('22-word-and-scans');
  await page.locator('#files').getByRole('button', {name: 'Close'}).click();
  for (const [question, source, text] of [['How much is the fee when the 940 dollar rent arrives late?', 'lease-photo.jpg', 'fee of 35 dollars'],
    ['What does a late payment cost for the studio at 780 euros a month?', 'rental-agreement.docx', 'costs 15 euros']]) {
    await page.getByRole('button', {name: 'New chat', exact: true}).click();
    await page.getByLabel('Message', {exact: true}).fill(question);
    await page.keyboard.press('Enter');
    await answered();
    await page.locator('.sources').getByRole('button', {name: source}).first().click();
    await page.locator('#passage-text').getByText(text).waitFor();
    assert.equal(await page.locator('#passage-scanned').isVisible(), source.endsWith('.jpg'));
    await shot(`23-${source.split('.')[1]}-source`);
    await page.locator('#passage').getByRole('button', {name: 'Close'}).click();
  }
  step('Word file and photo of a page: read, cited, marked as read from a picture');

  await page.getByRole('button', {name: 'Skills', exact: true}).click();
  await page.getByText('A message carries at most').waitFor();
  await page.getByRole('button', {name: 'New skill'}).click();
  await page.locator('#skill-form').getByLabel('Name', {exact: true}).fill('Haiku');
  await page.getByLabel('When to use it').fill('Write a haiku about a topic.');
  await page.getByLabel('Instructions').fill('Write exactly three short lines. Add nothing else.');
  await shot('19-skill-form');
  await page.getByRole('button', {name: 'Save skill'}).click();
  await page.getByRole('button', {name: 'Edit Haiku'}).waitFor();
  await shot('20-skills');
  await page.locator('#skills').getByRole('button', {name: 'Close'}).click();
  await page.getByRole('button', {name: 'New chat', exact: true}).click();
  await page.locator('#skill').selectOption({label: 'Haiku'});
  await page.locator('#use-files').uncheck();
  await page.getByLabel('Message', {exact: true}).fill('Autumn rain');
  await page.keyboard.press('Enter');
  await answered();
  await page.locator('.assistant .meta').getByText('Skill: Haiku').waitFor();
  await shot('21-skill-answer');
  await page.locator('#skill').selectOption('');
  step('skills: create, use, shown with the answer');

  // The small test model rarely suggests anything, so the suggestion itself is a stand-in here (see memory.mjs).
  await page.route('**/api/memories/suggest', route => route.fulfill({json: {text: 'My sister is called Philippa.'}}), {times: 1});
  await page.getByRole('button', {name: 'New chat', exact: true}).click();
  await page.getByLabel('Message', {exact: true}).fill('My sister is called Philippa. Say hello to her.');
  await page.keyboard.press('Enter');
  await answered();
  await page.getByText('Remember this for all chats?').waitFor();
  await shot('24-memory-suggestion');
  await page.getByRole('button', {name: 'Remember', exact: true}).click();
  await page.getByText('Saved to memory.').waitFor();
  await page.getByRole('button', {name: 'Memory', exact: true}).click();
  await page.getByLabel('Add a note').fill('I live in Lisbon.');
  await page.locator('#memory-form').getByRole('button', {name: 'Save'}).click();
  await page.locator('#memory-list').getByText('I live in Lisbon.').waitFor();
  await shot('25-memory');
  page.once('dialog', d => d.accept());
  await page.getByRole('button', {name: 'Delete I live in Lisbon.'}).click();
  await page.locator('#memory-list').getByText('I live in Lisbon.').waitFor({state: 'detached'});
  await page.locator('#memory').getByRole('button', {name: 'Close'}).click();
  await page.getByRole('button', {name: 'New chat', exact: true}).click();
  await page.getByLabel('Message', {exact: true}).fill("What is my sister's name?");
  await page.keyboard.press('Enter');
  await answered();
  assert.match(await page.locator('.assistant').last().innerText(), /Philippa/);
  step('memory: suggested, approved, listed, deleted, used in a new chat');

  await page.getByRole('button', {name: 'New chat', exact: true}).click();
  await page.getByLabel('Message', {exact: true}).fill('Write a short birthday message for my friend.');
  await page.getByRole('button', {name: 'Ask me first'}).click();
  await page.locator('#ask-send').waitFor({timeout: 120_000});
  assert.equal(await page.locator('#ask-error').textContent(), '');
  const group = page.locator('#ask-questions fieldset').first(), picked = group.getByRole('checkbox').first();
  const asked = await group.locator('legend').textContent(), choice = await picked.inputValue();
  await picked.check();
  await group.getByRole('textbox').fill('Her name is Zoe');
  await shot('26-ask-first');
  await page.setViewportSize({width: 375, height: 740});
  assert.equal(await page.locator('#ask').evaluate(d => d.scrollWidth <= d.clientWidth), true);
  await shot('27-ask-first-mobile');
  await page.setViewportSize({width: 1280, height: 800});
  await page.getByRole('button', {name: 'Send with my answers'}).click();
  await answered();
  assert.equal(await page.locator('.user').innerText(), `Write a short birthday message for my friend.\n\n- ${asked} ${choice}, Her name is Zoe`);
  assert.equal(await page.locator('#ask-first').isVisible(), false);
  assert.equal(await page.locator('#title').textContent(), 'Write a short birthday message for my friend.');
  step('ask me first: real questions, answers sent as a visible part of the message');

  await page.getByRole('button', {name: 'Skills', exact: true}).click();
  await page.getByRole('button', {name: 'New skill'}).click();
  await page.locator('#skill-form').getByLabel('Instructions').fill('Turn my notes into a post of at most 90 words and end with a question.');
  await page.getByRole('button', {name: 'Fill in the rest for me'}).click();
  await page.getByText('Done. Check both fields').waitFor({timeout: 120_000});
  assert.match(await page.locator('#skill-form').getByLabel('Instructions').inputValue(), /at most 90 words/); // unchanged
  for (const field of ['Name', 'When to use it']) assert.ok(await page.locator('#skill-form').getByLabel(field, {exact: true}).inputValue());
  await shot('28-skill-draft');
  await page.locator('#cancel-skill').click();
  await page.locator('#skills').getByRole('button', {name: 'Close'}).click();
  step('a skill gets its name and description from plain instructions, and is saved only by the user');

  // Two long chats are added to the open one, more than the model can take in.
  const db = new DatabaseSync(join(dir, 'e2e.sqlite'));
  const {id: chatId} = db.prepare('SELECT id FROM conversations ORDER BY updated_at DESC LIMIT 1').get();
  const add = db.prepare("INSERT INTO messages (conversation_id,role,content,model,created_at) VALUES (?,?,?,NULL,0)");
  for (const name of ['tuning-trip', 'tuning-cafe'])
    for (const {role, content} of JSON.parse(readFileSync(new URL(`../../test/fixtures/long-chats/${name}.json`, import.meta.url))).messages) add.run(chatId, role, content);
  db.close();
  await page.reload();
  await page.locator('#conversations button').first().click();
  await page.locator('#skill').selectOption('');
  await page.getByLabel('Use my files').uncheck();
  await page.getByLabel('Message', {exact: true}).fill('What is the booking code for my train?');
  await page.keyboard.press('Enter');
  await answered();
  await page.getByText('Long chat: some older answers were left out').waitFor();
  await shot('19-long-chat');
  step(`long chat: says that older answers were left out (answer: ${(await page.locator('.assistant').last().locator('p').first().innerText()).slice(0, 80)})`);

  await page.getByRole('button', {name: 'New report'}).click();
  await page.getByLabel('What should the report cover?').fill('Explain how to look after the coffee machine and what error E4 means.');
  await shot('12-new-report');
  await page.getByRole('button', {name: 'Start report'}).click();
  await page.getByRole('button', {name: 'Cancel report'}).waitFor();
  await shot('13-report-running');
  await page.reload(); // the job continues without the page
  await page.locator('#reports button').first().click();
  await page.getByRole('link', {name: 'Download (.md)'}).waitFor({timeout: 360_000});
  await shot('14-report');
  await page.locator('.cite').first().click();
  await page.locator('#passage-text').getByText('water tank is empty').waitFor();
  await page.getByRole('button', {name: 'Close'}).click();
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('link', {name: 'Download (.md)'}).click()]);
  assert.match(readFileSync(await download.path(), 'utf8'), /## Sources/);
  step('report: runs in the background, checked sentences, sources, download');

  await page.getByRole('button', {name: 'Account', exact: true}).click();
  await page.getByLabel('Language').selectOption('ja');
  await page.getByRole('button', {name: '新しいチャット'}).waitFor();
  await page.locator('#reports button').first().click();
  await page.getByRole('link', {name: 'ダウンロード（.md）'}).waitFor();
  await shot('15-report-ja');
  await page.setViewportSize({width: 375, height: 740});
  await page.waitForTimeout(300);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await shot('16-report-ja-mobile');
  await page.setViewportSize({width: 1280, height: 800});
  await page.getByRole('button', {name: 'アカウント', exact: true}).click();
  await page.getByLabel('言語').selectOption('en');
  await page.locator('#conversations button').nth(4).click(); // the newer four have no sources
  await page.locator('.sources').first().waitFor();
  step('Japanese interface');

  await page.setViewportSize({width: 375, height: 740});
  await page.waitForTimeout(300);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await shot('10-mobile-sources');
  await page.setViewportSize({width: 1280, height: 800});

  page.once('dialog', d => d.accept());
  await page.getByRole('button', {name: 'Delete', exact: true}).click();
  await page.waitForFunction(() => document.querySelectorAll('#conversations li').length === 9);
  await page.getByRole('button', {name: 'Sign out'}).click();
  await page.getByRole('heading', {name: 'Sign in'}).waitFor();
  const signIn = async () => {
    await page.locator('#auth-form').getByLabel('Email').fill('e2e@example.com');
    await page.locator('#auth-form').getByLabel('Password').fill('correct horse battery');
    await page.locator('#auth-submit').click();
  };
  await signIn();
  await page.getByRole('button', {name: 'Account', exact: true}).click();
  await page.getByLabel('Current password').fill('correct horse battery');
  await page.getByLabel('New password').fill('a new long passphrase');
  await page.getByRole('button', {name: 'Change password'}).click();
  await page.getByText('Password changed.').waitFor();
  await page.locator('#delete-account').getByLabel('Password').fill('a new long passphrase');
  await shot('11-account');
  await page.getByRole('button', {name: 'Delete account'}).click();
  await page.getByRole('heading', {name: 'Sign in'}).waitFor();
  await signIn();
  await page.getByText('do not match an account').waitFor();
  step('delete chat, sign out, change password, delete account');
  assert.deepEqual(problems, []);
  step('no page or console errors');
} catch (error) {
  // A small model does not answer the same way twice, so the page itself has to show what went wrong.
  await shot('failed');
  console.log(`not ok - ${error.message.split('\n')[0]}\n${await page.locator('#messages').innerText().catch(() => '')}`);
  throw error;
} finally {
  await browser.close();
  await halt(server);
  rmSync(dir, {recursive: true, force: true});
}
