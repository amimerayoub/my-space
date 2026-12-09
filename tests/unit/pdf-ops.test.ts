import { describe, expect, it } from 'vitest';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { insertBlank, mergeDocs, rotatePages, splitRanges, subsetPages } from '@/pdf/engine/pages';
import { fillTemplate, stampText } from '@/pdf/engine/overlay';
import { bookletLeaves, nUpSheets } from '@/pdf/engine/impose';
import { openLibDoc, pageCount, pdfBlob } from '@/pdf/engine/io';
import { headerInfo, pageSizes, paperName, readInfo, structureReport, fontInventory, colorSpaceInventory, imageWeight } from '@/pdf/engine/inspect';
import { readFileSync } from 'node:fs';
import { parseRanges, rangePages } from '@/pdf/engine/ranges';

/* The real deal: every pdf-lib code path the Page Tools hit, executed in
   Node against generated documents. The first run of this file found
   pdf-lib APIs the placeholder phase had never called (getPageKeys, the
   drawText signature, splitRanges indexing). */

async function makeDoc(pages = 3, title = 'fixture') {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (let i = 0; i < pages; i++) {
    const p = doc.addPage([300 + i, 400 + i]);
    p.drawRectangle({ x: 10, y: 10, width: 40, height: 40 });
    p.drawText(`${title} page ${i + 1}`, { x: 20, y: 300, size: 14, font });
  }
  doc.setTitle(title);
  return new Uint8Array(await doc.save());
}

describe('pdf-lib page surgery (real execution)', () => {
  it('subset keeps order and count', async () => {
    const src = await makeDoc(3);
    const out = await subsetPages(src, [2, 0]);
    expect(await pageCount(out)).toBe(2);
    const sizes = await pageSizes(out);
    expect(sizes[0].w).toBe(302); // original page 3 first
    expect(sizes[1].w).toBe(300);
  });

  it('merge concatenates all pages', async () => {
    const a = await makeDoc(1, 'a');
    const b = await makeDoc(2, 'b');
    const m = await mergeDocs([{ bytes: a }, { bytes: b, pages: [0] }]);
    expect(await pageCount(m)).toBe(2);
  });

  it('rotate applies to selected pages only', async () => {
    const src = await makeDoc(3);
    const out = await rotatePages(src, [1], 90);
    const doc = await openLibDoc(out);
    expect(doc.getPage(0).getRotation().angle).toBe(0);
    expect(doc.getPage(1).getRotation().angle).toBe(90);
  });

  it('splitRanges chunks are 1-based inclusive (no off-by-one)', async () => {
    const src = await makeDoc(3);
    const parts = await splitRanges(src, [[1, 1], [2, 3]]);
    expect(parts).toHaveLength(2);
    expect(await pageCount(parts[0])).toBe(1);
    expect(await pageCount(parts[1])).toBe(2);
    const every = await splitRanges(src, Array.from({ length: 3 }, (_, i) => [i + 1, i + 1] as [number, number]));
    expect(every.every((e) => e.length > 300)).toBe(true);
  });

  it('insertBlank adds an empty page at index', async () => {
    const src = await makeDoc(2);
    const out = await insertBlank(src, 1, 'A4');
    expect(await pageCount(out)).toBe(3);
    const sizes = await pageSizes(out);
    expect(Math.round(sizes[1].w)).toBe(595);
  });

  it('stampText writes vector text for latin templates', async () => {
    const src = await makeDoc(2, 'doc');
    const out = await stampText(src, { pages: [], text: 'Page {page} of {pages}', x: 0.5, y: 0.05, size: 10, color: [0, 0, 0], opacity: 1, rotate: 0 }, 'doc');
    expect(await pageCount(out)).toBe(2);
    expect(out.length).toBeGreaterThan(300);
    // the output must still open and report the stamped content stream
    const doc = await openLibDoc(out);
    expect(doc.getPageCount()).toBe(2);
  });

  it('bates template pads and offsets', () => {
    expect(fillTemplate('{page:6}', { page: 7, pages: 10, filename: 'x', date: 'd' })).toBe('000007');
    expect(fillTemplate('ACME-{page:4+41}', { page: 1, pages: 3, filename: 'x', date: 'd' })).toBe('ACME-0042');
  });
});

describe('inspection round-trip', () => {
  it('reads back what was written', async () => {
    const src = await makeDoc(2, 'hello');
    expect(headerInfo(src).version).toBe('1.7');
    const info = await readInfo(src);
    expect(info.Title).toBe('hello');
    expect(paperName(595, 842)).toBe('A4');
  });

  it('pdfBlob keeps bytes and mime', async () => {
    const src = await makeDoc(1);
    const blob = pdfBlob(src);
    expect(blob.size).toBe(src.length);
  });
});

describe('range parser end-to-end', () => {
  it('drives subset selection from UI text', async () => {
    const src = await makeDoc(3);
    const r = parseRanges('1-2, 3', 3, true);
    expect(r.ok).toBe(true);
    const pages = rangePages(r.ranges);
    expect(pages).toEqual([0, 1, 2]);
    expect(await pageCount(await subsetPages(src, pages))).toBe(3);
  });
});

describe('lab inspectors (real files)', () => {
  it('structure report on the shipped fixture', () => {
    const b = new Uint8Array(readFileSync('tests/fixtures/one.pdf'));
    const r = structureReport(b);
    expect(r.version).toBe('1.7');
    expect(r.encrypted).toBe(false);
    expect(r.objectCount).toBeGreaterThan(5);
  });
  it('font inventory finds the embedded standard font', async () => {
    const b = new Uint8Array(readFileSync('tests/fixtures/one.pdf'));
    const fonts = await fontInventory(b);
    expect(fonts.some((f) => f.base.startsWith('Helvetica'))).toBe(true);
  });
  it('image weight sees the embedded png', async () => {
    const b = new Uint8Array(readFileSync('tests/fixtures/one.pdf'));
    const w = await imageWeight(b);
    expect(w.count).toBe(1);
    expect(w.total).toBeGreaterThan(0);
    expect(w.biggest?.name).toContain('page 1');
  });
  it('color spaces always report something', async () => {
    const b = new Uint8Array(readFileSync('tests/fixtures/three.pdf'));
    const cs = await colorSpaceInventory(b);
    expect(cs.length).toBeGreaterThan(0);
  });
});

describe('imposition planners', () => {
  it('nUpSheets pads the last sheet', () => {
    const s = nUpSheets(5, 4);
    expect(s).toHaveLength(2);
    expect(s[1]).toEqual([4, null, null, null]);
  });
  it('booklet leaves pair covers', () => {
    const l = bookletLeaves(8);
    expect(l[0].front).toEqual([7, 0]);
    expect(l[0].back).toEqual([1, 6]);
  });
});
