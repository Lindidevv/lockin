import { strFromU8, unzipSync } from 'fflate';
import { pageText, readableType, unescapeXml } from '../../shared/bring';
import { shrink } from './shrink';

/** What one file becomes: its words, then the pictures inside it. */
export interface Opened {
  parts: File[];
  /** What was left out, as a sentence. */
  note?: string;
}
type Zip = Record<string, Uint8Array>;

const PICTURES = 6;
/** Smaller ones are logos and lines. */
const PICTURE_BYTES = 8_000;
const PICTURE_TYPE: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp' };
const endingOf = (name: string) => name.split('.').pop()?.toLowerCase() ?? '';

const read = (zip: Zip, path: string) => (zip[path] ? strFromU8(zip[path]) : '');
const row = (cells: string[]) => `| ${cells.map((c) => c.trim().replace(/\s*\n\s*/g, ' ')).join(' | ')} |`;
const attr = (tag: string, name: string) => unescapeXml(tag.match(new RegExp(`(?:^|\\s)${name}="([^"]*)"`))?.[1] ?? '');

interface Names {
  para: RegExp;
  /** Tags whose text counts. Null when all text does. */
  text: RegExp | null;
  row: string;
  cell: string;
  /** How deep a heading a paragraph is, from the tags that open it. */
  heading: (tag: string, attrs: string) => number;
}

/** Word, PowerPoint and OpenDocument all keep paragraphs and tables, only under other names. */
function paragraphs(xml: string, names: Names): string {
  const out: string[] = [];
  let line = '';
  let level = 0;
  let on = names.text === null;
  let cells: string[] | null = null;
  let cell: string[] | null = null;
  const end = () => {
    const text = line.trim();
    if (text) (cell ?? out).push(cell || !level ? text : `${'#'.repeat(Math.min(level, 6))} ${text}`);
    line = '';
    level = 0;
  };
  for (const [, close, tag, attrs, words] of xml.replace(/<\?[\s\S]*?\?>|<!--[\s\S]*?-->|<mc:Fallback>[\s\S]*?<\/mc:Fallback>/g, '').matchAll(/<(\/?)([\w:-]+)([^>]*)>|([^<]+)/g)) {
    if (words !== undefined) {
      if (on) line += unescapeXml(words);
      continue;
    }
    const alone = attrs.endsWith('/');
    if (names.text?.test(tag)) on = !close && !alone;
    else if (/^(w|a|text):(tab|s)$/.test(tag)) line += ' ';
    else if (/^(w|a):br$|^text:line-break$/.test(tag)) line += '\n';
    else if (tag === names.row) {
      if (!close) cells = [];
      else if (cells) {
        if (cells.some(Boolean)) out.push(row(cells));
        cells = null;
      }
    } else if (tag === names.cell) {
      if (alone) cells?.push(...Array<string>(Math.min(Number(attr(attrs, 'table:number-columns-repeated')) || 1, 50)).fill(''));
      else if (!close) cell = [];
      else if (cell) {
        cells?.push(cell.join(' '));
        cell = null;
      }
    }
    if (!close) level = names.heading(tag, attrs) || level;
    if (close && names.para.test(tag)) end();
  }
  end();
  // The rows of one table stay together.
  return out.reduce((all, part, i) => all + (i === 0 ? '' : part.startsWith('| ') && out[i - 1].startsWith('| ') ? '\n' : '\n\n') + part, '');
}

const WORD: Names = {
  para: /^w:p$/,
  text: /^[wm]:t$/,
  row: 'w:tr',
  cell: 'w:tc',
  heading: (tag, attrs) => {
    if (tag !== 'w:pStyle') return 0;
    const style = attr(attrs, 'w:val');
    return /^title$/i.test(style) ? 1 : Number(style.match(/^heading\s?(\d)/i)?.[1] ?? 0);
  },
};
const SLIDE: Names = { para: /^a:p$/, text: /^[am]:t$/, row: 'a:tr', cell: 'a:tc', heading: () => 0 };
const OPEN: Names = { para: /^text:[ph]$/, text: null, row: 'table:table-row', cell: 'table:table-cell', heading: (tag, attrs) => (tag === 'text:h' ? Number(attr(attrs, 'text:outline-level')) || 1 : 0) };

const tags = (xml: string, name: string) => [...xml.matchAll(new RegExp(`<(?:\\w+:)?${name}\\s([^>]*)>`, 'g'))].map((m) => m[1]);
/** Joins a path to the file that mentions it. */
const beside = (from: string, target: string) => decodeURIComponent(new URL(target, `https://x/${from}`).pathname.slice(1));
/** The parts one part of an Office file points at, by their id. */
function links(zip: Zip, from: string): Map<string, string> {
  const cut = from.lastIndexOf('/') + 1;
  return new Map(tags(read(zip, `${from.slice(0, cut)}_rels/${from.slice(cut)}.rels`), 'Relationship').map((r) => [attr(r, 'Id'), beside(from, attr(r, 'Target'))]));
}

const wordText = (zip: Zip) => ['document', 'footnotes', 'endnotes'].map((n) => paragraphs(read(zip, `word/${n}.xml`), WORD)).filter(Boolean).join('\n\n');

function slidesText(zip: Zip): string {
  const at = links(zip, 'ppt/presentation.xml');
  return tags(read(zip, 'ppt/presentation.xml'), 'sldId')
    .map((s, i) => {
      const path = at.get(attr(s, 'r:id')) ?? '';
      const notes = [...links(zip, path).values()].find((l) => l.includes('/notesSlides/'));
      const said = notes ? paragraphs(read(zip, notes), SLIDE).replace(/\n*^\d+$/gm, '').trim() : '';
      const shown = paragraphs(read(zip, path), SLIDE);
      return shown || said ? `## Slide ${i + 1}\n\n${shown}${said && `\n\nSpeaker notes: ${said}`}` : '';
    })
    .filter(Boolean)
    .join('\n\n');
}

const textIn = (xml: string) => unescapeXml([...xml.replace(/<rPh[\s\S]*?<\/rPh>/g, '').matchAll(/<t(?:\s[^>]*)?>([^<]*)<\/t>/g)].map((m) => m[1]).join(''));
const column = (ref: string) => [...ref.replace(/\d/g, '')].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;

function sheetsText(zip: Zip): string {
  const shared = [...read(zip, 'xl/sharedStrings.xml').matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => textIn(m[1]));
  const at = links(zip, 'xl/workbook.xml');
  return tags(read(zip, 'xl/workbook.xml'), 'sheet')
    .map((s) => {
      const rows = [...read(zip, at.get(attr(s, 'r:id')) ?? '').matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)].map(([, inside]) => {
        const cells: string[] = [];
        for (const [, attrs, body = ''] of inside.matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
          const value = unescapeXml(body.match(/<v>([^<]*)<\/v>/)?.[1] ?? '');
          const col = column(attr(attrs, 'r'));
          if (col < 0 || col > 200) continue;
          while (cells.length < col) cells.push('');
          cells[col] = attr(attrs, 't') === 's' ? (shared[Number(value)] ?? '') : attr(attrs, 't') === 'inlineStr' ? textIn(body) : value;
        }
        return cells.some(Boolean) ? row(cells) : '';
      });
      const filled = rows.filter(Boolean);
      return filled.length > 0 ? `## ${attr(s, 'name')}\n\n${filled.join('\n')}` : '';
    })
    .filter(Boolean)
    .join('\n\n');
}

function bookText(zip: Zip): string {
  const home = attr(tags(read(zip, 'META-INF/container.xml'), 'rootfile')[0] ?? '', 'full-path');
  const opf = read(zip, home);
  const at = new Map(tags(opf, 'item').map((i) => [attr(i, 'id'), beside(home, attr(i, 'href'))]));
  return tags(opf, 'itemref')
    .map((r) => pageText(read(zip, at.get(attr(r, 'idref')) ?? ''), Infinity).text)
    .filter(Boolean)
    .join('\n\n');
}

const HIDDEN = /^(fonttbl|colortbl|stylesheet|info|pict|header|footer|themedata|listtable|listoverridetable|object)$/;
function rtfText(rtf: string): string {
  let out = '';
  let hidden = false;
  /** Characters that follow a \u for readers that do not know it. */
  let skip = 0;
  const groups: boolean[] = [];
  const latin = new TextDecoder('windows-1252');
  for (const [all, hex, word, num, symbol] of rtf.matchAll(/\\'([\da-f]{2})|\\([a-z]+)(-?\d+)? ?|\\([^a-z])|[{}]|[^\\{}]/gi)) {
    if (all === '{') groups.push(hidden);
    else if (all === '}') hidden = groups.pop() ?? false;
    else if (symbol === '*' || HIDDEN.test(word ?? '')) hidden = true;
    else if (hidden) continue;
    else if (word === 'u') {
      out += String.fromCharCode((Number(num) + 65536) % 65536);
      skip = 1;
    } else if (word) out += /^(par|line|row|sect|page)$/.test(word) ? '\n' : /^(tab|cell)$/.test(word) ? '\t' : '';
    else if (skip > 0 && !/[\r\n]/.test(all)) skip--;
    else if (hex) out += latin.decode(new Uint8Array([parseInt(hex, 16)]));
    else if (symbol) out += /[\\{}]/.test(symbol) ? symbol : symbol === '~' ? ' ' : '';
    else if (!/[\r\n]/.test(all)) out += all;
  }
  return out.trim();
}

const joined = (s: unknown) => (Array.isArray(s) ? s.join('') : typeof s === 'string' ? s : '');
function notebookText(json: string): string {
  const { cells = [] } = JSON.parse(json) as { cells?: { cell_type?: string; source?: unknown; outputs?: { text?: unknown; data?: Record<string, unknown> }[] }[] };
  return cells
    .map((c) => {
      if (c.cell_type !== 'code') return joined(c.source);
      const result = c.outputs?.map((o) => joined(o.text) || joined(o.data?.['text/plain'])).join('').trim();
      return `\`\`\`\n${joined(c.source)}\n\`\`\`${result ? `\n\nIt prints:\n\n${result}` : ''}`;
    })
    .filter(Boolean)
    .join('\n\n');
}

/** The words of a file that is text, whatever it is called. Null when it is not. */
function plainText(bytes: Uint8Array, name: string): string | null {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes);
  if (bytes.subarray(0, 8_000).includes(0)) return null;
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    // Older programs write text in this way. Only trusted when the name says it is text.
    return /^(txt|md|markdown|csv|tsv|srt|html?|xml|tex)$/.test(endingOf(name)) ? new TextDecoder('windows-1252').decode(bytes) : null;
  }
}

const ZIPPED: Record<string, (zip: Zip) => string> = {
  docx: wordText, docm: wordText, dotx: wordText,
  pptx: slidesText, pptm: slidesText, ppsx: slidesText,
  xlsx: sheetsText, xlsm: sheetsText,
  odt: (z) => paragraphs(read(z, 'content.xml'), OPEN), odp: (z) => paragraphs(read(z, 'content.xml'), OPEN), ods: (z) => paragraphs(read(z, 'content.xml'), OPEN),
  epub: bookText,
};
const NEWER: Record<string, string> = { doc: 'Word', dot: 'Word', xls: 'Excel', ppt: 'PowerPoint', pps: 'PowerPoint' };

/** Turns any file into what the AI can read. Says what to do instead when it cannot. */
export async function openUp(file: File): Promise<Opened> {
  const { name } = file;
  const ending = endingOf(name);
  const kind = readableType(file);
  if (kind && !kind.startsWith('text/')) return { parts: [file] };

  if (file.type.startsWith('image/') && !file.type.includes('svg')) {
    const photo = await shrink(file, true);
    if (photo.type === 'image/jpeg') return { parts: [photo] };
    throw new Error(`${name} is a kind of picture this browser cannot open. Save it as a JPEG or PNG.`);
  }
  if (/^(pages|numbers|key)$/.test(ending)) throw new Error(`${name} only opens in Apple's own apps. Export it there as a PDF, then add that.`);
  if (/^(zip|rar|7z|tar|gz)$/.test(ending)) throw new Error(`${name} is a packed folder. Unpack it and add the files inside.`);

  const bytes = new Uint8Array(await file.arrayBuffer());
  const asText = (text: string) => new File([text], name, { type: 'text/markdown' });
  if (bytes[0] === 0xd0 && bytes[1] === 0xcf && bytes[2] === 0x11 && bytes[3] === 0xe0) {
    if (ZIPPED[ending]) throw new Error(`${name} is locked with a password. Remove the password, then add it again.`);
    throw new Error(`${name} is in an old ${NEWER[ending] ?? 'Office'} format. Open it and save it as ${ending === 'xls' ? '.xlsx' : ending.startsWith('pp') ? '.pptx' : '.docx'} or PDF, then add that.`);
  }

  let text: string | null;
  const pictures: File[] = [];
  let found = 0;
  try {
    if (ZIPPED[ending]) {
      const zip = unzipSync(bytes, { filter: (f) => /\.(xml|rels|opf|x?html?)$/i.test(f.name) || (PICTURE_TYPE[endingOf(f.name)] !== undefined && f.originalSize >= PICTURE_BYTES && ending !== 'epub') });
      text = ZIPPED[ending](zip);
      const inside = Object.keys(zip).filter((n) => PICTURE_TYPE[endingOf(n)] && !/thumbnail/i.test(n)).sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
      found = inside.length;
      for (const path of inside.slice(0, PICTURES)) pictures.push(new File([zip[path] as BlobPart], `${name}, picture ${pictures.length + 1}`, { type: PICTURE_TYPE[endingOf(path)] }));
    } else {
      text = plainText(bytes, name);
      if (text !== null && text.startsWith('{\\rtf')) text = rtfText(text);
      else if (text !== null && ending === 'ipynb') text = notebookText(text);
      else if (text !== null && /^x?html?$/.test(ending)) text = pageText(text, Infinity).text;
    }
  } catch {
    throw new Error(`${name} could not be opened. It may be damaged. Save it again, or as a PDF.`);
  }
  if (text === null) throw new Error(`${name} is not something to read. Save it as a PDF or a picture if it has something to learn in it.`);
  const parts = [...(text.trim() ? [asText(text)] : []), ...pictures];
  if (parts.length === 0) throw new Error(`There is nothing to read in ${name}.`);
  return { parts, note: found > PICTURES ? `Only ${PICTURES} of the ${found} pictures in ${name} were read.` : undefined };
}
