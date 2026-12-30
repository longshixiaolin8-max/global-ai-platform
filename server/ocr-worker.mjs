// Runs in its own restricted process (see ocr.mjs). Input: one line of JSON {pages, languages}, then a
// PDF or a picture. Output: one line of JSON for each page, as soon as it is read.
import {readFileSync, writeSync} from 'node:fs';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {gunzipSync} from 'node:zlib';
import {MIN_PAGE_CONFIDENCE, wordsToText} from './ocr-text.mjs';

const DOTS_PER_INCH = 250;
const MAX_PIXELS = 25_000_000;
const PHOTO_PIXELS = 8_000_000; // a page of A4 at about 250 dots per inch. More shows the grain of the camera, not of the letters
const MAX_FILE_PIXELS = 100_000_000;
const CERTAIN = 94, DOUBTFUL = 85; // confidence of Tesseract, 0 to 100
const PER_PAGE = '0', PER_AREA = '2'; // how black or white is decided (Otsu, Sauvola); per area copes with shadows
const UPSIDE_DOWN = 3, SIDES = [6, 8]; // as in EXIF
const require = createRequire(import.meta.url);
const modules = new URL('../node_modules/', import.meta.url);
console.warn = console.log = () => {}; // stdout carries only the results

const input = readFileSync(0), split = input.indexOf(10);
const {pages, languages} = JSON.parse(input.subarray(0, split).toString());
const bytes = input.subarray(split + 1);

const engine = await require('tesseract.js-core/tesseract-core-simd-lstm')({print() {}, printErr() {}});
for (const language of languages) engine.FS.writeFile(`./${language}.traineddata`, gunzipSync(readFileSync(
  new URL(`@tesseract.js-data/${language}/4.0.0_best_int/${language}.traineddata.gz`, modules))));
const api = new engine.TessBaseAPI();
if (api.Init(null, languages.join('+'), 1) !== 0) throw new Error('Tesseract did not start');
api.SetPageSegMode(3); // finds columns and blocks by itself

const {createCanvas, loadImage} = require('@napi-rs/canvas');

/** grey: brightness of each pixel. Doubtful pages are tried in other ways; the best result is kept. */
function recognize({grey, width, height}) {
  let best = {text: '', confidence: 0, trust: 0, picture: grey};
  const attempt = (picture, options) => {
    const result = read(picture, width, height, options);
    // Clearly more text wins; with about the same amount, the more certain result.
    if (result.trust > best.trust * 1.15 || (result.trust > best.trust * 0.85 && result.confidence > best.confidence)) best = {...result, picture};
  };
  attempt(grey, {method: PER_AREA});
  if (best.confidence < CERTAIN) attempt(grey, {method: PER_PAGE});
  if (best.confidence < DOUBTFUL) attempt(withoutGrain(grey, width, height), {method: PER_AREA});
  for (const turn of [UPSIDE_DOWN, ...SIDES])
    if (best.confidence < MIN_PAGE_CONFIDENCE) attempt(best.picture, {method: PER_AREA, turn});
  const {text, confidence} = best;
  return {text: confidence >= MIN_PAGE_CONFIDENCE ? text : '', confidence};
}

function read(grey, width, height, {method, turn = 1}) {
  engine.FS.writeFile('/input', Buffer.concat([Buffer.from(`P5 ${width} ${height} 255\n`), grey]));
  api.SetVariable('thresholding_method', method);
  if (api.SetImageFile(turn, 0) === 1) throw new Error('Unreadable picture');
  api.Recognize(null);
  return wordsToText(api.GetTSVText(0));
}

/** The mean of each pixel and its neighbours. */
function withoutGrain(grey, width, height) {
  const smooth = Uint8Array.from(grey);
  for (let y = 1; y < height - 1; y++) for (let x = 1, at = y * width + 1; x < width - 1; x++, at++) {
    const up = at - width, down = at + width;
    smooth[at] = (grey[up - 1] + grey[up] + grey[up + 1] + grey[at - 1] + grey[at] + grey[at + 1] + grey[down - 1] + grey[down] + grey[down + 1]) / 9;
  }
  return smooth;
}

function send(result) {
  const line = Buffer.from(`${JSON.stringify(result)}\n`);
  for (let sent = 0; sent < line.length;) {
    try { sent += writeSync(1, line, sent); } catch (error) { if (error.code !== 'EAGAIN') throw error; }
  }
}

async function readPdfPages() {
  const root = new URL('pdfjs-dist/', modules);
  const {getDocument} = await import(new URL('legacy/build/pdf.mjs', root));
  const folder = name => fileURLToPath(new URL(`${name}/`, root));
  const pdf = await getDocument({data: new Uint8Array(bytes), cMapUrl: folder('cmaps'), cMapPacked: true, standardFontDataUrl: folder('standard_fonts'),
    wasmUrl: folder('wasm'), iccUrl: folder('iccs'), isEvalSupported: false, disableFontFace: true, useSystemFonts: false, verbosity: 0}).promise;
  for (const number of pages) {
    let result = {text: '', confidence: 0};
    try { // one damaged page should not lose the others
      const page = await pdf.getPage(number), size = page.getViewport({scale: 1});
      const scale = Math.min(DOTS_PER_INCH / 72, Math.sqrt(MAX_PIXELS / (size.width * size.height)));
      const viewport = page.getViewport({scale}), canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
      await page.render({canvas, viewport, background: 'white'}).promise;
      page.cleanup();
      result = recognize(greyOf(canvas));
    } catch { /* counted as a page that could not be read */ }
    send({page: number, ...result});
  }
}

function greyOf(canvas) {
  const {data, width, height} = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);
  const grey = new Uint8Array(width * height);
  for (let from = 0, to = 0; to < grey.length; from += 4, to++) grey[to] = (data[from] * 77 + data[from + 1] * 150 + data[from + 2] * 29) >> 8;
  return {grey, width, height};
}

/** Width times height from the header, before anything is unpacked. */
function pixelsInFile() {
  if (bytes[0] === 0x89) return bytes.readUInt32BE(16) * bytes.readUInt32BE(20);
  for (let at = 2; at + 9 < bytes.length; at += 2 + bytes.readUInt16BE(at + 2)) {
    if (bytes[at] !== 0xff) break;
    const marker = bytes[at + 1];
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return bytes.readUInt16BE(at + 5) * bytes.readUInt16BE(at + 7);
  }
  throw new Error('Damaged picture');
}

async function readPicture() {
  if (pixelsInFile() > MAX_FILE_PIXELS) return {text: '', confidence: 0};
  const image = await loadImage(bytes); // turned as the camera noted
  const scale = Math.min(1, Math.sqrt((bytes[0] === 0xff ? PHOTO_PIXELS : MAX_PIXELS) / (image.width * image.height)));
  const canvas = createCanvas(Math.round(image.width * scale), Math.round(image.height * scale)), draw = canvas.getContext('2d');
  draw.fillStyle = 'white'; // behind transparent pictures
  draw.fillRect(0, 0, canvas.width, canvas.height);
  draw.imageSmoothingQuality = 'high';
  draw.drawImage(image, 0, 0, canvas.width, canvas.height);
  return recognize(greyOf(canvas));
}

if (bytes.subarray(0, 1024).includes('%PDF-')) await readPdfPages();
else send({page: 1, ...await readPicture()});
process.exit(0);
