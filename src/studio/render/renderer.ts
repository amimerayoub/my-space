import type { Doc, Fill, Layer, Page, ShapeLayer, TextLayer, ImageLayer } from '../model/types';
import { layoutText, textDir, fontOf, type TextLayout } from './textlayout';
import { getProxy } from './imagecache';

/* ---------------------------------------------------------------------------
   Thin retained Canvas 2D renderer. One canvas, one view matrix; pan/zoom
   only changes the matrix, never re-lays-out layers. Layers paint
   back-to-front with AABB culling. Image proxies decode asynchronously: a
   cold layer draws a placeholder and requests one more frame (pending).

   quality: 'fast' during gestures (no shadows/outline strokes), 'full' after
   the idle timer. Everything here is synchronous; the only async work is
   getProxy, which self-heals via the pending flag.
 ------------------------------------------------------------------------- */

export interface View {
  scale: number;
  tx: number;
  ty: number;
}

export interface Hooks {
  lowResource: boolean;
}

export interface Item {
  l: Layer;
  ox: number;
  oy: number;
}

export function displayList(page: Page): Item[] {
  const out: Item[] = [];
  const walk = (layers: Layer[], ox: number, oy: number) => {
    for (const l of layers) {
      if (l.hidden) continue;
      out.push({ l, ox, oy });
      if (l.type === 'group') walk(l.children, ox + l.x, oy + l.y);
    }
  };
  walk(page.layers, 0, 0);
  return out;
}

export function layerAabb(l: Layer, ox: number, oy: number): { x: number; y: number; w: number; h: number } {
  if (!l.rotation) return { x: ox + l.x, y: oy + l.y, w: l.w, h: l.h };
  const rad = (l.rotation * Math.PI) / 180;
  const cx = ox + l.x + l.w / 2;
  const cy = oy + l.y + l.h / 2;
  const hw = Math.abs((l.w / 2) * Math.cos(rad)) + Math.abs((l.h / 2) * Math.sin(rad));
  const hh = Math.abs((l.w / 2) * Math.sin(rad)) + Math.abs((l.h / 2) * Math.cos(rad));
  return { x: cx - hw, y: cy - hh, w: hw * 2, h: hh * 2 };
}

function fillStyle(ctx: CanvasRenderingContext2D, f: Fill, w: number, h: number): string | CanvasGradient {
  switch (f.k) {
    case 'none':
      return 'rgba(0,0,0,0)';
    case 'solid':
      return f.c;
    case 'linear': {
      const a = ((f.a - 90) * Math.PI) / 180;
      const len = Math.abs(w * Math.cos(a)) + Math.abs(h * Math.sin(a));
      const g = ctx.createLinearGradient(w / 2 - (Math.cos(a) * len) / 2, h / 2 - (Math.sin(a) * len) / 2, w / 2 + (Math.cos(a) * len) / 2, h / 2 + (Math.sin(a) * len) / 2);
      f.s.forEach((c, i) => g.addColorStop(f.s.length === 1 ? 0 : i / (f.s.length - 1), c));
      return g;
    }
    case 'radial': {
      const g = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, Math.max(w, h) / 2);
      f.s.forEach((c, i) => g.addColorStop(f.s.length === 1 ? 0 : i / (f.s.length - 1), c));
      return g;
    }
    default:
      return 'rgba(0,0,0,0)';
  }
}

export function shapePath(ctx: CanvasRenderingContext2D, s: ShapeLayer): void {
  const { w, h } = s;
  ctx.beginPath();
  switch (s.path) {
    case 'rect': {
      const r = Math.min(s.radius, w / 2, h / 2);
      if (r > 0) roundRectPath(ctx, 0, 0, w, h, r);
      else ctx.rect(0, 0, w, h);
      break;
    }
    case 'ellipse':
      ctx.ellipse(w / 2, h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
      break;
    case 'triangle':
      ctx.moveTo(w / 2, 0);
      ctx.lineTo(w, h);
      ctx.lineTo(0, h);
      ctx.closePath();
      break;
    case 'diamond':
      ctx.moveTo(w / 2, 0);
      ctx.lineTo(w, h / 2);
      ctx.lineTo(w / 2, h);
      ctx.lineTo(0, h / 2);
      ctx.closePath();
      break;
    case 'line':
    case 'arrow':
      ctx.moveTo(0, h / 2);
      ctx.lineTo(w, h / 2);
      break;
    case 'star':
    case 'polygon': {
      const n = Math.max(3, s.sides);
      const steps = s.path === 'star' ? n * 2 : n;
      for (let i = 0; i < steps; i++) {
        const ang = (Math.PI * i) / n - Math.PI / 2;
        const rr = s.path === 'star' && i % 2 ? 0.42 : 1;
        const px = w / 2 + Math.cos(ang) * (w / 2) * rr;
        const py = h / 2 + Math.sin(ang) * (h / 2) * rr;
        if (i) ctx.lineTo(px, py);
        else ctx.moveTo(px, py);
      }
      ctx.closePath();
      break;
    }
    case 'heart':
      ctx.moveTo(w / 2, h * 0.9);
      ctx.bezierCurveTo(w * 1.1, h * 0.5, w * 0.85, 0, w / 2, h * 0.28);
      ctx.bezierCurveTo(w * 0.15, 0, -w * 0.1, h * 0.5, w / 2, h * 0.9);
      ctx.closePath();
      break;
  }
}

function roundRectPath(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function applyEffects(ctx: CanvasRenderingContext2D, l: Layer, full: boolean): void {
  if (!full) return;
  const sh = l.fx.find((f) => f.k === 'shadow') ?? l.fx.find((f) => f.k === 'glow');
  if (sh && sh.k === 'shadow') {
    ctx.shadowColor = sh.c;
    ctx.shadowBlur = sh.b;
    ctx.shadowOffsetX = sh.x;
    ctx.shadowOffsetY = sh.y;
  } else if (sh && sh.k === 'glow') {
    ctx.shadowColor = sh.c;
    ctx.shadowBlur = sh.b;
  }
}

function drawText(ctx: CanvasRenderingContext2D, l: TextLayer, lay: TextLayout, full: boolean): void {
  if (!l.runs.length) return;
  ctx.direction = lay.dir;
  ctx.textBaseline = 'alphabetic';
  const base = l.runs[0]!;
  const baseSize = Math.max(4, base.size * lay.scale);
  const lineH = lay.lineH * lay.scale;
  const totalH = lay.lines.length * lineH;
  let y = l.vAlign === 'middle' ? (l.h - totalH) / 2 + baseSize * 0.85 : l.vAlign === 'bottom' ? l.h - totalH + baseSize * 0.85 : baseSize * 0.85;
  const align = l.align === 'justify' ? 'left' : l.align;
  ctx.textAlign = 'left';
  const hl = l.fx.find((f) => f.k === 'highlight');
  const ol = l.fx.find((f) => f.k === 'outline');
  for (const line of lay.lines) {
    const lw = line.w * lay.scale;
    let x = align === 'center' ? (l.w - lw) / 2 : align === 'right' ? l.w - lw : lay.dir === 'rtl' ? l.w - lw : 0;
    for (const fr of line.frags) {
      const r = l.runs[fr.run] ?? base;
      const size = Math.max(4, r.size * lay.scale);
      const fw = fr.w * lay.scale;
      ctx.font = fontOf(l, size, fr.run);
      if (hl && hl.k === 'highlight') {
        ctx.save();
        ctx.fillStyle = hl.c;
        ctx.fillRect(x - hl.pad, y - size * 0.9, fw + hl.pad * 2, size * 1.15);
        ctx.restore();
      }
      if (r.grad && full) {
        const g = ctx.createLinearGradient(x, y - size, x + fw, y + size);
        g.addColorStop(0, r.grad.s[0] ?? r.color);
        g.addColorStop(1, r.grad.s[1] ?? r.color);
        ctx.fillStyle = g;
      } else ctx.fillStyle = r.color;
      if (ol && ol.k === 'outline' && full) {
        ctx.strokeStyle = ol.c;
        ctx.lineWidth = ol.w;
        ctx.lineJoin = 'round';
        ctx.strokeText(fr.text, x, y);
      }
      ctx.fillText(fr.text, x, y);
      if (r.underline || r.strike) {
        ctx.strokeStyle = r.color;
        ctx.lineWidth = Math.max(1, size / 14);
        ctx.beginPath();
        if (r.underline) {
          ctx.moveTo(x, y + size * 0.18);
          ctx.lineTo(x + fw, y + size * 0.18);
        }
        if (r.strike) {
          ctx.moveTo(x, y - size * 0.3);
          ctx.lineTo(x + fw, y - size * 0.3);
        }
        ctx.stroke();
      }
      x += fw;
    }
    y += lineH;
  }
}

interface ImgState {
  bmp: ImageBitmap | null;
}
const imgStates = new Map<string, ImgState>(); // layerId -> state

function adjFilter(a: ImageLayer['adj']): string {
  if (!a) return 'none';
  const parts: string[] = [];
  if (a.br != null && a.br !== 1) parts.push(`brightness(${a.br})`);
  if (a.co != null && a.co !== 1) parts.push(`contrast(${a.co})`);
  if (a.sa != null && a.sa !== 1) parts.push(`saturate(${a.sa})`);
  if (a.ga) parts.push(`grayscale(${a.ga})`);
  if (a.bl) parts.push(`blur(${a.bl}px)`);
  return parts.length ? parts.join(' ') : 'none';
}

function drawImage(ctx: CanvasRenderingContext2D, l: ImageLayer, hooks: Hooks, view: View): boolean {
  const st = imgStates.get(l.id);
  if (!st) {
    imgStates.set(l.id, { bmp: null });
    void getProxy(l.hash, Math.max(l.w, l.h) * Math.max(0.5, view.scale), hooks.lowResource).then((bmp) => {
      if (bmp) {
        const s = imgStates.get(l.id);
        if (s) s.bmp = bmp;
      }
    });
    paintPlaceholder(ctx, l);
    return true;
  }
  if (!st.bmp) {
    paintPlaceholder(ctx, l);
    return true;
  }
  if (l.radius > 0) {
    ctx.beginPath();
    roundRectPath(ctx, 0, 0, l.w, l.h, l.radius);
    ctx.clip();
  }
  ctx.save();
  const f = adjFilter(l.adj);
  if (f !== 'none' && 'filter' in ctx) ctx.filter = f;
  ctx.translate(l.flipX ? l.w : 0, l.flipY ? l.h : 0);
  ctx.scale(l.flipX ? -1 : 1, l.flipY ? -1 : 1);
  drawFit(ctx, st.bmp, l);
  ctx.restore();
  return false;
}

/** Source rectangle after normalized crop insets; pure + unit-tested. */
export function srcCrop(iw: number, ih: number, c?: ImageLayer['crop']): { x: number; y: number; w: number; h: number } {
  if (!c) return { x: 0, y: 0, w: iw, h: ih };
  const l = Math.max(0, Math.min(0.9, c.l));
  const t = Math.max(0, Math.min(0.9, c.t));
  const r = Math.max(0, Math.min(0.9, c.r));
  const b = Math.max(0, Math.min(0.9, c.b));
  return { x: Math.round(iw * l), y: Math.round(ih * t), w: Math.max(1, Math.round(iw * (1 - l - r))), h: Math.max(1, Math.round(ih * (1 - t - b))) };
}

function paintPlaceholder(ctx: CanvasRenderingContext2D, l: ImageLayer): void {
  ctx.fillStyle = 'rgba(128,128,128,0.18)';
  ctx.beginPath();
  if (l.radius > 0) roundRectPath(ctx, 0, 0, l.w, l.h, l.radius);
  else ctx.rect(0, 0, l.w, l.h);
  ctx.fill();
}

function drawFit(ctx: CanvasRenderingContext2D, bmp: ImageBitmap, l: ImageLayer): void {
  const src = srcCrop(bmp.width, bmp.height, l.crop);
  const ar = src.w / src.h;
  const bar = l.w / l.h;
  if (l.fit === 'stretch') {
    ctx.drawImage(bmp, src.x, src.y, src.w, src.h, 0, 0, l.w, l.h);
    return;
  }
  if (l.fit === 'fill') {
    let sw = src.w;
    let sh = src.h;
    if (ar > bar) sw = src.h * bar;
    else sh = src.w / bar;
    ctx.drawImage(bmp, src.x + (src.w - sw) / 2, src.y + (src.h - sh) / 2, sw, sh, 0, 0, l.w, l.h);
  } else {
    let dw = l.w;
    let dh = l.h;
    if (ar > bar) dh = l.w / ar;
    else dw = l.h * ar;
    ctx.drawImage(bmp, src.x, src.y, src.w, src.h, (l.w - dw) / 2, (l.h - dh) / 2, dw, dh);
  }
}

/** Draw one layer with its local transform already applied by the caller. */
export function drawLayer(ctx: CanvasRenderingContext2D, l: Layer, view: View, hooks: Hooks, full: boolean): boolean {
  if (l.type === 'group') return false;
  ctx.save();
  ctx.globalAlpha = l.opacity;
  if (l.blend !== 'normal') ctx.globalCompositeOperation = l.blend as GlobalCompositeOperation;
  applyEffects(ctx, l, full);
  let pending = false;
  if (l.type === 'shape') {
    shapePath(ctx, l);
    if (l.fill.k !== 'none') {
      ctx.fillStyle = l.fill.k === 'image' ? '#dddddd' : (fillStyle(ctx, l.fill, l.w, l.h) as string);
      ctx.fill();
    }
    if (l.stroke) {
      ctx.strokeStyle = l.stroke.c;
      ctx.lineWidth = l.stroke.w;
      ctx.stroke();
      if (l.path === 'arrow') {
        const s = l.stroke.w * 3 + 4;
        ctx.beginPath();
        ctx.moveTo(l.w, l.h / 2);
        ctx.lineTo(l.w - s, l.h / 2 - s / 2);
        ctx.moveTo(l.w, l.h / 2);
        ctx.lineTo(l.w - s, l.h / 2 + s / 2);
        ctx.stroke();
      }
    }
  } else if (l.type === 'text') {
    drawText(ctx, l, layoutText(l, l.w), full);
  } else if (l.type === 'image') {
    pending = drawImage(ctx, l, hooks, view);
  }
  ctx.restore();
  return pending;
}

/** Paint the page sheet + visible layers. True = async decode pending. */
export function paintPage(ctx: CanvasRenderingContext2D, doc: Doc, page: Page, view: View, hooks: Hooks, full: boolean, viewport: { w: number; h: number }): boolean {
  ctx.setTransform(view.scale, 0, 0, view.scale, view.tx, view.ty);
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.4)';
  ctx.shadowBlur = full ? 16 : 0;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, doc.size.w, doc.size.h);
  ctx.restore();
  if (page.bg.k !== 'none') {
    ctx.fillStyle = page.bg.k === 'image' ? '#e8e8e8' : (fillStyle(ctx, page.bg, doc.size.w, doc.size.h) as string);
    ctx.fillRect(0, 0, doc.size.w, doc.size.h);
  }
  const vx0 = -view.tx / view.scale;
  const vy0 = -view.ty / view.scale;
  const vw = viewport.w / view.scale;
  const vh = viewport.h / view.scale;
  let pending = false;
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, doc.size.w, doc.size.h);
  ctx.clip();
  for (const it of displayList(page)) {
    const bb = layerAabb(it.l, it.ox, it.oy);
    if (bb.x > vx0 + vw || bb.y > vy0 + vh || bb.x + bb.w < vx0 || bb.y + bb.h < vy0) continue;
    ctx.save();
    ctx.translate(it.ox + it.l.x + it.l.w / 2, it.oy + it.l.y + it.l.h / 2);
    if (it.l.rotation) ctx.rotate((it.l.rotation * Math.PI) / 180);
    ctx.translate(-it.l.w / 2, -it.l.h / 2);
    if (drawLayer(ctx, it.l, view, hooks, full)) pending = true;
    ctx.restore();
  }
  ctx.restore();
  return pending;
}

export function forgetLayerImage(id: string): void {
  imgStates.delete(id);
}

/** Await every image decode on a page so a following paintPage is
    deterministic (export paths must not ship placeholder rectangles). */
export async function primeImages(page: Page, side: number, lowResource: boolean): Promise<void> {
  const jobs: Promise<void>[] = [];
  const walk = (layers: Layer[]) => {
    for (const l of layers) {
      if (l.type === 'image') {
        jobs.push(
          getProxy(l.hash, side, lowResource).then((bmp) => {
            imgStates.set(l.id, { bmp });
          }),
        );
        continue;
      }
      if (l.type === 'group') walk(l.children);
    }
  };
  walk(page.layers);
  await Promise.all(jobs);
}

export function pageOf(doc: Doc, id: string): Page {
  return doc.pages.find((p) => p.id === id) ?? doc.pages[0]!;
}

export { textDir };
