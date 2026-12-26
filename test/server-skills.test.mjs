import test from 'node:test';
import assert from 'node:assert/strict';
import {openDatabase} from '../server/db.mjs';
globalThis.localStorage ??= {getItem: () => null, setItem() {}};
const {ja} = await import('../server/web/i18n.js');
import {BUILT_IN, MAX_SKILL_TOKENS, Skills, chooseSkill, formatSkill, parseSkill} from '../server/skills.mjs';
import {estimateTokens} from '../server/local-ai.mjs';

const skill = {name: 'Weekly report', description: 'Write my weekly report.', instructions: 'Use three bullets.'};
function setup() {
  const db = openDatabase();
  for (const id of ['a', 'b']) db.prepare("INSERT INTO users (id,email,password_hash,plan,created_at) VALUES (?,?,'x','free',0)").run(id, `${id}@example.com`);
  return new Skills(db);
}
test('SKILL.md files are read as others write them, and round-trip', () => {
  assert.deepEqual(parseSkill('---\r\nname: pdf-tools\r\ndescription: >\r\n  Work with\r\n  PDF files.\r\nlicense: MIT\r\n---\r\n\r\n# Steps\r\nDo it.'),
    {name: 'pdf-tools', description: 'Work with PDF files.', instructions: '# Steps\nDo it.'});
  for (const s of [skill, {name: '週報: "A"', description: 'a: b', instructions: '---\nx'}])
    assert.deepEqual(parseSkill(formatSkill(s)), s);
  assert.equal(parseSkill('Just text'), null);
});

test('skills are private, unique by name, limited, and built-in ones cannot be changed', () => {
  const skills = setup();
  const {id} = skills.save('a', skill);
  assert.equal(skills.get('b', id), null);
  assert.equal(skills.remove('b', id), false);
  assert.equal(skills.save('b', skill, id).reason, 'not_found');
  assert.equal(skills.save('b', skill).ok, true);
  assert.equal(skills.save('a', skill).reason, 'skill_exists');
  assert.equal(skills.save('a', {...skill, instructions: 'New'}, id).ok, true);
  assert.equal(skills.get('a', id).instructions, 'New');
  assert.equal(skills.save('a', skill, 'translate').reason, 'skill_exists');
  assert.equal(skills.save('a', {...skill, name: 'Other'}, 'translate').reason, 'not_found');
  assert.equal(skills.remove('a', 'translate'), false);
  assert.equal(skills.save('a', {...skill, name: 'x', instructions: ' '}).reason, 'skill_incomplete');
  assert.equal(skills.save('a', {...skill, name: 'x\ny'}).reason, 'skill_invalid');
  assert.equal(skills.save('a', {...skill, name: 'x', instructions: '長'.repeat(MAX_SKILL_TOKENS)}).reason, 'skill_too_long');
  assert.deepEqual(skills.export('a'), [{...skill, instructions: 'New'}]);
});

// probe: what the model names for a message that needs no skill.
function fakeModel({name, probe = 'None', sure = 'Yes'}) {
  const prompts = [];
  return {prompts, async *chat({messages: [{content}], thinking}) {
    assert.equal(thinking, false);
    prompts.push(content);
    yield {text: content.includes('Is the message asking') ? sure : /Hello there|tallest mountain/.test(content) ? probe : name};
    yield {done: true};
  }};
}
const choose = (ai, skills = BUILT_IN, question = 'Do it') => chooseSkill({ai, model: 'm', question, skills});

test('choosing sends names and descriptions only', async () => {
  const ai = fakeModel({name: 'Email reply.'});
  assert.equal((await choose(ai)).id, 'email-reply');
  for (const s of BUILT_IN) assert.ok(ai.prompts[0].includes(s.description));
  for (const prompt of ai.prompts) for (const s of BUILT_IN) assert.ok(!prompt.includes(s.instructions));
  for (const name of ['None', '99', '']) assert.equal(await choose(fakeModel({name})), null);
  const similar = [{name: 'Email', description: 'd'}, {name: 'Email reply', description: 'd'}];
  assert.equal(await choose(fakeModel({name: 'email reply'}), similar), similar[1]);
  assert.equal(await choose(fakeModel({name: 'Email'}), similar), similar[0]);
  const long = fakeModel({name: 'None'});
  await choose(long, BUILT_IN, 'x'.repeat(50_000));
  assert.ok(estimateTokens(long.prompts[0]) < 1000);
});

test('each model is tried once, and only one that cannot say "none" gets the second question', async () => {
  const able = fakeModel({name: 'Translate', sure: 'No'});
  assert.equal((await choose(able)).id, 'translate');
  assert.equal(able.prompts.length, 3); // the choice and two probes
  await choose(able);
  assert.equal(able.prompts.length, 4);
  const eager = fakeModel({name: 'Translate', probe: 'Summarize', sure: 'No'});
  assert.equal(await choose(eager), null);
  assert.equal(eager.prompts.length, 3); // the first probe settles it, then the second question
  assert.equal((await choose(fakeModel({name: 'Translate', probe: 'Summarize'}))).id, 'translate');
});

test('built-in skills are small and translated', () => {
  assert.deepEqual(BUILT_IN.map(s => s.id), ['email-reply', 'explain-simply', 'meeting-notes', 'summarize', 'translate']);
  for (const s of BUILT_IN) {
    assert.ok(estimateTokens(s.instructions) < 250, s.name);
    assert.ok(ja[s.name] && ja[s.description], s.name);
  }
});
