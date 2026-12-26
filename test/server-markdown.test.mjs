import test from 'node:test';
import assert from 'node:assert/strict';
import {parseInline, parseMarkdown} from '../server/web/markdown.js';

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

test('tables need a divider and always have full rows', () => {
  assert.deepEqual(parseMarkdown('| Name | Price |\n|:--|--:|\n| A \\| B | 5 |\n| C |\ntext'), [
    {type: 'table', head: ['Name', 'Price'], rows: [['A | B', '5'], ['C', '']]}, {type: 'paragraph', text: 'text'}]);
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
