// Reads the files that people add. A large or a strange one can take seconds, and a damaged one can fill the memory,
// so that happens in a thread of its own: the server goes on answering everybody else, and ends the thread if need be.
import {Worker} from 'node:worker_threads';
import {preparePages, prepareText, prepareTextFile} from './knowledge.mjs';
import {isZip} from './office.mjs';
import {places} from './places.mjs';
import {isSheets, readSheets} from './sheets.mjs';
import {isSlides, readSlides} from './slides.mjs';
import {isWord, readWord} from './word.mjs';

const SMALL = 32 * 1024; // text of this size is read faster than a thread starts
const MEMORY_MB = 768; // has no effect when the server itself is started with --max-old-space-size
const TIMEOUT_MS = 120_000; // the largest table took 29 seconds on an eighth of a processor core
const place = places(2, 50);

/** What Knowledge.keep() stores, or {reason}. bytes: a file that is neither PDF nor picture; pages: the text of a PDF instead. */
export function prepareFile(name, bytes, pages = null) {
  if (pages) return preparePages(name, pages);
  if (isWord(name, bytes)) {
    const {text, error} = readWord(bytes);
    return error ? {reason: error} : prepareText(name, text);
  }
  const office = isSlides(name, bytes) ? readSlides(bytes) : isSheets(name, bytes) ? readSheets(bytes) : null;
  if (office) return office.error ? {reason: office.error} : preparePages(name, office.pages, office.tables);
  return prepareTextFile(name, bytes);
}

/** The same without holding up the server. Never rejects. */
export async function readFile(name, {bytes = null, pages = null}, {timeoutMs = TIMEOUT_MS, memoryMb = MEMORY_MB, signal} = {}) {
  const size = bytes?.length ?? pages.reduce((sum, page) => sum + page.length, 0);
  if (size <= SMALL && !(bytes && isZip(bytes))) return prepareFile(name, bytes, pages); // a small ZIP can hold a lot
  if (!await place.take()) return {reason: 'server_busy'};
  try {
    return signal?.aborted ? {reason: 'cancelled'} : await run({name, bytes, pages}, timeoutMs, memoryMb, signal);
  } finally { place.free(); }
}

function run(workerData, timeoutMs, maxOldGenerationSizeMb, signal) {
  return new Promise(resolve => {
    const worker = new Worker(new URL('./file-worker.mjs', import.meta.url), {workerData, resourceLimits: {maxOldGenerationSizeMb}, env: {}, execArgv: ['--no-warnings']});
    const end = result => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      worker.terminate().then(() => resolve(result));
    };
    const onAbort = () => end({reason: 'cancelled'}), timer = setTimeout(() => end({reason: 'file_too_complex'}), timeoutMs);
    signal?.addEventListener('abort', onAbort);
    worker.on('message', end);
    worker.on('error', error => end({reason: error.code === 'ERR_WORKER_OUT_OF_MEMORY' ? 'file_too_complex' : 'file_unreadable'}));
  });
}
