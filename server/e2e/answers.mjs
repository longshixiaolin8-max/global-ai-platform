// Checks in a real browser how answers look. The answers come from a stand-in, not from a model.
// Usage: node server/e2e/answers.mjs [folder for screenshots]
import {createRequire} from 'node:module';
import {once} from 'node:events';
import {strict as assert} from 'node:assert';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {openDatabase} from '../db.mjs';
import {createApp} from '../app.mjs';
const {chromium} = createRequire(import.meta.url)('playwright');

const ANSWERS = {
  Plan: '## Weekend in Kanazawa\n\nA **short** plan with *two* days.\n\n### Day 1\n1. Arrive\n   - Take the *loop bus*\n   - Drop the bags\n2. Lunch\n\n   Try the market.\n3. Garden\n\n' +
    '| Time | Place | Price | Note |\n|---|---|--:|---|\n| 10:00 | Kenroku-en garden | 320 yen | Wheelchair paths near the main gate |\n| 13:00 | Omicho market | free | Busy at noon |\n\n' +
    '> Check the opening hours.\n\n---\n```js\nconst city = "Kanazawa"; // a long line that must scroll inside its box and never push the whole page wider\n```\nSee [the garden](https://example.com/garden).',
  Hostile: '<img src=x onerror="window.hacked=1"><script>window.hacked=1</script>\n\n![x](https://evil.example/p.png)\n\n[click](javascript:window.hacked=1)\n\n[https://bank.example](https://evil.example/?q=secret)',
  'Add up my trips': '**Total: 340,000 yen**\n\n- Tokyo and Osaka: 50,000 + 53,000 = 103,000 yen\n- All: 50,000 + 53,000 + 52,000 + 70,000 + 45,000 = **340,000 yen**',
  'Plan my week': '- **Tuesday, 28 December 2026**: legs\n- Wednesday, 29 December 2026: rest\n- Friday, 1 January 2027: run',
  Long: Array.from({length: 150}, (_, i) => `### Part ${i}\n\nA **bold** sentence with \`code\` about part ${i}.\n\n- one item\n- another item`).join('\n\n'),
  'Many headings': '# a\n'.repeat(20_000), 'Wide table': `${'|a'.repeat(8000)}|\n${'|-'.repeat(8000)}|\n${'|b|\n'.repeat(16_000)}`, 'Short row': 'As asked:\n\n| a | b | c |\n|---|---|---|\n| 1 |',
  Arabic: '## خطة\n\n1. الوصول\n2. الغداء مع **الأصدقاء**\n\n| الوقت | المكان |\n|---|---|\n| 10:00 | الحديقة |',
};
let fail = false, hold = null, cut = null;
let choice = null, writing = null;
const ai = {models: async () => ['stand-in', ...(choice ? ['qwen3.5:4b'] : [])], embeddingModel: async () => null, continues: async () => Boolean(cut), // see cut below
  async *chat({messages, format, schema}) {
    if (fail) throw new Error('stand-in failure');
    await hold?.promise;
    if (cut) {
      const half = messages.at(-1).role === 'assistant' ? ' rest of the list, all of it.' : 'Here is the';
      yield {text: half};
      await cut.promise;
      return yield {done: true, finishReason: half.startsWith('Here') ? 'length' : 'stop'};
    }
    const text = writing ? writing(messages[0].content, schema) : schema && choice ? JSON.stringify(choice) : format ? '{}' : ANSWERS[messages.at(-1).content] ?? 'NONE';
    for (let i = 0; i < text.length; i += 7) {
      yield {text: text.slice(i, i + 7)};
      if (text === ANSWERS.Long && i % 700 === 0) await new Promise(r => setTimeout(r, 50)); // about a second, as a very fast model
    }
    yield {done: true, finishReason: 'stop'};
  }};
const db = openDatabase(), app = createApp({db, ai, plans: {free: {weeklyUnits: 60, monthlyUnits: 60, maxConcurrent: 2}}});
app.listen(0, '127.0.0.1');
await once(app, 'listening');
const browser = await chromium.launch(), shots = process.argv[2];
const page = await browser.newPage({viewport: {width: 1100, height: 1000}});
const first = page, outside = [], problems = [];
page.on('request', r => { if (!r.url().startsWith('http://127.0.0.1')) outside.push(r.url()); });
page.on('pageerror', e => problems.push(e.message));
page.on('console', m => { if (m.type() === 'error' && !m.text().includes('401')) problems.push(m.text()); });
const ok = name => console.log(`ok - ${name}`);
const shot = name => shots && page.screenshot({path: `${shots}/${name}.png`});
const ask = async text => {
  await page.evaluate(() => document.querySelector('#new-chat').click());
  await page.locator('#input').fill(text);
  await page.locator('#send').click();
  await page.locator('.assistant .meta').waitFor();
  return page.locator('.assistant');
};
const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && document.querySelector('#scroll').scrollWidth <= document.querySelector('#scroll').clientWidth);
try {
  await page.goto(`http://127.0.0.1:${app.address().port}`);
  // Who was never here is asked to create an account. On a computer of one's own nothing is offered or sold.
  await page.getByRole('heading', {name: 'Create account'}).waitFor();
  assert.equal(await page.locator('#offer').isVisible(), false);
  await page.locator('[name=email]').fill('a@example.com');
  await page.locator('#auth-form [name=password]').fill('correct horse battery');
  assert.match(await page.locator('#auth-form').innerText(), /Global AI Platform[^]+files/, 'says what this is before asking for an account');
  await page.locator('#auth-submit').click();

  await page.setViewportSize({width: 390, height: 844});
  for (const [button, dialog] of [['Ask about your files', 'files'], ['Write a report from your files', 'files'], ['Tell the AI what to remember', 'memory']]) {
    await page.getByRole('button', {name: button}).click();
    await page.locator(`#${dialog}[open]`).waitFor();
    await page.locator(`#${dialog} [data-close]`).click();
  }
  assert.equal(await page.locator('#skill option:checked').innerText(), 'No skill');
  assert.ok(await fits());
  await shot('first-screen-phone');
  await page.setViewportSize({width: 1100, height: 1000});
  await shot('first-screen');
  ok('the first screen shows what the app can do');

  const asked = [];
  page.on('request', r => { if (r.method() === 'POST' && r.url().includes('/api/models/ready')) asked.push(r.postData()); });
  await page.locator('#input').pressSequentially('Plan');
  assert.deepEqual(asked, ['{"model":"stand-in"}'], 'the model is loaded once, while the person types');

  let answer = await ask('Plan');
  const count = selector => answer.locator(selector).count();
  assert.deepEqual([await count('h2'), await count('h3'), await count('ol > li'), await count('ol ul > li'), await count('td'), await count('blockquote'), await count('hr'), await count('.code pre')], [1, 1, 3, 2, 8, 1, 1, 1]);
  assert.ok(!/[#|*]|```/.test((await answer.innerText()).replace(/\/\/.*/, '')), 'no signs left over');
  assert.ok(await fits());
  await shot('answer-desktop');
  assert.equal(await page.evaluate(() => [...document.querySelectorAll('h1,h2,h3,h4,h5,h6')].filter(h => h.checkVisibility()).map(h => +h.tagName[1]).some((level, i, all) => i && level > all[i - 1] + 1)), false, 'no heading level is skipped');
  ok('headings, lists, tables, quotes and code');

  const link = answer.locator('a');
  assert.equal(await link.getAttribute('rel'), 'noopener noreferrer nofollow');
  assert.match(await answer.innerText(), /the garden \(example\.com\)/);
  ok('links show their real website');

  await page.setViewportSize({width: 375, height: 800});
  await page.waitForTimeout(400); // the menu slides away
  await page.emulateMedia({colorScheme: 'dark'});
  assert.ok(await fits());
  await shot('answer-phone');
  assert.ok(await page.locator('#title').evaluate(n => n.clientWidth) > 200, 'the title has room');
  await page.getByRole('button', {name: 'More actions'}).click();
  await shot('actions-phone');
  await page.locator('#rename-chat').click();
  await page.locator('#rename').waitFor();
  assert.equal(await page.locator('#chat-actions').isVisible(), false);
  await page.locator('#rename [data-close]').click();
  ok('nothing is wider than a phone');

  await page.reload();
  await page.locator('#conversations button').first().waitFor({state: 'attached'});
  await page.evaluate(() => document.querySelector('#conversations button').click());
  await page.locator('.assistant table').waitFor();
  ok('a saved chat looks the same');

  answer = await ask('Hostile');
  assert.equal(await page.evaluate(() => window.hacked), undefined);
  assert.equal(await answer.locator('img, script').count(), 0);
  assert.equal(await answer.locator('a[href^="javascript"]').count(), 0);
  assert.match(await answer.innerText(), /https:\/\/bank\.example \(evil\.example\)/);
  assert.deepEqual(outside, []);
  ok('hostile answers run nothing and load nothing');

  // A fast model writes hundreds of pieces a second; drawn each time, 13,000 characters held up the browser for 19 seconds.
  await page.evaluate(() => {
    window.drawn = 0;
    new MutationObserver(changes => { window.drawn += changes.some(c => c.target.classList?.contains('answer-text')); }).observe(document.querySelector('#messages'), {childList: true, subtree: true});
  });
  answer = await ask('Long');
  const drawn = await page.evaluate(() => window.drawn), pieces = ANSWERS.Long.length / 7;
  assert.ok(drawn > 0 && drawn < pieces / 4, `drawn ${drawn} times for ${Math.round(pieces)} pieces`);
  assert.equal(await answer.locator('h2').count(), 150, 'the end is there too');
  for (const [name, selector, number, most] of [['Many headings', 'h2', 20_000, 5000], ['Wide table', 'table', 0, 5000]]) {
    const started = Date.now();
    answer = await ask(name);
    assert.equal(await answer.locator(selector).count(), number, name);
    assert.ok(Date.now() - started < most, `${name}: ${Date.now() - started} ms`);
  }
  answer = await ask('Short row');
  assert.deepEqual(await answer.locator('td').evaluateAll(cells => cells.map(c => c.colSpan)), [1, 2]);
  assert.equal(await answer.locator('p, li').first().getAttribute('dir'), 'auto');
  ok('long and strange answers do not hold up the browser');

  answer = await ask('Add up my trips');
  const corrected = 'This answer contains a wrong calculation. Checked by the app: 50,000 + 53,000 + 52,000 + 70,000 + 45,000 = 270,000, not 340,000 yen.';
  assert.deepEqual(await answer.locator('.warning').allInnerTexts(), [corrected]);
  assert.ok(await fits());
  await shot('wrong-sum-phone');
  await page.reload();
  await page.locator('#conversations button').first().waitFor({state: 'attached'});
  await page.evaluate(() => document.querySelector('#conversations button').click());
  await page.getByText(corrected).waitFor();
  ok('a wrong total in an answer is corrected below it');

  answer = await ask('Plan my week');
  const days = ['Tuesday, 28 December 2026 → Monday, December 28, 2026', 'Wednesday, 29 December 2026 → Tuesday, December 29, 2026'];
  assert.deepEqual(await answer.locator('.warning li').allInnerTexts(), days);
  assert.ok(await fits());
  await shot('wrong-weekdays-phone');
  await page.reload();
  await page.locator('#conversations button').first().waitFor({state: 'attached'});
  await page.evaluate(() => document.querySelector('#conversations button').click());
  await page.getByText(days[1]).waitFor();
  ok('weekdays that do not fit their dates are listed below the answer');

  await page.setViewportSize({width: 1100, height: 800});
  await page.locator('#search').fill('kanazawa');
  await page.getByText('1 chat found').waitFor();
  assert.equal(await page.locator('#conversations li').count(), 1);
  await page.locator('#conversations button').click();
  await page.locator('#rename-chat').click();
  await shot('rename');
  await page.locator('#rename [name=title]').fill('My weekend');
  await page.locator('#rename .primary').click();
  await page.locator('#title', {hasText: 'My weekend'}).waitFor();
  assert.match(await page.locator('#conversations').innerText(), /My weekend/);
  await shot('search');
  const [download] = await Promise.all([page.waitForEvent('download'), page.locator('#save-chat').click()]);
  assert.equal(download.suggestedFilename(), 'My weekend.md');
  const saved = readFileSync(await download.path(), 'utf8');
  assert.match(saved, /^# My weekend\n\n> Plan\n\n## Weekend in Kanazawa[^]*\| 10:00 \|[^]*\*stand-in\*\n$/);
  ok('a chat can be downloaded as one readable file');
  await page.locator('#search').fill('');
  await page.waitForFunction(() => document.querySelectorAll('#conversations li').length === 8);
  await page.getByRole('button', {name: 'Edit question'}).click();
  assert.equal(await page.locator('#input').inputValue(), 'Plan');
  await page.locator('#cancel-edit').click();
  assert.equal(await page.locator('#input').inputValue(), '');
  await page.getByRole('button', {name: 'Edit question'}).click();
  await page.locator('#input').fill('Short');
  await shot('editing');
  await page.locator('#send').click();
  await page.locator('.assistant', {hasText: 'NONE'}).waitFor();
  await page.getByRole('button', {name: 'Try again'}).click();
  await page.locator('#status', {hasText: 'Answer complete'}).waitFor();
  await page.getByRole('button', {name: 'Try again'}).waitFor();
  assert.deepEqual([await page.locator('.user').allInnerTexts(), await page.locator('.assistant').count()], [['Short'], 1]);
  fail = true;
  await page.getByRole('button', {name: 'Try again'}).click();
  await page.locator('#notice:not(:empty)').waitFor();
  assert.deepEqual([await page.locator('.user').allInnerTexts(), await page.locator('.assistant').count(), await page.locator('.last-actions').count()], [['Short'], 1, 1]);
  fail = false;
  ok('try again, edit the last question, and keep both when it fails');
  const later = () => { let go; const promise = new Promise(resolve => { go = resolve; }); return {promise, go}; };
  cut = later(); cut.go();
  await page.getByRole('button', {name: 'Try again'}).click();
  await page.locator('.meta', {hasText: 'Incomplete answer'}).waitFor();
  const rest = page.getByRole('button', {name: 'Write the rest'});
  await shot('cut-off');
  fail = true;
  await rest.click();
  await page.locator('#notice:not(:empty)').waitFor();
  assert.match(await page.locator('.assistant').innerText(), /^Here is the\n/, 'a failure changes nothing');
  fail = false;
  cut = later();
  await rest.click();
  await page.locator('.assistant', {hasText: 'Here is the rest of the list'}).waitFor();
  cut.go();
  await page.locator('#status', {hasText: 'Answer complete'}).waitFor();
  assert.deepEqual([await page.locator('.user').allInnerTexts(), await page.locator('.assistant').count(), await rest.count()], [['Short'], 1, 0]);
  assert.doesNotMatch(await page.locator('.assistant').innerText(), /Incomplete/);
  cut = null;
  ok('an answer that was cut off is written to its end');
  await page.setViewportSize({width: 375, height: 800});
  ok('search in chats and rename one');

  for (const locale of ['ja', 'en']) {
    await page.locator('#menu').click();
    await page.locator('#open-account').click();
    await page.locator('#language').selectOption(locale);
    await page.locator(`html[lang=${locale}] #workspace:visible`).waitFor(); // the page loads again
    await page.locator('#menu').click();
    await page.waitForTimeout(400);
    const gaps = await page.locator('#sidebar footer button:visible').evaluateAll(all => all.map(b => b.getBoundingClientRect())
      .flatMap((r, i, boxes) => i && r.top === boxes[i - 1].top ? [r.left - boxes[i - 1].right] : []));
    assert.ok(gaps.every(g => g >= 8), `room between the links of the menu (${locale}): ${gaps}`);
    await shot(`menu-phone-${locale}`);
    await page.locator('#open-skills').click();
    const widths = await page.locator('#skill-list li > span').evaluateAll(all => all.map(n => n.clientWidth || n.getBoundingClientRect().width));
    assert.ok(widths.length === 5 && widths.every(w => w > 200), `room for what a skill does: ${widths}`);
    await shot(`skills-phone-${locale}`);
    await page.locator('#skill-actions [data-close]').click();
  }
  await page.locator('#menu').click();
  await page.locator('#new-report').click();
  await page.locator('#files').getByText('Add files first').waitFor();
  await shot('report-without-files');
  await page.locator('#files [data-close]').click();
  ok('phone: menu links apart, skills readable, a report without files says why');

  await page.setViewportSize({width: 1100, height: 800});
  await page.evaluate(() => document.querySelector('#files').showModal());
  await page.locator('#file-input').setInputFiles(['slides/cafe-plan.pptx', 'sheets/workshop.xlsx'].map(f => fileURLToPath(new URL(`../../test/fixtures/${f}`, import.meta.url))));
  await page.locator('#files-error', {hasText: 'added. 1 of 5 slides has no text'}).waitFor();
  await page.locator('#files').getByText('workshop.xlsx').first().waitFor();
  assert.equal(await page.locator('#files-error').textContent(), 'cafe-plan.pptx: added. 1 of 5 slides has no text, for example only a picture.');
  await shot('files');
  await page.locator('#files [data-close]').first().click();
  await page.evaluate(() => document.querySelector('#new-chat').click());
  await page.locator('#input').fill('How much does the oven for the kitchen cost?');
  await page.locator('#send').click();
  await page.locator('.assistant').getByRole('button', {name: /cafe-plan\.pptx, slide 3/}).first().click();
  await page.locator('#passage-text', {hasText: '4,200 EUR'}).waitFor();
  await shot('slide');
  await page.locator('#passage [data-close]').first().click();
  await page.evaluate(() => document.querySelector('#new-chat').click());
  await page.locator('#input').fill('Which repair was order 1047?');
  await page.locator('#send').click();
  await page.locator('.assistant').getByRole('button', {name: /workshop\.xlsx, sheet 1, rows 43–55/}).first().click();
  await page.locator('#passage-text', {hasText: /Customer[^]*1047/}).waitFor();
  assert.equal(await page.locator('#passage-text tr', {hasText: '1047'}).locator('td').nth(3).textContent(), 'brake pads');
  await shot('sheet');
  await page.locator('#passage [data-close]').first().click();
  await page.locator('.assistant .warning', {hasText: 'only some rows of a longer table'}).waitFor();
  await shot('part-of-table');
  choice = {calculation: 'sum', column: 'Price', filters: [{column: 'Customer', compare: 'is', value: 'Wei Lan'}], forEach: '(none)'};
  await ask('What do all orders of Wei Lan cost together?');
  assert.equal(await page.locator('.calculation .result').textContent(), '436.5 EUR');
  assert.equal(await page.locator('.assistant .warning').count(), 0);
  await shot('calculated');
  choice = {calculation: 'sum', column: 'Price', filters: [], forEach: 'Customer'};
  await ask('Which customer in workshop.xlsx spent the most on orders?');
  assert.match(await page.locator('.calculation li').first().textContent(), /^Rosa Pinto: 445\.5 EUR$/);
  await page.setViewportSize({width: 375, height: 800});
  await page.waitForTimeout(400);
  assert.ok(await fits());
  await shot('calculated-phone');
  await page.setViewportSize({width: 1100, height: 800});
  choice = {calculation: 'sum', column: 'Betrag', filters: [], forEach: '(none)'};
  await page.locator('#file-input').setInputFiles({name: 'ausgaben.csv', mimeType: 'text/csv',
    buffer: Buffer.from(`Datum;Ausgabe;Betrag\n${Array.from({length: 80}, (_, i) => `${i % 28 + 1}.03.2026;Fahrkarte ${i};1.000,50 €`).join('\n')}\n`)});
  await page.locator('#files').getByText('ausgaben.csv').first().waitFor({state: 'attached'});
  await ask('Wie hoch ist die Summe Betrag Ausgabe Fahrkarte?');
  assert.equal(await page.locator('.calculation .result').textContent(), '80040 €');
  await page.locator('.assistant').getByRole('button', {name: /ausgaben\.csv, rows \d+–\d+/}).last().click();
  await page.locator('#passage-text td', {hasText: '2026-03-'}).first().waitFor();
  await shot('csv');
  await page.locator('#passage [data-close]').first().click();
  choice = null;
  ok('PowerPoint, Excel and CSV files: added, the answer leads to the slide and the rows, and totals are calculated');

  await page.locator('#file-input').setInputFiles({name: 'lease.txt', mimeType: 'text/plain', buffer: Buffer.from('The tenant must give 60 days of written notice.')});
  await page.locator('#use-files-label').waitFor();
  if (await page.locator('#files').evaluate(d => d.open)) await page.locator('#files [data-close]').first().click();
  hold = Promise.withResolvers();
  await page.evaluate(() => document.querySelector('#new-chat').click());
  await page.locator('#input').fill('How many days of written notice?');
  await page.locator('#send').click();
  const waiting = page.locator('.assistant');
  await waiting.getByText('Reading what was found in your files').waitFor();
  assert.equal(await waiting.locator('.meta').count(), 0, 'the model has not answered yet');
  await waiting.getByText(/\d+ s$/).waitFor();
  await shot('waiting');
  await waiting.getByRole('button', {name: /lease\.txt/}).click();
  await page.locator('#passage-text', {hasText: '60 days'}).waitFor();
  hold.resolve();
  await waiting.locator('.meta').waitFor({state: 'attached'});
  await page.locator('#passage [data-close]').click();
  assert.equal(await waiting.getByText('Reading what was found').count(), 0);
  assert.equal(await waiting.locator('.sources').count(), 1);
  hold = Promise.withResolvers();
  await page.getByRole('button', {name: 'Try again'}).click();
  await waiting.getByText('Reading what was found in your files').waitFor();
  await page.locator('#stop').click();
  await waiting.locator('.meta').waitFor();
  hold.resolve();
  hold = null;
  ok('while the model reads, the passages found can be opened, and stopping works');
  await page.locator('#use-files').uncheck();
  await page.setViewportSize({width: 375, height: 800});

  answer = await ask('Arabic');
  assert.equal(await answer.locator('ol').evaluate(n => getComputedStyle(n).direction), 'rtl');
  assert.equal(await answer.locator('table').evaluate(n => getComputedStyle(n).direction), 'rtl');
  await shot('answer-arabic');
  ok('right-to-left answers');
  await page.setViewportSize({width: 1100, height: 800});
  await page.locator('#search').fill('bank');
  await page.getByText('1 chat found').waitFor();
  await page.locator('#sign-out').click();
  await page.locator('#auth-form').waitFor();
  assert.deepEqual([await page.locator('#search').inputValue(), await page.locator('#conversations li, #messages li').count()], ['', 0]);
  ok('signing out clears the search, the list and the messages');

  const signIn = async (password, page = first) => {
    if (await page.locator('#auth-title').innerText() === 'Create account') await page.locator('#auth-switch').click(); // a browser that was never here
    await page.locator('[name=email]').fill('a@example.com');
    await page.locator('#auth-form [name=password]').fill(password);
    await page.locator('#auth-submit').click();
  };
  await signIn('correct horse battery');
  // A phone and a computer with the same account, and another person at the same computer.
  await page.locator('#open-memory').click();
  await page.locator('#use-memory').uncheck();
  await page.waitForFunction(() => !document.querySelector('#use-memory').disabled);
  await page.locator('#memory [data-close]').click();
  const phone = await (await browser.newContext()).newPage();
  await phone.goto(page.url());
  await signIn('correct horse battery', phone);
  await phone.locator('#workspace').waitFor();
  await phone.waitForFunction(() => !document.querySelector('#use-memory').checked);
  await phone.locator('#sign-out').click();
  await phone.locator('#auth-switch').click();
  await phone.locator('[name=email]').fill('b@example.com');
  await phone.locator('#auth-form [name=password]').fill('correct horse battery');
  await phone.locator('#auth-submit').click();
  await phone.waitForFunction(() => document.querySelector('#use-memory').checked);
  await phone.evaluate(() => localStorage.setItem('suggest-memory', 'no')); // chosen in an earlier version
  await phone.reload();
  await phone.waitForFunction(() => !document.querySelector('#suggest-memory').checked && localStorage.getItem('suggest-memory') === null);
  await phone.reload();
  await phone.locator('#workspace').waitFor();
  await phone.waitForFunction(() => !document.querySelector('#suggest-memory').checked);
  await phone.context().close();
  ok('memory switches belong to the account, on every device');

  // Signed out in the middle of writing, for example because the password was changed on the phone.
  await page.locator('#conversations button').first().click();
  await page.locator('.assistant').first().waitFor();
  const title = await page.locator('#title').innerText(), signOutAll = () => db.exec('DELETE FROM sessions');
  // An earlier request of the page can be the one that is refused; then the button is gone already, and the page says the same.
  const send = () => page.locator('#send').click({timeout: 3000}).catch(() => {});
  await page.locator('#input').fill('Something I wrote for five minutes');
  signOutAll();
  await send();
  await page.getByText('You have been signed out').waitFor();
  assert.equal(await page.locator('[name=email]').inputValue(), 'a@example.com');
  await shot('signed-out');
  await page.locator('#auth-form [name=password]').fill('correct horse battery');
  await page.locator('#auth-submit').click();
  await page.locator('#title', {hasText: title}).waitFor();
  assert.deepEqual([await page.locator('#input').inputValue(), await page.locator('.assistant').count() > 0], ['Something I wrote for five minutes', true]);
  assert.ok(await page.locator('#input').evaluate(e => e.clientHeight >= 20 && e.scrollHeight <= e.clientHeight + 2), 'the text can be read');
  // Also what was typed in a dialog. The page asks when it is looked at again, before more is written.
  await page.locator('#open-memory').click();
  await page.locator('#memory textarea').fill('I am allergic to nuts');
  signOutAll();
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await page.getByText('You have been signed out').waitFor();
  await signIn('correct horse battery');
  await page.locator('#memory[open]').waitFor();
  assert.equal(await page.locator('#memory textarea').inputValue(), 'I am allergic to nuts');
  await page.locator('#memory [data-close]').click();
  ok('who is signed out while writing is told why and finds everything again');

  await page.locator('#open-tasks').click();
  await page.locator('#task-form [name=content]').fill('What is new about kites?');
  signOutAll();
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await page.getByText('You have been signed out').waitFor();
  await signIn('correct horse battery');
  await page.locator('#tasks[open]').waitFor();
  assert.equal(await page.locator('#task-form [name=content]').inputValue(), 'What is new about kites?');
  await page.locator('#tasks [data-close]').first().click();

  // A device that was lost is signed out from here; whoever writes there is asked to sign in, and this one goes on.
  const [home, tablet] = await Promise.all([1280, 375].map(async width => (await browser.newContext({viewport: {width, height: 740}})).newPage()));
  const enter = async (at, change) => {
    await at.locator('#auth').waitFor(); // before that the title is not the one that will be shown
    if (await at.locator('#auth-title').innerText() !== change) await at.locator('#auth-switch').click();
    await at.locator('[name=email]').fill('devices@example.com');
    await at.locator('#auth-form [name=password]').fill('correct horse battery');
    await at.locator('#auth-submit').click();
    await at.locator('#workspace').waitFor();
  };
  for (const at of [home, tablet]) { await at.goto(page.url()); await enter(at, at === home ? 'Create account' : 'Sign in'); }
  await tablet.locator('#input').fill('Half a sentence');
  await home.locator('#open-account').click();
  await home.getByText('Other devices or browsers where you are signed in: 1').waitFor();
  if (shots) await home.screenshot({path: `${shots}/other-devices.png`});
  await home.getByRole('button', {name: 'Sign out on all other devices'}).click();
  await home.getByText('Done. You are now signed in only here.').waitFor();
  assert.equal(await home.locator('#sign-out-others').isVisible(), false);
  await tablet.locator('#send').click();
  await tablet.getByText('sign out all other devices').waitFor();
  await enter(tablet, 'Sign in');
  await tablet.waitForFunction(() => document.querySelector('#input').value === 'Half a sentence');
  await tablet.locator('#menu').click();
  await tablet.locator('#open-account').click();
  await tablet.locator('#language').selectOption('ja');
  await tablet.locator('#workspace').waitFor();
  await tablet.locator('#menu').click();
  await tablet.locator('#open-account').click();
  await tablet.getByText('ほかにログイン中の端末やブラウザ：1').waitFor();
  if (shots) await tablet.screenshot({path: `${shots}/other-devices-ja.png`});
  await tablet.context().close();
  await home.context().close();
  ok('all other devices can be signed out, and this one goes on');

  // Another person at the same computer sees nothing of it, whether the first one was signed out or signed out by hand.
  const leftovers = () => page.evaluate(() => document.body.textContent + [...document.querySelectorAll('input, textarea')].map(e => e.value).join());
  await page.locator('#open-pictures').evaluate(() => { document.querySelector('#picture-form').prompt.value = 'five minutes of kite'; });
  signOutAll();
  await send();
  await page.getByText('You have been signed out').waitFor();
  await page.locator('[name=email]').fill('b@example.com');
  await page.locator('#auth-form [name=password]').fill('correct horse battery');
  await page.locator('#auth-submit').click();
  await page.locator('#email', {hasText: 'b@example.com'}).waitFor();
  assert.doesNotMatch(await leftovers(), /five minutes|allergic|a@example\.com/);
  await page.locator('#input').fill('A secret of the second person');
  await page.locator('#sign-out').click();
  await page.locator('#auth-form').waitFor();
  assert.doesNotMatch(await leftovers(), /secret of the second|b@example\.com|You have been signed out/);
  await signIn('correct horse battery');
  await page.locator('#email', {hasText: 'a@example.com'}).waitFor();
  assert.doesNotMatch(await leftovers(), /secret of the second|b@example\.com/);
  // In a second window of the same browser somebody else signs in.
  await page.evaluate(() => fetch('/api/login', {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify({email: 'b@example.com', password: 'correct horse battery'})}));
  await page.locator('#input').fill('five minutes');
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await page.locator('#email', {hasText: 'b@example.com'}).waitFor();
  assert.doesNotMatch(await leftovers(), /five minutes|a@example\.com/);
  await page.locator('#sign-out').click();
  await signIn('correct horse battery');
  await page.locator('#email', {hasText: 'a@example.com'}).waitFor();
  ok('the next person at the same computer finds nothing of the one before');
  await page.locator('#open-account').click();
  await page.locator('#recovery [name=password]').fill('correct horse battery');
  await page.locator('#recovery .actions button').click();
  const code = await page.locator('code.recovery').innerText();
  await page.locator('code.recovery').scrollIntoViewIfNeeded();
  await shot('recovery-code');
  await page.locator('#account [data-close]').click();
  await page.locator('#sign-out').click();
  await page.locator('#auth-forgot').click();
  await shot('recover');
  await page.locator('#auth-form [name=code]').fill(code.toLowerCase());
  await signIn('a different password');
  await page.locator('#news', {hasText: 'recovery code is used up'}).waitFor();
  assert.equal(await page.locator('code.recovery').count(), 0);
  ok('a forgotten password is replaced with the recovery code');

  const year = new Date().getFullYear(), sent = [];
  writing = (prompt, schema) => {
    sent.push(prompt);
    return schema ? JSON.stringify({title: 'The shop this year', sections: [{heading: 'Shop diary', materials: [1], question: 'shop diary'}, {heading: 'Parking', materials: [1], question: 'parking places'}]})
      : /language is the text/.test(prompt) ? 'English' : prompt.startsWith('Data') || prompt.includes('<passages>') ? prompt.includes('Section: Parking') ? 'Parking has 12 places [1].' : `The oven broke in March ${year} [1].`
      : prompt.includes('Does this section belong') && prompt.includes('12 places') ? 'No' : 'Yes';
  };
  await page.locator('#open-files').click();
  await page.locator('#file-input').setInputFiles({name: 'diary.md', mimeType: 'text/markdown', buffer: Buffer.from(`# Shop diary\nIn May ${year - 1} we bought a fridge.\nIn March ${year} the oven broke.\nParking has 12 places.\n`)});
  await page.locator('#files li', {hasText: 'diary.md'}).waitFor();
  await page.locator('#files [data-close]').click();
  await page.locator('#new-report').click();
  await page.locator('#report-form [name=topic]').fill('What happened in the shop diary this year?');
  hold = Promise.withResolvers();
  await page.locator('#report-form .primary').click();
  await page.locator('#report .hint', {hasText: /^\d+ s$/}).waitFor();
  await page.getByRole('button', {name: 'Cancel report'}).focus();
  await page.locator('#report .hint', {hasText: /^[2-9] s$/}).waitFor();
  assert.equal(await page.evaluate(() => document.activeElement.textContent), 'Cancel report', 'the keyboard stays on the button while the seconds count');
  await shot('report-running');
  hold.resolve();
  hold = null;
  await page.locator('#report', {hasText: 'The oven broke'}).waitFor();
  assert.match(await page.locator('#report').innerText(), new RegExp(`“this year” was read as January 1\\s–\\sDecember 31, ${year}\\. Sentences about other times that were not used: 1\\.`));
  assert.ok(!sent.some(prompt => prompt.includes('fridge')));
  const aside = page.locator('#report details', {hasText: 'Probably not about your request (1)'});
  assert.equal(await aside.getByText('Parking has 12 places').isVisible(), false);
  await aside.locator('summary').click();
  await aside.getByText('Parking has 12 places').waitFor();
  await shot('report-this-year');
  ok('a report about this year leaves out last year and says so, and folds away what is about something else');

  writing = (prompt, schema) => schema ? JSON.stringify({title: 'Club dates', sections: [{heading: 'Dates', materials: [1], question: 'club dates'}]})
    : prompt.includes('<passages>') ? 'The trip is on Sunday, 14 June 2027 [1]. Food costs 20 + 30 = 60 euros [1]. The dance is on Monday, 1 July 2027 [1].' : 'Yes';
  await page.locator('#open-files').click();
  await page.locator('#file-input').setInputFiles({name: 'club.md', mimeType: 'text/markdown', buffer: Buffer.from('# Club dates\nThe trip is on Sunday, 14 June 2027.\nFood costs 20 + 30 = 60 euros.\nThe dance is on Thursday, 1 July 2027.\n')});
  await page.locator('#files li', {hasText: 'club.md'}).waitFor();
  await page.locator('#files [data-close]').click();
  await page.locator('#new-report').click();
  await page.locator('#report-form [name=topic]').fill('What are the club dates?');
  await page.locator('#report-form .primary').click();
  await page.locator('#report blockquote', {hasText: 'Thursday, 1 July 2027'}).waitFor(); // the model wrote Monday
  assert.deepEqual(await page.locator('#report .warning').allInnerTexts(), [
    'There seems to be a mistake in your file here. It says “Sunday, 14 June 2027”, but in the calendar that day is Monday, June 14, 2027.',
    'There seems to be a mistake in your file here. Checked by the app: 20 + 30 = 50, not 60 euros.']);
  await page.locator('#report .meta', {hasText: '2 sentences confirmed, 1 quoted from your files, 0 left out'}).waitFor();
  await page.locator('#report details', {hasText: 'Replaced by sentences from your files (1)'}).locator('summary').click();
  await page.locator('#report details li', {hasText: 'Monday, 1 July 2027'}).waitFor();
  await page.setViewportSize({width: 375, height: 740});
  assert.ok(await fits());
  await shot('report-file-mistakes-phone');
  await page.setViewportSize({width: 1100, height: 800});
  await shot('report-file-mistakes');
  writing = null;
  ok('a report names mistakes of the file and quotes it where the model wrote another weekday');

  {
    // Projects: made, filled, looked into and deleted. Before the first one nothing but a link in the menu shows that they exist.
    const place = page.locator('#project'), dialog = page.locator('#projects'), files = page.locator('#files'), list = page.locator('#conversations');
    const heading = text => page.locator('#title', {hasText: text}).waitFor();
    await page.locator('#new-chat').click();
    assert.equal(await place.isVisible(), false);
    const before = await list.locator('li').count(), make = async name => {
      await page.locator('#open-projects').click();
      if (await dialog.locator('#new-project').isVisible()) await dialog.locator('#new-project').click();
      await dialog.locator('[name=name]').fill(name);
      await dialog.locator('#save-project').click();
    };
    await make('Garden');
    await page.locator('#news', {hasText: 'You are now in “Garden”.'}).waitFor();
    // Good news does not look or sound like an error, and goes when something else is said.
    assert.deepEqual(await page.evaluate(() => [document.querySelector('#notice').textContent, ...['#news', '#title'].map(x => getComputedStyle(document.querySelector(x)).color)].map((x, i, all) => i ? x === all[2] : x)), ['', true, true]);
    await shot('news');
    assert.equal(await dialog.isVisible(), false);
    assert.equal(await place.locator('option:checked').innerText(), 'Garden');
    assert.equal(await list.locator('li').count(), 0);
    assert.equal(await page.locator('#use-files-label').isVisible(), false, 'the files outside are not offered');
    await page.getByText('Project: Garden').waitFor();
    await page.locator('#open-files').click();
    await files.getByText('No files in this project yet.').waitFor();
    await page.locator('#file-input').setInputFiles({name: 'garden.md', mimeType: 'text/markdown', buffer: Buffer.from('The garden gate code is 4711.')});
    await files.locator('li', {hasText: 'garden.md'}).waitFor();
    await files.locator('[data-close]').click();
    await ask('What is the garden code?');
    await page.locator('.assistant .sources, .assistant details', {hasText: 'garden.md'}).first().waitFor();
    assert.equal(await list.locator('li').count(), 1);
    // The page is loaded again: still the same project.
    await page.reload();
    await list.locator('button').click();
    await heading('What is the garden code?');
    assert.equal(await place.locator('option:checked').innerText(), 'Garden');
    await shot('project');
    // A file that was there before is brought in.
    await place.selectOption({label: 'No project'});
    await page.waitForFunction(n => document.querySelectorAll('#conversations li').length === n, before);
    await heading('New chat');
    await page.locator('#open-files').click();
    await files.getByText('These files are in no project.').waitFor();
    await shot('project-files');
    await page.route('**/api/files*', async route => { await new Promise(resolve => setTimeout(resolve, 300)); await route.continue(); }, {times: 1}); // the list comes late
    await files.getByLabel('Project of club.md').selectOption({label: 'Garden'});
    await files.getByText('“club.md” is now in: Garden').waitFor();
    assert.equal(await files.locator('li', {hasText: 'club.md'}).count(), 0);
    await files.locator('[data-close]').click();
    // The search finds the chat, says where it is, and opens it there.
    await page.locator('#search').fill('garden');
    await list.locator('button', {hasText: 'What is the garden code?'}).filter({hasText: 'Garden'}).click();
    await heading('What is the garden code?');
    assert.equal(await place.locator('option:checked').innerText(), 'Garden');
    await page.locator('#search').fill('');
    // It moves to another project, and the page follows.
    await make('House');
    await page.locator('#news', {hasText: 'You are now in “House”.'}).waitFor();
    await place.selectOption({label: 'Garden'});
    await list.locator('button').first().click();
    await heading('What is the garden code?');
    await page.locator('#rename-chat').click();
    await page.locator('#rename [name=project]').selectOption({label: 'House'});
    await page.locator('#rename .primary').click();
    await page.waitForFunction(() => document.querySelector('#project').selectedOptions[0].text === 'House');
    await list.locator('button[aria-current]', {hasText: 'What is the garden code?'}).waitFor();
    // A project that was deleted in another window: said, and the page goes on without it.
    const {id: house} = db.prepare("SELECT id FROM projects WHERE name='House'").get();
    db.prepare('DELETE FROM projects WHERE id=?').run(house);
    await page.locator('#open-files').click();
    await page.waitForFunction(() => document.querySelector('#project').value === '' && document.querySelectorAll('#project option').length === 2);
    await files.locator('[data-close]').click();
    await list.locator('button', {hasText: 'What is the garden code?'}).waitFor();
    assert.ok(problems.splice(0).every(text => text.includes('404')));
    // Deleting one keeps what was in it.
    await page.setViewportSize({width: 375, height: 740});
    await page.evaluate(() => localStorage.setItem('language', 'ja'));
    await page.reload();
    await page.locator('#menu').click();
    await page.waitForTimeout(400);
    await shot('project-menu-ja-phone');
    await page.locator('#open-files').click();
    await files.waitFor();
    await page.locator('#files [data-close]').click();
    await page.locator('#menu').click();
    await place.selectOption({label: 'Garden'});
    assert.equal(await page.locator('body.menu-open').count(), 1, 'the menu stays and shows the chats of the project');
    await page.locator('#open-files').click();
    await files.locator('li', {hasText: 'club.md'}).waitFor();
    await page.waitForTimeout(400);
    assert.ok(await fits());
    await shot('project-files-ja-phone');
    await page.locator('#files [data-close]').click();
    await page.locator('#menu').click();
    await page.locator('#open-projects').click();
    await page.waitForTimeout(400);
    await shot('projects-ja-phone');
    await dialog.locator('[data-close]:visible').click();
    await page.waitForTimeout(400);
    await shot('project-empty-ja-phone');
    await page.locator('#menu').click();
    await page.waitForTimeout(400);
    await shot('project-menu-ja-phone');
    await page.locator('#open-projects').click();
    const asked = page.waitForEvent('dialog').then(d => { const text = d.message(); return d.accept().then(() => text); });
    // On a slow line too the window changes at once, so that no button goes away under the finger.
    await page.route('**/api/conversations*', async route => { await new Promise(resolve => setTimeout(resolve, 1000)); await route.continue(); }, {times: 1});
    await dialog.locator('li', {hasText: 'Garden'}).getByRole('button', {name: '削除'}).click();
    assert.match(await asked, /消えません/);
    await dialog.getByText('プロジェクトはまだありません。').waitFor();
    assert.equal(await page.locator('#project-form').isVisible(), true, 'the form comes with the empty list');
    await dialog.locator('[data-close]:visible').click();
    await page.evaluate(() => localStorage.setItem('language', 'en'));
    await page.setViewportSize({width: 1100, height: 800});
    await page.reload();
    await page.locator('#open-files').click();
    for (const name of ['club.md', 'garden.md']) await files.locator('li', {hasText: name}).waitFor();
    assert.equal(await files.locator('select').count(), 0);
    await files.locator('[data-close]').click();
    assert.equal(await place.isVisible(), false);
  }
  ok('projects keep chats and files apart, and deleting one deletes nothing in it');

  {
    // Temporary chats: begun, continued, and gone from the database however they are left.
    const kept = () => db.prepare('SELECT count(*) AS n FROM conversations WHERE temporary=0').get().n, passing = () => db.prepare('SELECT count(*) AS n FROM conversations WHERE temporary=1').get().n;
    const gone = async () => { for (let i = 0; passing() && i < 200; i++) await page.waitForTimeout(20); assert.equal(passing(), 0); };
    const title = text => page.locator('#title', {hasText: text}).waitFor(), toggle = page.locator('#temporary'), note = page.locator('#temporary-note');
    const items = page.locator('#conversations li'), before = kept(), listed = await items.count(), suggested = [];
    page.on('request', r => { if (r.url().endsWith('/api/memories/suggest')) suggested.push(r.url()); });
    const say = async (text, answers) => {
      await page.locator('#input').fill(text);
      await page.locator('#send').click();
      await page.waitForFunction(n => document.querySelectorAll('.assistant .meta').length === n && document.querySelector('#stop').hidden, answers);
    };
    const begin = async () => { await page.locator('#new-chat').click(); await toggle.click(); await title('Temporary chat'); };
    await begin();
    await toggle.click(); // and back
    await title('New chat');
    assert.equal(await note.isVisible(), false);
    await toggle.click();
    await note.getByText('It is deleted when you leave it').waitFor();
    assert.doesNotMatch(await note.innerText(), /provider/); // no cloud model here
    await shot('temporary');
    await page.evaluate(() => { document.querySelector('#suggest-memory').checked = document.querySelector('#use-memory').checked = true; }); // or nothing would be suggested in any chat
    await say('I am left-handed.', 1);
    await say('And now?', 2);
    assert.equal(await page.getByRole('button', {name: 'New chat from here'}).count(), 0); // it would bring what is said here into a chat that is kept
    assert.deepEqual([passing(), kept(), await items.count(), await page.locator('#title').innerText(), await note.isVisible(), await page.locator('#rename-chat').isVisible(), suggested.length],
      [1, before, listed, 'Temporary chat', true, false, 0]);
    await shot('temporary-chat');
    await page.locator('#new-chat').click();
    await title('New chat');
    await gone();
    assert.equal(await note.isVisible(), false);
    await begin();
    await say('Hello', 1);
    await items.first().locator('button').click(); // another chat
    await gone();
    await begin();
    await say('Hello', 1);
    await page.evaluate(() => localStorage.setItem('language', 'ja'));
    await page.setViewportSize({width: 375, height: 740});
    await page.reload();
    await gone();
    await toggle.click();
    await title('残さないチャット');
    assert.ok(await fits());
    await shot('temporary-ja-phone');
    await toggle.click();
    await shot('temporary-off-ja-phone');
    await page.evaluate(() => localStorage.setItem('language', 'en'));
    await page.setViewportSize({width: 1100, height: 800});
    await page.reload();
    await begin();
    await say('Hello', 1);
    page.once('dialog', d => d.accept());
    await page.locator('#delete-chat').click();
    await title('New chat');
    await gone();
    await begin();
    await say('Hello', 1);
    await page.locator('#sign-out').click();
    await page.locator('#auth').waitFor();
    await gone();
    assert.equal(kept(), before);
    await signIn('a different password');
  }
  ok('a temporary chat is in no list and is deleted however it is left');
  {
    // Another way from an earlier answer: a copy, and the first chat stays.
    const say = async (text, answers) => {
      await page.locator('#input').fill(text);
      await page.locator('#send').click();
      await page.waitForFunction(n => document.querySelectorAll('.assistant .meta').length === n && document.querySelector('#stop').hidden, answers);
    };
    const asked = () => page.locator('.user').allInnerTexts(), items = page.locator('#conversations button'), title = text => page.locator('#title', {hasText: text}).waitFor();
    const from = page.getByRole('button', {name: 'New chat from here'});
    await page.locator('#new-chat').click();
    await say('Route', 1); await say('Two', 2); await say('Three', 3);
    assert.equal(await from.count(), 3);
    await shot('copy-before');
    // The connection breaks after the copy was made: pressed again, there is still only one.
    await page.route('**/copy', async route => { await route.fetch(); await route.abort('connectionreset'); }, {times: 1});
    await from.nth(1).click();
    await page.locator('#notice:not(:empty)').waitFor();
    assert.deepEqual(await asked(), ['Route', 'Two', 'Three']);
    await from.nth(1).click();
    await title('Route (2)');
    await page.locator('#status', {hasText: 'The other one has not changed.'}).waitFor({state: 'attached'});
    assert.deepEqual([await asked(), await page.locator('.assistant').count()], [['Route', 'Two'], 2]);
    await items.filter({hasText: 'Route (2)'}).waitFor();
    assert.deepEqual(await items.filter({hasText: /^Route/}).allInnerTexts(), ['Route (2)', 'Route']); // one, not two
    await say('Another way', 3);
    await shot('copied');
    await items.filter({hasText: /^Route$/}).click();
    await title(/^Route$/);
    assert.deepEqual(await asked(), ['Route', 'Two', 'Three']);
    await page.evaluate(() => localStorage.setItem('language', 'ja'));
    await page.setViewportSize({width: 375, height: 740});
    await page.reload();
    await page.locator('#menu').click();
    await items.filter({hasText: 'Route (2)'}).click();
    await page.getByRole('button', {name: 'ここから新しいチャット'}).last().waitFor();
    await page.waitForTimeout(400);
    assert.ok(await fits());
    await shot('copied-ja-phone');
    await page.evaluate(() => localStorage.setItem('language', 'en'));
    await page.setViewportSize({width: 1100, height: 800});
    await page.reload();
    await page.locator('#model').waitFor();
    problems.splice(0, problems.length, ...problems.filter(p => !/ERR_CONNECTION_RESET/.test(p)));
  }
  ok('another way from an earlier answer in a copy of the chat, and the first one stays');

  {
    // After an answer only the newest chats are asked for, and the list is as whole and in the same order as if all were.
    const {id: user} = db.prepare('SELECT id FROM users WHERE email=?').get(await page.locator('#email').textContent()), add = db.prepare('INSERT INTO conversations (id,user_id,title,created_at,updated_at) VALUES (?,?,?,?,?)');
    for (let i = 1; i <= 15; i++) add.run(crypto.randomUUID(), user, `Swan ${i}`, i, i);
    await page.reload();
    const items = page.locator('#conversations button'), titles = () => items.allInnerTexts(), asked = [];
    await items.getByText('Swan 1', {exact: true}).click();
    await page.locator('#title', {hasText: /^Swan 1$/}).waitFor();
    const before = await titles();
    add.run(crypto.randomUUID(), user, 'From my phone', Date.now(), Date.now());
    page.on('request', r => { if (r.url().includes('/api/conversations?')) asked.push(new URL(r.url()).search); });
    await page.locator('#input').fill('Route');
    await page.locator('#send').click();
    await items.getByText('From my phone').waitFor();
    assert.deepEqual([asked, await titles()], [['?count=10'], ['Swan 1', 'From my phone', ...before.filter(t => t !== 'Swan 1')]]);
  }
  ok('after an answer the list of chats is right without loading all of it');

  await page.locator('#open-account').click();
  await page.locator('#delete-account [name=password]').fill('a different password');
  await page.locator('#delete-account .danger').click();
  await page.locator('#auth-note', {hasText: 'were deleted'}).waitFor();
  await shot('account-deleted');
  await page.locator('#auth-switch').click();
  assert.equal(await page.locator('#auth-note').innerText(), '');
  ok('deleting the account is confirmed');
  assert.deepEqual(problems, []);
  ok('no page or console errors');
} finally {
  await browser.close();
  await app.stopJobs();
  app.close();
  app.closeAllConnections();
}
