import test from 'node:test';
import assert from 'node:assert/strict';
import {openDatabase} from '../server/db.mjs';
import {Knowledge} from '../server/knowledge.mjs';
import {Ledger} from '../server/ledger.mjs';
import {ReportJobs, REPORT_UNITS} from '../server/report-jobs.mjs';
import {numbersSupported, outlineOf, reportMarkdown, splitClaims} from '../server/report.mjs';

const plan = {weeklyUnits: 25, monthlyUnits: 100, maxConcurrent: 2};
const user = {id: 'u'};
const FILE = '# Coffee\nDescale every 60 days.\n\n# Beans\nThe budget is 80 euros.\n';
const PLAN = JSON.stringify({title: 'Coffee', sections: [{heading: 'Care', materials: [1, 1, 99, -1], question: 'descale days'}, {heading: 'Rent', materials: [], question: 'landlord lease contract'}]});

// Scripted model: decides by prompt type. Overrides replace a single step.
function scripted(overrides = {}) {
  const steps = {relevant: () => 'Yes', language: () => 'English.', plan: () => PLAN, write: () => 'Descale every 60 days. [1] Descale every 90 days [1]. It extends machine life [1].',
    check: prompt => /Statement: It extends/.test(prompt) ? 'No' : 'Yes', ...overrides};
  const prompts = [];
  return {prompts, async *chat({messages, signal}) {
    const prompt = messages[0].content;
    const step = prompt.startsWith('Plan a') ? 'plan' : prompt.startsWith('Text:') ? 'check'
      : prompt.startsWith('Material:') ? 'relevant'
      : prompt.includes('Which language is') ? 'language' : 'write';
    prompts.push([step, prompt]);
    yield {text: await steps[step](prompt, signal)};
    signal.throwIfAborted();
    yield {done: true, finishReason: 'stop', inputTokens: 10, outputTokens: 5};
  }};
}
function setup(ai, {db = openDatabase(), timeoutMs = 5000} = {}) {
  db.exec("INSERT OR IGNORE INTO users VALUES ('u','u@example.com','x','free',0)");
  const knowledge = new Knowledge(db), ledger = new Ledger(db);
  const jobs = new ReportJobs({db, ai, ledger, knowledge, timeoutMs, maxInputTokens: 3000, log: () => {}});
  return {db, knowledge, ledger, jobs, used: () => ledger.usage('u', plan).weekly.used,
    async finish(id) { while (jobs.get('u', id).state === 'running') await new Promise(r => setTimeout(r, 2)); return jobs.get('u', id); }};
}
const request = {topic: 'Coffee guide', model: 'm'};

test('only confirmed sentences reach the report; the rest and any gaps are shown', async () => {
  const ai = scripted(), s = setup(ai);
  s.knowledge.add('u', 'coffee.md', Buffer.from(FILE));
  const report = await s.finish(s.jobs.start(user, plan, request).id);
  assert.equal(report.state, 'done');
  const [care, rent] = report.result.sections;
  assert.deepEqual(care.claims, [{text: 'Descale every 60 days.', sources: [1]}]);
  assert.deepEqual(care.rejected, ['Descale every 90 days.', 'It extends machine life.']);
  assert.deepEqual([rent.claims, rent.rejected], [[], []]);
  // The wrong figure was refused without asking the model, and the empty section was never written.
  assert.deepEqual(ai.prompts.map(p => p[0]), ['language', 'plan', 'relevant', 'write', 'check', 'check']);
  assert.equal(s.used(), REPORT_UNITS);
  const markdown = s.jobs.markdown('u', report.id);
  assert.match(markdown, /Descale every 60 days\. \[1\]/);
  assert.ok(markdown.indexOf('90 days') > markdown.indexOf('## Left out'));
  assert.match(markdown, /## Rent\n\n\*Nothing in the files matched/);
  assert.match(markdown, /1\. coffee\.md, lines 1–5/);
});

test('failures return the quota and explain themselves', async () => {
  for (const [overrides, error] of [
    [{plan: () => 'not json'}, 'model_failed'],
    [{write: () => { throw new Error('crash'); }}, 'model_failed'],
    [{check: () => 'No'}, 'nothing_confirmed'],
    [{check: () => 'I cannot tell'}, 'nothing_confirmed'],
  ]) {
    const s = setup(scripted(overrides));
    s.knowledge.add('u', 'coffee.md', Buffer.from(FILE));
    const report = await s.finish(s.jobs.start(user, plan, request).id);
    assert.deepEqual([report.state, report.error, s.used()], ['failed', error, 0]);
  }
});

test('cancel, timeout and restart all end the job and return the quota', async () => {
  const hang = {write: (_, signal) => new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason)))};
  const s = setup(scripted(hang));
  s.knowledge.add('u', 'coffee.md', Buffer.from(FILE));
  const {id} = s.jobs.start(user, plan, request);
  assert.equal(s.jobs.start(user, plan, request).reason, 'report_running');
  assert.equal(s.used(), REPORT_UNITS);
  const later = setup(scripted(), {db: s.db}); // a new process opening the same database
  assert.equal(later.jobs.get('u', id).error, 'interrupted');
  assert.equal(s.used(), 0);
  await s.jobs.remove('u', id);

  const second = s.jobs.start(user, plan, request);
  await s.jobs.remove('u', second.id);
  assert.equal(s.jobs.get('u', second.id).error, 'cancelled');
  const slow = setup(scripted(hang), {timeoutMs: 20});
  slow.knowledge.add('u', 'coffee.md', Buffer.from(FILE));
  assert.equal((await slow.finish(slow.jobs.start(user, plan, request).id)).error, 'timeout');
  assert.equal(slow.used(), 0);
});

test('a report needs files and enough quota, and is private', async () => {
  const s = setup(scripted());
  assert.equal(s.jobs.start(user, plan, request).reason, 'no_files');
  s.knowledge.add('u', 'coffee.md', Buffer.from(FILE));
  const {id} = s.jobs.start(user, plan, request);
  await s.finish(id);
  assert.equal(s.jobs.get('other', id), null);
  assert.equal(s.jobs.markdown('other', id), null);
  assert.equal(await s.jobs.remove('other', id), false);
  await s.finish(s.jobs.start(user, plan, request).id);
  assert.equal(s.jobs.start(user, plan, request).reason, 'weekly_quota_exceeded'); // 20 of 25 used
  assert.equal(await s.jobs.remove('u', id), true);
  assert.equal(s.jobs.list('u').length, 1);
});

test('sentences and citations are split in English and Japanese', () => {
  assert.deepEqual(splitClaims('## Title\nIt costs 1,500.50 USD. [1][2] Call first [3, 4].\n- **Bold** item. [1]\nSummary:'), [
    {text: 'It costs 1,500.50 USD.', citations: [1, 2]}, {text: 'Call first.', citations: [3, 4]}, {text: 'Bold item.', citations: [1]}]);
  assert.deepEqual(splitClaims('週3日まで認める。[1]領収書が必要です[2]。'), [
    {text: '週3日まで認める。', citations: [1]}, {text: '領収書が必要です。', citations: [2]}]);
});

test('figures must exist in the source', () => {
  assert.equal(numbersSupported('It is 1500 USD', 'up to 1,500 USD'), true);
  assert.equal(numbersSupported('３日まで', '週3日まで'), true);
  assert.equal(numbersSupported('It is 150 USD', 'up to 1,500 USD'), false);
});

test('the outline covers every file even when one is huge, and points at the right lines', () => {
  const {text, parts} = outlineOf([{name: 'big.md', content: '# H\n'.repeat(5000)}, {name: 'small.txt', content: '\nFirst line\nmore\n## Two'}], 400);
  assert.ok(text.length < 2500);
  assert.match(text, /^1\. big\.md: H$/m);
  assert.match(text, /small\.txt: First line/);
  assert.deepEqual(parts.slice(-2), [{name: 'small.txt', line: 2}, {name: 'small.txt', line: 4}]);
});

test('a report on something the files do not cover carries a warning', async () => {
  for (const [answer, warned] of [['No', true], ['Yes', false]]) {
    const s = setup(scripted({relevant: () => answer}));
    s.knowledge.add('u', 'coffee.md', Buffer.from(FILE));
    const {id} = await s.finish(s.jobs.start(user, plan, request).id);
    assert.equal(s.jobs.get('u', id).result.offTopic, warned);
    assert.equal(/Warning: your files may not cover/.test(s.jobs.markdown('u', id)), warned);
  }
});

test('parts chosen by the plan are used when the search words are in another language', async () => {
  const ai = scripted({language: () => 'Spanish', plan: () => JSON.stringify({title: 'Café',
    sections: [{heading: 'Presupuesto', materials: [2], question: 'dinero para granos'}]}),
    write: () => 'El presupuesto es de 80 euros [1].'}), s = setup(ai);
  s.knowledge.add('u', 'coffee.md', Buffer.from(FILE));
  const report = await s.finish(s.jobs.start(user, plan, request).id);
  assert.equal(report.result.sections[0].claims[0].text, 'El presupuesto es de 80 euros.');
  assert.match(ai.prompts[3][1], /in Spanish/);
});

test('a report without sources lists none', () => {
  assert.doesNotMatch(reportMarkdown({title: 'T', sections: [], sources: [], stats: {modelCalls: 1}}, {topic: 'x', model: 'm'}), /## Sources/);
});
