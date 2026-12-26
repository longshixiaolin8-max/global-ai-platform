// Reads PDF text in a separate process, because PDFs are complex untrusted input. The process
// cannot write files, start programs or see this server's environment, and only reads the PDF
// library. It is killed when it takes too long, and a crash there does not affect the server.
import {spawn} from 'node:child_process';
import {existsSync} from 'node:fs';
import {fileURLToPath} from 'node:url';

export const MAX_PDF_BYTES = 20 * 1024 * 1024;
const MAX_RUNNING = 2;
const MAX_WAITING = 8;
const worker = fileURLToPath(new URL('./pdf-worker.mjs', import.meta.url));
const textModule = fileURLToPath(new URL('./pdf-text.mjs', import.meta.url));
const library = fileURLToPath(new URL('../node_modules/pdfjs-dist/', import.meta.url));

export const isPdf = (name, bytes) => bytes.subarray(0, 5).toString('latin1') === '%PDF-' ||
  (/\.pdf$/i.test(name ?? '') && bytes.subarray(0, 1024).includes('%PDF-'));

let running = 0;
const waiting = [];

/** Resolves to {pages: [text]} or {error: reason}. Never rejects. */
export async function readPdf(bytes, {timeoutMs = 60_000, signal} = {}) {
  if (!existsSync(library)) return {error: 'pdf_not_installed'};
  if (running >= MAX_RUNNING) {
    if (waiting.length >= MAX_WAITING) return {error: 'server_busy'};
    await new Promise(resolve => waiting.push(resolve)); // the finishing reader hands over its place
  } else running++;
  try {
    return signal?.aborted ? {error: 'cancelled'} : await run(bytes, timeoutMs, signal);
  } finally {
    const next = waiting.shift();
    if (next) next(); else running--;
  }
}

function run(bytes, timeoutMs, signal) {
  return new Promise(resolve => {
    const child = spawn(process.execPath, ['--permission', `--allow-fs-read=${worker}`, `--allow-fs-read=${textModule}`,
      `--allow-fs-read=${library}*`, '--max-old-space-size=512', '--no-warnings', worker],
    {env: {}, stdio: ['pipe', 'pipe', 'ignore']});
    const output = [];
    let reason = 'pdf_unreadable';
    const kill = why => { reason = why; child.kill('SIGKILL'); };
    const timer = setTimeout(() => kill('pdf_too_complex'), timeoutMs);
    const onAbort = () => kill('cancelled');
    signal?.addEventListener('abort', onAbort);
    child.stdout.on('data', part => output.push(part));
    child.stdin.on('error', () => {}); // the process may end before reading everything
    child.on('error', () => {});
    child.on('close', () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      let result = null;
      try { result = JSON.parse(Buffer.concat(output).toString('utf8')); } catch { /* it crashed or was killed */ }
      resolve(result ?? {error: reason});
    });
    child.stdin.end(bytes);
  });
}
