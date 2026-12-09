import { loadPdfLib, loadFontkit } from './loader';
import { openLibDoc } from './io';

/* ---------------------------------------------------------------------------
   Overlay drawing: stamps text or images on top of existing pages. It never
   rewrites the original content stream; it appends a layer. That is stated in
   the UI, and it is the honest scope of what runs locally.

   Latin text uses pdf-lib's standard fonts. For scripts pdf-lib cannot shape
   (Arabic and other complex text), the browser shapes the string on a canvas
   and the result is embedded as a transparent image at the same spot, so RTL
   and ligatures come out right.
   ------------------------------------------------------------------------- */

export interface Stamp {
  /** 1-based page indices; empty = every page */
  pages: number[];
  /** template with {page} {pages} {filename} {date} */
  text: string;
  /** normalized position on the page (0..1) */
  x: number;
  y: number;
  size: number;
  color: [number, number, number];
  opacity: number;
  rotate: number;
  /** skip the first page (title exception for numbering) */
  skipFirst?: boolean;
}

export function fillTemplate(t: string, v: { page: number; pages: number; filename: string; date: string }): string {
  return t
    .replace(/\{page(?::(\d+))?(?:\+(\d+))?\}/g, (_m, pad, off) => String(v.page + (off ? Number(off) : 0)).padStart(pad ? Number(pad) : 0, '0'))
    .replaceAll('{pages}', String(v.pages))
    .replaceAll('{filename}', v.filename)
    .replaceAll('{date}', v.date);
}

/** True when the string holds characters the standard fonts cannot shape. */
export function needsCanvasText(text: string): boolean {
  return !/^[\x20-\x7E\xa0-\u024f\u20ac\u2022\u2013\u2014]*$/.test(text);
}

/** True when the text contains a Hebrew/Arabic strong run: shape it on canvas. */
export function isRtlText(text: string): boolean {
  return /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc]/.test(text);
}

function shapedPng(text: string, color: [number, number, number], size: number, bold: boolean): { png: Uint8Array; w: number; h: number } {
  const pad = Math.ceil(size * 0.4);
  const c = document.createElement('canvas');
  const ctx = c.getContext('2d')!;
  ctx.font = `${bold ? '600' : '400'} ${size}px "Segoe UI", system-ui, sans-serif`;
  const w = Math.ceil(ctx.measureText(text).width) + pad * 2;
  const h = Math.ceil(size * 1.6) + pad * 2;
  c.width = w;
  c.height = h;
  ctx.font = `${bold ? '600' : '400'} ${size}px "Segoe UI", system-ui, sans-serif`;
  ctx.textBaseline = 'middle';
  ctx.direction = isRtlText(text) ? 'rtl' : 'ltr';
  const [r, g, b] = color.map((v) => Math.round(v * 255));
  ctx.fillStyle = `rgba(${r},${g},${b},1)`;
  ctx.fillText(text, pad, h / 2);
  return { png: dataUrlBytes(c.toDataURL('image/png')), w, h };
}

function dataUrlBytes(url: string): Uint8Array {
  const b64 = url.split(',')[1] ?? '';
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** Apply one stamp to every selected page of the document. */
export async function stampText(srcBytes: Uint8Array, s: Stamp, filename: string): Promise<Uint8Array> {
  const { StandardFonts, rgb, degrees } = await loadPdfLib();
  const doc = await openLibDoc(srcBytes);
  const total = doc.getPageCount();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const dateStr = new Date().toISOString().slice(0, 10);
  const targets = s.pages.length ? new Set(s.pages.map((p) => p - 1)) : null;

  for (let i = 0; i < total; i++) {
    if (targets && !targets.has(i)) continue;
    if (s.skipFirst && i === 0) continue;
    const text = fillTemplate(s.text, { page: i + 1, pages: total, filename, date: dateStr });
    if (!text) continue;
    const page = doc.getPage(i);
    const { width, height } = page.getSize();
    const cx = s.x * width;
    const cy = s.y * height;
    const color = rgb(s.color[0], s.color[1], s.color[2]);
    if (needsCanvasText(text)) {
      const { png, w, h } = shapedPng(text, s.color, s.size, false);
      const img = await doc.embedPng(png);
      page.drawImage(img, {
        x: cx - w / 2,
        y: cy - h / 2,
        width: w,
        height: h,
        opacity: s.opacity,
        rotate: degrees(s.rotate),
      });
    } else {
      const tw = font.widthOfTextAtSize(text, s.size);
      page.drawText(text, {
        x: cx - tw / 2,
        y: cy - s.size / 2,
        size: s.size,
        font,
        color,
        opacity: s.opacity,
        rotate: degrees(s.rotate),
      });
    }
  }
  const bytes = await doc.save({ useObjectStreams: true });
  return bytes;
}

/** Diagonal watermark: one rotated stamp across the middle of the page. */
export function watermarkStamp(text: string, size = 48, opacity = 0.18): Stamp {
  return { pages: [], text, x: 0.5, y: 0.5, size, color: [0.45, 0.45, 0.5], opacity, rotate: 45 };
}

/** Embed a custom TTF/OTF subset font (fontkit arrives only when used). */
export async function embedCustomFont(doc: any, bytes: Uint8Array): Promise<any> {
  const fontkit = await loadFontkit();
  return doc.embedFont(bytes, { fontkit });
}
