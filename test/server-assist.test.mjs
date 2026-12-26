import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {openDatabase} from '../server/db.mjs';
import {createApp} from '../server/app.mjs';
import {askBack, describeSkill} from '../server/assist.mjs';

const model = answer => ({prompts: [], async *chat({messages}) {
  this.prompts.push(messages[0].content);
  yield {text: typeof answer === 'string' ? answer : JSON.stringify(answer)}; yield {done: true};
}});

test('questions are few, different and tidy, and know what is already known', async () => {
  const ai = model({questions: [{question: ' 誰に\n送りますか？ ', replies: ['友人', '友人', ' 上司 ', '', 'だれ？', 'x'.repeat(200)]},
    {question: '誰に 送りますか？', replies: []}, ...['b', 'c', 'd'].map(question => ({question, replies: []}))]});
  assert.deepEqual(await askBack({ai, model: 'm', request: 'お祝いの文を書いて', notes: ['左利きです。']}),
    [{question: '誰に 送りますか？', options: ['友人', '上司']}, {question: 'b', options: []}, {question: 'c', options: []}]);
  assert.match(ai.prompts[0], /- 左利きです。/);
  assert.match(ai.prompts[0], /Write in Japanese/);
  assert.deepEqual(await askBack({ai: model({questions: []}), model: 'm', request: 'お祝いの文を書いて'}), []);
  await assert.rejects(askBack({ai: model('no'), model: 'm', request: 'お祝いの文を書いて'}));
});

test('a described skill has a name and description that fit', async () => {
  const skill = await describeSkill({ai: model({name: `${'n'.repeat(99)}`, description: ` a\n${'d'.repeat(999)}`}), model: 'm', instructions: '日報を短くして'});
  assert.equal(skill.name.length, 64);
  assert.equal(skill.description.length, 300);
  assert.match(skill.description, /^a d/);
  await assert.rejects(describeSkill({ai: model({name: ' ', description: 'y'}), model: 'm', instructions: '日報を短くして'}));
});

test('help needs an account and an installed local model, saves nothing and uses no messages', async t => {
  const ai = model({questions: [{question: 'Q?', replies: ['A']}], name: 'N', description: 'D'});
  Object.assign(ai, {models: async () => ['m'], embeddingModel: async () => null});
  const app = createApp({db: openDatabase(), ai, log: () => {}, plans: {free: {weeklyUnits: 9, monthlyUnits: 9, maxConcurrent: 2}}});
  app.listen(0, '127.0.0.1');
  await once(app, 'listening');
  t.after(async () => { await app.stopJobs(); app.closeAllConnections(); app.close(); });
  const origin = `http://127.0.0.1:${app.address().port}`;
  let cookie = '';
  const call = async (method, path, body) => {
    const response = await fetch(origin + path, {method, body: body && JSON.stringify(body), headers: {origin, cookie, 'content-type': 'application/json'}});
    cookie = response.headers.get('set-cookie')?.split(';')[0] ?? cookie;
    return {status: response.status, json: await response.json()};
  };
  const content = '文を書いて', ask = body => call('POST', '/api/assist/questions', {content, model: 'm', ...body});
  assert.equal((await ask()).status, 401);
  await call('POST', '/api/register', {email: 'a@example.com', password: 'correct horse battery'});
  await call('POST', '/api/memories', {text: 'I am vegan.'});
  assert.deepEqual((await ask()).json.questions, [{question: 'Q?', options: ['A']}]);
  assert.match(ai.prompts.at(-1), /vegan/);
  await call('PUT', '/api/memories/settings', {use: false});
  await ask();
  assert.doesNotMatch(ai.prompts.at(-1), /vegan/);
  assert.equal((await ask({model: 'cloud-model'})).status, 503);
  assert.equal((await ask({content: ' '})).status, 400);
  assert.equal((await ask({content: '長'.repeat(3000)})).status, 413);
  const before = (await call('GET', '/api/skills')).json.skills.length;
  assert.deepEqual((await call('POST', '/api/assist/skill', {content, model: 'm'})).json, {name: 'N', description: 'D'});
  assert.equal((await call('GET', '/api/skills')).json.skills.length, before);
  assert.equal((await call('GET', '/api/usage')).json.weekly.used, 0);

  const chat = ai.chat;
  let release, started;
  const running = new Promise(resolve => { started = resolve; });
  ai.chat = async function* (options) { started(); await new Promise(resolve => { release = resolve; }); yield* chat.call(this, options); };
  const first = ask();
  await running;
  assert.equal((await ask()).json.error, 'assist_busy');
  release();
  assert.equal((await first).status, 200);
  ai.chat = async function* () { throw new Error('crash'); };
  assert.equal((await ask()).json.error, 'assist_failed');
});
