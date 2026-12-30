// Checks the calculations written out in an answer ("50 + 30 = 90"). Models set up a sum correctly and then state a
// wrong total with confidence. Nothing is asked and nothing is guessed: whatever could be read in two ways is left alone.

const SPACE = '[ \\u00a0\\u202f]';
// 1,234.50 or 1.234,50 or 12 345 or 1'234
const NUMBER = new RegExp(`\\d+(?:(?:${SPACE}|['’])\\d{3}(?!\\d))+(?:[.,]\\d+)?|\\d+(?:[.,]\\d+)*`, 'y');
const MONEY = /^(?:[$€£¥￥₩₹₽]|us\$|円|元|원|usd|eur|gbp|jpy|chf|dollars?|euros?|pounds?|yen|yuan|cents?|dólares?)$/i;
const SCALE = /[万億兆千]|^(?:k|m|bn|thousand|million|billion|mio|mrd|tsd|mil|mill[oó]n(?:es)?|milhões|milliards?|millions?|lakh|crore)\b/i;
const OPERATORS = {'+': '+', '＋': '+', '-': '-', '−': '-', '–': '-', '－': '-', '×': '*', '*': '*', '·': '*', '⋅': '*', '✕': '*', '÷': '/', '/': '/', '／': '/'};
const OPEN = /[(（]/, CLOSE = /[)）]/;

const plain = line => line.replace(/^\s*(?:>\s*)*(?:[-*+•]\s+|\d+[.)]\s+)?/, '').replace(/\*\*|__|`/g, '')
  .replace(/\\(?:text|mathrm|mathbf)\{([^{}]*)\}/g, ' $1 ').replace(/\\d?frac\{([^{}]*)\}\{([^{}]*)\}/g, '(($1)/($2))')
  .replace(/\\times/g, '×').replace(/\\cdot/g, '·').replace(/\\div/g, '÷').replace(/\\approx/g, '≈').replace(/\{,\}/g, ',')
  .replace(/\\([$%])/g, '$1').replace(/\\[,;! ]/g, ' ').replace(/\\[()[\]]|\$\$/g, ' ')
  .replace(/[０-９．，％]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xfee0));

/** Numbers, operators, brackets, equal signs and words. A unit is part of its number. */
function read(line) {
  const parts = [];
  for (let i = 0; i < line.length;) {
    if (/\s/.test(line[i])) { i++; continue; }
    const last = parts.at(-1), start = i;
    NUMBER.lastIndex = i;
    const number = /\d/.test(line[i]) && NUMBER.exec(line);
    if (number) { parts.push({type: 'number', raw: number[0], units: [], start, end: i += number[0].length}); continue; }
    const word = /^(?:US\$|[$€£¥￥₩₹₽]|[万億兆千]*[円元원]|[\p{L}\p{M}]+(?:[./]\p{L}+)*)/u.exec(line.slice(i, i + 40))?.[0];
    if (word) {
      i += word.length;
      if (/^x$/i.test(word) && last?.type === 'number' && /^\s*[\d$€£¥(]/.test(line.slice(i, i + 5))) parts.push({type: 'operator', op: '*', start, end: i});
      else if (last?.type === 'number' && !last.closed && !/^\p{Script=Hiragana}/u.test(word)) { last.units.push(word); last.end = i; last.closed = !MONEY.test(word) && !SCALE.test(word); }
      else parts.push({type: MONEY.test(word) ? 'money' : 'word', raw: word, start, end: i});
      continue;
    }
    i++;
    const c = line[start];
    if (c === '%' && last?.type === 'number' && last.end === start) { last.percent = true; last.end = i; }
    else if (/[=＝≈≒]/.test(c) && !/[=!<>≠:]/.test(line[start - 1] ?? '') && !/[=>]/.test(line[i] ?? '')) parts.push({type: 'equals', about: /[≈≒]/.test(c), start, end: i});
    else if (OPEN.test(c)) parts.push({type: 'open', start, end: i});
    else if (CLOSE.test(c)) parts.push({type: 'close', start, end: i});
    else if (OPERATORS[c]) {
      const tight = /\d/.test(line[start - 1] ?? '') && /\d/.test(line[i] ?? '');
      if (c === '/' && last?.type === 'number' && /\p{L}/u.test(line[i] ?? '')) { last.units.push('/'); last.closed = false; last.end = i; } // 20 dollars/hour
      else parts.push(c === '–' && tight ? {type: 'other', start, end: i} : {type: 'operator', op: OPERATORS[c], sign: c !== '*' && /\d|[$€£¥]/.test(line[i] ?? '') && !tight, start, end: i});
    } else parts.push({type: 'other', raw: c, start, end: i});
  }
  // "1,130 円 × 月間 86 時間": a Japanese or Chinese word before a number only names it.
  return parts.filter((p, i) => !(p.type === 'word' && /^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー]+$/u.test(p.raw) && !/[半倍一二三四五六七八九十百千万億]/.test(p.raw) &&
    parts[i - 1]?.type === 'operator' && parts[i + 1]?.type === 'number'));
}

const VALUE = new Set(['number', 'open']);
/** The calculation that ends (or starts) at an equal sign, or null when something in it is not understood. */
function side(parts, at, step) {
  const found = [];
  let depth = 0;
  for (let i = at + step; parts[i]; i += step) {
    const p = parts[i], before = step < 0 ? p : parts[i - 1], after = step < 0 ? parts[i + 1] : p;
    if (p.type === 'money') { // in front of its number: $50
      if (parts[i + 1]?.type !== 'number') return null;
      parts[i + 1].front = p.raw;
      parts[i + 1].start = p.start;
      continue;
    }
    if (!['number', 'operator', 'open', 'close'].includes(p.type)) break;
    if (found.length && VALUE.has(after.type) && ['number', 'close'].includes(before.type)) {
      if (step < 0 && depth === 0 && p.type === 'number' && p.units.length) break; // words, then a bracket
      return null;
    }
    if (p.type === (step < 0 ? 'open' : 'close') && --depth < 0) { depth = 0; break; } // the whole calculation stands in brackets
    if (p.type === (step < 0 ? 'close' : 'open')) depth++;
    step < 0 ? found.unshift(p) : found.push(p);
  }
  if (depth !== 0 || !found.length) return null;
  // An operator at the edge has an operand that was not understood, unless it is the sign of the first number.
  const [first] = found, before = parts[parts.indexOf(first) - 1];
  if (first.type === 'operator' && !(first.op === '-' && first.sign) || found.at(-1).type === 'operator') return null;
  if (step < 0 && (before?.type === 'other' && before.end === first.start && /[√!:.…]/.test(before.raw) || before?.type === 'operator')) return null;
  return found;
}

// The decimal sign of all numbers, or 'each': 1.480 and 0.21 also stand in one line, meaning 1480 and a fifth.
const READINGS = ['.', ',', 'each'];
const amount = (raw, reading) => {
  const text = raw.replace(/[ \u00a0\u202f'’]/g, ''), last = /[.,](?=\d+$)/.exec(text)?.[0] ?? '.';
  const decimal = reading !== 'each' ? reading : /^[1-9]\d{0,2}([.,])\d{3}(?:\1\d{3})*$/.test(text) ? (last === '.' ? ',' : '.') : last;
  const thousands = decimal === '.' ? ',' : '.';
  const [whole, ...rest] = text.split(decimal);
  if (rest.length > 1 || rest[0]?.includes(thousands)) return null;
  const groups = whole.split(thousands);
  if (groups.length > 1 && (!/^[1-9]\d*$/.test(groups[0]) || groups.at(-1).length !== 3 || groups.slice(1).some(g => g.length < 2 || g.length > 3))) return null;
  return {value: Number(groups.join('') + (rest.length ? `.${rest[0]}` : '')), decimals: rest[0]?.length ?? 0};
};

/** How to write the right result: with the decimal sign of the first number that has one, or against the sign of thousands. */
const decimalComma = parts => {
  const signs = parts.filter(p => p.type === 'number').map(p => [/[.,](?=\d+$)/.exec(p.raw)?.[0], /^[1-9]\d{0,2}([.,])\d{3}(?:\1\d{3})*$/.test(p.raw)]).filter(([sign]) => sign);
  const decimal = signs.find(([, thousands]) => !thousands);
  return decimal ? decimal[0] === ',' : signs[0]?.[0] === '.';
};

/** Ordinary rules: brackets, then × and ÷, then + and −. NaN when it cannot be decided. */
function work(parts, reading) {
  let at = 0, decimals = 0, places = 0, divided = false, rounded = false;
  const factor = () => {
    const p = parts[at++];
    if (p?.type === 'operator' && p.op === '-') return {value: -factor().value};
    if (p?.type === 'open') { const inner = sum(); at++; return {value: inner.value}; }
    if (p?.type !== 'number') return {value: NaN};
    const read = amount(p.raw, reading);
    if (!read) return {value: NaN};
    decimals = Math.max(decimals, read.decimals);
    places += read.decimals;
    rounded ||= read.decimals > 1 && /(?:33|66|67)$/.test(p.raw); // a third, cut short
    return p.percent ? {value: read.value / 100, percent: true} : {value: read.value};
  };
  const product = () => {
    let left = factor();
    while (parts[at]?.op === '*' || parts[at]?.op === '/') {
      const {op} = parts[at++], right = factor();
      if (op === '/') divided = true;
      left = {value: op === '*' ? left.value * right.value : left.value / right.value};
    }
    return left;
  };
  const sum = () => {
    let left = product();
    while (parts[at]?.op === '+' || parts[at]?.op === '-') {
      const {op} = parts[at++], right = product();
      // "200 + 10%" may mean 220 or 200.1
      if (Boolean(left.percent) !== Boolean(right.percent) && !(right.percent && left.value === 1)) return {value: NaN};
      left = {value: op === '+' ? left.value + right.value : left.value - right.value, percent: left.percent && right.percent};
    }
    return left;
  };
  const {value} = sum();
  return {value: at === parts.length ? value : NaN, decimals, places, divided, rounded};
}

const unitOf = p => [...(p.front ? [p.front] : []), ...p.units].join(' ').replace(/ ?\/.*/, '').toLowerCase(); // 20 dollars/hour counts as dollars
/** "1 hour + 30 minutes = 90 minutes" and "2x + 3x = 5" are not sums of the numbers in them. */
function sameUnits(left, right) {
  const numbers = parts => parts.filter(p => p.type === 'number'), all = [...left, ...right];
  const units = numbers(all).map(unitOf), named = new Set(units.filter(Boolean));
  if ([...named].some(u => SCALE.test(u) || / .*(?:万|億|千)/.test(u))) return named.size === 1 && units.every(Boolean);
  if ([...named].some(u => /^[a-z]$/.test(u)) && !units.every(u => named.size === 1 && u)) return false;
  const other = [...named].filter(u => !u.split(' ').every(w => MONEY.test(w)));
  if (!all.some(p => p.op === '*' || p.op === '/')) return named.size <= 1 || other.length === 0 && new Set(numbers(left).map(unitOf)).size <= 2 && sameMoney(named);
  return other.length <= 1 && sameMoney(new Set([...named].filter(u => !other.includes(u))));
}
const KIND = [/\$|usd|dollar|dólar/, /€|eur/, /£|gbp|pound/, /[¥￥]|円|jpy|yen|元|yuan/, /cent/];
const sameMoney = named => new Set([...named].map(u => KIND.findIndex(k => k.test(u)))).size <= 1;

function isWrong(left, right, {about}) {
  if (![left.value, right.value].every(Number.isFinite)) return null;
  const off = Math.abs(left.value - right.value), size = Math.max(Math.abs(left.value), Math.abs(right.value));
  if (off < 1e-9 * Math.max(1, size)) return false;
  if (about) return off > size * 0.05;
  if (off < 10 ** -right.decimals && (left.places || left.divided)) return false; // rounded up or down
  // 1.61 × 5 = 8.047: more places than the numbers can give, so one of them was shortened before.
  return !(left.rounded || left.places && !left.divided && right.decimals > left.places) || off > size * 0.01;
}

const written = (value, {raw}, comma, decimals) => {
  const [whole, rest] = (Math.abs(value) * (1 + 1e-12)).toFixed(Math.min(4, decimals)).split('.');
  const mark = /\d(['’ \u00a0\u202f])\d{3}/.exec(raw)?.[1] ?? (comma ? '.' : ',');
  return `${value < 0 ? '−' : ''}${whole.replace(/\B(?=(?:\d{3})+$)/g, mark)}${rest && Number(rest) ? (comma ? ',' : '.') + rest : ''}`;
};

const SKIP = /\bmod\b|\b(?:log|ln|sin|cos|tan|sqrt)\b|\\sqrt|[\^²³√]/i, BREAKS = /\s\|\s|→|⇒|;|；|、|。/;

/** The wrong ones among the calculations that stand in a text: [{sum, right, wrong}], each once, in order. */
export function wrongSums(text) {
  const found = new Map();
  let code = false;
  // A calculation often goes on in the next line, which then starts with "=".
  for (const raw of text.slice(0, 200_000).replace(/(?<!\s)\s+(?=[=＝≈]\s?[\d$€£¥(])/g, ' ').split('\n')) {
    if (/^\s*(?:```|~~~)/.test(raw)) code = !code;
    if (code || !/[=＝≈≒]/.test(raw) || raw.length > 2000 || SKIP.test(raw)) continue;
    for (const line of plain(raw).split(BREAKS)) {
      const parts = read(line);
      for (const [at, equals] of parts.entries()) {
        if (equals.type !== 'equals') continue;
        let left = side(parts, at, -1), right = side(parts, at, 1);
        // "(97,380 yen = 1,130 yen × 86)", but not "Step 2 = 5 + 3"
        if (left?.length === 1 && right?.length > 1 && left[0].raw.length > 2 && [undefined, 'open'].includes(parts[at - 2]?.type)) [left, right] = [right, left];
        if (!left || !right || !left.some(p => p.type === 'operator' && !(p === left[0])) || !sameUnits(left, right)) continue;
        // "5 × 3 = 15 + 2 = 17" is how people write in passing: the first number after the sign counts too.
        const ends = [right, ...(right.length > 1 && right[0].type === 'number' ? [right.slice(0, 1)] : [])];
        const percent = right.length === 1 && right[0].percent; // 30 / 200 = 15%, and also 30 / 200 × 100 = 15%
        const results = READINGS.map(reading => {
          const result = work(left, reading), stated = work(right, reading), checks = ends.map(end => isWrong(result, work(end, reading), equals));
          let factor = 1;
          if (percent) {
            const shown = work([{...right[0], percent: false}], reading), scaled = {...result, value: result.value * 100};
            checks.splice(0, 1, isWrong(scaled, shown, equals), isWrong(result, shown, equals));
            if (Math.abs(scaled.value - shown.value) < Math.abs(result.value - shown.value)) factor = 100;
          }
          const far = Math.abs(Math.log(Math.abs(result.value * factor / (stated.value * (percent ? 100 : 1))))) || 0;
          return {reading, result, factor, far, wrong: checks[0] === null ? null : checks.every(Boolean), decimals: Math.max(result.decimals, stated.decimals)};
        }).filter(r => r.wrong !== null);
        if (!results.length || results.some(r => !r.wrong)) continue;
        // The likeliest reading is the one that makes the smallest mistake; then 1.500 rather means 1500 than one and a half.
        const {reading, result, factor, decimals} = results.toSorted((a, b) => Math.abs(a.far - b.far) > 1e-6 ? a.far - b.far : a.decimals - b.decimals)[0];
        const comma = reading === 'each' ? decimalComma([...right, ...left]) : reading === ',';
        const sum = line.slice(left[0].start, left.at(-1).end).replace(/\s+/g, ' ').trim();
        const value = written(result.value * factor, right[0], comma, result.divided || percent ? 2 : decimals) + (percent ? '%' : '');
        if (!found.has(sum)) found.set(sum, {sum, right: value, wrong: line.slice(right[0].start, right.at(-1).end).trim().replace(/(?<=[円元원]).*/, '')});
      }
    }
  }
  return [...found.values()];
}

/** Which decimal sign is meant, from everything said so far. Null when 1.500 may be 1500 or one and a half. */
function readingOf(numbers, said) {
  const thousands = sign => numbers.some(p => new RegExp(`^[1-9]\\d*\\${sign}\\d{3}$`).test(p.raw));
  const decimal = sign => new RegExp(`\\d\\${sign}\\d{1,2}(?!\\d)`).test(said);
  if (thousands(',')) return decimal(',') || thousands('.') ? null : '.';
  if (thousands('.')) return !decimal('.') && (decimal(',') || /€|\beuros?\b|\beur\b|\bkr\b|R\$/i.test(said)) ? ',' : null;
  const readings = ['.', ','].filter(reading => numbers.every(p => amount(p.raw, reading)));
  return readings.length === 2 && numbers.some(p => /[.,]/.test(p.raw)) ? null : readings[0] ?? null;
}

/**
 * For an answer that has just come to "50 + 30 =": the calculation as one line and its result, "80". Null when the text
 * does not end like that, or when the calculation could be read in two ways.
 */
export function resultFor(text, question = '') {
  if (!/[=＝](?:[ \u00a0]*\*\*)?[ \u00a0]*$/.test(text.slice(-200))) return null;
  // Only the last line, with the lines before it as long as each goes on with "=".
  const lines = text.slice(-2000).split('\n'), last = [lines.pop()];
  // "Cost = 340 x 1.15" and then "Cost =" is one calculation too.
  const name = line => line.match(/^([^=＝]*[^=＝\s])\s*[=＝]/)?.[1].replace(/^[\s*-]+|[\s*]+$/g, '');
  const again = /[=＝]/.test(last[0]) && !/\d/.test(last[0]) && name(last[0]), before = lines.findLast(line => line.trim());
  if (again && before && name(before) === again) last.splice(0, 1, before, '=');
  while (lines.length && /^\s*(?:[-*]\s+)?[=＝]/.test(last[0])) last.unshift(lines.pop());
  if ((text.match(/^[^\S\n]*(?:```|~~~)/gm)?.length ?? 0) % 2 || SKIP.test(last.join(' '))) return null;
  const parts = read(plain(last.join(' ')).split(BREAKS).at(-1));
  if (parts.at(-1)?.type !== 'equals') return null;
  const left = side(parts, parts.length - 1, -1);
  if (!left || !left.some(p => p.type === 'operator' && p !== left[0]) || !sameUnits(left, [])) return null;
  const numbers = left.filter(p => p.type === 'number'), reading = readingOf(numbers, `${question}\n${text}`);
  if (!reading) return null;
  const {value, decimals, divided} = work(left, reading);
  if (!Number.isFinite(value)) return null;
  const money = Math.abs(value) >= 1 && /[$€£]|\b(?:dollars?|euros?|pounds?|usd|eur|gbp)\b/i.test(last.join(' '));
  const most = divided || money ? 2 : 4, needed = [0, 1, 2, 3].find(d => Math.abs(value - Number(value.toFixed(d))) < 1e-9 * Math.max(1, Math.abs(value))) ?? most;
  const spaced = numbers.find(p => /\d[ \u00a0\u202f'’]\d{3}/.test(p.raw));
  const shown = written(value, spaced ?? {raw: ''}, reading === ',', needed === 1 && decimals === 2 ? 2 : Math.min(most, needed));
  // 1080 stays 1080 where the answer writes 1290 and not 1,290.
  const short = Math.abs(value) < 10_000 && !numbers.some(p => /\d[.,'’ \u00a0\u202f]\d{3}(?!\d)/.test(p.raw));
  const front = left.some(p => p.op === '/') ? '' : numbers.find(p => p.front)?.front ?? '';
  return {line: last.join(' '), result: `${front}${short ? shown.replace(/^(−?\d)[.,](?=\d{3})/, '$1') : shown}`};
}
