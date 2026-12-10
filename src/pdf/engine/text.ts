/* ---------------------------------------------------------------------------
   Text extraction via pdf.js, in reading order with rough layout kept.
   ------------------------------------------------------------------------- */

import { getJsDoc } from './render';
import type { PdfDoc } from './types';

export interface TextBlock {
  /** 1-based page */
  page: number;
  /** top in PDF points */
  y: number;
  x: number;
  /** approximate height of the tallest item, for heading detection */
  h: number;
  text: string;
}

export async function extractPageBlocks(doc: PdfDoc, pageNo: number): Promise<TextBlock[]> {
  const js = await getJsDoc(doc);
  const page = await js.getPage(pageNo);
  try {
    const content = await page.getTextContent();
    const vp = page.getViewport({ scale: 1 });
    const out: TextBlock[] = [];
    for (const it of content.items) {
      if (!('str' in it) || !it.str.trim()) continue;
      // transform [a,b,c,d,e,f]: e/f translate, d ~ height on unrotated axes
      const tr = it.transform as number[];
      const h = Math.abs(tr[3]) || Math.abs(vp.height * 0.02);
      out.push({ page: pageNo, x: tr[4], y: vp.height - tr[5], h, text: it.str });
    }
    return out;
  } finally {
    page.cleanup();
  }
}

/** Whole document as plain text, form-feed between pages. */
export async function extractText(doc: PdfDoc, onProgress?: (done: number, total: number) => void): Promise<string> {
  const js = await getJsDoc(doc);
  const total = js.numPages as number;
  const parts: string[] = [];
  for (let n = 1; n <= total; n++) {
    const blocks = await extractPageBlocks(doc, n);
    blocks.sort((a, b) => a.y - b.y || a.x - b.x);
    let text = '';
    let lastY = -1e9;
    let lastH = 0;
    for (const b of blocks) {
      if (lastY > -1e9 && Math.abs(b.y - lastY) > Math.max(4, lastH * 0.6)) text += '\n';
      else if (text && !text.endsWith(' ') && !text.endsWith('\n') && !b.text.startsWith(' ')) text += ' ';
      text += b.text;
      lastY = b.y;
      lastH = b.h;
    }
    parts.push(text);
    onProgress?.(n, total);
  }
  return parts.join('\f');
}
