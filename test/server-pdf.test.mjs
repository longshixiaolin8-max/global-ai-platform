import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {isPdf, readPdf} from '../server/pdf.mjs';
import {pagesToText} from '../server/pdf-text.mjs';
import {Knowledge} from '../server/knowledge.mjs';
import {openDatabase} from '../server/db.mjs';
import {reportMarkdown} from '../server/report.mjs';

const file = name => readFileSync(new URL(`./fixtures/pdf/${encodeURIComponent(name)}`, import.meta.url));
const store = () => {
  const db = openDatabase();
  db.exec("INSERT INTO users (id,email,password_hash,plan,created_at) VALUES ('u','u@example.com','x','free',0)");
  return new Knowledge(db);
};

test('wrapped lines, columns, tables and headings become plain text', async () => {
  const {pages} = await readPdf(file('supplier-agreement.pdf'));
  assert.equal(pages.length, 2);
  assert.match(pages[0], /^## Supplier agreement \(fictional\)\n\n## Delivery\n\nNorthwind .* without paying a fee\.$/m);
  assert.match(pages[0], /^Decaf\t17\.25 EUR\t10 kg$/m);
  assert.match(pages[1], /^Either side .* on the first page\.\n\nUnpaid invoices .* their transport\.$/m); // left column, then right
});

test('Japanese lines join without spaces, and fonts that are not embedded still give text', async () => {
  assert.match((await readPdf(file('出張旅費規程.pdf'))).pages[0], /上限を超える場合は、出発の前日までに所属部長の承認/);
  assert.deepEqual((await readPdf(file('cjk-not-embedded.pdf'))).pages, ['出張の宿泊費は一泊一万二千円を上限とする。\n',
    '员工必须提前三个工作日申请年假。\n', '연차 휴가는 3일 전에 신청해야 합니다.\n']);
});

test('unusable PDFs give a reason, usable ones are not refused', async () => {
  assert.deepEqual(await readPdf(file('password.pdf')), {error: 'pdf_password'});
  assert.deepEqual(await readPdf(Buffer.from('%PDF-1.7 not really')), {error: 'pdf_unreadable'});
  assert.deepEqual(await readPdf(file('supplier-agreement.pdf').subarray(0, 300)), {error: 'pdf_unreadable'});
  assert.deepEqual(await readPdf(file('scanned.pdf')), {pages: ['']});
  for (const name of ['partly-scanned.pdf', 'print-restricted.pdf'])
    assert.deepEqual(await readPdf(file(name)), {pages: ['', 'The spare key is kept in the blue cabinet.\n']});
  assert.equal(isPdf('notes.txt', Buffer.from('about %PDF- files')), false);
  assert.equal(isPdf('report', file('scanned.pdf')), true);
});

test('reading is stopped by the time limit and by the caller, and many at once all finish', async () => {
  const bytes = file('supplier-agreement.pdf');
  assert.deepEqual(await readPdf(bytes, {timeoutMs: 1}), {error: 'pdf_too_complex'});
  const stop = new AbortController(), reading = readPdf(bytes, {signal: stop.signal});
  stop.abort();
  assert.deepEqual(await reading, {error: 'cancelled'});
  const results = await Promise.all(Array.from({length: 12}, () => readPdf(bytes)));
  assert.equal(results.filter(r => r.pages).length, 10); // 2 running and 8 waiting
  assert.equal(results.filter(r => r.error === 'server_busy').length, 2);
  assert.ok((await readPdf(bytes)).pages);
});

test('text rules: hyphens, lists, private-use fonts and look-alike characters', () => {
  const line = (str, y, width = 400, height = 10) => ({str, x: 50, y, width, height, hasEOL: true});
  assert.deepEqual(pagesToText([[line('The agree-', 700), line('ment ends.', 688, 80)]]), ['The agreement ends.\n']);
  assert.deepEqual(pagesToText([[line('Bring these:', 700), line('1. A passport', 688), line('2. A ticket', 676)]]),
    ['Bring these:\n1. A passport\n2. A ticket\n']);
  assert.deepEqual(pagesToText([[line('\ue001\ue002\ue003', 700)], [line('⽇当 ﬁle', 700)]]), ['', '日当 file\n']);
});

test('right-to-left lines drawn from the left are read in the right order', () => {
  const item = (str, x, y, width, hasEOL = false) => ({str, x, y, width, height: 10, hasEOL});
  const page = [item('שלום לכולם וברוכים הבאים', 200, 700, 300, true),
    item('יורו לחודש', 300, 688, 100), item(' ', 400, 688, 5), item('1,200', 405, 688, 30), item(' ', 435, 688, 5), item('המחיר', 440, 688, 60, true)];
  assert.deepEqual(pagesToText([page]), ['שלום לכולם וברוכים הבאים המחיר 1,200 יורו לחודש\n']);
});

test('letters a PDF gives no meaning for stay visible, and many of them make the page unreadable', () => {
  const page = str => [{str, x: 50, y: 700, width: 100, height: 10, hasEOL: true}];
  assert.deepEqual(pagesToText([page('The first o\0ce is on the ground floor.'), page('T\0e fi\0st o\0ce')]),
    ['The first o\ufffdce is on the ground floor.\n', '']);
});

test('a title over two lines is one heading', () => {
  const line = (str, y, height) => ({str, x: 50, y, width: 200, height, hasEOL: true});
  assert.deepEqual(pagesToText([[line('A long title that', 700, 20), line('needs two lines', 676, 20), line('Body text that is longer than the title above it.', 640, 10)]]),
    ['## A long title that needs two lines\n\nBody text that is longer than the title above it.\n']);
});

test('search and reports cite the page', async () => {
  const knowledge = store();
  const added = knowledge.addPages('u', 'agreement.pdf', (await readPdf(file('supplier-agreement.pdf'))).pages);
  assert.deepEqual([added.ok, added.pages, added.unreadPages], [true, 2, 0]);
  const [hit] = knowledge.search('u', 'How many days of written notice end the agreement?');
  assert.equal(hit.page, 2);
  assert.equal(knowledge.passageAtLine('u', 'agreement.pdf', hit.startLine).position, hit.position);
  assert.match(reportMarkdown({title: 'T', sections: [], sources: [hit], stats: {modelCalls: 1}}, {topic: 'x', model: 'm'}), /1\. agreement\.pdf, page 2/);
  assert.equal(knowledge.addPages('u', 'scan.pdf', ['', '']).reason, 'pdf_without_text');
  assert.equal(knowledge.addPages('u', 'part.pdf', ['', 'Text.\n']).unreadPages, 1);
  assert.match([...knowledge.export('u')].find(f => f.name === 'agreement.pdf').content, /14\.50 EUR/);
});

test('the PDF process cannot write files, start programs or see the environment', async () => {
  const {spawnSync} = await import('node:child_process');
  const {fileURLToPath} = await import('node:url');
  const source = readFileSync(new URL('../server/pdf.mjs', import.meta.url), 'utf8');
  assert.match(source, /'--permission'/);
  assert.match(source, /env: \{\}/);
  assert.doesNotMatch(source, /--allow-(fs-write|child-process|worker|addons)/);
  // The same flags must really block it on this Node version.
  const self = fileURLToPath(import.meta.url);
  const run = spawnSync(process.execPath, ['--permission', `--allow-fs-read=${self}`, '-e',
    "try{require('fs').writeFileSync('/tmp/x','')}catch(e){console.log(e.code)}try{require('child_process').spawnSync('ls')}catch(e){console.log(e.code)}"]);
  assert.equal(String(run.stdout), 'ERR_ACCESS_DENIED\nERR_ACCESS_DENIED\n');
});
