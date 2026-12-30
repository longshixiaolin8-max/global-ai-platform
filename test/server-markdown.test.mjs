import test from 'node:test';
import assert from 'node:assert/strict';
import {chatMarkdown, fileName, parseInline, parseMarkdown, sawPartOfTable} from '../server/web/markdown.js';

test('headings, paragraphs, rules, quotes and code', () => {
  assert.deepEqual(parseMarkdown('## Plan ##\nOne\ntwo\n\n---\n> a\n> - b\n```js\n# no heading\n\n- no list\n```\nend'), [
    {type: 'heading', level: 2, text: 'Plan'}, {type: 'paragraph', text: 'One\ntwo'}, {type: 'rule'},
    {type: 'quote', children: [{type: 'paragraph', text: 'a'}, {type: 'list', ordered: false, start: 1, items: [{text: 'b', children: []}]}]},
    {type: 'code', text: '# no heading\n\n- no list'}, {type: 'paragraph', text: 'end'}]);
  assert.deepEqual(parseMarkdown('```\nunfinished'), [{type: 'code', text: 'unfinished'}]);
  assert.equal(parseMarkdown('# About C#')[0].text, 'About C#');
  assert.deepEqual(parseMarkdown('#hashtag'), [{type: 'paragraph', text: '#hashtag'}]);
  assert.deepEqual(parseMarkdown(''), []);
});

test('lists: nested, numbered with gaps, with code inside', () => {
  const [list, after] = parseMarkdown('1. First\n   - inner\n   - inner 2\n\n2. Second\n   ```\n   code\n   ```\n3) Third\n\nAfter');
  assert.equal(list.ordered, true);
  assert.deepEqual(list.items.map(i => i.text), ['First', 'Second', 'Third']);
  assert.deepEqual(list.items[0].children[0].items.map(i => i.text), ['inner', 'inner 2']);
  assert.deepEqual(list.items[1].children, [{type: 'code', text: 'code'}]);
  assert.deepEqual(after, {type: 'paragraph', text: 'After'});
  assert.equal(parseMarkdown('4. Four')[0].start, 4);
  assert.deepEqual(parseMarkdown('Founded in\n2010. It grew.'), [{type: 'paragraph', text: 'Founded in\n2010. It grew.'}]);
  assert.deepEqual(parseMarkdown('- a\n1. b').map(b => b.ordered), [false, true]);
  assert.equal(parseMarkdown('Intro:\n- a\n- b').length, 2);
});

test('tables need a divider, and a row may be shorter than the head', () => {
  assert.deepEqual(parseMarkdown('| Name | Price |\n|:--|--:|\n| A \\| B | 5 |\n| C |\ntext'), [
    {type: 'table', head: ['Name', 'Price'], rows: [['A | B', '5'], ['C']]}, {type: 'paragraph', text: 'text'}]);
  assert.equal(parseMarkdown('a | b\nc | d')[0].type, 'paragraph');
});

test('inline: bold next to Japanese text, code, italics, and only web links', () => {
  const kinds = text => parseInline(text).map(p => p.type);
  assert.deepEqual(parseInline('これは**「重要」**です'), [{type: 'text', text: 'これは'}, {type: 'strong', children: [{type: 'text', text: '「重要」'}]}, {type: 'text', text: 'です'}]);
  assert.deepEqual(kinds('`a*b*` and *c*'), ['code', 'text', 'em']);
  assert.deepEqual(kinds('2 * 3 * 4 and a*b*c, snake_case_name'), ['text']);
  assert.deepEqual(parseInline('[site](https://example.com/a)'), [{type: 'link', text: 'site', url: 'https://example.com/a'}]);
  for (const text of ['[x](javascript:alert(1))', '[x](data:text/html,x)', '[1]', '<b>x</b>']) assert.deepEqual(kinds(text), ['text']);
  assert.ok(!kinds('![x](https://example.com/p.png)').includes('image'));
});

test('hostile input is read in reasonable time', () => {
  for (const text of ['*'.repeat(50_000), '['.repeat(50_000), '`'.repeat(50_000), '| '.repeat(25_000) + '\n' + '|-'.repeat(25_000),
    '> '.repeat(20_000), '- '.repeat(20_000), '**a '.repeat(15_000), '*a '.repeat(15_000), '- a\n\n'.repeat(10_000), '- '.repeat(20_000) + 'x', ' '.repeat(50_000) + 'x', '# ' + ' '.repeat(50_000) + 'x', '# ' + '#'.repeat(50_000) + 'x']) {
    const started = performance.now();
    parseMarkdown(text).forEach(b => b.text && parseInline(b.text));
    assert.ok(performance.now() - started < 1500, `${JSON.stringify(text.slice(0, 8))} took ${Math.round(performance.now() - started)} ms`);
  }
});

test('a chat becomes one readable Markdown file', () => {
  const sources = [{name: 'a.txt', startLine: 1, endLine: 1}, {name: 'lease.pdf', page: 2}];
  const text = chatMarkdown({title: 'My *plan* # 1', messages: [
    {role: 'user', content: 'Hello\n# not a title\n\nBye'},
    {role: 'assistant', content: '## Answer\n\n60 days [2].', model: 'm:4b', sources, truncated: false},
    {role: 'user', content: 'More'}, {role: 'assistant', content: 'Half', model: 'm:4b', sources: [], truncated: true, skill: 'Summarize'},
  ]}, {t: (key, ...values) => key.replace(/\{(\d)\}/g, (_, i) => values[i]), placeOf: s => s.page ? `page ${s.page}` : `line ${s.startLine}`});
  assert.equal(text, '# My \\*plan\\* # 1\n\n> Hello\n> # not a title\n>\n> Bye\n\n## Answer\n\n60 days [2].\n\n*m:4b · Sources: \\[2\\] lease.pdf, page 2*\n\n---\n\n' +
    '> More\n\nHalf\n\n*m:4b · Skill: Summarize · Incomplete answer*\n');
});

test('a downloaded chat keeps calculated results and the note about tables', () => {
  const say = {t: (key, ...values) => key.replace(/\{(\d)\}/g, (_, i) => values[i]), placeOf: s => `sheet ${s.page}`};
  const chat = source => chatMarkdown({title: 'x', messages: [{role: 'user', content: 'q'}, {role: 'assistant', content: 'A.', model: 'm', sources: [source]}]}, say);
  const base = {name: 'a_b.xlsx', page: 1, rows: [4, 63]}, sum = {calculation: 'sum', column: 'Price', forEach: null, filters: [{column: 'Name', compare: 'is', value: '*Lan*'}], rows: 9, all: 60, skipped: 1, value: '436.5 EUR'};
  assert.ok(chat({...base, calculation: sum}).includes('A.\n\nCalculated by the app over the whole table, not by the AI:\n\nPrice: sum · Name = “\\*Lan\\*”\n\n- **436.5 EUR**\n\na\\_b.xlsx, sheet 1 · 9 of 60 rows · 1 rows without a value\n\n*m*'));
  const {value: _, ...groups} = {...sum, forEach: 'Name', filters: [], groups: [{name: 'A', value: '2'}, {name: 'B', value: '1'}], more: 3};
  assert.ok(chat({...base, calculation: groups}).includes('for each “Name”\n\n- **A: 2**\n- **B: 1**\n\nand 3 more\n\n'));
  assert.match(chat({...base, table: [4, 90]}), /A\.\n\nThis answer saw only some rows/);
});

test('an answer cut off inside code does not swallow the rest of the file', () => {
  const chat = content => chatMarkdown({title: 'x', messages: [{role: 'user', content: 'q'}, {role: 'assistant', content, model: 'm', sources: null, truncated: true}]}, {t: k => k, placeOf: () => ''});
  assert.match(chat('```js\nlet a'), /let a\n```\n\n\*m/);
  assert.match(chat('````md\n```\nx\n```'), /x\n```\n````\n\n\*m/);
  assert.match(chat('```js\nlet a\n```'), /let a\n```\n\n\*m/);
});

test('file names work on every system', () => {
  assert.deepEqual(['旅行：金沢', 'a/b\\c:d*e?"f"<g>|h', '...', ' ', 'x'.repeat(200), 'end. '].map(fileName),
    ['旅行：金沢.md', 'a b c d e f g h.md', 'chat.md', 'chat.md', `${'x'.repeat(80)}.md`, 'end.md']);
  assert.ok(fileName('👩‍👩‍👧'.repeat(60)).isWellFormed());
});

test('an answer that saw only part of a table is recognised', () => {
  const part = (first, last, more = {}) => ({documentId: 'a', page: 1, rows: [first, last], table: [4, 20], ...more});
  assert.equal(sawPartOfTable([part(4, 12)]), true);
  assert.equal(sawPartOfTable([part(13, 20), part(4, 12)]), false); // together the whole table
  assert.equal(sawPartOfTable([part(4, 12), part(13, 20, {page: 2})]), true); // two tables
  assert.equal(sawPartOfTable([{documentId: 'a', page: 1}, {documentId: 'b', startLine: 1, endLine: 2}]), false);
});

test('a downloaded chat has what another model said about an answer', () => {
  const chat = checked => chatMarkdown({title: 'x', messages: [{role: 'user', content: 'q'}, {role: 'assistant', content: 'A.', model: 'm', sources: null, checked}]},
    {t: (key, ...values) => key.replace(/\{(\d)\}/g, (_, i) => values[i]), placeOf: () => '', fullDay: date => date});
  assert.doesNotMatch(chat(undefined), /another/);
  const text = chat({model: 'Big_model', text: '- Not right.\n```\ncode', truncated: true});
  assert.match(text, /A\.\n\n\*\*Checked by another model: Big\\_model\*\*\n\n- Not right\.\n```\ncode\n```\n\nIncomplete answer\. This is the opinion/); // cut off code does not swallow the rest
});
