// Turns positioned PDF text into plain text. A PDF stores only where each piece of text is
// drawn, so wrapped lines, table columns and headings are worked out from positions and sizes.

const UNSPACED_END = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}ー、。，！？（）「」『』・：；]$/u;
const UNSPACED_START = new RegExp(`^${UNSPACED_END.source.slice(0, -1)}`, 'u');
const LIST_ITEM = /^(?:[•‣◦●○■□▪・*–—-]\s*|\(?\p{N}{1,3}[.)、．]\s*|第[\p{N}一二三四五六七八九十百]+[条項章])/u;

/** pages: [[{str, x, y, width, height, hasEOL}]] → one string per page, '' when it has no readable text. */
export function pagesToText(pages) {
  const lines = pages.map(toLines);
  const bodySize = commonSize(lines.flat());
  return lines.map(page => {
    const text = joinLines(page, bodySize);
    return readable(text) ? text : '';
  });
}

function toLines(items) {
  const lines = [];
  let line = null;
  for (const {str, x, y, width, height, hasEOL} of items) {
    if (line && line.parts.length && height && Math.abs(y - line.y) > line.height / 2) line = null;
    if (str) {
      if (!line) lines.push(line = {parts: [], x, y, right: x, height: height || 1});
      // A wide gap on the same line separates table cells.
      line.parts.push({text: !str.trim() && width > line.height * 1.6 ? '\t' : clean(str), x});
      if (str.trim()) { line.right = Math.max(line.right, x + width); line.x = Math.min(line.x, x); }
    }
    if (hasEOL) line = null;
  }
  return lines.map(({parts, x, right, y, height}) => {
    const rightToLeft = count(parts, RTL) > count(parts, LTR);
    const text = (rightToLeft ? readingOrder(parts) : parts).map(p => p.text).join('').trim();
    // Start and end follow the reading direction, so wrapped lines are found the same way in both.
    return {text, y, height, start: rightToLeft ? -right : x, end: rightToLeft ? -x : right};
  }).filter(l => l.text);
}

const RTL = /[\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Syriac}\p{Script=Thaana}]/gu;
const LTR = /[\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}\p{Script=Han}]/gu;
const count = (parts, script) => parts.reduce((sum, p) => sum + (p.text.match(script)?.length ?? 0), 0);

// Many PDFs draw right-to-left lines from the left, so the pieces arrive last word first.
function readingOrder(parts) {
  const drawn = parts.filter(p => p.text.trim());
  if (drawn.length < 2 || drawn[0].x > drawn.at(-1).x) return parts;
  const result = [];
  let latin = [];
  for (const part of parts.toReversed()) {
    const own = count([part], LTR) > count([part], RTL);
    if (own || (latin.length && !part.text.trim())) { latin.unshift(part); continue; }
    result.push(...latin, part);
    latin = [];
  }
  return [...result, ...latin];
}

// Some fonts map to look-alike radicals and joined letters, which would break search. A NUL
// is a letter the PDF gives no meaning for: it stays visible instead of silently vanishing.
const clean = text => text.replace(/\0/g, '\ufffd')
  .replace(/[\u2e80-\u2fdf\uf900-\ufaff\ufb00-\ufdff\ufe70-\ufefc]/g, c => c.normalize('NFKC'))
  .replace(/[\x01-\x08\x0b-\x1f\x7f\u00ad]/g, '').replace(/[\n\t\u00a0]/g, ' ');

function commonSize(lines) {
  const count = new Map();
  for (const {height, text} of lines) {
    const size = Math.round(height * 2) / 2;
    count.set(size, (count.get(size) ?? 0) + text.length);
  }
  return [...count].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 0;
}

function joinLines(lines, bodySize) {
  let text = '', previous = null, previousHeading = false;
  for (const line of lines) {
    const heading = line.height >= bodySize * 1.15 && line.text.length <= 120;
    const sameTitle = heading && previousHeading && Math.abs(previous.height - line.height) < 0.5 &&
      previous.y > line.y && previous.y - line.y < line.height * 1.6;
    if (previous && (sameTitle || (!heading && continues(previous, line, lines)))) {
      if (/\p{Ll}-$/u.test(text) && /^\p{Ll}/u.test(line.text)) text = text.slice(0, -1);
      else if (!(UNSPACED_END.test(text) && UNSPACED_START.test(line.text))) text += ' ';
      text += line.text;
    } else {
      const gap = previous && (heading || Math.abs(previous.y - line.y) > line.height * 2.2);
      text += (previous ? gap ? '\n\n' : '\n' : '') + (heading ? `## ${line.text}` : line.text);
    }
    previous = line;
    previousHeading = heading;
  }
  return text && `${text}\n`;
}

// A line continues the one above when that one runs to the edge of its column.
function continues(above, line, lines) {
  const size = line.height, drop = above.y - line.y;
  if (Math.abs(above.height - size) > size * 0.05 || drop <= 0 || drop > size * 2.2) return false;
  if (line.start > above.start + size || above.start - line.start > size * 3) return false;
  if (/\t/.test(above.text + line.text) || LIST_ITEM.test(line.text)) return false;
  const edge = Math.max(...lines.filter(l => Math.abs(l.start - line.start) <= size * 3).map(l => l.end));
  return above.end - line.start >= (edge - line.start) * 0.85;
}

// Fonts without a character map come out as private or replacement characters. A page missing
// more than a few letters would give wrong answers, so it is reported as unreadable instead.
function readable(text) {
  const characters = [...text.replace(/\s/g, '')];
  return characters.filter(c => /[\p{Co}\p{Cn}\ufffd]/u.test(c)).length <= characters.length * 0.05;
}
