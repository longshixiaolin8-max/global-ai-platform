// What a small server needs: heavy work leaves room for everybody else, and nobody pays for a connection that was just closing.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {hashPassword} from '../server/auth.mjs';
import {CloudAI} from '../server/cloud-ai.mjs';
import {ImageAI} from '../server/images.mjs';
import {WebSearch} from '../server/web-search.mjs';
import {places} from '../server/places.mjs';

test('passwords are worked out one after the other, also after a mistake', async () => {
  await hashPassword('to warm up');
  await assert.rejects(hashPassword(undefined)); // gives its place back
  const began = performance.now(), times = await Promise.all([1, 2, 3, 4].map(async () => { await hashPassword('correct horse battery'); return performance.now() - began; }));
  assert.ok(times[3] - times[0] > times[0] * 1.5, `one after the other: ${times.map(Math.round)}`);
  const free = places(1, Infinity); // nobody who signs in is refused for being the hundredth
  const waiting = Array.from({length: 100}, () => free.take());
  for (let i = 0; i < 100; i++) { assert.equal(await waiting[i], true); free.free(); }
});

test('each paid request has a connection of its own', async t => {
  const connections = [], server = createServer(async (req, res) => {
    connections.push(`${req.headers.connection} ${req.socket.remotePort}`);
    for await (const _ of req);
    res.end(req.url.includes('chat') ? 'data: {"choices":[{"delta":{"content":"hi"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n' : req.url.includes('images') ? '{"data":[]}' : '{"results":[]}');
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => { server.closeAllConnections(); server.close(); });
  const url = `http://127.0.0.1:${server.address().port}/v1`, signal = new AbortController().signal;
  const cloud = new CloudAI({url, models: [{id: 'm', name: 'M', contextTokens: 10_000, maxAnswerTokens: 100, inputUsdPerMillion: 1, outputUsdPerMillion: 1}]}, 'k');
  const web = new WebSearch({url, usdPerSearch: 0.01}, 'k'), images = new ImageAI({url, model: 'p', name: 'P', quality: 'low', maxUsdPerImage: 0.1}, 'k');
  for (let i = 0; i < 2; i++) {
    for await (const _ of cloud.chat({model: cloud.models()[0], messages: [{role: 'user', content: 'x'}], signal, maxTokens: 50}));
    await web.search('x', signal);
    await images.make({prompt: 'x', shape: 'square', userId: 'u', signal});
  }
  assert.equal(new Set(connections).size, 6);
  assert.ok(connections.every(c => c.startsWith('close ')), String(connections));
});
