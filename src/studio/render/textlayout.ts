import type { TextLayer } from '../model/types';

/* ---------------------------------------------------------------------------
   Canvas text layout with a per-style cache. Word segmentation uses
   Intl.Segmenter so Arabic/Thai and other script boundaries are correct;
   bidi is left to the browser's fillText shaping (ctx.direction, never
   hand-reversed). Lines are lists of styled FRAGMENTS (run-indexed) so
   bold/colour/size mid-paragraph survive layout and painting. A line's
   measurement is piecewise per run, so mixed sizes wrap honestly.
   Cached by content hash (NOT layer id): identical boxes share a layout.
 ------------------------------------------------------------------------- */

export interface Frag {
  text: string;
  run: number; // index into layer.runs
  w: number; // measured px (unscaled, base styles)
}

export interface LineBox {
  frags: Frag[];
  w: number; // max line width in px
  dir: 'ltr' | 'rtl';
}

export interface TextLayout {
  lines: LineBox[];
  lineH: number;
  h: number; // total laid-out height
  w: number; // widest line
  dir: 'ltr' | 'rtl';
  scale: number; // autoFit shrink factor (1 when off)
}

const measureCanvas = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(1, 1) : null;
const mctx = measureCanvas ? (measureCanvas.getContext('2d') as OffscreenCanvasRenderingContext2D | null) : null;

let seg: Intl.Segmenter | null = null;
function segments(text: string): { seg: string; pos: number }[] {
  if (!seg) seg = new Intl.Segmenter(undefined, { granularity: 'word' });
  return Array.from(seg.segment(text), (s) => ({ seg: s.segment, pos: s.index }));
}

/** CSS family stack for a chosen key (uploaded fonts register here). */
export function fontFamilyStack(key: string): string {
  return fontFamilies[key] ?? key ?? 'Inter, sans-serif';
}

export function fontOf(l: TextLayer, size: number, run = 0): string {
  const r = l.runs[run] ?? l.runs[0];
  return `${r?.italic ? 'italic ' : ''}${r?.weight ?? 400} ${size}px ${fontFamilyStack(r?.font ?? 'inter')}`;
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

function measureRaw(text: string, font: string, ls: number): number {
  if (!mctx) {
    // headless fallback: ~0.5em per char keeps relative widths honest
    const m = /(\d+(?:\.\d+)?)px/.exec(font);
    const size = m ? Number(m[1]) : 16;
    return text.length * size * 0.5 + ls * text.length;
  }
  mctx.font = font;
  return mctx.measureText(text).width + ls * Math.max(0, text.length - 1);
}

function flat(runs: TextLayer['runs']): { s: number; e: number }[] {
  let off = 0;
  return runs.map((r) => {
    const v = { s: off, e: off + r.text.length };
    off += r.text.length;
    return v;
  });
}

function runIndexOf(spans: { s: number; e: number }[], i: number): number {
  for (let k = 0; k < spans.length; k++) if (i >= spans[k]!.s && i < spans[k]!.e) return k;
  return 0;
}

/** Content hash, deliberately NOT the layer id. Width quantized to 0.5 px. */
function cacheKey(l: TextLayer, w: number): string {
  return [
    Math.round(w * 2) / 2,
    l.h,
    l.lh,
    l.ls,
    l.align,
    l.dir,
    l.vAlign,
    l.autoFit,
    l.runs.map((r) => `${r.text}\u0001${r.font}\u0002${r.size}\u0002${r.weight}\u0002${r.italic ? 1 : 0}\u0002${r.color}`).join('\u0000'),
  ].join('|');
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

interface Measurer {
  /** px width of text[from, to) with per-run styles */
  (from: number, to: number): number;
}

function makeMeasurer(l: TextLayer): { measure: Measurer; spans: { s: number; e: number }[] } {
  const full = l.runs.map((r) => r.text).join('');
  const spans = flat(l.runs);
  const measure: Measurer = (from, to) => {
    let total = 0;
    let i = Math.max(0, Math.min(full.length, from));
    const end = Math.max(i, Math.min(full.length, to));
    while (i < end) {
      const ri = runIndexOf(spans, i);
      const stop = Math.min(end, spans[ri]!.e);
      total += measureRaw(full.slice(i, stop), fontOf(l, Math.max(4, l.runs[ri]!.size), ri), l.ls);
      i = stop;
    }
    return total;
  };
  return { measure, spans };
}

function fragsFor(l: TextLayer, spans: { s: number; e: number }[], measure: Measurer, start: number, end: number): Frag[] {
  const full = l.runs.map((r) => r.text).join('');
  const out: Frag[] = [];
  let i = start;
  while (i < end) {
    const ri = runIndexOf(spans, i);
    const stop = Math.min(end, spans[ri]!.e);
    const text = full.slice(i, stop);
    out.push({ text, run: ri, w: measure(i, stop) });
    i = stop;
  }
  return out;
}

function computeLayout(l: TextLayer, boxW: number): TextLayout {
  const dir = textDir(l);
  const full = l.runs.map((r) => r.text).join('');
  const { measure, spans } = makeMeasurer(l);
  const lineH = Math.round(Math.max(4, l.runs[0]?.size ?? 16) * l.lh);
  const lines: LineBox[] = [];
  const emit = (start: number, end: number): void => {
    let e = end;
    while (e > start && /\s/.test(full[e - 1]!)) e--;
    const frags = fragsFor(l, spans, measure, start, e);
    lines.push({ frags, w: e > start ? measure(start, e) : 0, dir });
  };
  // greedy wrap on Intl word boundaries, hard break on \n
  let lineStart = 0;
  for (const para of full.split('\n')) {
    const base = lineStart;
    let cur = base;
    for (const w of segments(para)) {
      const wordEnd = base + w.pos + w.seg.length;
      if (w.pos > 0 && measure(base + w.pos, wordEnd) > 0) {
        // tentative: current line + this word
        const tentative = measure(cur, wordEnd);
        if (tentative > boxW && cur < base + w.pos) {
          emit(cur, base + w.pos);
          cur = base + w.pos;
        }
      }
    }
    emit(cur, base + para.length);
    lineStart = base + para.length + 1;
  }
  if (!lines.length) lines.push({ frags: [], w: 0, dir });
  const maxW = Math.max(0, ...lines.map((x) => x.w));
  let scale = 1;
  if (l.autoFit) {
    const totalH = lines.length * lineH;
    scale = Math.min(1, l.h / Math.max(1, totalH), boxW / Math.max(1, maxW));
  }
  return { lines, lineH, h: lines.length * lineH, w: maxW, dir, scale };
}

/** Height a text layer wants (used for auto-grow when editing). */
export function textNaturalHeight(l: TextLayer): number {
  return layoutText(l, l.w).h;
}

export function invalidateTextCache(layerId?: string): void {
  if (!layerId) layoutCache.clear();
  else for (const k of [...layoutCache.keys()]) if (k.includes(layerId)) layoutCache.delete(k);
}
