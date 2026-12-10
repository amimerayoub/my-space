/* ---------------------------------------------------------------------------
   pdf.js rasterization layer. One PDFDocumentProxy per workspace doc, reused
   across previews and exports, destroyed when the doc is replaced. All calls
   render one page at a time on the main thread; pdf.js keeps its parsing in
   its own worker. Hidden tabs pause nothing extra here: renders are only ever
   triggered by user actions.
   ------------------------------------------------------------------------- */

import { loadPdfJs } from './loader';
import { docBytes } from './io';
import type { PdfDoc } from './types';

const cache = new WeakMap<PdfDoc, Promise<any>>();
let proxyEverMade = false;

/** The pdf.js proxy for a workspace doc (created once, cached by doc identity). */
export function getJsDoc(doc: PdfDoc): Promise<any> {
  let p = cache.get(doc);
  if (!p) {
    p = (async () => {
      const lib = await loadPdfJs();
      const bytes = await docBytes(doc);
      return lib.getDocument({ data: bytes.slice(), isEvalSupported: false }).promise;
    })();
    proxyEverMade = true;
    cache.set(doc, p);
    p.catch(() => cache.delete(doc));
  }
  return p;
}

export function pdfJsReady(): boolean {
  return proxyEverMade;
}

/** Render one page (1-based) to an offscreen canvas at the given DPI. */
export async function renderPage(doc: PdfDoc, pageNo: number, dpi = 96): Promise<HTMLCanvasElement> {
  const js = await getJsDoc(doc);
  const page = await js.getPage(pageNo);
  try {
    const vp0 = page.getViewport({ scale: 1 });
    const scale = Math.max(0.1, dpi / 72);
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.floor(vp0.width * scale));
    c.height = Math.max(1, Math.floor(vp0.height * scale));
    await page.render({ canvasContext: c.getContext('2d')!, viewport: page.getViewport({ scale }) }).promise;
    return c;
  } finally {
    page.cleanup();
  }
}

/** Small grayscale-ish thumbnail data URL for grids. */
export async function pageThumb(doc: PdfDoc, pageNo: number, maxSide = 110): Promise<string> {
  const js = await getJsDoc(doc);
  const page = await js.getPage(pageNo);
  try {
    const vp0 = page.getViewport({ scale: 1 });
    const scale = maxSide / Math.max(vp0.width, vp0.height);
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.floor(vp0.width * scale));
    c.height = Math.max(1, Math.floor(vp0.height * scale));
    await page.render({ canvasContext: c.getContext('2d')!, viewport: page.getViewport({ scale }) }).promise;
    return c.toDataURL('image/png');
  } finally {
    page.cleanup();
  }
}

/** Render a page straight to an encoded image Blob (exports). */export async function renderPageBlob(doc: PdfDoc, pageNo: number, type: 'image/png' | 'image/jpeg' | 'image/webp', dpi: number, quality = 0.92): Promise<{ blob: Blob; w: number; h: number }> {
  const c = await renderPage(doc, pageNo, dpi);
  const blob = await new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('encode failed'))), type, quality));
  const out = { blob, w: c.width, h: c.height };
  c.width = c.height = 0;
  return out;
}

/** Canvas -> Blob for encoding paths that already have a canvas. */
export async function canvasBlob(c: HTMLCanvasElement, type = 'image/png', quality = 0.92): Promise<Blob> {
  return new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('encode failed'))), type, quality));
}

/** Pixel diff of two rendered pages: returns changed fraction 0..1. */
export async function diffPages(a: PdfDoc, b: PdfDoc, pageNo: number, dpi = 96): Promise<{ fraction: number; canvas: HTMLCanvasElement }> {
  const ca = await renderPage(a, pageNo, dpi);
  const cb = await renderPage(b, Math.min(pageNo, a.pages ?? pageNo), dpi);
  const w = Math.max(ca.width, cb.width);
  const h = Math.max(ca.height, cb.height);
  const out = document.createElement('canvas');
  out.width = w;
  out.height = h;
  const g = out.getContext('2d')!;
  g.fillStyle = '#fff';
  g.fillRect(0, 0, w, h);
  g.drawImage(ca, 0, 0);
  const da = g.getImageData(0, 0, w, h).data;
  g.drawImage(cb, 0, 0);
  const db = g.getImageData(0, 0, w, h).data;
  let changed = 0;
  for (let i = 0; i < da.length; i += 16) {
    const d = Math.abs(da[i] - db[i]) * 3 + Math.abs(da[i + 1] - db[i + 1]) * 3 + Math.abs(da[i + 2] - db[i + 2]) * 3;
    if (d > 90) {
      changed += 1;
      g.fillStyle = 'rgba(255,60,60,0.55)';
      g.fillRect((i / 4) % w, Math.floor(i / 4 / w), 4, 4);
    }
  }
  ca.width = ca.height = cb.width = cb.height = 0;
  return { fraction: changed / (da.length / 16), canvas: out };
}

/** Make sure doc.pages is filled without a second parse. */
export async function ensurePageCount(doc: PdfDoc): Promise<number> {
  if (doc.pages == null) {
    const js = await getJsDoc(doc);
    doc.pages = js.numPages as number;
  }
  return doc.pages;
}
