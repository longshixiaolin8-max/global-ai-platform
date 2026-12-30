import test from 'node:test';
import assert from 'node:assert/strict';
import {openDatabase} from '../server/db.mjs';
import {Knowledge} from '../server/knowledge.mjs';
import {Ledger} from '../server/ledger.mjs';
import {ReportJobs, REPORT_UNITS} from '../server/report-jobs.mjs';
import {estimateTokens} from '../server/local-ai.mjs';
import {createCaller, isSupported, listedThings, matchingSentence, missingThings, numbersSupported, outlineOf, planReport, repeats, setAside, reportMarkdown, splitClaims, writeReport} from '../server/report.mjs';

const plan = {weeklyUnits: 25, monthlyUnits: 100, maxConcurrent: 2};
const user = {id: 'u'};
const FILE = '# Coffee\nDescale every 60 days.\n\n# Beans\nThe budget is 80 euros.\n';
const PLAN = JSON.stringify({title: 'Coffee', sections: [{heading: 'Care', materials: [1, 1, 99, -1], question: 'descale days'}, {heading: 'Rent', materials: [], question: 'landlord lease contract'}]});

// Scripted model: decides by prompt type. Overrides replace a single step.
function scripted(overrides = {}) {
  const steps = {pick: () => 'none', relevant: () => 'Yes', list: () => '{"items": []}', about: () => 'Yes', belongs: () => 'Yes', language: () => 'English.', plan: () => PLAN, write: () => 'Descale every 60 days. [1] Descale every 90 days [1]. It extends machine life [1].',
    check: prompt => /Statement: It extends/.test(prompt) ? 'No' : 'Yes', ...overrides};
  const prompts = [];
  return {prompts, async *chat({messages, signal}) {
    const prompt = messages[0].content;
    const step = prompt.startsWith('Plan a') ? 'plan' : prompt.includes('Which single things') ? 'list' : prompt.includes('contain any information about') ? 'about' : prompt.startsWith('Text:') ? 'check'
      : prompt.includes('Does this section belong') ? 'belongs'
      : /^(?:Someone asked|Request):/.test(prompt) ? 'relevant'
      : prompt.includes('Which of these numbered') ? 'pick' : prompt.includes('Which language is') ? 'language' : 'write';
    prompts.push([step, prompt]);
    yield {text: await steps[step](prompt, signal)};
    signal.throwIfAborted();
    yield {done: true, finishReason: 'stop', inputTokens: 10, outputTokens: 5};
  }};
}
function setup(ai, {db = openDatabase(), timeoutMs = 5000} = {}) {
  db.exec("INSERT OR IGNORE INTO users (id,email,password_hash,plan,created_at) VALUES ('u','u@example.com','x','free',0)");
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
  assert.deepEqual([care.replaced, care.rejected], [['Descale every 90 days.'], ['It extends machine life.']]); // the file has a sentence about the first
  assert.deepEqual([rent.claims, rent.rejected], [[], []]);
  // The wrong figure was refused without asking the model, and the empty section was never written.
  assert.deepEqual(ai.prompts.map(p => p[0]), ['language', 'plan', 'write', 'check', 'check', 'relevant', 'relevant']);
  assert.equal(s.used(), REPORT_UNITS);
  const markdown = s.jobs.markdown('u', report.id);
  assert.match(markdown, /Descale every 60 days\. \[1\]/);
  assert.ok(markdown.indexOf('machine life') > markdown.indexOf('## Left out'));
  assert.ok(markdown.indexOf('90 days') > markdown.indexOf('## Replaced by sentences from the files'));
  assert.doesNotMatch(reportMarkdown({...report.result, sections: report.result.sections.map(({replaced, ...old}) => old)}, report), /Replaced/, 'a report from before 0.61');
  assert.doesNotMatch(markdown, /## Rent/); // no heading without a sentence below it
  assert.match(markdown, /Planned, but nothing could be confirmed in the files: Rent\./);
  assert.match(markdown, /1\. coffee\.md, lines 1–5/);
});

test('a weekday or result that the file does not give is refused, and a mistake of the file itself is named', async () => {
  const ai = scripted({write: () => 'The meeting is on Tuesday, 11 January 2027 [1]. The rent is 900 + 120 = 1800 euros [1]. The party is on Friday, 5 March [1]. The tour is on Monday, 7 June 2027 [1]. The food is 20 + 30 = 60 euros [1].'}), s = setup(ai);
  s.knowledge.add('u', 'plan.md', Buffer.from('# Plan\nThe meeting is on Monday, 11 January 2027. The rent is 900 + 120 = 1020 euros. The deposit is 1800 euros. The party is on Friday, 5 March. The tour is on Tuesday, 8 June 2027, or on 7 June 2027. The food is 20 + 30 = 60 euros. The trip is on Sunday, 14 June 2027.\n'));
  const report = await s.finish(s.jobs.start(user, plan, request).id), {claims, replaced} = report.result.sections[0];
  assert.deepEqual(replaced, ['The meeting is on Tuesday, 11 January 2027.', 'The rent is 900 + 120 = 1800 euros.']);
  assert.deepEqual(claims, [
    {text: 'The meeting is on Monday, 11 January 2027.', quote: true, sources: [1]},
    {text: 'The rent is 900 + 120 = 1020 euros.', quote: true, sources: [1]},
    {text: 'The party is on Friday, 5 March.', sources: [1]}, // no year, so the calendar cannot tell
    {text: 'The tour is on Monday, 7 June 2027.', sources: [1]},
    {text: 'The food is 20 + 30 = 60 euros.', sources: [1], mistakes: {sums: [{sum: '20 + 30', right: '50', wrong: '60 euros'}]}},
  ]);
  assert.equal(ai.prompts.filter(([step]) => step === 'check').length, 3, 'what a program can see is not asked');
  assert.match(s.jobs.markdown('u', report.id), /60 euros\. \[1\]\n\nThere seems to be a mistake in your file here\. Checked by the app: 20 \\?\+ 30 = 50, not 60 euros\./);

  const quoting = setup(scripted({write: () => 'The trip is nice [1].', check: () => 'No', pick: () => '1'}));
  quoting.knowledge.add('u', 'plan.md', Buffer.from('# Plan\nThe trip is on Sunday, 14 June 2027.\n'));
  const quoted = await quoting.finish(quoting.jobs.start(user, plan, request).id);
  assert.deepEqual(quoted.result.sections[0].claims[0].mistakes, {weekdays: [{written: 'Sunday, 14 June 2027', date: '2027-06-14'}]});
  assert.match(quoting.jobs.markdown('u', quoted.id), /It says “Sunday, 14 June 2027”, but in the calendar that day is Monday 14 June 2027\./);
});

test('failures return the quota and explain themselves', async () => {
  for (const [overrides, error] of [
    [{plan: () => 'not json'}, 'model_failed'],
    [{write: () => { throw new Error('crash'); }}, 'model_failed'],
    [{write: () => 'It is very popular [1].', check: () => 'No'}, 'nothing_confirmed'],
    [{write: () => 'It is very popular [1].', check: () => 'I cannot tell'}, 'nothing_confirmed'],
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
  assert.equal(splitClaims('The lease began on 1 September 2026, [1]')[0].text, 'The lease began on 1 September 2026.');
  assert.deepEqual(splitClaims('週3日まで認める。[1]領収書が必要です[2]。'), [
    {text: '週3日まで認める。', citations: [1]}, {text: '領収書が必要です。', citations: [2]}]);
});

test('figures must exist in the source', () => {
  for (const claim of ['Termina a las 18:00.', 'Work ends at 6 p.m.', 'Work ends at 6:00 PM.']) assert.equal(numbersSupported(claim, '終業は午後6時とする。'), true, claim);
  assert.equal(numbersSupported('終業は午後6時です。', 'Work ends at 18:00.'), true);
  assert.equal(numbersSupported('Starts at 21:00.', '始業は午前9時とする。'), false);
  assert.equal(numbersSupported('Starts at 9:30.', '始業は午前9時とする。'), false);
  assert.equal(numbersSupported('It is 1500 USD', 'up to 1,500 USD'), true);
  assert.equal(numbersSupported('３日まで', '週3日まで'), true);
  assert.equal(numbersSupported('It is 150 USD', 'up to 1,500 USD'), false);
  assert.equal(numbersSupported('más de 50.000 yenes', '1件5万円を超える支出'), true);
  assert.equal(numbersSupported('über 1.500,50 EUR', 'over 1,500.50 EUR'), true);
  assert.equal(numbersSupported('1.500 kg', 'It weighs 1.5 kg'), true); // English reading of the same figure
  assert.equal(numbersSupported('5万円', '5,000円'), false);
});

test('the outline covers every file even when one is huge, and points at the right lines', () => {
  const {text, parts} = outlineOf([{name: 'big.md', content: '# H\n'.repeat(5000)}, {name: 'small.txt', content: '\nFirst line\nmore\n## Two'}], 400);
  assert.ok(text.length < 2500);
  assert.match(text, /^1\. big\.md: H$/m);
  assert.match(text, /small\.txt: First line/);
  // A short file is given in full, or the plan has headings for what is not there and none for what is.
  assert.deepEqual(parts.slice(-3).map(p => [p.line, p.text]), [[2, 'First line'], [3, 'more'], [4, '## Two']]);
  assert.match(text, /small\.txt: more\n\d+\. small\.txt: ## Two$/);
  const long = outlineOf([{name: 'long.txt', content: `Title\n${'A line of text.\n'.repeat(500)}`}], 400);
  assert.deepEqual([long.text, long.parts.length], ['1. long.txt: Title', 1]);
});

test('of long files the outline also shows the passages that were found for the request', () => {
  const long = {name: 'long.md', content: ['# Start', ...Array.from({length: 300}, (_, i) => i === 150 ? '## Middle' : `Line ${i} says something.`)].join('\n')}, short = {name: 'short.txt', content: 'All of it is shown.'};
  const passage = (name, from, to, position) => { const p = {name, startLine: from, position, content: long.content.split('\n').slice(from - 1, to).join('\n')}; return {...p, passage: p}; };
  assert.deepEqual([outlineOf([long, short], 400).complete, outlineOf([short], 400).complete], [false, true]);
  const {text, parts} = outlineOf([long, short], 400, [passage('long.md', 200, 203, 5), passage('long.md', 1, 301, 0), {...passage('long.md', 1, 1, 0), name: 'gone.md'}]);
  // In the order of the file; a passage that takes more than half of the room is left out, and so is a file that was deleted meanwhile.
  assert.deepEqual(parts.map(p => [p.name, p.line, Boolean(p.passage)]), [['long.md', 1, false], ['long.md', 152, false], ['long.md', 200, true], ['long.md', 201, true], ['long.md', 202, true], ['long.md', 203, true], ['short.txt', 1, false]]);
  assert.match(text, /^1\. long\.md: Start\n2\. long\.md: Middle\n3\. long\.md: Line 198 says something\.$/m);
  assert.ok(estimateTokens(text) <= 400);
  assert.deepEqual([parts[2].fact, parts[2].first], [true, false]); // a whole sentence
  // A line that is longer than a passage: only the part that was found is shown, and it is not taken for a whole sentence.
  const part = {name: 'line.txt', startLine: 1, position: 7, content: 'No reptiles are allowed.'};
  const line = outlineOf([{name: 'line.txt', content: `${'Word after word. '.repeat(300)}No reptiles are allowed. ${'Word after word. '.repeat(300)}`}], 400, [{...part, passage: part}]);
  assert.deepEqual(line.parts, [{name: 'line.txt', line: 1, text: part.content, passage: part, fact: false, first: false}]);
});

test('a section about a short file is written from the lines that were planned for it', async () => {
  const run = async (file, materials) => {
    let seen;
    const plan2 = () => JSON.stringify({title: 'Lease', sections: [{heading: 'Dogs', materials, question: 'Is a dog allowed?'}]});
    const s = setup(scripted({plan: plan2, write: prompt => { seen ??= prompt; return 'Dogs are not allowed [1].'; }}));
    s.knowledge.add('u', 'lease.txt', Buffer.from(file));
    const {result} = await s.finish(s.jobs.start(user, plan, request).id);
    assert.equal(result.sections[0].claims[0].text, 'Dogs are not allowed.');
    return seen;
  };
  const file = 'Lease for flat 12\nThe rent is 940 dollars.\nDogs are not allowed.\n';
  const lines = await run(file, [3]);
  assert.match(lines, /\[1\] lease\.txt\nDogs are not allowed\.\n<\/passages>/);
  assert.doesNotMatch(lines, /940|Is a dog allowed/); // nothing that invites it to write about something else, or only about the question
  // If nothing comes of the lines, the whole passage is tried.
  const s = setup(scripted({plan: () => JSON.stringify({title: 'L', sections: [{heading: 'Dogs', materials: [3], question: 'dogs'}]}), write: prompt => /940/.test(prompt) ? 'Dogs are not allowed [1].' : 'NONE'}));
  s.knowledge.add('u', 'lease.txt', Buffer.from(file));
  assert.equal((await s.finish(s.jobs.start(user, plan, request).id)).result.sections[0].claims.length, 1);
  assert.match(await run(file, [1, 3]), /lease\.txt\nLease for flat 12\nDogs are not allowed\.\n<\/passages>/);
  // Headings, with or without a mark, stand for what is under them.
  for (const [text, chosen] of [['# Lease\n## Dogs\nDogs are not allowed.\n', [2]], ['Lease\n\nDogs\nDogs are not allowed.\n', [2]], [file, [1]],
    ['Lease\nThe rent is 940 dollars.\nDogs of any size and any age that you might have\nDogs are not allowed.\n', [4]]]) // may be half a sentence

    assert.match(await run(text, chosen), /Dogs are not allowed\.\n<\/passages>[^]*Question: Is a dog allowed/);
});

test('an unconfirmed sentence is replaced by the sentence in the file, once', async () => {
  const s = setup(scripted({write: () => 'The descaling is done every 60 days [1]. Descale it every 60 days or so [1]. The bean budget is under 80 euros [1].', check: () => 'No'}));
  s.knowledge.add('u', 'coffee.md', Buffer.from(FILE));
  const {id, result} = await s.finish(s.jobs.start(user, plan, request).id);
  assert.deepEqual(result.sections[0].claims, [{text: 'Descale every 60 days.', quote: true, sources: [1]}, {text: 'The budget is 80 euros.', quote: true, sources: [1]}]);
  assert.equal(result.sections[0].replaced.length, 3);
  assert.match(s.jobs.markdown('u', id), /^> “Descale every 60 days\.” \[1\]$/m);
});

test('a sentence that only repeats an earlier one is left out', () => {
  const care = 'To maintain the machine, run the descaling program every 60 days, using one packet of citric acid, and do not drink the output.';
  for (const [text, earlier] of [
    ['The descaling program should be run every 60 days.', care],
    ['The descaling program should run using one packet of citric acid.', care],
    ['To maintain the machine, descale it every 60 days, using one packet of citric acid, and do not drink the output.', care],
    ['Error E4 means the water tank is empty or not seated.', 'If the error E4 occurs, it means the water tank is empty or not seated, so refill it.'],
    ['La máquina se limpia cada 60 días.', 'La máquina de café se limpia cada 60 días.'],
    ['図書館は月曜日に休館します。', '市の図書館は月曜日に休館します。'],
  ]) assert.ok(repeats(text, ['Other.', earlier]), text);
  for (const [text, earlier] of [
    ['Drink the output of the machine.', care],
    ['Employees do not pay for parking, and they pay for lunch.', 'Employees do not pay for lunch, and they pay for parking.'],
    ['Do not run the descaling program every 60 days.', care],
    ['The descaling program should be run every 90 days.', care],
    ['The library is closed on Tuesday morning.', 'The library is closed on Monday morning.'],
    ['図書館は火曜日に休館します。', '図書館は月曜日に休館します。'],
    ['会場では写真を撮影できません。', '会場では写真を撮影できます。'],
    ['The buyer may cancel the order.', 'The buyer may not cancel the order.'],
    ['The buyer may not cancel the order.', 'The buyer may cancel the order.'],
    ['Refunds are paid before 5 May.', 'Refunds are paid after 5 May.'],
    ['Employees get 20 days of paid leave.', 'Employees with ten years of service get 25 days of paid leave, all others 20 days.'],
    ['Coffee is free.', 'Coffee is free for staff.'],
  ]) assert.ok(!repeats(text, [earlier]), text);
});

test('in a repetition only the words that stand in the files have to be the same', () => {
  const says = (file, earlier, text) => repeats(text, earlier, [{name: 'notes.txt', content: file}]);
  const lease = 'The lease began on 1 September 2026 and ends on 31 August 2027.\nThe rent is 940 dollars a month and is due on the 3rd.';
  for (const [file, earlier, text] of [
    [lease, 'The rent is 940 dollars a month, due on the 3rd.', 'The tenant is responsible for paying the rent of 940 dollars a month on the 3rd.'],
    [lease, 'The lease runs from September 1, 2026, to August 31, 2027, with a monthly rent of $940.', 'The tenancy period runs from September 1, 2026, to August 31, 2027.'],
    ['解約は、契約終了日の2か月前までに書面で通知してください。', '解約するには、契約終了日の 2 か月前までに書面で通知してください。', '契約終了日の 2 か月前までに書面で通知すれば解約可能です。'],
    ['After ten years staff get 25 days of leave, all others 20 days.', 'After ten years staff get 25 days of leave, all others 20 days.', 'All others receive 20 days.'],
  ]) assert.ok(says(file, ['Other.', earlier], text), text);
  for (const [file, earlier, text] of [
    // The words stand in two earlier sentences, but none of them says it.
    ['The pool closes at 20:00.\nThe gym closes at 20:00.\nThe gym has 8 lockers.', ['The pool closes at 20:00.', 'The gym has 8 lockers.'], 'The gym closes at 20:00.'],
    ['A社の納期は3日です。\nB社の納期は3日です。\nB社は大阪にあります。', ['A社の納期は3日です。', 'B社は大阪にあります。'], 'B社の納期は3日です。'],
    // The word that makes the difference stands in the heading.
    ['# Kyoto\nThe shop opens from 9 to 18.\n# Osaka\nThe shop opens from 9 to 18.', ['The Kyoto shop opens from 9 to 18.'], 'The Osaka shop opens from 9 to 18.'],
    ['Staff get 20 days of leave.\nAfter ten years they get 25 days of leave.', ['After ten years, staff get 25 days of leave.'], 'Staff get 20 days of leave.'],
    ['Notice must be given in writing 2 months before the end.', ['Notice must be given 2 months before the end.'], 'Notice must be given in writing.'],
    ['Dogs are allowed in the garden.\nDogs are not allowed in the kitchen.', ['Dogs are allowed in the garden, and the kitchen is open to all.'], 'Dogs are not allowed in the kitchen.'],
  ]) assert.ok(!says(file, earlier, text), text);
});

test('only what a request lists one after the other is looked for', async () => {
  const list = (topic, items) => listedThings({json: async () => ({items})}, topic);
  for (const [topic, items] of [
    ['A guide: plots, prices, opening hours and who to contact.', ['plots', 'prices', 'opening hours', 'who to contact']],
    ['料金と駐車場、予約についてまとめてください。', ['料金', '駐車場', '予約']],
    ["Résume les horaires, les tarifs et l'accès.", ['horaires', 'tarifs', 'accès']],
    ['总结价格、时间和停车。', ['价格', '时间', '停车']],
    ['Compare the prices and the opening hours.', ['prices', 'opening hours']],
  ]) assert.deepEqual(await list(topic, items), items, topic);
  // Words that the model picks out of a sentence, and words of its own.
  assert.deepEqual(await list('Fasse zusammen, was Gäste der Ferienwohnung wissen müssen.', ['Gäste', 'Ferienwohnung', 'wissen müssen']), []);
  assert.deepEqual(await list('Tell the volunteers, in short, what the food bank needs.', ['volunteers', 'food bank', 'this contract']), []);
  assert.deepEqual(await list('新しい社員が知るべきことを、わかりやすく説明して。', ['新しい社員が知るべきことを', 'わかりやすく説明して']), []);
  // Without any list the model is not asked.
  assert.deepEqual(await listedThings({json: () => assert.fail()}, 'Summarise my garden notes.'), []);
});

test('a report names what was asked for but is not in the files', async () => {
  const run = async (overrides, options) => {
    const s = setup(scripted(overrides), options);
    s.knowledge.add('u', 'coffee.md', Buffer.from(FILE));
    const {id} = s.jobs.start(user, plan, {...request, topic: 'Coffee guide: care, parking and rent'});
    return {report: await s.finish(id), markdown: s.jobs.markdown('u', id)};
  };
  const list = () => '{"items": ["care", "parking", "rent"]}';
  const {report, markdown} = await run({list, about: prompt => /"parking"/.test(prompt) ? 'No' : 'Yes'});
  assert.deepEqual(report.result.notFound, ['parking']);
  assert.match(markdown, /nothing in your files about these parts of your request: parking\./);
  assert.equal((await run({list})).report.result.notFound, undefined);
  // The report is finished by then. It is not lost because the model fails, the money for it is used up or the time is over.
  const stops = [() => 'care, parking', () => { throw Object.assign(new Error('report_cost_limit'), {code: 'report_cost_limit'}); },
    (_, signal) => new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason)))];
  for (const broken of stops) {
    const {report} = await run({list: broken}, {timeoutMs: 400});
    assert.deepEqual([report.state, report.result?.notFound], ['done', undefined], String(broken));
  }
});

test('something is called missing only if the model is sure of it', async () => {
  const run = async (yes, content = 'The prices are 5 euros for a ticket.', language = 'English') => {
    let asked = 0;
    const caller = {json: async () => ({items: ['prices', 'parking']}), call: async () => {
      asked++;
      return {text: 'no', firstToken: [{token: 'yes', logprob: Math.log(yes)}, {token: 'no', logprob: Math.log(1 - yes)}]};
    }};
    return {missing: await missingThings({caller, topic: 'prices and parking', language, files: [{name: 'a.txt', content}], maxTokens: 100}), asked};
  };
  assert.deepEqual(await run(0.02), {missing: ['parking'], asked: 1}); // "prices" stands in the file, so nobody is asked
  assert.deepEqual((await run(0.02, 'The ticket is 5 euros and you pay at the door.')).missing, ['prices', 'parking']);
  assert.deepEqual((await run(0.3)).missing, []); // "no", but not sure
  assert.deepEqual(await run(0.02, 'The word is in the file. '.repeat(500)), {missing: [], asked: 0}); // it cannot read all of the file
  assert.deepEqual(await run(0.02, 'Die Preise sind für ein Ticket 5 Euro.'), {missing: [], asked: 0}); // the file may say it in its own language
});

test('lines copied from the request are no sentences of the report', async () => {
  const s = setup(scripted({check: () => 'Yes', write: () => 'Section: Care [1]\nDescale every 60 days [1].\nQuestion: descale days\nNONE [1]'}));
  s.knowledge.add('u', 'coffee.md', Buffer.from(FILE));
  const {result} = await s.finish(s.jobs.start(user, plan, request).id);
  assert.deepEqual([result.sections[0].claims.map(c => c.text), result.sections[0].rejected], [['Descale every 60 days.'], []]);
});

test('a report says each thing once, also across its sections', async () => {
  const plan2 = JSON.stringify({title: 'Coffee', sections: [{heading: 'Care', materials: [1], question: 'descale days'}, {heading: 'Coffee machine', materials: [1], question: 'descale'},
    {heading: 'Cleaning', materials: [1], question: 'descale machine'}]});
  let sections = 0;
  const ai = scripted({plan: () => plan2, check: () => 'Yes',
    write: () => ['Descale the machine every 60 days [1]. The machine is descaled every 60 days [1].',
      'The machine should be descaled every 60 days [1]. The budget is 80 euros [1].', 'Descale the machine every 60 days [1].'][sections++]});
  const s = setup(ai);
  s.knowledge.add('u', 'coffee.md', Buffer.from(FILE.replace('Descale every', 'Descale the machine every')));
  const {result} = await s.finish(s.jobs.start(user, plan, request).id);
  assert.deepEqual(result.sections.map(x => x.claims.map(c => c.text)), [['Descale the machine every 60 days.'], ['The budget is 80 euros.'], []]);
  assert.doesNotMatch(reportMarkdown(result, request), /Cleaning/); // all of it stands above
});

test('without shared words the model points at sentences by number, and cannot add its own', async () => {
  const s = setup(scripted({write: () => 'Hay que limpiarla cada dos meses [1].', check: () => 'No', pick: () => '1, 99, 1'}));
  s.knowledge.add('u', 'coffee.md', Buffer.from(FILE));
  const {result} = await s.finish(s.jobs.start(user, plan, request).id);
  assert.deepEqual(result.sections[0].claims, [{text: 'Descale every 60 days.', quote: true, sources: [1]}]);
});

test('the check uses how sure the model is, or its plain answer when the server does not say', async () => {
  const caller = answer => ({asked: 0, async call() { this.asked++; return answer; }});
  const sure = (yes, text) => ({text, firstToken: [{token: 'Yes', logprob: Math.log(yes)}, {token: ' no', logprob: Math.log(1 - yes)}, {token: 'Maybe', logprob: -1}]});
  const check = answer => isSupported(caller(answer), 'Beans cost 80 euros.', 'Beans cost 80 euros.');
  assert.equal(await check(sure(0.6, 'Maybe')), true);
  assert.equal(await check(sure(0.4, 'Yes')), false);
  assert.equal(await check({text: 'Yes.', firstToken: null}), true);
  assert.equal(await check({text: 'Unclear', firstToken: []}), false);
  const unused = caller(sure(1, 'Yes'));
  assert.equal(await isSupported(unused, 'Beans cost 90 euros.', 'Beans cost 80 euros.'), false);
  assert.equal(unused.asked, 0);
});

test('a weak match is not quoted', () => {
  const sentences = [{text: 'Descale every 60 days.'}, {text: 'The budget is 80 euros.'}];
  assert.equal(matchingSentence('Priya cleans the machine every Monday morning.', sentences), null);
  assert.equal(matchingSentence('Descaling happens every 60 days.', sentences), sentences[0]);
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
  assert.match(ai.prompts[2][1], /in Spanish/);
});

test('when the first passages do not answer, the parts chosen by the plan are tried; "none" is never a sentence', async () => {
  const plan2 = prompt => JSON.stringify({title: 'Work', sections: [{heading: 'Working hours',
    materials: [Number(/(\d+)\. rules\.md/.exec(prompt)[1])], question: 'opening hours'}]});
  const files = s => { s.knowledge.add('u', 'insurance.md', Buffer.from('# Delays\nDelays over six hours are covered.\n'));
    s.knowledge.add('u', 'rules.md', Buffer.from('# 勤務時間\n始業は午前9時とする。\n')); };
  const ai = scripted({plan: plan2, write: prompt => prompt.includes('始業') ? 'Work starts at 9 [1].' : 'NONE.'}), s = setup(ai);
  files(s);
  const {result} = await s.finish(s.jobs.start(user, plan, request).id);
  assert.deepEqual(result.sections[0].claims.map(c => c.text), ['Work starts at 9.']);
  assert.deepEqual(result.sources.map(x => x.name), ['rules.md']);
  const never = setup(scripted({plan: plan2, write: () => 'NONE'}));
  files(never);
  const failed = await never.finish(never.jobs.start(user, plan, request).id);
  assert.deepEqual([failed.state, failed.error, never.used()], ['failed', 'nothing_confirmed', 0]);
});

test('passages that were found for a report show the planner nothing of other times', async () => {
  const log = `# Shop log\n${'The shop is open. It sells bread and cakes.\n'.repeat(200)}In November 2025 we bought a fridge.\nIn November 2026 the oven broke.\n`;
  const prompts = [], caller = {stats: {}, call: async prompt => (prompts.push(prompt), {text: 'NONE', complete: true}), json: async prompt => (prompts.push(prompt), {title: 'Log', sections: [], items: []})};
  const lines = log.split('\n'), at = lines.findIndex(l => l.includes('fridge'));
  const found = {documentId: 'd', name: 'log.md', position: 9, startLine: at + 1, endLine: at + 2, content: lines.slice(at, at + 2).join('\n')};
  await writeReport({caller, topic: 'What happened last month?', today: new Date(Date.UTC(2026, 11, 27)), files: [{name: 'log.md', content: log}],
    maxOutlineTokens: 400, maxPassageTokens: 400, search: async () => [], locate: () => null, find: async () => [found]});
  const plan = prompts.find(p => p.startsWith('Plan a'));
  assert.match(plan, /log\.md: In November 2026 the oven broke\./);
  assert.doesNotMatch(plan, /fridge/);
});

test('a report without sources lists none', () => {
  assert.match(reportMarkdown({title: 'T', sections: [], sources: [{name: 'a.pptx', page: 3}, {name: 'b.pdf', page: 4}, {name: 'c.xlsx', page: 1}, {name: 'd.csv', page: 1, documentId: 'd', rows: [2, 9], table: [2, 30]}], stats: {modelCalls: 1}}, {topic: 'x', model: 'm'}),
    /1\. a\.pptx, slide 3\n2\. b\.pdf, page 4\n3\. c\.xlsx, sheet 1\n4\. d\.csv, rows 2–9\n[^]*only some rows of a longer table/);
  assert.doesNotMatch(reportMarkdown({title: 'T', sections: [], sources: [], stats: {modelCalls: 1}}, {topic: 'x', model: 'm'}), /## Sources/);
});

test('"last month" keeps other months away from the model, and the report says which days it used', async () => {
  const log = '# Shop log\nIn November 2025 we bought a fridge. It cost 1,800 dollars.\nIn November 2026 the oven broke.\nThe shop is in Leeds.\n';
  const topic = 'What happened last month?', today = new Date(Date.UTC(2026, 11, 27));
  const answers = {plan: () => JSON.stringify({title: 'Log', sections: [{heading: 'Shop log', materials: [1], question: 'shop'}]}), write: () => 'The oven broke in November 2026 [1].'};
  const ai = scripted(answers), s = setup(ai);
  s.knowledge.add('u', 'log.md', Buffer.from(log));
  const report = await s.finish(s.jobs.start(user, plan, {...request, topic, today}).id);
  assert.deepEqual(report.result.periods, [{words: 'last month', from: '2026-11-01', to: '2026-11-30'}]);
  assert.equal(report.result.otherTimes, 2);
  const sent = ai.prompts.map(p => p[1]).join('\n');
  assert.doesNotMatch(sent, /fridge|1,800/);
  assert.match(sent, /oven broke\.\nThe shop is in Leeds/); // what names no time stays
  assert.match(sent, /“last month” means 2026-11-01 to 2026-11-30/);
  assert.match(s.jobs.markdown('u', report.id), /Time covered: “last month” = 2026-11-01 to 2026-11-30\. 2 sentences about other times not used\./);

  // No words about time: everything is used, as before.
  const all = scripted(answers), t = setup(all);
  t.knowledge.add('u', 'log.md', Buffer.from(log));
  const plain = await t.finish(t.jobs.start(user, plan, {...request, topic: 'Shop log', today}).id);
  assert.equal(plain.result.periods, undefined);
  assert.match(all.prompts.map(p => p[1]).join('\n'), /fridge/);
});

test('a report about a time the files say nothing about ends at once, without the model and without cost', async () => {
  const ai = scripted(), s = setup(ai);
  s.knowledge.add('u', 'log.md', Buffer.from('# 2024\nThe oven broke.\n'));
  const report = await s.finish(s.jobs.start(user, plan, {...request, topic: '先月の出来事', today: new Date(Date.UTC(2026, 11, 27))}).id);
  assert.deepEqual([report.state, report.error, s.used(), ai.prompts.length], ['failed', 'nothing_in_time', 0, 0]);
});

test('a plan in the wrong format is asked for once more, less strictly, because the same request would fail the same way', async () => {
  const temperatures = [], caller = finishReason => createCaller({async *chat({temperature}) {
    temperatures.push(temperature);
    yield {text: temperature ? '{"a":1}' : '{"a":'};
    yield {done: true, finishReason};
  }}, 'm');
  assert.deepEqual(await caller('stop').json('p', {}, value => value.a === 1, 10), {a: 1});
  assert.deepEqual(temperatures, [0, 0.7]);
  await assert.rejects(caller('length').json('p', {}, () => false, 10), /cut off/);
});

test('a section planned again as "(summary)" from the same parts is written once', async () => {
  const section = (heading, ...materials) => ({heading, materials, question: 'descale'});
  const planned = async sections => (await planReport({topic: 'コーヒー', outline: outlineOf([{name: 'coffee.md', content: FILE}], 1000),
    caller: createCaller(scripted({plan: () => JSON.stringify({title: 'T', sections})}), 'm', new AbortController().signal)})).sections.map(s => s.heading);
  assert.deepEqual(await planned([section('Care', 1), section('Care (summary)', 1), section('Care（まとめ）', 1), section('Care (beans)', 2), section('(Notes)', 1)]), ['Care', 'Care (beans)', '(Notes)']);
  assert.deepEqual(await planned([section('Care (daily)', 1, 2), section('Care (yearly)', 2, 1)]), ['Care (daily)', 'Care (yearly)']);
});

test('a remark about "the passages" is no fact, unless the file speaks of passages', async () => {
  for (const [file, kept] of [[FILE, false], [FILE + 'The passages are closed.\n', true]]) {
    const s = setup(scripted({check: () => 'Yes', write: () => 'Descale every 60 days [1]. The provided passages say nothing about roses [1].'}));
    s.knowledge.add('u', 'coffee.md', Buffer.from(file));
    const {result} = await s.finish(s.jobs.start(user, plan, request).id), [care] = result.sections;
    assert.equal(care.claims.some(c => c.text.includes('roses')), kept);
    assert.equal(care.rejected.some(text => text.includes('roses')), !kept); // still shown as left out
  }
});

test('nor is a remark on what the file does not mention', async () => {
  const run = async (remark, extra = '') => {
    const s = setup(scripted({check: () => 'Yes', write: () => `Descale every 60 days [1]. ${remark} [1].`}));
    s.knowledge.add('u', 'coffee.md', Buffer.from(FILE + extra));
    return (await s.finish(s.jobs.start(user, plan, request).id)).result.sections[0].claims.length;
  };
  for (const remark of ['No other staff members are mentioned in the log', 'The total number of days is not fully specified', 'Ein Termin wird nicht genannt', 'La fecha no se menciona', '期限は記載されていません',
    'There is no information about any discounts', 'We do not have any information about the phone number', 'The rules only mention barbecues', 'Es gibt keine Informationen zur Buchung', 'Es werden keine Informationen über Lehrkräfte bereitgestellt', 'No further information is given about parking', 'Die Hausordnung erwähnt lediglich das Grillen',
    'No hay información sobre los precios', "Il n'y a pas d'autres informations sur le menu", 'Não há informações sobre o preço', '返還されるという記述はありません', '修繕義務に関する情報は、この契約書には含まれていません'])
    assert.equal(await run(remark), 1, remark);
  for (const remark of ['The output is not safe to drink', 'Beans must be specified by name', '担当者の名前を記載してください', 'No visitor may use the machine',
    'There is no lift in the building', 'Es gibt keine Garderobe', 'No hay piscina en invierno', '予約はいりません', '駐車場はありません', 'Staff must not pass on information about guests', '顧客の情報を外に出してはいけません'])
    assert.equal(await run(remark), 2, remark);
  assert.equal(await run('Repairs not mentioned here cost extra', 'Repairs that are not mentioned here cost extra.\n'), 2);
  assert.equal(await run('There is no information by phone', 'We give no information by phone.\n'), 2);
});

test('sections about something else are moved to the end, not deleted', async () => {
  const plan2 = JSON.stringify({title: 'Coffee', sections: [{heading: 'Care', materials: [1], question: 'descale days'}, {heading: 'Money', materials: [2], question: 'budget euros'}]});
  const run = async overrides => {
    const s = setup(scripted({plan: () => plan2, check: () => 'Yes', write: prompt => prompt.includes('Section: Care') ? 'Descale every 60 days [1].' : 'The budget is 80 euros [1].', ...overrides}));
    s.knowledge.add('u', 'coffee.md', Buffer.from(FILE));
    const {id, result} = await s.finish(s.jobs.start(user, plan, request).id);
    return {aside: result.sections.map(x => Boolean(x.aside)), text: s.jobs.markdown('u', id)};
  };
  const mixed = await run({belongs: prompt => /budget/.test(prompt) ? 'No' : 'Yes'});
  assert.deepEqual(mixed.aside, [false, true]);
  assert.match(mixed.text, /## Care\n\nDescale every 60 days\. \[1\]\n\n## Probably not about your request\n\n### Money\n\nThe budget is 80 euros\. \[1\]/);
  assert.deepEqual((await run({belongs: () => 'No'})).aside, [false, false]); // a doubtful model doubts all of them alike
  const judged = [];
  await run({relevant: prompt => { judged.push(prompt); return 'Yes'; }, belongs: prompt => /budget/.test(prompt) ? 'No' : 'Yes'});
  assert.ok(judged.length && judged.every(prompt => prompt.includes('60 days') && !prompt.includes('budget'))); // the warning is about what is left
});

test('a section is moved only when it fits far less than the best one', async () => {
  const run = async (...fits) => {
    const sections = fits.map((p, i) => ({p, claims: [{text: `Fact ${i}.`}]})).concat({claims: []});
    await setAside({call: async prompt => {
      const {p} = sections[Number(/Fact (\d)/.exec(prompt)[1])];
      return {text: 'No', firstToken: [{token: 'Yes', logprob: Math.log(p)}, {token: 'No', logprob: Math.log(1 - p)}]};
    }}, 'Request', sections);
    return sections.map(s => Boolean(s.aside));
  };
  assert.deepEqual(await run(0.9, 0.1, 0.01), [false, false, true, false]);
  assert.deepEqual(await run(0.1, 0.01, 0.001), [false, false, true, false]);
  assert.deepEqual(await run(0.0001), [false, false]); // nothing to compare with
});
