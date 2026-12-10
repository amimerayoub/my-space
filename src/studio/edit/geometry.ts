import type { Layer, Page } from '../model/types';
import { displayList, layerAabb, type View, type Item } from '../render/renderer';

/* ---------------------------------------------------------------------------
   Selection, hit-testing, transform handles and snapping. Pure geometry so
   the unit tests never need a canvas.
 ------------------------------------------------------------------------- */

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export function toDoc(view: View, sx: number, sy: number): { x: number; y: number } {
  return { x: (sx - view.tx) / view.scale, y: (sy - view.ty) / view.scale };
}

/** Topmost visible layer at a doc point (reverse z-order). */
export function hitTest(page: Page, dx: number, dy: number): Item | null {
  const items = displayList(page);
  for (let i = items.length - 1; i >= 0; i--) {
    const it = items[i]!;
    if (it.l.locked) continue;
    if (it.l.type === 'group') continue;
    const bb = layerAabb(it.l, it.ox, it.oy);
    if (dx >= bb.x && dx <= bb.x + bb.w && dy >= bb.y && dy <= bb.y + bb.h) {
      if (!it.l.rotation) return it;
      // rotated: un-rotate the point around the layer center
      const cx = it.ox + it.l.x + it.l.w / 2;
      const cy = it.oy + it.l.y + it.l.h / 2;
      const rad = (-it.l.rotation * Math.PI) / 180;
      const px = cx + (dx - cx) * Math.cos(rad) - (dy - cy) * Math.sin(rad);
      const py = cy + (dx - cx) * Math.sin(rad) + (dy - cy) * Math.cos(rad);
      if (px >= it.ox + it.l.x && px <= it.ox + it.l.x + it.l.w && py >= it.oy + it.l.y && py <= it.oy + it.l.y + it.l.h) return it;
    }
  }
  return null;
}

export type HandleId = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w' | 'rot';

export function handlesFor(bb: Box, scale: number): { id: HandleId; x: number; y: number }[] {
  const { x, y, w, h } = bb;
  const pad = 9 / scale; // constant screen size
  void pad;
  return [
    { id: 'nw', x, y },
    { id: 'n', x: x + w / 2, y },
    { id: 'ne', x: x + w, y },
    { id: 'e', x: x + w, y: y + h / 2 },
    { id: 'se', x: x + w, y: y + h },
    { id: 's', x: x + w / 2, y: y + h },
    { id: 'sw', x, y: y + h },
    { id: 'w', x, y: y + h / 2 },
    { id: 'rot', x: x + w / 2, y: y - 24 / scale },
  ];
}

export function pickHandle(bb: Box, scale: number, dx: number, dy: number): HandleId | null {
  const r = 10 / scale;
  for (const h of handlesFor(bb, scale)) {
    if (Math.abs(dx - h.x) <= r && Math.abs(dy - h.y) <= r) return h.id;
  }
  return null;
}

export interface SnapResult {
  x: number;
  y: number;
  guides: { axis: 'h' | 'v'; pos: number }[];
}

/** Snap a moving box against page edges/centers, guides and other layers. */
export function snapBox(
  box: Box,
  opts: { page: { w: number; h: number }; others: Box[]; guides: number[][]; tol: number; disabled: boolean },
): SnapResult {
  const guides: { axis: 'h' | 'v'; pos: number }[] = [];
  if (opts.disabled) return { x: box.x, y: box.y, guides };
  let { x, y } = box;
  let bestX: number | null = null;
  let bestY: number | null = null;
  let bestDx = opts.tol + 1;
  let bestDy = opts.tol + 1;
  const tryX = (target: number, guide: boolean) => {
    const d = Math.abs(x - target);
    if (d <= opts.tol && d < bestDx) {
      bestDx = d;
      bestX = target;
      if (guide) guides.push({ axis: 'v', pos: target });
    }
    const d2 = Math.abs(x + box.w - target);
    if (d2 <= opts.tol && d2 < bestDx) {
      bestDx = d2;
      bestX = target - box.w;
      if (guide) guides.push({ axis: 'v', pos: target });
    }
    const c = x + box.w / 2;
    const d3 = Math.abs(c - target);
    if (d3 <= opts.tol && d3 < bestDx) {
      bestDx = d3;
      bestX = target - box.w / 2;
      if (guide) guides.push({ axis: 'v', pos: target });
    }
  };
  const tryY = (target: number, guide: boolean) => {
    const d = Math.abs(y - target);
    if (d <= opts.tol && d < bestDy) {
      bestDy = d;
      bestY = target;
      if (guide) guides.push({ axis: 'h', pos: target });
    }
    const d2 = Math.abs(y + box.h - target);
    if (d2 <= opts.tol && d2 < bestDy) {
      bestDy = d2;
      bestY = target - box.h;
      if (guide) guides.push({ axis: 'h', pos: target });
    }
    const c = y + box.h / 2;
    const d3 = Math.abs(c - target);
    if (d3 <= opts.tol && d3 < bestDy) {
      bestDy = d3;
      bestY = target - box.h / 2;
      if (guide) guides.push({ axis: 'h', pos: target });
    }
  };
  tryX(0, true);
  tryX(opts.page.w, true);
  tryX(opts.page.w / 2, true);
  tryY(0, true);
  tryY(opts.page.h, true);
  tryY(opts.page.h / 2, true);
  for (const g of opts.guides[0] ?? []) tryX(g, true);
  for (const g of opts.guides[1] ?? []) tryY(g, true);
  for (const o of opts.others) {
    tryX(o.x, false);
    tryX(o.x + o.w, false);
    tryX(o.x + o.w / 2, false);
    tryY(o.y, false);
    tryY(o.y + o.h, false);
    tryY(o.y + o.h / 2, false);
  }
  if (bestX !== null) x = bestX;
  if (bestY !== null) y = bestY;
  return { x, y, guides };
}

/** Resize math: anchor opposite handle, keep aspect with shift. */
export function resizeBox(start: Box, handle: HandleId, dx: number, dy: number, keepAspect: boolean): Box {
  let { x, y, w, h } = start;
  const right = start.x + start.w;
  const bottom = start.y + start.h;
  if (handle.includes('w')) {
    x = Math.min(start.x + dx, right - 4);
    w = right - x;
  }
  if (handle.includes('e')) w = Math.max(4, start.w + dx);
  if (handle === 'n' || handle === 'nw' || handle === 'ne') {
    y = Math.min(start.y + dy, bottom - 4);
    h = bottom - y;
  }
  if (handle === 's' || handle === 'sw' || handle === 'se') h = Math.max(4, start.h + dy);
  if (handle === 'e' || handle === 'w') h = start.h;
  if (handle === 'n' || handle === 's') w = start.w;
  if (keepAspect && start.h > 0 && start.w > 0 && handle.length === 2) {
    const ar = start.w / start.h;
    if (Math.abs(w / h - ar) > 0.01) {
      if (w / ar >= h * 0.2) h = w / ar;
      else w = h * ar;
      if (handle.includes('w')) x = right - w;
      if (handle.includes('n')) y = bottom - h;
    }
  }
  return { x, y, w, h };
}

/** Rotate: angle from center to pointer, snapped to 15 deg with shift. */
export function rotateAngle(cx: number, cy: number, px: number, py: number, snap15: boolean): number {
  let deg = (Math.atan2(py - cy, px - cx) * 180) / Math.PI + 90;
  if (snap15) deg = Math.round(deg / 15) * 15;
  return ((deg % 360) + 360) % 360;
}

export function selectionBox(layers: Layer[]): Box | null {
  if (!layers.length) return null;
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const l of layers) {
    const b = layerAabb(l, 0, 0);
    x0 = Math.min(x0, b.x);
    y0 = Math.min(y0, b.y);
    x1 = Math.max(x1, b.x + b.w);
    y1 = Math.max(y1, b.y + b.h);
  }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}
