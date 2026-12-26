// Turns Tesseract's list of words with positions into plain text.
const UNSPACED = '[\\p{Script=Han}\\p{Script=Hiragana}\\p{Script=Katakana}\\p{Script=Thai}\\p{Script=Lao}\\p{Script=Khmer}\\p{Script=Myanmar}ー々、。，．・！？：；（）「」『』]';
const INNER_SPACE = new RegExp(`(?<=${UNSPACED}) (?=[${UNSPACED.slice(1, -1)}\\p{N}(])|(?<=[\\p{N})]) (?=${UNSPACED})`, 'gu');
const LIST_ITEM = /^(?:[•·*–—-]\s|\(?[\p{N}]{1,3}[.)、．]|第[\p{N}一二三四五六七八九十百]+[条項章])/u;
const MIN_LINE_CONFIDENCE = 40; // below this, lines are mostly pictures, stamps and dirt taken for letters
/** Mean confidence (0 to 100) a page needs. Below it, a page counts as unreadable instead of giving wrong answers. */
export const MIN_PAGE_CONFIDENCE = 78;

// A line that runs to the edge of its column continues on the next line.
function full(line, lines) {
  const edge = Math.max(...lines.filter(l => Math.abs(l.left - line.left) <= line.height * 3).map(l => l.right));
  return line.right - line.left >= (edge - line.left) * 0.85;
}

/** {text, confidence, trust}; confidence is weighted by the length of the words, trust also grows with the amount of text. */
export function wordsToText(tsv) {
  const lines = new Map();
  let sum = 0, length = 0;
  for (const row of tsv.split('\n')) {
    const [level, , block, paragraph, line, , left, top, width, height, confidence, text] = row.split('\t');
    if (level !== '5' || !text?.trim()) continue;
    const key = `${block}/${paragraph}/${line}`;
    if (!lines.has(key)) lines.set(key, {paragraph: `${block}/${paragraph}`, words: []});
    lines.get(key).words.push({text: text.trim(), left: Number(left), right: Number(left) + Number(width),
      top: Number(top), height: Number(height), confidence: Number(confidence)});
  }
  const kept = [];
  for (const {paragraph, words} of lines.values()) {
    const size = words.reduce((n, w) => n + w.text.length, 0), trust = words.reduce((n, w) => n + w.confidence * w.text.length, 0);
    sum += trust; length += size;
    if (trust / size < MIN_LINE_CONFIDENCE) continue;
    const height = Math.max(...words.map(w => w.height));
    let text = '';
    words.forEach((word, i) => {
      // A wide gap separates table cells.
      if (i) text += word.left - words[i - 1].right > height * 1.8 ? '\t' : ' ';
      text += word.text;
    });
    kept.push({paragraph, text: text.replace(INNER_SPACE, ''), height,
      left: Math.min(...words.map(w => w.left)), right: Math.max(...words.map(w => w.right))});
  }
  let text = '', previous = null;
  for (const line of kept) {
    if (previous?.paragraph !== line.paragraph) text += previous ? '\n\n' : '';
    else if (!full(previous, kept) || LIST_ITEM.test(line.text) || /\t/.test(previous.text + line.text)) text += '\n';
    else if (/\p{Ll}-$/u.test(text) && /^\p{Ll}/u.test(line.text)) text = text.slice(0, -1);
    else if (!(new RegExp(`${UNSPACED}$`, 'u').test(text) && new RegExp(`^(?:${UNSPACED}|\\p{N})`, 'u').test(line.text))) text += ' ';
    text += line.text;
    previous = line;
  }
  return {text: text && `${text}\n`, confidence: length ? sum / length : 0, trust: sum};
}
