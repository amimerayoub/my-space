import type { TextLayer } from '../model/types';

/* ---------------------------------------------------------------------------
   Canvas text layout with a per-style cache. Word segmentation uses
   Intl.Segmenter so Arabic/Thai and other script boundaries are correct;
   bidi runs are left to the browser's own fillText shaping (we set ctx.direction
   and never reverse runs by hand). Line boxes are cached by a hash of the
   layer's text-affecting fields + width.
 ------------------------------------------------------------------------- */

export interface LineBox {
  text: string;
  w: number;
  dir: 'ltr' | 'rtl';
}

export interface TextLayout {
  lines: LineBox[];
  lineH: number;
  h: number; // total laid-out height
  w: number; // max line width
  dir: 'ltr' | 'rtl';
  scale: number; // autoFit shrink factor (1 when off)
}

const measureCanvas = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(1, 1) : null;
const mctx = measureCanvas ? (measureCanvas.getContext('2d') as OffscreenCanvasRenderingContext2D | null) : null;

let seg: Intl.Segmenter | null = null;
function segments(text: string): string[] {
  if (!seg) seg = new Intl.Segmenter(undefined, { granularity: 'word' });
  return Array.from(seg.segment(text), (s) => s.segment);
}

export function fontOf(l: TextLayer, size: number): string {
  const r = l.runs[0];
  const fam = fontFamilies[r?.font ?? 'inter'] ?? r?.font ?? 'Inter, sans-serif';
  return `${r?.italic ? 'italic ' : ''}${r?.weight ?? 400} ${size}px ${fam}`;
}

/** Family stack alone (for SVG font-family attributes). */
export function fontFamilyStack(key: string): string {
  return fontFamilies[key] ?? key ?? 'Inter, sans-serif';
}

/** CSS families for bundled + uploaded fonts (manifest fills these in). */
export const fontFamilies: Record<string, string> = {};
export function registerFontFamily(key: string, css: string): void {
  fontFamilies[key] = css;
}

const scriptRe = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufeff]/;
export function textDir(l: TextLayer): 'ltr' | 'rtl' {
  if (l.dir !== 'auto') return l.dir;
  const t = l.runs.map((r) => r.text).join('');
  return scriptRe.test(t) ? 'rtl' : 'ltr';
}

function measure(text: string, font: string, ls: number): number {
  if (!mctx) return text.length * 8 + ls * text.length;
  mctx.font = font;
  return mctx.measureText(text).width + ls * Math.max(0, text.length - 1);
}

/** Content hash, deliberately NOT the layer id: two identical boxes share
    one layout. Width is quantized to 0.5 px to survive float jitter. */
function cacheKey(l: TextLayer, w: number): string {
  const r = l.runs[0];
  return [Math.round(w * 2) / 2, l.h, l.lh, l.ls, l.align, l.dir, l.vAlign, l.autoFit, r?.font, r?.size, r?.weight, r?.italic, l.runs.map((x) => x.text).join('\u0000')].join('|');
}

const layoutCache = new Map<string, { v: TextLayout; stamp: number }>();
let stamp = 0;
const LRU = 300;

export function layoutText(l: TextLayer, boxW: number): TextLayout {
  const key = cacheKey(l, boxW);
  const hit = layoutCache.get(key);
  if (hit) {
    hit.stamp = ++stamp;
    return hit.v;
  }
  const v = computeLayout(l, boxW);
  if (layoutCache.size >= LRU) {
    let oldestKey = '';
    let oldest = Infinity;
    for (const [k, e] of layoutCache) {
      if (e.stamp < oldest) {
        oldest = e.stamp;
        oldestKey = k;
      }
    }
    layoutCache.delete(oldestKey);
  }
  layoutCache.set(key, { v, stamp: ++stamp });
  return v;
}

function computeLayout(l: TextLayer, boxW: number): TextLayout {
  const dir = textDir(l);
  const full = l.runs.map((r) => r.text).join('\n');
  let size = l.runs[0]?.size ?? 16;
  let scale = 1;
  let lines: LineBox[] = [];
  for (let attempt = 0; attempt < 2; attempt++) {
    const font = fontOf(l, size);
    lines = wrap(full, font, l.ls, boxW, dir);
    const lineH = Math.round(size * l.lh);
    const totalH = lines.length * lineH;
    const maxW = Math.max(0, ...lines.map((x) => x.w));
    if (!l.autoFit || (totalH <= l.h && maxW <= boxW) || size < 6) {
      scale = l.autoFit ? Math.min(1, l.h / Math.max(1, totalH), boxW / Math.max(1, maxW)) : 1;
      return { lines, lineH, h: totalH, w: maxW, dir, scale: attempt === 0 ? 1 : scale };
    }
    size = Math.max(6, Math.floor(size * 0.9));
    scale = size / (l.runs[0]?.size ?? 16);
  }
  return { lines, lineH: Math.round(size * l.lh), h: lines.length * size * l.lh, w: Math.max(0, ...lines.map((x) => x.w)), dir, scale };
}

function wrap(text: string, font: string, ls: number, maxW: number, dir: 'ltr' | 'rtl'): LineBox[] {
  const out: LineBox[] = [];
  for (const para of text.split('\n')) {
    if (!para) {
      out.push({ text: '', w: 0, dir });
      continue;
    }
    const words = segments(para);
    let cur = '';
    for (const word of words) {
      const cand = cur + word;
      if (cur && measure(cand, font, ls) > maxW) {
        out.push({ text: cur.trimEnd(), w: measure(cur.trimEnd(), font, ls), dir });
        cur = word.startsWith(' ') ? word.trimStart() : word;
      } else {
        cur = cand;
      }
    }
    if (cur) out.push({ text: cur.trimEnd(), w: measure(cur.trimEnd(), font, ls), dir });
    else if (!out.length || para === '') out.push({ text: '', w: 0, dir });
  }
  return out;
}

/** Height a text layer wants (used for auto-grow when dragging box height). */
export function textNaturalHeight(l: TextLayer): number {
  return layoutText(l, l.w).h;
}

export function invalidateTextCache(layerId?: string): void {
  if (!layerId) layoutCache.clear();
  else for (const k of [...layoutCache.keys()]) if (k.startsWith(layerId + '|') || k.includes('|' + layerId + '|')) layoutCache.delete(k);
}
