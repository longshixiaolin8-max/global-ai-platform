// Client for one billable picture service that answers like the Images API of OpenAI with a GPT Image model. It is only created when
// the operator configures it, and pictures.mjs calls it only while the highest cost is held from a customer's credit.
import {createHash} from 'node:crypto';

const LOOPBACK = new Set(['127.0.0.1', 'localhost', '[::1]']);
const NOT_SENT = new Set(['ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN', 'UND_ERR_CONNECT_TIMEOUT']);
const MAX_ERROR_BYTES = 64 * 1024;
export const MAX_PICTURE_BYTES = 12 * 1024 * 1024;
export const MAX_PROMPT = 1000;
const MAX_PROMPT_BYTES = MAX_PROMPT * 3; // no text of that length has more
export const SHAPES = {square: '1024x1024', wide: '1536x1024', tall: '1024x1536'};
const QUALITIES = ['low', 'medium', 'high', 'xhigh', 'max'];
const price = v => typeof v === 'number' && v > 0 && v < 10_000;
const tokens = v => Number.isSafeInteger(v) && v >= 0;

export class ImageAI {
  #url; #key; #config;

  /** config: {url, model, name, quality, maxUsdPerImage, inputUsdPerMillion, outputUsdPerMillion}. The most one picture can cost, in any
   *  shape and without its description. A service with a fixed price for each picture has only that and no prices for tokens. */
  constructor(config, key) {
    const {url, model, name, quality, maxUsdPerImage, inputUsdPerMillion: input, outputUsdPerMillion: output} = config;
    const base = new URL(url);
    if (base.username || base.password || (base.protocol !== 'https:' && !(base.protocol === 'http:' && LOOPBACK.has(base.hostname))))
      throw new Error('The images url must use https');
    if (typeof key !== 'string' || !key.trim()) throw new Error('The images key is missing');
    if (![model, name].every(v => typeof v === 'string' && v) || !QUALITIES.includes(quality)) throw new Error('images needs model, name and quality');
    // Without a known price the cost cannot be held in advance, so nothing starts.
    if (!(price(maxUsdPerImage) && maxUsdPerImage <= 10)) throw new Error('maxUsdPerImage must be the most one picture can cost, in US dollars');
    if ((input !== undefined || output !== undefined) && !(price(input) && price(output))) throw new Error('images needs both prices for tokens, or none');
    this.#url = `${base.href.replace(/\/$/, '')}/images/generations`;
    this.#key = key.trim();
    this.#config = {model, quality, input: input ?? 0, output: output ?? 0};
    this.name = name;
    this.perPictureMicroUsd = Math.ceil(maxUsdPerImage * 1e6);
    /** Text never has more tokens than UTF-8 bytes. */
    this.perByteMicroUsd = this.#config.input;
    this.highestMicroUsd = this.#most(MAX_PROMPT_BYTES);
  }

  #most(bytes) { return this.perPictureMicroUsd + Math.ceil(bytes * this.perByteMicroUsd); }
  maxCost(prompt) { return this.#most(Buffer.byteLength(prompt)); }

  /** {bytes, type, costMicroUsd, inputTokens, outputTokens}. costMicroUsd is null if the service did not say what it used, bytes is null if
   *  what came is no picture. An error with `refused` means that no picture was made, with `declined` that it was not allowed. */
  async make({prompt, shape, userId, signal}) {
    const {model, quality, input, output} = this.#config;
    const response = await fetch(this.#url, {
      method: 'POST', redirect: 'error', signal,
      headers: {'content-type': 'application/json', authorization: `Bearer ${this.#key}`},
      // The service wants to tell people apart who misuse it, but need not know who they are.
      body: JSON.stringify({model, prompt, n: 1, size: SHAPES[shape], quality, output_format: 'jpeg', output_compression: 90,
        safety_identifier: createHash('sha256').update(`pictures:${userId}`).digest('hex')}),
    }).catch(error => { throw NOT_SENT.has(error.cause?.code) ? Object.assign(error, {refused: true}) : error; });
    if (!response.ok) {
      const code = await read(response, MAX_ERROR_BYTES).then(text => JSON.parse(text).error?.code).catch(() => null);
      throw Object.assign(new Error(`The picture service returned HTTP ${response.status}`), {refused: true, declined: /moderation|policy/.test(String(code))});
    }
    const {data, usage} = JSON.parse(await read(response, MAX_PICTURE_BYTES * 1.4));
    const encoded = data?.[0]?.b64_json, bytes = typeof encoded === 'string' ? Buffer.from(encoded, 'base64') : null, type = bytes && typeOf(bytes);
    const known = input > 0 && tokens(usage?.input_tokens) && tokens(usage?.output_tokens);
    return {bytes: type ? bytes : null, type, inputTokens: known ? usage.input_tokens : null, outputTokens: known ? usage.output_tokens : null,
      costMicroUsd: known ? Math.ceil(usage.input_tokens * input + usage.output_tokens * output) : null};
  }
}

/** Told from the bytes, never from what the service says, because browsers get it as the type of the file. */
function typeOf(bytes) {
  if (bytes.length < 12) return null;
  if (bytes.readUIntBE(0, 3) === 0xffd8ff) return 'image/jpeg';
  if (bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))) return 'image/png';
  return bytes.toString('latin1', 0, 4) === 'RIFF' && bytes.toString('latin1', 8, 12) === 'WEBP' ? 'image/webp' : null;
}

async function read(response, limit) {
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body) {
    if ((size += chunk.length) > limit) throw new Error('The picture service returned too much');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}
