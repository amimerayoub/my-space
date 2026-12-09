import { loadPdfLib } from './loader';
import { openLibDoc } from './io';

/* ---------------------------------------------------------------------------
   Page-operation primitives on pdf-lib. Everything here is non-destructive:
   inputs are never mutated; each op returns a fresh document (or bytes) and
   the caller saves it. Order, counts and rotation are the invariants the unit
   tests pin down.
   ------------------------------------------------------------------------- */

/** Copy the given 0-based pages, in this exact order, into a new document.
   Covers extract, delete (via complement), reorder, duplicate, reverse and
   odd/even in one primitive. */
export async function subsetPages(srcBytes: Uint8Array, order: number[]): Promise<Uint8Array> {
  const { PDFDocument } = await loadPdfLib();
  const src = await openLibDoc(srcBytes);
  const out = await PDFDocument.create();
  const copied = await out.copyPages(src, order);
  copied.forEach((p: any) => out.addPage(p));
  const bytes = await out.save({ useObjectStreams: true });
  src.cleanup();
  return bytes;
}

/** Rotate a set of 0-based pages by a multiple of 90, in place on a copy. */
export async function rotatePages(srcBytes: Uint8Array, pages: number[], deg: number): Promise<Uint8Array> {
  const { degrees } = await loadPdfLib();
  const doc = await openLibDoc(srcBytes);
  const set = new Set(pages);
  for (const p of doc.getPages()) {
    if (!set.size || set.has(doc.getPageIndex(p))) {
      const cur = p.getRotation().angle as number;
      p.setRotation(degrees((((cur + deg) % 360) + 360) % 360));
    }
  }
  const bytes = await doc.save({ useObjectStreams: true });
  doc.cleanup();
  return bytes;
}

/** Concatenate documents in order; optional per-source page selection. */
export async function mergeDocs(
  items: { bytes: Uint8Array; pages?: number[] }[],
): Promise<Uint8Array> {
  const { PDFDocument } = await loadPdfLib();
  const out = await PDFDocument.create();
  for (const it of items) {
    const src = await openLibDoc(it.bytes);
    const idx = it.pages ?? src.getPageKeys().map((_: unknown, i: number) => i);
    const copied = await out.copyPages(src, idx as number[]);
    copied.forEach((p: any) => out.addPage(p));
    src.cleanup();
  }
  return out.save({ useObjectStreams: true });
}

/** Split into chunks of explicit ranges; returns one byte array per chunk. */
export async function splitRanges(srcBytes: Uint8Array, ranges: [number, number][]): Promise<Uint8Array[]> {
  const out: Uint8Array[] = [];
  for (const [from, to] of ranges) {
    const order: number[] = [];
    for (let p = from; p <= to; p++) order.push(p);
    out.push(await subsetPages(srcBytes, order));
  }
  return out;
}

/** Insert a blank page (pdf-lib page size name) at a 0-based index. */
export async function insertBlank(
  srcBytes: Uint8Array,
  at: number,
  sizeName = 'A4',
): Promise<Uint8Array> {
  const { PageSizes } = await loadPdfLib();
  const doc = await openLibDoc(srcBytes);
  const size = (PageSizes[sizeName as keyof typeof PageSizes] ?? PageSizes.A4) as readonly [number, number];
  doc.insertPage(at, doc.addEmptyPage(size[0], size[1]));
  const bytes = await doc.save({ useObjectStreams: true });
  doc.cleanup();
  return bytes;
}

/** Set the page CropBox (what viewers show) without touching MediaBox. */
export async function cropPages(
  srcBytes: Uint8Array,
  box: { x: number; y: number; w: number; h: number },
  pages: number[],
): Promise<Uint8Array> {
  const doc = await openLibDoc(srcBytes);
  const set = new Set(pages);
  for (let i = 0; i < doc.getPageCount(); i++) {
    if (set.size && !set.has(i)) continue;
    const p = doc.getPage(i);
    const { width, height } = p.getSize();
    const x2 = Math.min(width, box.x + box.w);
    const y2 = Math.min(height, box.y + box.h);
    p.setCropBox(box.x, box.y, x2 - box.x, y2 - box.y);
  }
  const bytes = await doc.save({ useObjectStreams: true });
  doc.cleanup();
  return bytes;
}

/** Scale every page onto a fixed target size (fit inside, centered). */
export async function resizePages(
  srcBytes: Uint8Array,
  target: readonly [number, number],
): Promise<Uint8Array> {
  const { PDFDocument } = await loadPdfLib();
  const src = await openLibDoc(srcBytes);
  const out = await PDFDocument.create();
  for (let i = 0; i < src.getPageCount(); i++) {
    const [copied] = await out.copyPages(src, [i]);
    const sp = src.getPage(i);
    const { width, height } = sp.getSize();
    const scale = Math.min(target[0] / width, target[1] / height);
    const np = out.addPage([target[0], target[1]]);
    copied.setSize(target[0] * scale, target[1] * scale);
    copied.setPosition((target[0] - target[0] * scale) / 2, (target[1] - target[1] * scale) / 2);
    np.drawPage(copied);
  }
  const bytes = await out.save({ useObjectStreams: true });
  src.cleanup();
  return bytes;
}

/** Wrap every page centered on a larger sheet with the given margins (pt). */
export async function addMargins(
  srcBytes: Uint8Array,
  marginPt: number,
): Promise<Uint8Array> {
  const { PDFDocument } = await loadPdfLib();
  const src = await openLibDoc(srcBytes);
  const out = await PDFDocument.create();
  for (let i = 0; i < src.getPageCount(); i++) {
    const [copied] = await out.copyPages(src, [i]);
    const { width, height } = src.getPage(i).getSize();
    const np = out.addPage([width + marginPt * 2, height + marginPt * 2]);
    copied.setPosition(marginPt, marginPt);
    np.drawPage(copied);
  }
  const bytes = await out.save({ useObjectStreams: true });
  src.cleanup();
  return bytes;
}
