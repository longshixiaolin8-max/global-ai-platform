/** The connection was never made, so nothing was sent that could cost something. */
const NOT_SENT = new Set(['ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN', 'UND_ERR_CONNECT_TIMEOUT']);

/**
 * Sends one request that costs a customer money. An error with `refused` means that it was not sent.
 * Always on a new connection: on a kept one that the provider is just closing, a request fails without a word, and what is not known
 * has to count as the most it can cost. The customer would pay for nothing.
 */
export async function paidRequest(url, headers, body, options) {
  try {
    return await fetch(url, {...options, method: 'POST', headers: {'content-type': 'application/json', connection: 'close', ...headers}, body: JSON.stringify(body)});
  } catch (error) { throw NOT_SENT.has(error.cause?.code) ? Object.assign(error, {refused: true}) : error; }
}
