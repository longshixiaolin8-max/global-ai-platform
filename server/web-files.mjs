import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {Readable} from 'node:stream';
import {pipeline} from 'node:stream/promises';
import {setImmediate} from 'node:timers/promises';
import {brotliCompressSync, constants, createGzip, gzip, gzipSync} from 'node:zlib';

const TYPES = {html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', svg: 'image/svg+xml; charset=utf-8'};
const NAMES = ['index.html', 'app.js', 'i18n.js', 'markdown.js', 'arithmetic.js', 'focus.js', 'styles.css', 'icon.svg'];
const texts = new Map(NAMES.map(name => [name, readFileSync(new URL(`./web/${name}`, import.meta.url), 'utf8')]));
const VERSION = createHash('sha256').update([...texts.values()].join('\0')).digest('base64url').slice(0, 12);
// The page and its scripts name each other with the version. After an update a browser never mixes old files with new ones.
const versioned = text => text.replace(/((?:href|src)="\/|from '\.\/)([a-z0-9]+\.(?:js|css|svg))(?=["'])/g, `$1$2?v=${VERSION}`);

const FILES = new Map(NAMES.map(name => {
  const plain = Buffer.from(versioned(texts.get(name)));
  return [name === 'index.html' ? '/' : `/${name}`, {type: TYPES[name.split('.')[1]], plain, gzip: gzipSync(plain, {level: 9}),
    br: brotliCompressSync(plain, {params: {[constants.BROTLI_PARAM_QUALITY]: 9, [constants.BROTLI_PARAM_SIZE_HINT]: plain.length}})}];
}));
const accepts = (req, encoding) => (req.headers['accept-encoding'] ?? '').split(',').some(e => e.trim() === encoding);

/** Sends a file of the page and says whether there is one. A browser keeps it for as long as its version is asked for; the page itself is always fetched. */
export function sendWebFile(req, res, pathname, version) {
  const file = req.method === 'GET' && FILES.get(pathname);
  if (!file) return false;
  const encoding = ['br', 'gzip'].find(e => accepts(req, e)), body = file[encoding ?? 'plain'];
  res.writeHead(200, {'content-type': file.type, 'content-length': body.length, vary: 'accept-encoding', ...(encoding ? {'content-encoding': encoding} : {}),
    ...(version === VERSION && pathname !== '/' ? {'cache-control': 'public, max-age=31536000, immutable'} : {})});
  res.end(body);
  return true;
}

/** An object as JSON, piece by piece, for more than should be in memory at once. A function among its values gives the members of a list. */
async function* pieces(object) {
  let before = '{', since = performance.now();
  for (const [name, value] of Object.entries(object)) {
    yield `${before}${JSON.stringify(name)}:`;
    before = ',';
    if (typeof value !== 'function') { yield JSON.stringify(value); continue; }
    let between = '[';
    for (const item of value()) {
      yield between + JSON.stringify(item);
      between = ',';
      if (performance.now() - since > 10) { await setImmediate(); since = performance.now(); } // lets other people's requests in between
    }
    yield between === '[' ? '[]' : ']';
  }
  yield '}';
}

/** Sends such an object as fast as it is taken. If something fails on the way the connection breaks off, so that nobody takes a part for the whole. */
export function sendPieces(req, res, object) {
  const packed = accepts(req, 'gzip');
  res.writeHead(200, {'content-type': 'application/json; charset=utf-8', vary: 'accept-encoding', ...(packed && {'content-encoding': 'gzip'})});
  return pipeline([Readable.from(pieces(object), {highWaterMark: 1}), ...(packed ? [createGzip()] : []), res]);
}

const TEXT_MS = 100;
/**
 * For an answer while it is written: add(text) for each piece of it, end() when no more comes. The first is sent at once, others are collected
 * for a tenth of a second. A model writes about a hundred pieces a second, and each one sent alone takes more than ten times its own size on the way.
 */
export function textSender(res) {
  let waiting = '', timer = null, last = -Infinity;
  const send = () => {
    clearTimeout(timer);
    timer = null;
    if (waiting && !res.destroyed) res.write(JSON.stringify({type: 'delta', text: waiting}) + '\n');
    waiting = '';
    last = performance.now();
  };
  return {end: send, add(text) {
    waiting += text;
    const left = last + TEXT_MS - performance.now();
    if (left <= 0) send(); else timer ??= setTimeout(send, left);
  }};
}

/** An answer in JSON; a long one, such as the list of chats, is packed. */
export function sendJson(req, res, status, value) {
  const body = Buffer.from(JSON.stringify(value)), headers = {'content-type': 'application/json; charset=utf-8'};
  if (body.length < 1000 || !accepts(req, 'gzip')) { res.writeHead(status, headers); return res.end(body); }
  gzip(body, (error, packed) => {
    if (res.destroyed || res.headersSent) return;
    res.writeHead(status, {...headers, vary: 'accept-encoding', ...(error ? {} : {'content-encoding': 'gzip'})});
    res.end(error ? body : packed);
  });
}
