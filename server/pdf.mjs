// Reads PDF text in a separate process, because PDFs are complex untrusted input. The process
// cannot write files, start programs or see this server's environment, and only reads the PDF
// library. It is killed when it takes too long, and a crash there does not affect the server.
import {spawn} from 'node:child_process';
import {existsSync} from 'node:fs';
import {setPriority} from 'node:os';
import {fileURLToPath} from 'node:url';
import {places} from './places.mjs';

export const MAX_PDF_BYTES = 20 * 1024 * 1024;
const worker = fileURLToPath(new URL('./pdf-worker.mjs', import.meta.url));
const textModule = fileURLToPath(new URL('./pdf-text.mjs', import.meta.url));
const library = fileURLToPath(new URL('../node_modules/pdfjs-dist/', import.meta.url));

export const isPdf = (name, bytes) => bytes.subarray(0, 5).toString('latin1') === '%PDF-' ||
  (/\.pdf$/i.test(name ?? '') && bytes.subarray(0, 1024).includes('%PDF-'));

const TIMEOUT_MS = 180_000; // 1,000 pages took 45 seconds on an eighth of a processor core
const place = places(2, 8);

/** Resolves to {pages: [text]} or {error: reason}. Never rejects. */
export async function readPdf(bytes, {timeoutMs = TIMEOUT_MS, signal} = {}) {
  if (!existsSync(library)) return {error: 'pdf_not_installed'};
  if (!await place.take()) return {error: 'server_busy'};
  try {
    return signal?.aborted ? {error: 'cancelled'} : await run(bytes, timeoutMs, signal);
  } finally { place.free(); }
}

function run(bytes, timeoutMs, signal) {
  return new Promise(resolve => {
    const child = spawn(process.execPath, ['--permission', `--allow-fs-read=${worker}`, `--allow-fs-read=${textModule}`,
      `--allow-fs-read=${library}*`, '--max-old-space-size=512', '--no-warnings', worker],
    {env: {}, stdio: ['pipe', 'pipe', 'ignore']});
    if (child.pid) try { setPriority(child.pid, 10); } catch { /* answers just share the processor equally */ }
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
