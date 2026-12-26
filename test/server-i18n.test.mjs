import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

test('every interface text has a Japanese translation with the same placeholders', async () => {
  globalThis.localStorage ??= {getItem: () => null, setItem() {}};
  const {ja} = await import('../server/web/i18n.js');
  const read = name => readFileSync(new URL(`../server/web/${name}`, import.meta.url), 'utf8');
  const body = read('index.html').replace(/[\s\S]*<body[^>]*>/, '');
  const keys = new Set([
    ...[...read('markdown.js').matchAll(/\bt\('((?:[^'\\]|\\.)*)'|^export const [A-Z_]+ = '(.*)';$/gm)].map(m => m[1] ?? m[2]),
    ...[...read('app.js').matchAll(/\bt\('((?:[^'\\]|\\.)*)'/g)].map(m => m[1].replaceAll("\\'", "'")),
    ...body.replace(/<[^>]+>/g, '\n\0').split('\0').map(s => s.trim().replace(/\s+/g, ' ')),
    ...[...body.matchAll(/(?:aria-label|placeholder)="([^"]+)"/g)].map(m => m[1])]);
  const missing = [...keys].filter(k => /\p{L}{2}/u.test(k) && !Object.hasOwn(ja, k) && !['English', '日本語', 'Global AI Platform', 'ollama pull qwen3.5:4b', 'ollama pull embeddinggemma'].includes(k));
  assert.deepEqual(missing, []);
  for (const [en, translated] of Object.entries(ja))
    assert.deepEqual((translated.match(/\{\d*\}/g) ?? []).sort(), (en.match(/\{\d*\}/g) ?? []).sort(), en);
});
