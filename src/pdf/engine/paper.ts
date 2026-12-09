/* ---------------------------------------------------------------------------
   paper.ts: a tiny typesetter. Structured blocks in, vector PDF out via
   pdf-lib standard fonts. Latin text is drawn as real selectable text; any
   line the standard fonts cannot shape (Arabic, Cyrillic, CJK) is rasterized
   through a canvas instead, so nothing ever renders as garbage. Everything
   runs on the local machine; remote image references are ignored on purpose.
   ------------------------------------------------------------------------- */

import { loadPdfLib } from './loader';
import { needsCanvasText } from './overlay';

export type PaperBlock =
  | { t: 'head'; level: 1 | 2 | 3; text: string }
  | { t: 'p'; text: string }
  | { t: 'li'; text: string; depth: number }
  | { t: 'quote'; text: string }
  | { t: 'code'; lines: string[] }
  | { t: 'img'; bytes: Uint8Array; wPt: number }
  | { t: 'break' };

export interface PaperOpts {
  /** page size in points, default A4 portrait */
  w?: number;
  h?: number;
  margin?: number;
  /** point size of body text */
  size?: number;
}

const PXPT = 2; // raster lines at 2 px per point

export async function paperToPdf(blocks: PaperBlock[], opts: PaperOpts = {}): Promise<Uint8Array> {
  const { PDFDocument, StandardFonts, rgb } = await loadPdfLib();
  const W = opts.w ?? 595.28;
  const H = opts.h ?? 841.89;
  const M = opts.margin ?? 56;
  const BODY = opts.size ?? 11;
  const doc = await PDFDocument.create();
  doc.registerDefaultFonts?.();
  const helv = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const ital = await doc.embedFont(StandardFonts.HelveticaOblique);
  const mono = await doc.embedFont(StandardFonts.Courier);
  let page = doc.addPage([W, H]);
  let y = H - M;

  const need = (want: number) => {
    if (y - want < M) {
      page = doc.addPage([W, H]);
      y = H - M;
    }
  };
  const textWidth = (s: string, fnt: any, sz: number) => (needsCanvasText(s) ? s.length * sz * 0.52 : fnt.widthOfTextAtSize(s, sz));
  const draw = async (s: string, x: number, baseline: number, f: any, sz: number, color?: any) => {
    if (!s) return;
    const col = color ?? rgb(0.05, 0.06, 0.08);
    if (!needsCanvasText(s)) {
      page.drawText(s, { x, y: baseline, size: sz, font: f, color: col });
      return;
    }
    const { png, w, h } = shapedLine(s, sz, f === bold);
    const img = await doc.embedPng(png);
    page.drawImage(img, { x, y: baseline - sz * 0.28, width: w / PXPT, height: h / PXPT });
  };
  const wrap = (s: string, _fnt: any, sz: number, maxW: number): string[] => {
    const words = s.split(/\s+/).filter(Boolean);
    const lines: string[] = [];
    let cur = '';
    for (const w of words) {
      const cand = cur ? `${cur} ${w}` : w;
      if (textWidth(cand, helv, sz) > maxW && cur) {
        lines.push(cur);
        cur = w;
      } else cur = cand;
    }
    if (cur) lines.push(cur);
    return lines.length ? lines : [''];
  };

  for (const b of blocks) {
    if (b.t === 'break') {
      page = doc.addPage([W, H]);
      y = H - M;
      continue;
    }
    if (b.t === 'img') {
      let im: any;
      try {
        im = await (b.bytes[1] === 0x50 && b.bytes[2] === 0x4e && b.bytes[3] === 0x47 ? doc.embedPng(b.bytes) : doc.embedJpg(b.bytes));
      } catch {
        continue;
      }
      const dw = Math.min(b.wPt, W - 2 * M);
      const dh = (im.height / im.width) * dw;
      need(dh + 8);
      page.drawImage(im, { x: M, y: y - dh, width: dw, height: dh });
      y -= dh + 10;
      continue;
    }
    if (b.t === 'code') {
      const lh = BODY * 1.32;
      for (const ln of b.lines) {
        need(lh);
        page.drawRectangle({ x: M - 6, y: y - lh + 4, width: 3, height: lh - 4, color: rgb(0.75, 0.78, 0.82) });
        await draw(ln.slice(0, 110), M + 4, y - BODY, mono, BODY - 1);
        y -= lh;
      }
      y -= 4;
      continue;
    }
    const sz = b.t === 'head' ? (b.level === 1 ? 20 : b.level === 2 ? 15 : 12.5) : BODY;
    const f = b.t === 'head' ? bold : b.t === 'quote' ? ital : helv;
    const maxW = W - 2 * M - (b.t === 'li' ? 14 + b.depth * 12 : 0) - (b.t === 'quote' ? 16 : 0);
    const lh = sz * (b.t === 'head' ? 1.35 : 1.42);
    const lines = wrap(b.text.trim(), f, sz, maxW);
    if (b.t === 'head') y -= sz * 0.4;
    for (let i = 0; i < lines.length; i++) {
      need(lh);
      const x = M + (b.t === 'li' ? 14 + b.depth * 12 : 0) + (b.t === 'quote' ? 16 : 0);
      if (b.t === 'li' && i === 0) await draw('•', M + b.depth * 12, y - sz, helv, sz);
      if (b.t === 'quote' && i === 0) page.drawRectangle({ x: M, y: y - lh + 5, width: 3, height: lh * Math.min(lines.length, 1) + (lines.length - 1) * lh - 6, color: rgb(0.72, 0.75, 0.8) });
      await draw(lines[i], x, y - sz, f, sz);
      y -= lh;
    }
    y -= b.t === 'head' ? 6 : sz * 0.38;
  }
  const out = await doc.save({ useObjectStreams: true });
  return out;
}

/* Canvas-shaped line for scripts the standard fonts cannot build. */
function shapedLine(text: string, ptSize: number, boldface: boolean): { png: Uint8Array; w: number; h: number } {
  const px = Math.max(8, Math.round(ptSize * PXPT));
  const pad = Math.ceil(px * 0.3);
  const c = document.createElement('canvas');
  const g = c.getContext('2d')!;
  g.font = `${boldface ? '700' : '400'} ${px}px "Segoe UI", system-ui, sans-serif`;
  const w = Math.ceil(g.measureText(text).width) + pad * 2;
  const h = Math.ceil(px * 1.5);
  c.width = w;
  c.height = h;
  g.font = `${boldface ? '700' : '400'} ${px}px "Segoe UI", system-ui, sans-serif`;
  g.textBaseline = 'middle';
  g.direction = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc]/.test(text) ? 'rtl' : 'ltr';
  g.fillStyle = '#0d0f14';
  g.fillText(text, pad, h / 2);
  const bin = atob(c.toDataURL('image/png').split(',')[1]);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return { png: bytes, w, h };
}

/* ---------------------- naive block parsers -------------------------------- */

export function textToPaper(raw: string): PaperBlock[] {
  const paras = raw.replace(/\r\n?/g, '\n').split(/\n{2,}/);
  const out: PaperBlock[] = [];
  for (const p of paras) {
    const lines = p.split('\n').map((l) => l.trim()).filter(Boolean);
    if (!lines.length) continue;
    if (lines.length === 1 && lines[0].length <= 80 && /^(#|[A-Z][A-Za-z .,&'-]{3,79}[!.]?)$/.test(lines[0]) && out.length === 0) out.push({ t: 'head', level: 1, text: lines[0].replace(/^#\s*/, '') });
    else out.push({ t: 'p', text: lines.join(' ') });
  }
  return out.length ? out : [{ t: 'p', text: '' }];
}

export function markdownToPaper(md: string): PaperBlock[] {
  const out: PaperBlock[] = [];
  const lines = md.replace(/\r\n?/g, '\n').split('\n');
  let inCode: string[] | null = null;
  let para: string[] = [];
  const flush = () => {
    if (para.length) {
      out.push({ t: 'p', text: clean(para.join(' ')) });
      para = [];
    }
  };
  for (const ln of lines) {
    if (/^\s*```/.test(ln)) {
      flush();
      if (inCode) {
        out.push({ t: 'code', lines: inCode });
        inCode = null;
      } else inCode = [];
      continue;
    }
    if (inCode) {
      inCode.push(ln.replace(/\t/g, '  '));
      continue;
    }
    const head = ln.match(/^(#{1,3})\s+(.*)/);
    const li = ln.match(/^\s*([-*+]|\d+\.)\s+(.*)/);
    const q = ln.match(/^>\s?(.*)/);
    if (head) {
      flush();
      out.push({ t: 'head', level: head[1].length as 1 | 2 | 3, text: clean(head[2]) });
    } else if (li) {
      flush();
      out.push({ t: 'li', text: clean(li[2].replace(/^\d+\.\s*/, '')), depth: (ln.match(/^\s*/)![0] || '').length >= 2 ? 1 : 0 });
    } else if (q) {
      flush();
      out.push({ t: 'quote', text: clean(q[1]) });
    } else if (ln.trim()) para.push(ln.trim());
    else flush();
  }
  flush();
  if (inCode) out.push({ t: 'code', lines: inCode });
  return out.length ? out : [{ t: 'p', text: '' }];
}

function clean(s: string): string {
  return s.replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[*_`~]{1,3}(?=\S)|(?<=\S)[*_`~]{1,3}/g, '');
}

export function htmlToPaper(html: string): PaperBlock[] {
  const out: PaperBlock[] = [];
  try {
    const dom = new DOMParser().parseFromString(html, 'text/html');
    // strip dangerous nodes before reading anything
    for (const bad of dom.querySelectorAll('script,style,noscript,iframe,object,embed,form,link,meta')) bad.remove();
    const walk = (el: Element) => {
      const tag = el.tagName.toLowerCase();
      if (/^h[1-6]$/.test(tag)) {
        out.push({ t: 'head', level: tag === 'h1' ? 1 : tag === 'h2' ? 2 : 3, text: (el.textContent ?? '').trim().replace(/\s+/g, ' ') });
      } else if (tag === 'p' || tag === 'blockquote' || tag === 'li') {
        const text = (el.textContent ?? '').trim().replace(/\s+/g, ' ');
        if (text) out.push(tag === 'li' ? { t: 'li', text, depth: 0 } : tag === 'blockquote' ? { t: 'quote', text } : { t: 'p', text });
      } else if (tag === 'pre') {
        out.push({ t: 'code', lines: (el.textContent ?? '').replace(/\r\n?/g, '\n').split('\n').slice(0, 400) });
      } else if (tag === 'img') {
        const src = el.getAttribute('src') ?? '';
        if (src.startsWith('data:image/')) {
          const b64 = src.slice(src.indexOf(',') + 1);
          try {
            const bin = atob(b64);
            const bytes = new Uint8Array(bin.length);
            for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
            out.push({ t: 'img', bytes, wPt: Math.min(420, Number(el.getAttribute('width')) || 300) });
          } catch {
            /* ignore broken data uri */
          }
        }
      } else if (tag === 'br') {
        out.push({ t: 'p', text: '' });
      } else if (tag === 'hr') {
        out.push({ t: 'break' });
      } else if (['table', 'tbody', 'thead', 'tr', 'ul', 'ol', 'div', 'section', 'article', 'main', 'body', 'header', 'footer', 'aside', 'figure', 'dl', 'span', 'a'].includes(tag)) {
        for (const child of Array.from(el.children)) walk(child);
      } else if (!el.children.length) {
        // leaf with plain text
        const text = (el.textContent ?? '').trim().replace(/\s+/g, ' ');
        if (text) out.push({ t: 'p', text });
      }
    };
    for (const child of Array.from((dom.querySelector('body') ?? dom.documentElement).children)) walk(child);
    if (!out.length) {
      const text = (dom.body?.textContent ?? '').trim();
      if (text) out.push({ t: 'p', text: text.replace(/\s+/g, ' ') });
    }
  } catch {
    return [{ t: 'p', text: 'Could not read this HTML file.' }];
  }
  return out.length ? out : [{ t: 'p', text: '' }];
}
