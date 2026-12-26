// Measures reading of scanned pages: known text is drawn as a page, made worse like a scan or a photo,
// read back and compared. Needs Playwright with Chromium. Usage: node server/e2e/scans.mjs [tuning|final] [eng,jpn,…]
// 'final' must not be used to choose limits or methods.
import {readFileSync, writeFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {ocrLanguages, readPictures} from '../ocr.mjs';
import {readPdf} from '../pdf.mjs';
import {readWord} from '../word.mjs';

const {chromium} = createRequire(import.meta.url)('playwright');
const fixtures = new URL('../../test/fixtures/', import.meta.url);
const languages = process.argv[3]?.split(',') ?? ocrLanguages();
const final = process.argv[2] === 'final';
const documents = final ? ['word/rental-agreement.docx', 'word/貸出規程.docx', 'pdf/supplier-agreement.pdf', 'pdf/出張旅費規程.pdf'] : ['semantic/home-lease.txt', 'semantic/garden-notes.txt', 'knowledge/travel-insurance.md', 'knowledge/coffee-machine.txt', 'semantic/パソコン利用規程.md',
  'knowledge/就業規則.md', 'semantic/guia-gimnasio.md', 'semantic/kundenservice.md', 'semantic/图书馆指南.md'];
const qualities = final ? {scan: {dpi: 200, turn: -1, blur: 0.5, noise: 25, shade: 0.1, jpeg: 0.6}, photo: {dpi: 160, turn: -1.5, blur: 0.8, noise: 35, shade: -0.4, jpeg: 0.5}} : {scan: {dpi: 200, turn: 0.7, blur: 0.6, noise: 20, shade: 0, jpeg: 0.6}, photo: {dpi: 150, turn: 1.8, blur: 0.9, noise: 40, shade: 0.45, jpeg: 0.5}};
const plain = text => text.normalize('NFKC').replace(/[\s#*]+/g, '');

function distance(a, b) {
  a = [...a]; b = [...b];
  let row = b.map((_, i) => i + 1);
  a.forEach((x, i) => {
    let corner = i, left = i + 1;
    row = row.map((up, j) => { left = Math.min(up + 1, left + 1, corner + (x !== b[j])); corner = up; return left; });
  });
  return row.at(-1) ?? a.length;
}

function numbers(expected, actual) {
  const left = actual.normalize('NFKC').match(/\d+/g) ?? [], wanted = expected.normalize('NFKC').match(/\d+/g) ?? [];
  const found = wanted.filter(n => { const i = left.indexOf(n); if (i >= 0) left.splice(i, 1); return i >= 0; });
  return [found.length, wanted.length];
}

const browser = await chromium.launch(), jobs = [];
for (const [quality, q] of Object.entries(qualities)) {
  const page = await browser.newPage({viewport: {width: 794, height: 1123}, deviceScaleFactor: q.dpi / 96});
  for (const name of documents) {
    const file = readFileSync(new URL(name.split('/').map(encodeURIComponent).join('/'), fixtures));
    const truth = (/docx$/.test(name) ? readWord(file).text : /pdf$/.test(name) ? (await readPdf(file)).pages.join('\n') : file.toString()).replace(/^#+ /gm, '');
    await page.setContent('<body style="margin:90px;font:11pt/1.5 serif"></body>');
    await page.evaluate(lines => { for (const line of lines) document.body.append(Object.assign(document.createElement('p'), {textContent: line, style: 'white-space:pre-wrap;tab-size:12'})); }, truth.split('\n').filter(l => l.trim()));
    const clean = (await page.screenshot()).toString('base64');
    const picture = await page.evaluate(async ({clean, q}) => {
      const image = new Image();
      image.src = `data:image/png;base64,${clean}`;
      await image.decode();
      const canvas = Object.assign(document.createElement('canvas'), {width: image.width, height: image.height}), draw = canvas.getContext('2d');
      draw.fillStyle = '#eee';
      draw.fillRect(0, 0, canvas.width, canvas.height);
      draw.translate(canvas.width / 2, canvas.height / 2);
      draw.rotate(q.turn * Math.PI / 180);
      draw.filter = `blur(${q.blur}px)`;
      draw.drawImage(image, -canvas.width / 2, -canvas.height / 2);
      const pixels = draw.getImageData(0, 0, canvas.width, canvas.height), d = pixels.data;
      let seed = 1; // the same noise every time
      for (let i = 0; i < d.length; i += 4) {
        seed = seed * 48271 % 2147483647;
        const across = (i / 4 % canvas.width) / canvas.width, light = 1 - Math.abs(q.shade) * (q.shade > 0 ? across : 1 - across), noise = (seed / 2147483647 - 0.5) * 2 * q.noise;
        for (let c = 0; c < 3; c++) d[i + c] = d[i + c] * light + noise;
      }
      draw.putImageData(pixels, 0, 0);
      return canvas.toDataURL('image/jpeg', q.jpeg).split(',')[1];
    }, {clean, q});
    jobs.push({quality, name, truth, bytes: Buffer.from(picture, 'base64')});
  }
}
await browser.close();
if (process.env.KEEP) for (const {quality, name, bytes} of jobs) writeFileSync(`${process.env.KEEP}/${quality}-${name.split('/')[1]}.jpg`, bytes);
console.log(`languages: ${languages.join(', ')}`);
for (const {quality, name, truth, bytes} of jobs.filter(j => !process.env.QUALITY || j.quality === process.env.QUALITY)) {
  const started = performance.now();
  let text = '', trust = 0;
  for await (const page of readPictures(bytes, [1], {languages})) { text += page.text; trust = page.confidence; }
  const [found, wanted] = numbers(truth, text);
  console.log(quality.padEnd(6), text ? `${(distance(plain(truth), plain(text)) / [...plain(truth)].length * 100).toFixed(1)}% wrong characters, ${found}/${wanted} numbers right` : 'refused as unreliable',
    `${((performance.now() - started) / 1000).toFixed(1)} s, confidence ${trust.toFixed(0)}`, name);
  if (process.env.SHOW) console.log(text);
}
