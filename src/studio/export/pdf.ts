import type { Doc } from '../model/types';

/* ---------------------------------------------------------------------------
   PDF export = faithful raster of every page through the same renderer the
   editor uses (fonts/effects/RTL all handled once, correctly). pdf-lib stays
   lazy so the Studio shell chunk never pays for it. Target size honours the
   doc's physical page (96 doc px = 1 in => 72 pt/in), independent of dpi;
   dpi only scales the embedded bitmap.
 ------------------------------------------------------------------------- */

const PT_PER_PX = 72 / 96;

export interface PdfOptions {
  dpi?: number; // bitmap resolution, default min(doc.dpi, 200)
  pages?: number[]; // 1-based; default all
  lowResource?: boolean;
  onProgress?: (done: number, total: number) => void;
}

export async function exportPdf(doc: Doc, opts: PdfOptions = {}): Promise<Blob> {
  const [{ PDFDocument }, renderer] = await Promise.all([import('pdf-lib'), import('../render/renderer')]);
  const dpi = Math.max(72, Math.min(opts.dpi ?? Math.min(doc.size.dpi, 200), 300));
  const scale = dpi / 96;
  const pdf = await PDFDocument.create();
  const want = new Set((opts.pages ?? doc.pages.map((_, i) => i + 1)).map((n) => n - 1));
  const idxs = doc.pages.map((_, i) => i).filter((i) => want.has(i));
  for (let k = 0; k < idxs.length; k++) {
    const i = idxs[k]!;
    const page = doc.pages[i]!;
    await renderer.primeImages(page, Math.max(doc.size.w, doc.size.h) * scale, !!opts.lowResource);
    const c = document.createElement('canvas');
    c.width = Math.round(doc.size.w * scale);
    c.height = Math.round(doc.size.h * scale);
    const ctx = c.getContext('2d')!;
    renderer.paintPage(ctx, doc, page, { scale, tx: 0, ty: 0 }, { lowResource: !!opts.lowResource }, true, { w: c.width, h: c.height });
    const data = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/jpeg', 0.9));
    if (!data) throw new Error('canvas encode failed');
    const img = await pdf.embedJpg(await data.arrayBuffer());
    const p = pdf.addPage([doc.size.w * PT_PER_PX, doc.size.h * PT_PER_PX]);
    p.drawImage(img, { x: 0, y: 0, width: doc.size.w * PT_PER_PX, height: doc.size.h * PT_PER_PX });
    opts.onProgress?.(k + 1, idxs.length);
    // let the browser breathe between page rasterizations
    await new Promise((r) => setTimeout(r, 0));
  }
  return new Blob([await pdf.save()], { type: 'application/pdf' });
}
