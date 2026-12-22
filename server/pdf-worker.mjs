// Runs in its own restricted process (see pdf.mjs): PDF bytes on stdin, JSON on stdout.
import {readFileSync, writeSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {pagesToText} from './pdf-text.mjs';

const MAX_PAGES = 1000;
const MAX_CHARACTERS = 20_000_000;
const root = new URL('../node_modules/pdfjs-dist/', import.meta.url);

async function read() {
  console.warn = console.log = () => {}; // stdout carries only the result
  const {getDocument} = await import(new URL('legacy/build/pdf.mjs', root));
  const data = new Uint8Array(readFileSync(0));
  let pdf;
  try {
    pdf = await getDocument({data, cMapUrl: fileURLToPath(new URL('cmaps/', root)), cMapPacked: true,
      isEvalSupported: false, disableFontFace: true, useSystemFonts: false, verbosity: 0}).promise;
  } catch (error) {
    return {error: error.name === 'PasswordException' ? 'pdf_password' : 'pdf_unreadable'};
  }
  if (pdf.numPages > MAX_PAGES) return {error: 'pdf_too_large'};
  const pages = [];
  let characters = 0;
  for (let number = 1; number <= pdf.numPages; number++) {
    let items = [];
    // One damaged page should not lose the others; it is counted as a page without text.
    try {
      const page = await pdf.getPage(number);
      ({items} = await page.getTextContent());
      page.cleanup();
    } catch { /* keep it empty */ }
    pages.push(items.map(({str, transform, width, height, hasEOL}) => ({str, x: transform[4], y: transform[5], width, height, hasEOL})));
    characters += items.reduce((sum, item) => sum + item.str.length, 0);
    if (characters > MAX_CHARACTERS) return {error: 'pdf_too_large'};
  }
  return {pages: pagesToText(pages)};
}

const output = Buffer.from(JSON.stringify(await read()));
for (let sent = 0; sent < output.length;) {
  try { sent += writeSync(1, output, sent); } catch (error) { if (error.code !== 'EAGAIN') throw error; }
}
process.exit(0);
