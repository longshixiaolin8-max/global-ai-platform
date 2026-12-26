// Text from PowerPoint files (.pptx), one page for each slide, so an answer can name the slide.
import {isOle, isZip, needsPassword, openZip, readXml, targetOf} from './office.mjs';

const MAX_SLIDES = 2000;
const MAX_CHART_ROWS = 1000, MAX_CHART_SERIES = 50; // the rest of a larger chart is left out

export const isSlides = (name, bytes) => /\.(?:pptx|pptm|ppsx|ppsm|potx|potm|ppt|pps)$/i.test(name ?? '') && (isZip(bytes) || isOle(bytes));

/** {pages: [text of each slide]} or {error: reason}. Never throws for a bad file. */
export function readSlides(bytes) {
  if (isOle(bytes)) return {error: needsPassword(bytes) ? 'slides_password' : 'slides_old_format'};
  try {
    const part = openZip(bytes);
    const main = targetOf(part('_rels/.rels'), 'officeDocument') ?? 'ppt/presentation.xml', presentation = part(main);
    if (!presentation) return {error: 'slides_unreadable'};
    const links = linksOf(part, main), order = [];
    readXml(presentation, {open(name, attribute) {
      const id = name === 'sldId' && attribute('\\w+:id'); // the list of sections repeats the slides without it
      if (id) order.push(links.get(id)?.path);
    }});
    if (order.length > MAX_SLIDES) return {error: 'slides_too_large'};
    const pages = order.map(path => {
      const slide = path && part(path);
      if (!slide) return '';
      const linked = [...linksOf(part, path).values()];
      const texts = [slideText(slide)];
      for (const {type, path} of linked) {
        if (type === 'diagramData') texts.push(slideText(part(path) ?? '')); // SmartArt
        if (type === 'chart') texts.push(chartText(part(path) ?? ''));
      }
      const notes = linked.find(l => l.type === 'notesSlide'), spoken = notes ? slideText(part(notes.path) ?? '', {notes: true}) : '';
      if (spoken) texts.push(`Speaker notes:\n${spoken}`);
      return texts.filter(Boolean).join('\n\n');
    });
    return pages.some(Boolean) ? {pages} : {error: 'slides_without_text'};
  } catch (error) {
    return {error: error.code === 'ERR_BUFFER_TOO_LARGE' ? 'slides_too_large' : 'slides_unreadable'};
  }
}

/** Id -> {type, path} of the parts that this part uses. */
function linksOf(part, path) {
  const folder = path.slice(0, path.lastIndexOf('/') + 1), links = new Map();
  readXml(part(`${folder}_rels/${path.slice(folder.length)}.rels`) ?? '', {open(name, attribute) {
    if (name !== 'Relationship' || attribute('TargetMode') === 'External') return;
    const target = new URL(attribute('Target') ?? '', `file:///${folder}`); // "../notesSlides/notesSlide1.xml"
    links.set(attribute('Id'), {type: attribute('Type')?.split('/').at(-1), path: decodeURIComponent(target.pathname.slice(1))});
  }});
  return links;
}

const SKIPPED = new Set(['Fallback', 'extLst']);
const REPEATED = new Set(['sldNum', 'dt', 'ftr', 'hdr', 'sldImg']); // the same on every slide

function slideText(xml, {notes = false} = {}) {
  const shapes = [];
  let skip = 0, shape = null, paragraph = null, inText = false, row = null, cell = null;
  const finish = () => {
    const text = shape.lines.join('\n').trim();
    if (text && !REPEATED.has(shape.kind) && (!notes || shape.kind === 'body'))
      shapes.push(/^(?:title|ctrTitle)$/.test(shape.kind) ? `# ${text.replace(/\s+/g, ' ')}` : text);
    shape = null;
  };
  readXml(xml, {
    open(name, attribute) {
      if (skip || SKIPPED.has(name)) { skip++; return; }
      switch (name) {
        case 'sp': case 'graphicFrame': case 'pt': case 'cxnSp': shape ??= {name, kind: null, lines: []}; break; // a "pt" inside "sp" is a corner
        case 'ph': if (shape) shape.kind = attribute('type') ?? 'body'; break;
        case 'p': if (shape) paragraph = {text: '', level: 0}; break;
        case 'pPr': if (paragraph) paragraph.level = Math.min(8, Number(attribute('lvl')) || 0); break;
        case 'br': if (paragraph) paragraph.text += '\n'; break;
        case 'tr': row = []; break;
        case 'tc': cell = []; break;
        case 't': inText = Boolean(paragraph); break;
      }
    },
    text(text) { if (inText && !skip) paragraph.text += text; },
    close(name) {
      if (skip) { skip--; return; }
      if (name === 't') inText = false;
      else if (name === 'p' && paragraph) {
        const text = paragraph.text.replace(/[ \t\v]+/g, ' ').trim();
        if (text) (cell ?? shape.lines).push(cell ? text : '  '.repeat(paragraph.level) + text);
        paragraph = null;
      } else if (name === 'tc') { row?.push(cell.join(' ').replace(/\s+/g, ' ')); cell = null; }
      else if (name === 'tr') { if (shape && row?.some(Boolean)) shape.lines.push(row.join('\t')); row = null; }
      else if (name === shape?.name) finish();
    },
  });
  // The title stands first, wherever it was drawn.
  return shapes.sort((a, b) => b.startsWith('# ') - a.startsWith('# ')).join('\n\n');
}

/** The title and the numbers of a chart as a table, from the copy of the data that the file keeps for drawing. */
function chartText(xml) {
  const series = [], open = [];
  let title = '', one = null, field = null, index = 0, format = '';
  readXml(xml, {
    open(name, attribute) {
      open.push(name);
      if (name === 'ser') series.push(one = {name: '', cat: [], val: []});
      else if (one && (name === 'tx' || name === 'cat' || name === 'val')) { field = name; format = ''; }
      else if (one && (name === 'xVal' || name === 'yVal')) { field = name === 'xVal' ? 'cat' : 'val'; format = ''; }
      else if (name === 'pt') index = Number(attribute('idx')) || 0;
    },
    text(text) {
      const inside = open.at(-1);
      if (inside === 't' && !one && open.includes('title') && !open.includes('plotArea')) title += text;
      else if (inside === 'formatCode' && field) format = text;
      else if (inside !== 'v' || !field) return;
      else if (field === 'tx') one.name += text;
      else if (index < MAX_CHART_ROWS) {
        const value = /%/.test(format) && text.trim() && Number.isFinite(Number(text)) ? `${Number((text * 100).toPrecision(12))}%` : text;
        one[field][index] = one[field][index] ? `${value} ${one[field][index]}` : value; // groups come after what they group
      }
    },
    close(name) {
      open.pop();
      if (name === 'ser') one = field = null;
      else if (['tx', 'cat', 'val', 'xVal', 'yVal'].includes(name)) field = null;
    },
  });
  if (!series.length) return '';
  series.splice(MAX_CHART_SERIES);
  const labels = series.find(s => s.cat.length)?.cat ?? [], rows = Math.max(...series.map(s => s.val.length));
  const table = [['', ...series.map(s => s.name)], ...Array.from({length: rows}, (_, i) => [labels[i] ?? '', ...series.map(s => s.val[i] ?? '')])];
  return [`Chart: ${title.trim()}`.trim(), ...table.map(cells => cells.map(c => c.replace(/\s+/g, ' ').trim()).join('\t'))].join('\n');
}
