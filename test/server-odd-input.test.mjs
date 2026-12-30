// Strange input must not hold up the server: it is one process, and a pattern that is slow on one sign repeated stops everybody.
import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {openDatabase} from '../server/db.mjs';
import {wrongWeekdays} from '../server/weekdays.mjs';
import {prepareFile, readFile} from '../server/files.mjs';
import {Knowledge, splitPassages} from '../server/knowledge.mjs';
import {suggestMemory} from '../server/memories.mjs';
import {fileWithin, headingLines, headingsAbove, periodsIn, within} from '../server/periods.mjs';
import {places} from '../server/places.mjs';
import {numbersSupported, outlineOf, repeats, splitClaims} from '../server/report.mjs';
import {unfinishedLine} from '../server/rest.mjs';
import {parseSkill} from '../server/skills.mjs';
import {resultFor, wrongSums} from '../server/web/arithmetic.js';
import {zip} from './fixtures/zip.mjs';
import {parseInline, parseMarkdown} from '../server/web/markdown.js';

const LONG = 100_000, today = new Date('2026-12-30'), many = (sign, length = LONG) => sign.repeat(length / sign.length);
const sheet = name => readFileSync(new URL(`./fixtures/sheets/${name}`, import.meta.url));

test('text of one repeated sign is read in a moment', () => {
  // Each of these took more than 4 seconds, or 1 to 14 where that is said (2026-12-30).
  const cases = {
    'sums, empty lines': () => wrongSums(many('\n')), 'a sum, empty lines': () => resultFor(`${many('\n')}1 + 1 =`), 'a sum, spaces': () => resultFor(`5 + 3 = ${many(' ')}x`),
    'passages, empty lines': () => splitPassages(many('\n')), 'passages, spaces': () => splitPassages(`x${many(' ', 1_000_000)}x`),
    'a cut answer, signs without letters (1.3 s)': () => unfinishedLine(many(`${'|'.repeat(99)}\n`)), 'a cut answer, code': () => unfinishedLine(many('```\n')),
    'claims, spaces': () => splitClaims(`x${many(' ')}x`), 'code marks': () => parseInline(many('`')), 'a skill without an end': () => parseSkill(`---\n${many('\n')}a`),
    'figures after a word for the afternoon (3 s)': () => numbersSupported('It is 5.', many('午後1 ')),
    'the same twice, figures': () => repeats(`x ${many('1 ')}x`, [`x ${many('1 ')}x`]), 'a table of 8,000 columns': () => parseMarkdown(`${many('|a', 16_000)}|\n${many('|-', 16_000)}|\n${many('|b|\n', 64_000)}`),
  };
  for (const [name, work] of Object.entries(cases)) {
    const started = performance.now();
    work();
    const took = performance.now() - started;
    assert.ok(took < 1000, `${name}: ${Math.round(took)} ms`);
  }
});

test('reading faster did not change what is found', async () => {
  assert.deepEqual(wrongSums('Total\n\n  = 5\n5 + 3 \n = 9').map(w => [w.sum, w.right, w.wrong]), [['5 + 3', '8', '9']]);
  assert.equal(resultFor('It is **5 + 3 =** ').result, '8');
  assert.deepEqual(parseInline('``a`b`` and `c`').map(p => p.type), ['text', 'code']);
  assert.deepEqual(parseSkill('---  \n\nname: a\ndescription: b\n---  \n\nDo it.\n'), {name: 'a', description: 'b', instructions: 'Do it.'});
  assert.deepEqual(splitClaims('Fact  [1], and [2] more. End [3][4].'), [{text: 'Fact, and more.', citations: [1, 2]}, {text: 'End.', citations: [3, 4]}]);
  assert.deepEqual(wrongWeekdays('It is 28 December 2026 (Tuesday). Then comes Monday, 29 December 2026.', today).map(d => d.date), ['2026-12-28', '2026-12-29']);
  assert.equal(numbersSupported('Open until 18:00.', '午後6時に閉まる。'), true);
  assert.equal(repeats('The gym opens at 9 and costs 25 euros.', ['The gym opens at 9 and costs 25 euros.']), true);
  assert.equal(repeats('The ticket costs 1.5 euros today.', ['The ticket costs 5.1 euros today.']), false);
  let asked = 0;
  const ai = {async *chat() { asked++; yield {text: '1'}; yield {done: true, inputTokens: 1, outputTokens: 1}; }};
  const line = await suggestMemory({ai, model: 'm', signal: null, message: 'I am a nurse.\nHelp me.'});
  assert.deepEqual([line, asked], ['I am a nurse.', 1]);
  // Blank lines stay in front of what follows, and joined the passages give the same text.
  const text = `${'\n'.repeat(700)}# A\n${'Word. '.repeat(400)}\n\n\nEnd.`;
  assert.equal(splitPassages(text).map(p => p.content).join(''), text);
  const blanks = splitPassages(`${'Word. '.repeat(400)}\n${'\n'.repeat(700)}End.`);
  assert.ok(blanks.every(p => p.content.trim()), 'no passage without words');
});

test('a table with many columns stays text, and a short row stays short', () => {
  const table = columns => parseMarkdown(`${'|a'.repeat(columns)}|\n${'|-'.repeat(columns)}|\n|b|`)[0];
  assert.deepEqual([table(100).type, table(101).type], ['table', 'paragraph']);
  assert.deepEqual(table(3).rows, [['b']]);
});

test('a long file is searched for its time in parts, with the same result', async () => {
  const periods = periodsIn('What happened last month?', today);
  const text = `# 2025\n${'We sold 400 pieces.\n'.repeat(6000)}# 2026-11\n## Shop\n${'We sold 500 pieces.\n'.repeat(6000)}Paid on 3 May 2025.\n`;
  let others = 0;
  const count = () => { others++; timer = setImmediate(count); };
  let timer = setImmediate(count);
  const found = await fileWithin(text, periods);
  clearImmediate(timer);
  assert.equal(found, within(text, periods).text);
  assert.ok(found.includes('500') && !found.includes('400') && !found.includes('3 May'));
  assert.ok(others >= 2, 'others are served in between');
  assert.equal(await fileWithin(text, []), text);
  const names = line => headingsAbove(headingLines('# A 2025\n## B\n### C\n## D 2026\ntext\n# E'), line).map(h => h.level);
  assert.deepEqual([names(1), names(2), names(4), names(5), names(7)], [[], [1], [1, 2, 3], [1, 2], [1]]);
});

test('the outline of a long file does not depend on how its length was found out', () => {
  const outline = (content, tokens) => outlineOf([{name: 'a.md', content}], tokens);
  const text = `# One\n${'A line of words.\n'.repeat(100)}# Two\nEnd.`;
  assert.deepEqual([outline(text, 100_000).complete, outline(text, 100).complete, outline(text, 100).parts.length], [true, false, 2]);
  // The headings use up the room, but a line that a model chose is shown wherever it stands.
  const headings = `${'# A heading of some words\n'.repeat(200)}The rent is 900 euros.`, chosen = [{name: 'a.md', startLine: 201, content: 'The rent is 900 euros.', position: 5, passage: {position: 5}}];
  assert.match(outlineOf([{name: 'a.md', content: headings}], 200, chosen).text, /The rent is 900 euros\.$/);
});

test('files are read in a thread of their own: the same as before, while others are served', async () => {
  const bytes = sheet('workshop.xlsx'), read = await readFile('workshop.xlsx', {bytes});
  assert.deepEqual(read, structuredClone(prepareFile('workshop.xlsx', bytes)));
  assert.deepEqual([read.pages, read.unreadPages, read.tables.length > 0], [4, 1, true]);
  const csv = Buffer.from(`day;amount\n${Array.from({length: 40_000}, (_, i) => `2026-12-10;${i},5`).join('\n')}`);
  let others = 0, longest = 0, last = performance.now();
  const timer = setInterval(() => { others++; longest = Math.max(longest, performance.now() - last); last = performance.now(); }, 1);
  const table = await readFile('a.csv', {bytes: csv});
  clearInterval(timer);
  assert.ok(others > 10, `${others} times in between, longest ${longest} ms`);
  const db = openDatabase(), knowledge = new Knowledge(db);
  db.exec("INSERT INTO users (id,email,password_hash,plan,created_at) VALUES ('u','u@example.com','x','free',0)");
  assert.equal(knowledge.keep('u', 'a.csv', table).ok, true);
  assert.equal(knowledge.search('u', '39999.5')[0].name, 'a.csv');
  assert.deepEqual(await readFile('a.txt', {bytes: Buffer.alloc(40_000)}), {reason: 'not_a_text_file'});
  assert.deepEqual(await readFile(`${'n'.repeat(201)}.txt`, {bytes: Buffer.alloc(40_000, 'a ')}), {reason: 'invalid_file_name'});
  assert.deepEqual(await readFile('a/b.pdf', {pages: ['Text. '.repeat(10_000)]}), {reason: 'invalid_file_name'});
  const pages = await readFile('a.pdf', {pages: ['', 'Text. '.repeat(10_000)]});
  assert.deepEqual([pages.pages, pages.unreadPages, pages.passages[0].page], [2, 1, 2]);
});

test('a file that takes too long or too much memory is given up, and the server goes on', async () => {
  const text = Buffer.alloc(1_000_000, 'word ');
  assert.equal((await readFile('a.txt', {bytes: text}, {timeoutMs: 1})).reason, 'file_too_complex');
  const stop = new AbortController(), reading = readFile('a.txt', {bytes: text}, {signal: stop.signal});
  stop.abort();
  assert.equal((await reading).reason, 'cancelled');
  // Leaving while it is read ends the thread. This small file unpacks to 9 MB; meanwhile others are served.
  const small = zip({'word/document.xml': `<w:document><w:body>${'<w:p><w:r><w:t>a b c</w:t></w:r></w:p>'.repeat(250_000)}</w:body></w:document>`}), leave = new AbortController();
  assert.ok(small.length < 32 * 1024);
  let others = 0;
  const timer = setInterval(() => { if (++others === 20) leave.abort(); }, 5), started = performance.now();
  assert.equal((await readFile('a.docx', {bytes: small}, {signal: leave.signal})).reason, 'cancelled');
  clearInterval(timer);
  assert.ok(others >= 20 && performance.now() - started < 1000);
  assert.ok((await readFile('a.txt', {bytes: text})).passages.length > 100, 'no place was lost');
  // In a process of its own, because a general --max-old-space-size takes the place of the limit of the thread.
  const script = `const {readFile} = await import(${JSON.stringify(new URL('../server/files.mjs', import.meta.url).href)});
    const bytes = Buffer.from('a,b\\n' + '1,2\\n'.repeat(240_000));
    console.log((await readFile('a.csv', {bytes}, {memoryMb: 16})).reason, (await readFile('a.csv', {bytes})).passages.length > 100);`;
  const {stdout, stderr} = spawnSync(process.execPath, ['--no-warnings', '--input-type=module', '-e', script], {env: {}, encoding: 'utf8'});
  assert.equal(stdout.trim(), 'file_too_complex true', stderr);
});

test('only some run at once, the others wait for their turn, and too many are refused', async () => {
  const place = places(1, 1), order = [];
  assert.equal(await place.take(), true);
  const second = place.take().then(ok => order.push(ok));
  assert.equal(await place.take(), false);
  assert.deepEqual(order, []);
  place.free();
  await second;
  assert.deepEqual(order, [true]);
  const third = place.take();
  assert.equal(await Promise.race([third, new Promise(resolve => setTimeout(resolve, 20, 'waits'))]), 'waits', 'the second has the place now');
  place.free();
  assert.equal(await third, true);
  place.free();
  assert.equal(await place.take(), true);
});
