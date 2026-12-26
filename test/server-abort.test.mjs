import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {setFlagsFromString} from 'node:v8';
import {runInNewContext} from 'node:vm';
import {LocalAI} from '../server/local-ai.mjs';

// Node's fetch only holds its abort link weakly, so after a garbage collection
// an abort could be lost and the model kept generating for nobody.
test('aborting still stops the model after garbage collection', {timeout: 10_000}, async t => {
  setFlagsFromString('--expose-gc');
  const gc = runInNewContext('gc');
  let closed;
  const upstreamClosed = new Promise(resolve => { closed = resolve; });
  const server = createServer((req, res) => {
    const timer = setInterval(() => res.write('data: {"choices":[{"delta":{"content":"x"}}]}\n\n'), 5);
    res.on('close', () => { clearInterval(timer); closed(true); });
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => { server.closeAllConnections(); server.close(); });
  const ai = new LocalAI({url: `http://127.0.0.1:${server.address().port}`, maxTokens: 10});
  const abort = new AbortController();
  let pieces = 0, afterAbort = 0;
  await assert.rejects(async () => {
    for await (const part of ai.chat({model: 'm', messages: [], signal: abort.signal})) {
      if (abort.signal.aborted && ++afterAbort > 100) throw new Error('kept streaming after abort');
      if (part.text && ++pieces === 20) { for (let i = 0; i < 3; i++) { gc(); await new Promise(r => setTimeout(r, 5)); } abort.abort(); }
    }
  }, {name: 'AbortError'});
  assert.equal(await upstreamClosed, true);
});
