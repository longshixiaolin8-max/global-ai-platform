// Reads text from pictures: scanned PDF pages, PNG and JPEG files. Tesseract runs on this computer, in a
// separate process like the PDF reader (pdf.mjs): it cannot write files, start programs or see this
// server's environment. Drawing PDF pages needs a native library, so this process may load one.
import {spawn} from 'node:child_process';
import {existsSync, readdirSync} from 'node:fs';
import {setPriority} from 'node:os';
import {fileURLToPath} from 'node:url';

const PAGE_TIMEOUT_MS = 90_000;
const path = name => fileURLToPath(new URL(name, import.meta.url));
const modules = path('../node_modules/'), data = `${modules}@tesseract.js-data/`;

export const isPicture = bytes => bytes.length > 100 && (bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex')) ||
  bytes.subarray(0, 3).equals(Buffer.from('ffd8ff', 'hex')));

/** Installed languages, such as ['eng', 'jpn']. More can be added with npm; empty when OCR is not installed. */
export function ocrLanguages() {
  if (!existsSync(`${modules}tesseract.js-core`) || !existsSync(`${modules}@napi-rs/canvas`) || !existsSync(data)) return [];
  return readdirSync(data).filter(l => /^\w{3,20}$/.test(l) && existsSync(`${data}${l}/4.0.0_best_int/${l}.traineddata.gz`)).sort();
}

/** Yields {page, text, confidence} for each of the pages; text is '' when a page could not be read reliably. */
export async function* readPictures(bytes, pages, {signal, pageTimeoutMs = PAGE_TIMEOUT_MS, languages = ocrLanguages()} = {}) {
  const child = spawn(process.execPath, ['--permission', '--allow-addons', `--allow-fs-read=${path('./ocr-worker.mjs')}`,
    `--allow-fs-read=${path('./ocr-text.mjs')}`, `--allow-fs-read=${path('../package.json')}`, `--allow-fs-read=${modules}*`,
    '--max-old-space-size=1024', '--no-warnings', path('./ocr-worker.mjs')], {env: {}, stdio: ['pipe', 'pipe', 'ignore']});
  const stop = () => child.kill('SIGKILL');
  let timer = setTimeout(stop, pageTimeoutMs);
  signal?.addEventListener('abort', stop);
  if (signal?.aborted) stop();
  child.on('error', () => {});
  child.stdin.on('error', () => {}); // the process may end before reading everything
  child.stdin.write(`${JSON.stringify({pages, languages})}\n`);
  child.stdin.end(bytes);
  try {
    if (child.pid) try { setPriority(child.pid, 10); } catch { /* answers just share the processor equally */ }
    let buffer = '';
    for await (const part of child.stdout.setEncoding('utf8')) {
      buffer += part;
      for (let end; (end = buffer.indexOf('\n')) >= 0; buffer = buffer.slice(end + 1)) {
        clearTimeout(timer);
        timer = setTimeout(stop, pageTimeoutMs);
        yield JSON.parse(buffer.slice(0, end));
      }
    }
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', stop);
    stop();
  }
}
