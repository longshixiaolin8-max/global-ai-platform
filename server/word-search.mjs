// Search by words in what a person has kept. Plain reading instead of an index: it finds parts of words in every script.
import {setImmediate} from 'node:timers/promises';

const MAX_RESULTS = 50, AT_ONCE = 20;

// Full-width letters and digits count as the ordinary ones.
export const plain = text => text.normalize('NFKC');

/**
 * The first MAX_RESULTS items that have every word, and whether there are more.
 * read(item, has) gives the plain text to show a part of, null if the name alone has the words, or undefined if they are not there.
 */
export async function findWords(query, items, read) {
  const words = [...new Set(plain(query).toLowerCase().split(/\s+/).filter(Boolean))].slice(0, 10), found = [];
  if (!words.length) return {found, more: false};
  const has = text => { const lower = text.toLowerCase(); return words.every(w => lower.includes(w)); };
  for (const [i, item] of items.entries()) {
    if (i % AT_ONCE === AT_ONCE - 1) await setImmediate(); // lets other people's requests in between
    const text = read(item, has);
    if (text === undefined) continue;
    if (found.length === MAX_RESULTS) return {found, more: true};
    found.push({...item, excerpt: text === null ? null : excerpt(text, words)});
  }
  return {found, more: false};
}

function excerpt(text, words) {
  const at = Math.max(0, Math.min(...words.map(w => text.toLowerCase().indexOf(w)).filter(i => i >= 0)));
  const start = Math.max(0, at - 30), cut = text.slice(start, start + 120).toWellFormed().replaceAll('\uFFFD', '').replace(/[#*`|]+/g, ' ').replace(/\s+/g, ' ').trim();
  return `${start ? '…' : ''}${cut}${start + 120 < text.length ? '…' : ''}`;
}
