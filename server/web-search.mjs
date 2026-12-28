// Client for one billable web search service that answers like Tavily. It is only created when the operator
// configures it, and app.mjs calls it only while its price is held from a customer's credit.
// The app never opens the pages it finds: it uses the excerpts of the search service, so a page cannot lead it to an address inside the network.
import {estimateTokens} from './local-ai.mjs';

const LOOPBACK = new Set(['127.0.0.1', 'localhost', '[::1]']);
const NOT_SENT = new Set(['ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN', 'UND_ERR_CONNECT_TIMEOUT']);
const RESULTS = 5, RESULT_TOKENS = 300, MAX_TITLE = 100, MAX_URL = 1000, MAX_BYTES = 1_000_000, TIMEOUT_MS = 15_000;
export const MAX_QUERY = 300;
/** The most that all results of a search can take in a request, with their titles and websites. */
export const WEB_TOKENS = RESULTS * (RESULT_TOKENS + MAX_TITLE + 60);

export class WebSearch {
  #url; #key;

  constructor({url, usdPerSearch}, key) {
    const base = new URL(url);
    if (base.username || base.password || (base.protocol !== 'https:' && !(base.protocol === 'http:' && LOOPBACK.has(base.hostname))))
      throw new Error('The search url must use https');
    if (typeof key !== 'string' || !key.trim()) throw new Error('The search key is missing');
    // Without a known price the cost cannot be held in advance, so nothing starts.
    if (typeof usdPerSearch !== 'number' || !(usdPerSearch > 0 && usdPerSearch <= 1)) throw new Error('usdPerSearch must be the price of one search in US dollars');
    this.#url = base.href;
    this.#key = key.trim();
    this.costMicroUsd = Math.ceil(usdPerSearch * 1e6);
  }

  /** [{web, url, name, content}]. An error with `refused` means that no search was made. */
  async search(query, signal) {
    const timer = AbortSignal.timeout(TIMEOUT_MS); // named, so that it lives as long as the search
    const response = await fetch(this.#url, {
      method: 'POST', redirect: 'manual', signal: AbortSignal.any([signal, timer]),
      headers: {'content-type': 'application/json', authorization: `Bearer ${this.#key}`},
      body: JSON.stringify({query: query.slice(0, MAX_QUERY), max_results: RESULTS, search_depth: 'basic', include_answer: false, include_raw_content: false, include_images: false}),
    }).catch(error => { throw NOT_SENT.has(error.cause?.code) ? Object.assign(error, {refused: true}) : error; });
    if (!response.ok) {
      await response.body?.cancel();
      throw Object.assign(new Error(`Web search returned HTTP ${response.status}`), {refused: response.status >= 400});
    }
    const chunks = [];
    let size = 0;
    for await (const chunk of response.body) {
      if ((size += chunk.length) > MAX_BYTES) throw new Error('Web search returned too much');
      chunks.push(chunk);
    }
    const {results} = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (!Array.isArray(results)) throw new Error('Web search returned an unknown format');
    const seen = new Set();
    return results.map(clean).filter(r => r && !seen.has(r.url) && seen.add(r.url)).slice(0, RESULTS);
  }
}

/** The website of a source, as people know it. */
export const siteOf = url => new URL(url).hostname.replace(/^www\./, '').slice(0, 100);

/** Null when a result has no text or no address of a public website. */
function clean(result) {
  const url = typeof result?.url === 'string' && result.url.length <= MAX_URL && URL.canParse(result.url) ? new URL(result.url) : null;
  if (!url || !/^https?:$/.test(url.protocol) || url.username || url.password || !/\.[a-z][a-z0-9-]*$/i.test(url.hostname) || typeof result.content !== 'string') return null;
  // The tags around passages belong to the app.
  const plain = text => text.replace(/<\/?passages>/gi, ' ').replace(/\p{Cc}+/gu, ' ').replace(/\s+/g, ' ').trim();
  let content = plain(result.content);
  while (estimateTokens(content) > RESULT_TOKENS) content = content.slice(0, Math.floor(content.length * Math.max(0.5, Math.min(0.95, RESULT_TOKENS / estimateTokens(content))))).toWellFormed();
  return content ? {web: true, url: url.href, name: plain(typeof result.title === 'string' ? result.title : '').slice(0, MAX_TITLE).toWellFormed() || siteOf(url.href), content} : null;
}
