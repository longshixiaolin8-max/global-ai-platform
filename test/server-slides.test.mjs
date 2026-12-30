import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {isSlides, readSlides} from '../server/slides.mjs';
import {isWord} from '../server/word.mjs';
import {Knowledge} from '../server/knowledge.mjs';
import {openDatabase} from '../server/db.mjs';
import {zip} from './fixtures/zip.mjs';

const file = name => readFileSync(new URL(`./fixtures/slides/${encodeURIComponent(name)}`, import.meta.url));
const rels = links => `<Relationships>${links.map(([id, type, target, more = '']) => `<Relationship Id="${id}" Type="http://x/${type}" Target="${target}" ${more}/>`).join('')}</Relationships>`;
const slide = body => `<?xml version="1.0"?><p:sld xmlns:p="p" xmlns:a="a"><p:cSld><p:spTree>${body}</p:spTree></p:cSld></p:sld>`;
const box = (text, type = '') => `<p:sp><p:nvPr>${type && `<p:ph type="${type}"/>`}</p:nvPr><p:txBody><a:p><a:r><a:t>${text}</a:t></a:r></a:p></p:txBody></p:sp>`;
/** A presentation with these slides, in this order. */
const show = (slides, extra = {}) => readSlides(zip({
  'ppt/presentation.xml': `<p:presentation><p:sldIdLst>${slides.map((_, i) => `<p:sldId id="${256 + i}" r:id="r${i}"/>`).join('')}</p:sldIdLst>
    <p:extLst><p14:sectionLst><p14:sldId id="256"/></p14:sectionLst></p:extLst></p:presentation>`,
  'ppt/_rels/presentation.xml.rels': rels(slides.map((_, i) => [`r${i}`, 'slide', `slides/slide${slides.length - i}.xml`])),
  ...Object.fromEntries(slides.map((body, i) => [`ppt/slides/slide${slides.length - i}.xml`, slide(body)])), ...extra}));

test('titles, levels, tables, charts and speaker notes are kept, one page for each slide', () => {
  const {pages} = readSlides(file('cafe-plan.pptx'));
  assert.deepEqual(pages, [
    '# Harbour café, opening plan (fictional)\n\nFor the owners\nSpring',
    '# What we need\n\nA lease for five years\n  Two months of rent as a deposit\nA licence for tables outside\n\n' +
      'Speaker notes:\nMs Lindqvist at the town hall decides about the tables. Ask her before 12 March.',
    '# Cost of the kitchen\n\nItem\tPrice\nOven\t4,200 EUR\nDishwasher\t1,850 EUR\n\nSecond-hand is possible',
    '# Guests we expect\n\nChart: Guests a day\n\tWeekday\tWeekend\nApril\t40\t90\nMay\t55\t120\nJune\t70\t160', '']);
});

test('a file written by another program, in Japanese', () => {
  assert.deepEqual(readSlides(file('研修.pptx')).pages, ['# 新入社員研修（架空の会社）\n\n初日は午前9時30分に三階の会議室へ集合する。\n持ち物は印鑑と身分証明書。\n\nSpeaker notes:\n昼食は会社が用意する。']);
});

test('slides come in the order of the presentation, without what is the same on every slide', () => {
  assert.deepEqual(show([box('First') + box('Title', 'title') + box('7', 'sldNum') + box('ACME', 'ftr'), box('Second &amp; <!-- x -->last')]).pages,
    ['# Title\n\nFirst', 'Second & last']);
});

test('SmartArt, percentages in charts, and the copy of a drawing for old versions', () => {
  const copy = `<mc:AlternateContent><mc:Choice>${box('new')}</mc:Choice><mc:Fallback>${box('old')}</mc:Fallback></mc:AlternateContent>`;
  const point = (i, v) => `<c:pt idx="${i}"><c:v>${v}</c:v></c:pt>`;
  const {pages} = show([copy], {
    'ppt/slides/_rels/slide1.xml.rels': rels([['a', 'diagramData', '../diagrams/data1.xml'], ['b', 'chart', '/ppt/charts/chart1.xml'],
      ['c', 'hyperlink', 'https://example.com/a', 'TargetMode="External"'], ['d', 'chart', '../charts/gone.xml']]),
    'ppt/diagrams/data1.xml': '<dgm:dataModel><dgm:ptLst><dgm:pt><dgm:t><a:p><a:r><a:t>Plan</a:t></a:r></a:p></dgm:t></dgm:pt><dgm:pt><dgm:t><a:p><a:r><a:t>Build</a:t></a:r></a:p></dgm:t></dgm:pt></dgm:ptLst></dgm:dataModel>',
    'ppt/charts/chart1.xml': `<c:chartSpace><c:plotArea><c:ser><c:tx><c:strRef><c:strCache>${point(0, 'Share')}</c:strCache></c:strRef></c:tx>
      <c:cat><c:strRef><c:strCache>${point(0, 'North')}${point(1, 'South')}</c:strCache></c:strRef></c:cat>
      <c:val><c:numRef><c:f>Sheet1!B2</c:f><c:numCache><c:formatCode>0%</c:formatCode>${point(0, '0.07')}${point(1, '0.93')}</c:numCache></c:numRef></c:val></c:ser></c:plotArea></c:chartSpace>`});
  assert.deepEqual(pages, ['new\n\nPlan\n\nBuild\n\nChart:\n\tShare\nNorth\t7%\nSouth\t93%']);
});

test('unusable files give a reason', () => {
  const ole = Buffer.concat([Buffer.from('d0cf11e0a1b11ae1', 'hex'), Buffer.alloc(100)]);
  assert.deepEqual(readSlides(ole), {error: 'slides_old_format'});
  assert.deepEqual(readSlides(Buffer.concat([ole, Buffer.from('EncryptedPackage', 'utf16le')])), {error: 'slides_password'});
  assert.deepEqual(show(['']), {error: 'slides_without_text'});
  assert.deepEqual(show([]), {error: 'slides_without_text'});
  assert.deepEqual(show(['<p:sp>']), {error: 'slides_unreadable'});
  assert.deepEqual(readSlides(zip({'other.xml': '<a/>'})), {error: 'slides_unreadable'});
  assert.deepEqual(readSlides(file('cafe-plan.pptx').subarray(0, 5000)), {error: 'slides_unreadable'});
  assert.equal(isSlides('a.PPTX', file('cafe-plan.pptx')), true);
  assert.equal(isSlides('a.pptx', Buffer.from('plain text')), false);
  assert.equal(isWord('a.pptx', file('cafe-plan.pptx')), false);
});

test('files made to use up memory or time are stopped quickly', () => {
  const started = performance.now(), ids = n => '<p:sldId id="1" r:id="r"/>'.repeat(n);
  const same = (n, text) => readSlides(zip({'ppt/presentation.xml': `<p>${ids(n)}</p>`, 'ppt/_rels/presentation.xml.rels': rels([['r', 'slide', 's.xml']]), 'ppt/s.xml': slide(box(text))}));
  assert.deepEqual(same(2001, 'x'), {error: 'slides_too_large'});
  assert.deepEqual(same(2000, '0'.repeat(1024 * 1024)), {error: 'slides_too_large'}); // one part, unpacked again and again
  assert.deepEqual(show([box('x')], {'ppt/slides/_rels/slide1.xml.rels': rels([['a', 'chart', '../c.xml']]),
    'ppt/c.xml': `<c>${'<c:ser><c:val><c:pt idx="999999999"><c:v>1</c:v></c:pt></c:val></c:ser>'.repeat(20_000)}</c>`}).pages.length, 1);
  assert.ok(performance.now() - started < 5000);
});

test('a question finds the slide, and the source names it', () => {
  const db = openDatabase(), knowledge = new Knowledge(db);
  db.exec("INSERT INTO users (id,email,password_hash,plan,created_at) VALUES ('u','u@example.com','x','free',0)");
  assert.deepEqual([knowledge.addPages('u', 'cafe-plan.pptx', readSlides(file('cafe-plan.pptx')).pages)].map(r => [r.ok, r.pages, r.unreadPages]), [[true, 5, 1]]);
  assert.equal(knowledge.search('u', 'Who decides about tables outside?')[0].page, 2);
  assert.equal(knowledge.search('u', 'How much is the dishwasher?')[0].page, 3);
});
