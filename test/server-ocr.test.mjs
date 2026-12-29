import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {once} from 'node:events';
import {setTimeout as sleep} from 'node:timers/promises';
import {isPicture, ocrLanguages, readPictures} from '../server/ocr.mjs';
import {OcrJobs} from '../server/ocr-jobs.mjs';
import {wordsToText} from '../server/ocr-text.mjs';
import {Knowledge} from '../server/knowledge.mjs';
import {openDatabase} from '../server/db.mjs';
import {createApp} from '../server/app.mjs';
import {LocalAI} from '../server/local-ai.mjs';

const file = name => readFileSync(new URL(`./fixtures/${name.split('/').map(encodeURIComponent).join('/')}`, import.meta.url));
const all = async pages => { const list = []; for await (const page of pages) list.push(page); return list; };
const until = async check => { for (let i = 0; i < 600; i++) { if (await check()) return; await sleep(50); } assert.fail('took too long'); };
const installed = ocrLanguages().length ? {} : {skip: 'the optional OCR packages are not installed'};

test('a scanned Japanese page and a sideways photo become text', installed, async () => {
  const [[scan], [photo]] = await Promise.all([all(readPictures(file('scans/パソコン利用規程.pdf'), [1])), all(readPictures(file('scans/lease-photo.jpg'), [1]))]);
  assert.match(scan.text, /5回続けて間違えると、30分間ログインできなくなる。/);
  assert.match(photo.text, /^The rent of 940 dollars is due on the first day of each month\. .* adds a fee of 35 dollars\./m);
});

test('damaged input, stopping and the time limit end without text', installed, async () => {
  const started = performance.now();
  assert.deepEqual(await all(readPictures(Buffer.concat([Buffer.from('ffd8ffe0', 'hex'), Buffer.alloc(200)]), [1])), []);
  assert.deepEqual(await all(readPictures(Buffer.from('%PDF-1.7 broken'), [1])), []);
  assert.deepEqual(await all(readPictures(file('scans/lease-photo.jpg'), [1], {pageTimeoutMs: 1})), []);
  assert.deepEqual(await all(readPictures(file('scans/lease-photo.jpg'), [1], {signal: AbortSignal.abort()})), []);
  assert.ok(performance.now() - started < 20_000);
});

test('words become lines: tables, wrapped lines and doubtful lines', () => {
  let n = 0;
  const line = (y, ...words) => { n++; return words.map(([text, left, right, confidence = 95]) =>
    `5\t1\t1\t1\t${n}\t1\t${left}\t${y}\t${right - left}\t20\t${confidence}\t${text}`).join('\n'); };
  const read = (...lines) => wordsToText(lines.join('\n')).text;
  assert.equal(read(line(0, ['The', 0, 40], ['agree-', 50, 500]), line(30, ['ment', 0, 60], ['ends.', 70, 140]), line(60, ['Next', 0, 60])), 'The agreement ends.\nNext\n');
  assert.equal(read(line(0, ['Chair', 0, 80], ['24', 300, 330]), line(30, ['Lamp', 0, 80], ['12', 300, 330])), 'Chair\t24\nLamp\t12\n');
  assert.equal(read(line(0, ['貸出', 0, 40], ['は', 45, 60], ['14', 65, 90], ['日', 95, 110], ['。USB', 115, 180])), '貸出は14日。USB\n');
  assert.equal(read(line(0, ['~|;', 0, 90, 12]), line(30, ['Rent', 0, 60])), 'Rent\n');
  assert.deepEqual(wordsToText(''), {text: '', confidence: 0, trust: 0});
});

function setup(read) {
  const db = openDatabase(), knowledge = new Knowledge(db);
  db.exec("INSERT INTO users (id,email,password_hash,plan,created_at) VALUES ('u','u@example.com','x','free',0)");
  const jobs = () => new OcrJobs({db, knowledge, read, languages: () => ['eng'], log: () => {}});
  const add = (job, name, pages) => knowledge.addPages('u', name, pages,
    {onStored: id => job.add(id, Buffer.from('file'), pages.flatMap((p, i) => p ? [] : [i + 1]))}).id;
  return {db, knowledge, jobs, add};
}

test('pages are searchable as soon as they are read, and the file is deleted at the end', async () => {
  let go;
  const {db, knowledge, jobs, add} = setup(async function* () {
    yield {page: 1, text: 'The spare key is in the blue cabinet.\n'};
    await new Promise(resolve => { go = resolve; });
    yield {page: 3, text: ''};
  });
  const job = jobs(), id = add(job, 'scan.pdf', ['', 'Typed page.\n', '']);
  job.start();
  await until(() => go);
  assert.deepEqual(job.status('u').get(id), {total: 2, waiting: 1, found: 1});
  const [hit] = knowledge.search('u', 'Where is the spare key?');
  assert.equal(hit.page, 1);
  assert.equal(knowledge.passage('u', id, hit.position).scanned, 1);
  go();
  await until(() => !job.status('u').get(id).waiting && db.prepare('SELECT file FROM scans').get().file === null);
  assert.deepEqual(job.status('u').get(id), {total: 2, waiting: 0, found: 1});
});

test('a page that stops the reader is skipped, the others are kept', async () => {
  const {jobs, add} = setup(async function* (bytes, pages) {
    for (const page of pages) { if (page === 2) return; yield {page, text: `Page ${page}.\n`}; }
  });
  const job = jobs(), id = add(job, 'a.pdf', ['', '', '']);
  job.start();
  await until(() => !job.status('u').get(id).waiting);
  assert.deepEqual(job.status('u').get(id), {total: 3, waiting: 0, found: 2});
});

test('a restart continues with the waiting pages, deleting a file stops its reading', async () => {
  const asked = [];
  let hold = true, stopped = 0;
  const {knowledge, jobs, add} = setup(async function* (bytes, pages, {signal}) {
    asked.push(pages);
    for (const page of pages) {
      if (page === 2 && hold) { await once(signal, 'abort'); stopped++; return; }
      yield {page, text: `Page ${page}.\n`};
    }
  });
  const first = jobs(), a = add(first, 'a.pdf', ['', '']);
  first.start();
  await until(() => first.status('u').get(a).waiting === 1);
  await first.stop();
  const second = jobs();
  second.start();
  await until(() => asked.length === 2);
  assert.deepEqual(asked, [[1, 2], [2]]);
  const b = add(second, 'b.pdf', ['']);
  knowledge.remove('u', a);
  second.prune();
  hold = false;
  await until(() => second.status('u').get(b).waiting === 0);
  assert.equal(stopped, 2);
  await second.stop();
});

test('upload of a photo and of a scanned PDF', installed, async t => {
  const app = createApp({db: openDatabase(), ai: new LocalAI({url: 'http://127.0.0.1:9'}), log: () => {},
    plans: {free: {weeklyUnits: 3, monthlyUnits: 5, maxConcurrent: 2}}});
  app.listen(0, '127.0.0.1');
  await once(app, 'listening');
  t.after(async () => { await app.stopJobs(); app.closeAllConnections(); app.close(); });
  const origin = `http://127.0.0.1:${app.address().port}`;
  let cookie = '';
  const call = (method, path, body, type = {}) => fetch(origin + path, {method, body, headers: {origin, cookie, ...type}});
  const joined = await call('POST', '/api/register', JSON.stringify({email: 'a@example.com', password: 'correct horse battery'}), {'content-type': 'application/json'});
  cookie = joined.headers.get('set-cookie').split(';')[0];
  for (const [name, bytes] of [['photo.jpg', file('scans/lease-photo.jpg')], ['scan.pdf', file('pdf/partly-scanned.pdf')]]) {
    const response = await call('POST', `/api/files?name=${name}`, bytes), added = await response.json();
    assert.deepEqual([response.status, added.scannedPages], [201, 1], name);
  }
  let files;
  await until(async () => (files = (await (await call('GET', '/api/files')).json()).files).every(f => f.scan.waiting === 0));
  const photo = files.find(f => f.name === 'photo.jpg');
  assert.equal(photo.scan.found, 1);
  const passage = await (await call('GET', `/api/files/${photo.id}/passages/0`)).json();
  assert.match(passage.content, /940 dollars/);
  assert.deepEqual([passage.page, passage.scanned], [null, 1]);
  assert.equal(isPicture(Buffer.from('not a picture'.repeat(20))), false);
});

test('photos with the same name are kept apart, and one that is sent again is recognized', installed, async t => {
  const db = openDatabase(), app = createApp({db, ai: new LocalAI({url: 'http://127.0.0.1:9'}), log: () => {}, plans: {free: {weeklyUnits: 3, monthlyUnits: 5, maxConcurrent: 2}}});
  app.listen(0, '127.0.0.1');
  await once(app, 'listening');
  t.after(async () => { await app.stopJobs(); app.closeAllConnections(); app.close(); });
  const origin = `http://127.0.0.1:${app.address().port}`;
  const person = async email => {
    const joined = await fetch(`${origin}/api/register`, {method: 'POST', body: JSON.stringify({email, password: 'correct horse battery'}), headers: {origin, 'content-type': 'application/json'}});
    const cookie = joined.headers.get('set-cookie').split(';')[0];
    const send = async (name, body) => { const r = await fetch(`${origin}/api/files?name=${encodeURIComponent(name)}`, {method: 'POST', body, headers: {origin, cookie}}), {id, error, same} = await r.json(); return {status: r.status, id, error, same}; };
    return {send, names: async () => (await (await fetch(`${origin}/api/files`, {headers: {cookie}})).json()).files.map(f => f.name).sort(), remove: id => fetch(`${origin}/api/files/${id}`, {method: 'DELETE', headers: {origin, cookie}})};
  };
  const a = await person('a@example.com'), b = await person('b@example.com'), photo = file('scans/lease-photo.jpg'), other = n => Buffer.concat([photo, Buffer.from([n])]);
  const first = await a.send('image.jpg', photo);
  assert.equal(first.status, 201);
  assert.deepEqual(await a.send('image.jpg', photo), {status: 409, id: undefined, error: 'file_exists', same: true});
  assert.equal((await a.send('image.jpg', other(1))).status, 201);
  assert.equal((await a.send('image.jpg', other(2))).status, 201);
  assert.equal((await a.send('image.jpg', other(1))).same, true, 'it has another name here');
  assert.deepEqual(await a.names(), ['image (2).jpg', 'image (3).jpg', 'image.jpg']);
  assert.equal((await b.send('image.jpg', photo)).status, 201, 'what others have sent is not told');
  await a.remove(first.id);
  assert.equal((await a.send('image.jpg', photo)).status, 201, 'a deleted one can be added again');
  // A text with the same name may be a new version of it, so the person decides.
  assert.equal((await a.send('notes.md', 'Water the garden.')).status, 201);
  assert.deepEqual(await a.send('notes.md', 'Water the garden daily.'), {status: 409, id: undefined, error: 'file_exists', same: false});
  assert.equal((await a.send('notes.md', 'Water the garden.')).same, true);
});
