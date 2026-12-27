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

test('customers of a service on the internet get their own text wherever one speaks of the computer', async () => {
  const {ja, forCustomers} = await import('../server/web/i18n.js');
  const read = name => readFileSync(new URL(`../server/web/${name}`, import.meta.url), 'utf8');
  const interfaceText = read('index.html') + read('app.js');
  for (const [own, customer] of Object.entries(forCustomers)) {
    assert.ok(interfaceText.includes(own), `not used any more: ${own}`);
    assert.ok(Object.hasOwn(ja, customer), `no Japanese for: ${customer}`);
  }
  // Error texts are looked up by code, so the browser check cannot see them all. This list holds every text there is.
  const local = /this computer|the computer that|ollama|local model|installed|パソコン/i;
  const customers = Object.entries(ja).filter(([en]) => !Object.hasOwn(forCustomers, en));
  assert.deepEqual(customers.filter(([en, translated]) => local.test(en) || local.test(translated)).map(([en]) => en), []);
});
