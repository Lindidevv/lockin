import { strToU8, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { openUp } from '../src/client/lib/documents';

const zip = (name: string, files: Record<string, string | Uint8Array>) =>
  new File([zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, typeof v === 'string' ? strToU8(v) : v]))) as BlobPart], name);
const words = async (file: File) => {
  const { parts } = await openUp(file);
  return parts[0].text();
};
const p = (text: string, style = '') => `<w:p>${style && `<w:pPr><w:pStyle w:val="${style}"/></w:pPr>`}<w:r><w:t xml:space="preserve">${text}</w:t></w:r></w:p>`;

describe('opening documents', () => {
  it('reads a Word file: headings, split words, tables, formulas and footnotes', async () => {
    const file = zip('essay.docx', {
      'word/document.xml': `<w:document><w:body>${p('Cells &amp; life', 'Heading1')}<w:p><w:r><w:t>Mito</w:t></w:r><w:r><w:t>sis</w:t></w:r><w:del><w:r><w:delText>gone</w:delText></w:r></w:del></w:p>
        <w:tbl><w:tr><w:tc>${p('Phase')}</w:tc><w:tc>${p('What')}</w:tc></w:tr></w:tbl><w:p><m:oMath><m:r><m:t>a+b</m:t></m:r></m:oMath></w:p></w:body></w:document>`,
      'word/footnotes.xml': `<w:footnotes><w:footnote>${p('From 1882')}</w:footnote></w:footnotes>`,
    });
    const text = await words(file);
    expect(text).toContain('# Cells & life');
    expect(text).toContain('Mitosis');
    expect(text).toContain('| Phase | What |');
    expect(text).toContain('a+b');
    expect(text).toContain('From 1882');
    expect(text).not.toContain('gone');
    const { parts } = await openUp(file);
    expect(parts[0]).toMatchObject({ name: 'essay.docx', type: 'text/markdown' });
  });

  it('takes the pictures out of a document, and says when some were left', async () => {
    const media = Object.fromEntries(Array.from({ length: 8 }, (_, i) => [`word/media/image${i + 1}.png`, new Uint8Array(9_000).fill(i + 1)]));
    const { parts, note } = await openUp(zip('lab.docx', { 'word/document.xml': p('See the drawing'), 'word/media/dot.png': new Uint8Array(50), ...media }));
    expect(parts.slice(1).map((f) => f.type)).toEqual(Array(6).fill('image/png'));
    expect(note).toContain('6 of the 8 pictures');
  });

  it('reads slides in the order they are shown, with the speaker notes', async () => {
    const slide = (t: string) => `<p:sld><a:p><a:r><a:t>${t}</a:t></a:r></a:p></p:sld>`;
    const text = await words(
      zip('talk.pptx', {
        'ppt/presentation.xml': '<p:sldIdLst><p:sldId id="256" r:id="rId2"/><p:sldId id="257" r:id="rId1"/></p:sldIdLst>',
        'ppt/_rels/presentation.xml.rels': '<Relationship Id="rId1" Target="slides/slide1.xml"/><Relationship Target="slides/slide2.xml" Id="rId2"/>',
        'ppt/slides/slide1.xml': slide('Shown last'),
        'ppt/slides/slide2.xml': slide('Shown first'),
        'ppt/slides/_rels/slide2.xml.rels': '<Relationship Id="rId1" Target="../notesSlides/notesSlide1.xml"/>',
        'ppt/notesSlides/notesSlide1.xml': slide('Say this out loud'),
      }),
    );
    expect(text.indexOf('Shown first')).toBeLessThan(text.indexOf('Say this out loud'));
    expect(text.indexOf('Say this out loud')).toBeLessThan(text.indexOf('Shown last'));
  });

  it('reads a spreadsheet with every value under its own column', async () => {
    const text = await words(
      zip('data.xlsx', {
        'xl/workbook.xml': '<sheets><sheet name="Results" sheetId="1" r:id="rId1"/></sheets>',
        'xl/_rels/workbook.xml.rels': '<Relationship Id="rId1" Target="worksheets/sheet1.xml"/>',
        'xl/sharedStrings.xml': '<sst><si><t>Year</t></si><si><r><t>GD</t></r><r><t>P</t></r></si></sst>',
        'xl/worksheets/sheet1.xml': '<sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1" t="s"><v>1</v></c></row><row r="2"><c r="A2"/><c r="B2"><v>7</v></c><c r="C2"><v>42</v></c></row></sheetData>',
      }),
    );
    expect(text).toContain('## Results');
    expect(text).toContain('| Year |  | GDP |');
    expect(text).toContain('|  | 7 | 42 |');
  });

  it('reads OpenDocument, e-books, RTF and notebooks', async () => {
    expect(await words(zip('a.odt', { 'content.xml': '<text:h text:outline-level="2">Osmosis</text:h><text:p>Water <text:span>moves</text:span></text:p>' }))).toBe('## Osmosis\n\nWater moves');
    const book = await words(
      zip('b.epub', {
        'META-INF/container.xml': '<rootfile full-path="OEBPS/book.opf"/>',
        'OEBPS/book.opf': '<item id="b" href="two.xhtml"/><item id="a" href="one.xhtml"/><itemref idref="a"/><itemref idref="b"/>',
        'OEBPS/one.xhtml': '<p>Chapter one</p>',
        'OEBPS/two.xhtml': '<p>Chapter two</p>',
      }),
    );
    expect(book).toBe('Chapter one\n\nChapter two');
    expect(await words(new File(['{\\rtf1\\ansi{\\fonttbl{\\f0 Arial;}}{\\*\\generator Word;}Caf\\\'e9 \\u235?sht\\par Next\\tab x}'], 'c.rtf'))).toBe('Café ësht\nNext\tx');
    const cells = { cells: [{ cell_type: 'markdown', source: ['# Loops'] }, { cell_type: 'code', source: 'print(1)', outputs: [{ text: ['1\n'] }, { data: { 'image/png': 'AAAA' } }] }] };
    const notebook = await words(new File([JSON.stringify(cells)], 'd.ipynb'));
    expect(notebook).toContain('# Loops');
    expect(notebook).toContain('print(1)');
    expect(notebook).not.toContain('AAAA');
  });

  it('reads any other file that turns out to be text, and leaves alone what Gemini reads itself', async () => {
    expect(await words(new File(['fn main() {}'], 'main.rs'))).toBe('fn main() {}');
    expect(await words(new File([new Uint8Array([0x43, 0x61, 0x66, 0xe9])], 'old.txt'))).toBe('Café');
    const pdf = new File(['%PDF'], 'x.pdf', { type: 'application/pdf' });
    expect((await openUp(pdf)).parts).toEqual([pdf]);
    const talk = new File([new Uint8Array(9)], 'lecture.m4a', { type: 'audio/x-m4a' });
    expect((await openUp(talk)).parts).toEqual([talk]);
  });

  it('says what to do about a file it cannot open', async () => {
    const old = new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0, 0]);
    await expect(openUp(new File([old], 'a.doc'))).rejects.toThrow(/old.*\.docx/);
    await expect(openUp(new File([old], 'a.docx'))).rejects.toThrow(/password/);
    await expect(openUp(zip('a.pages', { 'Index/Document.iwa': 'x' }))).rejects.toThrow(/PDF/);
    await expect(openUp(zip('a.zip', { 'x.txt': 'x' }))).rejects.toThrow(/files inside/);
    await expect(openUp(new File([new Uint8Array([0, 1, 2, 255])], 'a.exe'))).rejects.toThrow(/a\.exe/);
    await expect(openUp(zip('empty.docx', { 'word/document.xml': '<w:p/>' }))).rejects.toThrow(/nothing to read/);
    await expect(openUp(new File(['not a zip'], 'broken.docx'))).rejects.toThrow(/broken\.docx/);
  });
});
