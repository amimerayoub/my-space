import { fontStack } from './fontstore';
import type { TextLayer, TypeDoc } from './typestate';

/* Canvas text engine shared by stage preview and export. Everything is in
   document pixels; scale by whatever transform the caller set. */

export interface LayerRect {
  x: number;
  y: number;
  w: number;
  h: number;
  rot: number;
}

export interface DrawResult {
  rects: Map<string, LayerRect>;
}

function hexA(c: string, alpha: number): string {
  const m = /^#?([0-9a-f]{6})([0-9a-f]{2})?$/i.exec(c.trim());
  if (!m) return c;
  const n = parseInt(m[1], 16);
  const a = m[2] ? parseInt(m[2], 16) / 255 : alpha;
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

function fontOf(l: TextLayer, scale: number): string {
  return `${l.italic ? 'italic ' : ''}${l.weight} ${Math.max(1, Math.round(l.size * scale))}px ${fontStack(l.font)}`;
}

function lines(l: TextLayer): string[] {
  return (l.caps ? l.text.toUpperCase() : l.text).split('\n');
}

export function drawBackground(ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D, doc: TypeDoc, img: CanvasImageSource | null, iw: number, ih: number, scale: number) {
  const W = doc.w * scale;
  const H = doc.h * scale;
  const bg = doc.bg;
  ctx.save();
  if ((bg.kind === 'image' || bg.kind === 'gradient-image') && img) {
    const fit = bg.kind === 'image' ? bg.fit : 'cover';
    if (fit === 'contain') {
      ctx.fillStyle = bg.color;
      ctx.fillRect(0, 0, W, H);
      const f = Math.min(W / Math.max(1, iw), H / Math.max(1, ih));
      ctx.drawImage(img, (W - iw * f) / 2, (H - ih * f) / 2, iw * f, ih * f);
    } else {
      const f = Math.max(W / Math.max(1, iw), H / Math.max(1, ih));
      ctx.drawImage(img, (W - iw * f) / 2, (H - ih * f) / 2, iw * f, ih * f);
    }
    if (bg.kind === 'gradient-image' && bg.overlay > 0) {
      const g = gradOf(ctx, bg.color, bg.color2, bg.angle, W, H);
      ctx.globalAlpha = Math.min(0.95, bg.overlay / 100);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
      ctx.globalAlpha = 1;
    }
  } else if (bg.kind === 'gradient' || bg.kind === 'gradient-image') {
    ctx.fillStyle = gradOf(ctx, bg.color, bg.color2, bg.angle, W, H);
    ctx.fillRect(0, 0, W, H);
  } else {
    ctx.fillStyle = bg.color;
    ctx.fillRect(0, 0, W, H);
  }
  ctx.restore();
}

function gradOf(ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D, c1: string, c2: string, angleDeg: number, W: number, H: number) {
  const a = (angleDeg * Math.PI) / 180;
  const dx = (Math.cos(a) * W) / 2;
  const dy = (Math.sin(a) * H) / 2;
  const g = ctx.createLinearGradient(W / 2 - dx, H / 2 - dy, W / 2 + dx, H / 2 + dy);
  g.addColorStop(0, c1);
  g.addColorStop(1, c2);
  return g;
}

export function drawDoc(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  doc: TypeDoc,
  img: CanvasImageSource | null,
  scale: number,
  extra?: { selection?: string | null; drafts?: boolean },
): DrawResult {
  const rects = new Map<string, LayerRect>();
  drawBackground(ctx, doc, img, img ? ('width' in img ? (img as { width: number }).width : 0) : 0, img ? ('height' in img ? (img as { height: number }).height : 0) : 0, scale);
  ctx.textBaseline = 'top';
  for (const l of doc.layers) {
    if (l.hidden && !extra?.drafts) {
      rects.set(l.id, { x: l.x * doc.w * scale, y: l.y * doc.h * scale, w: 0, h: 0, rot: l.rot });
      continue;
    }
    const ls = lines(l);
    ctx.font = fontOf(l, scale);
    try {
      ctx.letterSpacing = `${Math.max(-2, l.tracking) * scale}px`;
    } catch {
      /* older engines: spacing ignored */
    }
    // direction + rtl ordering handled by C2D
    try {
      ctx.direction = l.rtl ? 'rtl' : 'ltr';
    } catch {
      /* noop */
    }
    const lh = Math.max(0.6, l.lineHeight) * l.size * scale;
    const widths = ls.map((t) => Math.max(1, ctx.measureText(t).width));
    const blockW = Math.max(...widths);
    const blockH = lh * (ls.length - 1) + l.size * scale * 1.05;
    const anchorX = l.x * doc.w * scale;
    const anchorY = l.y * doc.h * scale;
    // anchor = centre of the text block; align lays lines inside the block
    const px = anchorX;
    ctx.save();
    ctx.translate(px, anchorY);
    if (l.rot) ctx.rotate((l.rot * Math.PI) / 180);
    ctx.translate(-blockW / 2, -blockH / 2); // draw box-local
    ctx.globalAlpha = Math.max(0.02, l.opacity / 100);
    // effect presets: glow/neon/outline/drop/retro/emboss
    const size = l.size * scale;
    let strokeW = l.stroke.w * scale;
    let strokeColor = l.stroke.color;
    let shBlur = l.shadow.on ? l.shadow.blur * scale : 0;
    let shDy = l.shadow.on ? l.shadow.dy * scale : 0;
    let shColor = l.shadow.color;
    let retro = 0;
    switch (l.fx) {
      case 'glow': shBlur = Math.max(shBlur, size * 0.35); shDy = 0; shColor = l.color; break;
      case 'neon': shBlur = Math.max(shBlur, size * 0.3); shDy = 0; shColor = l.color; strokeW = Math.max(strokeW, size * 0.02); strokeColor = l.color; break;
      case 'outline': strokeW = Math.max(strokeW, size * 0.07); strokeColor = '#000000'; break;
      case 'drop': shBlur = 0; shDy = Math.max(shDy, size * 0.08); shColor = 'rgba(0,0,0,0.55)'; break;
      case 'retro': strokeW = Math.max(strokeW, size * 0.05); strokeColor = '#000000'; retro = Math.max(2, size * 0.06); break;
      case 'emboss': shBlur = Math.max(shBlur, 2); shDy = -Math.max(2, size * 0.03); shColor = 'rgba(255,255,255,0.7)'; break;
    }
    if (l.box.on) {
      const p = l.box.pad * scale;
      ctx.fillStyle = l.box.color;
      roundRect(ctx, -p, -p * 0.6, blockW + p * 2, blockH + p * 1.4, l.box.radius * scale);
      ctx.fill();
    }
    if (shBlur > 0 || shDy !== 0) {
      ctx.shadowColor = shColor;
      ctx.shadowBlur = shBlur;
      ctx.shadowOffsetY = shDy;
    }
    const fill = l.gOn
      ? (() => {
          const g = ctx.createLinearGradient(0, 0, 0, blockH);
          g.addColorStop(0, l.color);
          g.addColorStop(1, l.g2);
          return g;
        })()
      : l.color;
    let stroke = false;
    try {
      if (strokeW > 0 && 'strokeText' in ctx) {
        ctx.strokeStyle = strokeColor;
        ctx.lineWidth = strokeW;
        ctx.lineJoin = 'round';
        stroke = true;
      }
      for (let i = 0; i < ls.length; i++) {
        const ty = i * lh;
        ctx.textAlign = 'left';
        ctx.fillStyle = fill;
        const ax = l.align === 'center' ? (blockW - widths[i]) / 2 : l.align === 'left' ? 0 : blockW - widths[i];
        if (retro > 0) {
          ctx.shadowBlur = 0;
          ctx.fillStyle = 'rgba(0,0,0,0.5)';
          for (let d = retro; d >= 1; d -= Math.max(1, retro / 3)) ctx.fillText(ls[i], ax + d * 0.6, ty + d);
          ctx.fillStyle = fill;
        }
        if (stroke) ctx.strokeText(ls[i], ax, ty);
        ctx.fillText(ls[i], ax, ty);
      }
    } finally {
      ctx.shadowBlur = 0;
      ctx.shadowOffsetY = 0;
    }
    ctx.restore();
    ctx.globalAlpha = 1;
    ctx.letterSpacing = '0px';
    ctx.direction = 'inherit';
    rects.set(l.id, { x: px - blockW / 2, y: anchorY - blockH / 2, w: blockW, h: blockH, rot: l.rot });
    if (!extra?.drafts && extra?.selection === l.id) {
      ctx.save();
      ctx.translate(px, anchorY);
      ctx.rotate((l.rot * Math.PI) / 180);
      ctx.strokeStyle = '#58a6ff';
      ctx.lineWidth = Math.max(1.5, scale * 2);
      ctx.setLineDash([6 * scale, 4 * scale]);
      ctx.strokeRect(-blockW / 2 - 6 * scale, -blockH / 2 - 6 * scale, blockW + 12 * scale, blockH + 12 * scale);
      ctx.restore();
    }
  }
  void hexA;
  return { rects };
}

function roundRect(ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

/** point-in-rect hit test accounting for a small rotation angle. */
export function hitLayer(rects: Map<string, LayerRect>, idOrder: string[], px: number, py: number): string | null {
  for (let i = idOrder.length - 1; i >= 0; i--) {
    const r = rects.get(idOrder[i]);
    if (!r) continue;
    const cx = r.x + r.w / 2;
    const cy = r.y + r.h / 2;
    const rad = (-r.rot * Math.PI) / 180;
    const dx = px - cx;
    const dy = py - cy;
    const lx = cx + dx * Math.cos(rad) - dy * Math.sin(rad);
    const ly = cy + dx * Math.sin(rad) + dy * Math.cos(rad);
    if (lx >= r.x - 6 && lx <= r.x + r.w + 6 && ly >= r.y - 6 && ly <= r.y + r.h + 6) return idOrder[i];
  }
  return null;
}
