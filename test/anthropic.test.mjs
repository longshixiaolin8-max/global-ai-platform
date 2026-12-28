// The Messages API of Anthropic, played by a stand-in on this machine: nothing here reaches a real provider.
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {createServer} from 'node:http';
import {test} from 'node:test';
import {CloudAI} from '../server/cloud-ai.mjs';

const KEY = 'secret-test-key';
const FAST = {id: 'fast', name: 'Fast', inputUsdPerMillion: 1, outputUsdPerMillion: 10, contextTokens: 8000, maxAnswerTokens: 3000, thinking: false, effort: 'low'};
const DEEP = {id: 'deep', name: 'Deep', inputUsdPerMillion: 2, outputUsdPerMillion: 10, contextTokens: 8000, maxAnswerTokens: 3000};
const LONG = {overTokens: 1000, inputUsdPerMillion: 5, outputUsdPerMillion: 50};
const event = (type, data = {}) => `event: ${type}\ndata: ${JSON.stringify({type, ...data})}\n\n`;
const begin = (usage = {input_tokens: 100, output_tokens: 1}) => event('message_start', {message: {id: 'msg_1', role: 'assistant', content: [], stop_reason: null, usage}});
const text = value => event('content_block_delta', {index: 1, delta: {type: 'text_delta', text: value}});
const end = (stop_reason, usage = {output_tokens: 20}, extra = {}) => event('message_delta', {delta: {stop_reason, ...extra}, usage}) + event('message_stop');

async function standIn(t, reply, settings = {}) {
  const calls = [];
  const server = createServer(async (req, res) => {
    let raw = ''; for await (const part of req) raw += part;
    calls.push({method: req.method, url: req.url, headers: req.headers, body: JSON.parse(raw)});
    typeof reply === 'function' ? reply(res) : res.end(reply);
  });
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  t.after(() => { server.closeAllConnections(); server.close(); });
  const cloud = new CloudAI({api: 'anthropic', url: `http://127.0.0.1:${server.address().port}/v1`, models: [FAST, DEEP], ...settings}, KEY);
  const ask = async (extra = {}) => {
    const parts = [], model = cloud.model(extra.id ?? 'cloud:fast');
    for await (const part of cloud.chat({model, messages: [{role: 'user', content: 'Hi'}], ...extra})) parts.push(part);
    return {text: parts.slice(0, -1).map(p => p.text).join(''), end: parts.at(-1), model};
  };
  return {cloud, calls, ask};
}

test('a request has the form of the Messages API, and the key is only in its header', async t => {
  const s = await standIn(t, begin() + text('Hello') + end('end_turn'));
  await s.ask({messages: [{role: 'system', content: 'Be brief.'}, {role: 'user', content: 'Hi'}, {role: 'assistant', content: 'Yes?'}, {role: 'user', content: 'Go on'}]});
  const [{method, url, headers, body}] = s.calls;
  assert.deepEqual([method, url, headers['x-api-key'], headers['anthropic-version'], headers['content-type'], headers.authorization],
    ['POST', '/v1/messages', KEY, '2026-10-21', 'application/json', undefined]);
  assert.deepEqual(body, {model: 'fast', max_tokens: 3000, stream: true, system: 'Be brief.', thinking: {type: 'disabled'}, output_config: {effort: 'low'},
    messages: [{role: 'user', content: 'Hi'}, {role: 'assistant', content: 'Yes?'}, {role: 'user', content: 'Go on'}]});
  await s.ask({id: 'cloud:deep'});
  assert.deepEqual(Object.keys(s.calls[1].body).sort(), ['max_tokens', 'messages', 'model', 'stream'], 'nothing is sent that was not set: some models refuse it');
});

test('the text is read from any mix of blocks and unknown events, and all tokens are counted', async t => {
  const s = await standIn(t, begin({input_tokens: 100, cache_creation_input_tokens: 30, cache_read_input_tokens: 50, output_tokens: 1}) + event('ping') + event('something_new', {delta: {text: 'no'}}) +
    event('content_block_start', {index: 0, content_block: {type: 'thinking', thinking: ''}}) + event('content_block_delta', {index: 0, delta: {type: 'thinking_delta', thinking: 'secret'}}) +
    event('content_block_delta', {index: 0, delta: {type: 'signature_delta', signature: 'x'}}) + event('content_block_stop', {index: 0}) + text('Hel') + text('lo 漢') + end('end_turn'));
  const {text: answer, end: last, model} = await s.ask();
  assert.equal(answer, 'Hello 漢');
  assert.deepEqual([last.done, last.finishReason, last.inputTokens, last.outputTokens], [true, 'stop', 180, 20]);
  assert.equal(s.cloud.cost(model, last), 180 + 200, 'without prices for the cache its tokens count in full');
});

test('the last report of the tokens counts, and a missing one is unknown', async t => {
  let reply = begin() + text('a') + event('message_delta', {delta: {}, usage: {output_tokens: 5}}) + end('end_turn', {input_tokens: 120, output_tokens: 40});
  const s = await standIn(t, res => res.end(reply));
  let last = (await s.ask()).end;
  assert.deepEqual([last.inputTokens, last.outputTokens], [120, 40]);
  for (reply of [begin() + text('a') + end('end_turn', undefined).replace(/,"usage":\{[^}]*\}/, ''), begin(null) + text('a') + end('end_turn'), begin({output_tokens: 1}) + text('a') + end('end_turn'), begin() + text('a') + end('end_turn', {output_tokens: -1})]) {
    last = (await s.ask()).end;
    assert.equal(s.cloud.cost(FAST, last), null, reply);
  }
});

test('answers that were cut off are known as such, and a stream that just stops is a failure', async t => {
  let reply;
  const s = await standIn(t, res => res.end(reply));
  for (const reason of ['max_tokens', 'model_context_window_exceeded']) {
    reply = begin() + text('Hal') + end(reason);
    assert.equal((await s.ask()).end.finishReason, 'length');
  }
  for (reply of [begin() + text('Hal'), '', begin() + text('Hal') + event('message_stop')]) await assert.rejects(s.ask(), error => /ended early/.test(error.message) && !error.refused);
  reply = begin() + text('Hal') + event('error', {error: {type: 'overloaded_error', message: 'Overloaded'}});
  await assert.rejects(s.ask(), error => /reported an error/.test(error.message) && !error.refused, 'half an answer may be billed');
  reply = event('error', {error: {type: 'overloaded_error', message: 'Overloaded'}});
  await assert.rejects(s.ask(), {refused: true}, 'nothing had begun');
});

test('an answer without end is stopped, and what it cost is unknown', async t => {
  const s = await standIn(t, res => { res.write(begin()); for (let i = 0; i < 30; i++) res.write(text('x'.repeat(10_000))); }); // it never ends by itself
  const {end: last} = await s.ask({signal: AbortSignal.timeout(5000)});
  assert.deepEqual([last.finishReason, s.cloud.cost(FAST, last)], ['length', null]);
});

test('an error before the answer costs nothing and says nothing secret', async t => {
  let status;
  const s = await standIn(t, res => { res.statusCode = status; res.end(JSON.stringify({type: 'error', error: {type: 'x', message: `wrong key ${KEY}`}})); });
  for (status of [400, 401, 429, 500, 529]) await assert.rejects(s.ask(), error => error.refused === true && error.message.includes(status) && !error.message.includes(KEY));
  let asked = 0;
  const redirected = await standIn(t, res => { if (asked++) return res.end(begin() + text('a') + end('end_turn')); res.writeHead(307, {location: '/elsewhere'}); res.end(); });
  await assert.rejects(redirected.ask());
  assert.equal(asked, 1, 'the key never follows to another address');
});

test('a declined request is told apart, and costs only what the provider bills', async t => {
  let reply;
  const s = await standIn(t, res => res.end(reply)), declined = category => ({stop_details: {type: 'refusal', category}});
  const cost = async () => { const {end: last, model} = await s.ask(); assert.equal(last.finishReason, 'refusal'); return s.cloud.cost(model, last); };
  for (const category of ['cyber', 'cryptanalysis', 'general_harms', null]) { reply = begin() + end('refusal', {output_tokens: 0}, declined(category)); assert.equal(await cost(), 0, category); }
  for (const category of ['bio', 'frontier_llm', 'reasoning_extraction', 'a_new_one']) { reply = begin() + end('refusal', {output_tokens: 0}, declined(category)); assert.equal(await cost(), 100, category); }
  reply = begin() + end('refusal', {output_tokens: 0}); assert.equal(await cost(), 100, 'no reason given');
  reply = begin() + text('Hal') + end('refusal', {output_tokens: 7}, declined('cyber')); assert.equal(await cost(), 170, 'after some of the answer it is billed');
});

test('short requests leave a thinking model room to think, and that is held too', async t => {
  const s = await standIn(t, begin() + text('Yes') + end('end_turn')), messages = [{role: 'user', content: 'Hi'}];
  const limits = [];
  for (const [id, maxTokens] of [['cloud:fast', 60], ['cloud:deep', 60], ['cloud:deep', 2500], ['cloud:deep', undefined]]) {
    await s.ask({id, maxTokens, messages});
    limits.push(s.calls.at(-1).body.max_tokens);
    const model = s.cloud.model(id);
    assert.equal(s.cloud.maxCost(model, messages, maxTokens), (2 + 32 + 64) * model.inputUsdPerMillion + limits.at(-1) * 10);
  }
  assert.deepEqual(limits, [60, 1060, 3000, 3000]);
});

test('a higher price for long prompts is held, charged and shown', () => {
  const model = {...FAST, longPrompt: LONG}, cloud = new CloudAI({api: 'anthropic', url: 'https://ai.example/v1', models: [model]}, KEY);
  assert.equal(cloud.cost(model, {inputTokens: 1000, outputTokens: 10}), 1100);
  assert.equal(cloud.cost(model, {inputTokens: 1001, outputTokens: 10}), 5505);
  const hold = bytes => cloud.maxCost(model, [{role: 'user', content: 'x'.repeat(bytes)}], 10);
  assert.deepEqual([hold(1000 - 96), hold(1000 - 95)], [1100, 5505]);
  assert.equal(cloud.highestCost(model), 5000 * 4 * 5 + 3000 * 50);
  // Whatever is left: a request of the allowed length is never held at more than that.
  for (const credit of [31_000, 35_000, 150_000, 160_000, 200_000, 260_000]) {
    const tokens = cloud.affordableInput(model, credit);
    assert.ok(tokens > 0 && cloud.maxCost(model, [{role: 'user', content: 'x'.repeat(Math.max(0, tokens * 4 - 96))}]) <= credit, `${credit}: ${tokens}`);
  }
  assert.ok(cloud.affordableInput(model, 260_000) > 5000, 'enough credit pays for the longest chat');
  const {longest} = cloud.messagesFor(model, 1_000_000);
  assert.equal(longest, Math.floor((1_000_000 - 250_000) / (5000 * 5 + 3000 * 50)) + 1);
});

test('settings that cannot work with the Messages API stop the start', () => {
  const make = (model = {}, extra = {}) => () => new CloudAI({api: 'anthropic', url: 'https://ai.example/v1', models: [{...FAST, ...model}], ...extra}, KEY);
  assert.doesNotThrow(make({reports: true, longPrompt: LONG}));
  assert.throws(make({}, {api: 'claude'}), /api/);
  assert.throws(make({thinking: 'off'}), /thinking/);
  assert.throws(make({effort: 'extreme'}), /effort/);
  assert.throws(make({effort: 'max'}), /effort/, 'without thinking the provider refuses the two highest levels');
  assert.doesNotThrow(make({effort: 'max', thinking: undefined}));
  assert.throws(make({reports: true, thinking: undefined}), /reports/);
  for (const bad of [{}, {...LONG, overTokens: 0}, {...LONG, inputUsdPerMillion: 0.5}, {...LONG, outputUsdPerMillion: undefined}]) assert.throws(make({longPrompt: bad}), /longPrompt/);
  assert.throws(make({}, {api: undefined}), /thinking/, 'the other interface has no such setting, and would ignore it');
});

test('the provider\'s cache is asked for, held and charged at its own prices', async t => {
  const CACHED = {...FAST, cacheReadUsdPerMillion: 0.1, cacheWriteUsdPerMillion: 1.25, longPrompt: {...LONG, cacheReadUsdPerMillion: 0.5, cacheWriteUsdPerMillion: 6.25}};
  const s = await standIn(t, begin({input_tokens: 100, cache_creation_input_tokens: 40, cache_read_input_tokens: 500, output_tokens: 1}) + text('Hello') + end('end_turn'), {models: [CACHED, DEEP]});
  const seen = [], {end: last, model} = await s.ask({onInput: input => seen.push(input), messages: [{role: 'system', content: 'Be brief.'}, {role: 'user', content: 'Hi'},
    {role: 'assistant', content: 'Yes?', cache: true}, {role: 'user', content: 'Go on'}]});
  assert.deepEqual(s.calls[0].body.messages, [{role: 'user', content: 'Hi'},
    {role: 'assistant', content: [{type: 'text', text: 'Yes?', cache_control: {type: 'ephemeral'}}]}, {role: 'user', content: 'Go on'}]);
  assert.equal(last.inputTokens, 640);
  assert.equal(s.cloud.cost(model, last), 100 + 50 + 50 + 200);
  assert.equal(s.cloud.mostCost(model, seen[0], 1e6, 100), 100 + 50 + 50 + 1000, 'also when the answer was stopped');
  assert.equal(s.cloud.mostCost(model, null, 777, 100), 777);
  assert.equal(s.cloud.cost(model, {inputTokens: 2000, cacheReadTokens: 1000, cacheWriteTokens: 800, outputTokens: 10}), 200 * 5 + 500 + 5000 + 500, 'a long prompt has other prices');

  // Everything up to the mark may be written, the rest is normal input.
  const messages = [{role: 'user', content: 'x'.repeat(268)}, {role: 'user', content: 'y'.repeat(68)}], most = list => s.cloud.maxCost(model, list, 0);
  assert.deepEqual([most(messages), most([{...messages[0], cache: true}, messages[1]])], [464, 464 + 91]); // 364 / 4
  const long = [{role: 'user', content: 'x'.repeat(4000), cache: true}, messages[1]];
  assert.equal(most(long), Math.ceil(4096 * 6.25 + 100 * 5));
  assert.deepEqual([s.cloud.asksForCache(model), s.cloud.asksForCache(s.cloud.model('cloud:deep'))], [true, false]);
});

test('prices of a cache that cannot be right stop the start', () => {
  const create = (model, api = 'anthropic') => new CloudAI({api, url: 'https://ai.example/v1', models: [{...FAST, ...model}]}, KEY);
  const both = {cacheReadUsdPerMillion: 0.1, cacheWriteUsdPerMillion: 1.25}, open = {thinking: undefined, effort: undefined};
  create(both); create({...open, cacheReadUsdPerMillion: 0.1}, 'openai');
  for (const wrong of [{cacheReadUsdPerMillion: 0.1}, {cacheWriteUsdPerMillion: 1.25}, {...both, cacheReadUsdPerMillion: 1.1}, {...both, cacheWriteUsdPerMillion: 0.9}, {...both, cacheReadUsdPerMillion: 0},
    {...both, cacheWriteUsdPerMillion: '2'}, {...both, longPrompt: LONG}, {longPrompt: {...LONG, ...both}}]) assert.throws(() => create(wrong), /cache/, JSON.stringify(wrong));
  assert.throws(() => create({...open, ...both}, 'openai'), /cache/);
});
