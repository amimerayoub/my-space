import type { SnapZone, WindowRect } from '@/types';

export interface Bounds {
  x: number;
  y: number;
  w: number;
  h: number;
}

export const MIN_W = 320;
export const MIN_H = 200;

export function clampNum(v: number, min: number, max: number) {
  return Math.min(Math.max(v, min), max);
}

/** Keep a window on screen but allow it to hang off the right/bottom edge a little. */
export function clampRect(rect: WindowRect, bounds: Bounds, minW = MIN_W, minH = MIN_H): WindowRect {
  const w = clampNum(rect.w, Math.min(minW, bounds.w), bounds.w);
  const h = clampNum(rect.h, Math.min(minH, bounds.h), bounds.h);
  const maxX = bounds.w - 80;
  const maxY = bounds.h - 40;
  const x = clampNum(rect.x, -w + 120, maxX);
  const y = clampNum(rect.y, 0, maxY);
  return { x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h) };
}

/** Geometry for a snap zone inside the desktop bounds. */
export function snapRect(zone: Exclude<SnapZone, null>, bounds: Bounds): WindowRect {
  const halfW = Math.round(bounds.w / 2);
  const halfH = Math.round(bounds.h / 2);
  switch (zone) {
    case 'left':
      return { x: bounds.x, y: bounds.y, w: halfW, h: bounds.h };
    case 'right':
      return { x: bounds.x + halfW, y: bounds.y, w: bounds.w - halfW, h: bounds.h };
    case 'top':
      return { x: bounds.x, y: bounds.y, w: bounds.w, h: bounds.h };
    case 'bottom':
      return { x: bounds.x, y: bounds.y, w: bounds.w, h: Math.max(halfH, bounds.h - 120) };
    case 'tl':
      return { x: bounds.x, y: bounds.y, w: halfW, h: halfH };
    case 'tr':
      return { x: bounds.x + halfW, y: bounds.y, w: bounds.w - halfW, h: halfH };
    case 'bl':
      return { x: bounds.x, y: bounds.y + halfH, w: halfW, h: bounds.h - halfH };
    case 'br':
      return { x: bounds.x + halfW, y: bounds.y + halfH, w: bounds.w - halfW, h: bounds.h - halfH };
  }
}

/** Which snap zone a pointer position implies (edge magnetism of 18px). */
export function zoneForPointer(px: number, py: number, bounds: Bounds): SnapZone {
  const edge = 18;
  const nearL = px <= bounds.x + edge;
  const nearR = px >= bounds.x + bounds.w - edge;
  const nearT = py <= bounds.y + edge;
  if (nearT && nearL) return 'tl';
  if (nearT && nearR) return 'tr';
  if (nearT) return 'top';
  if (nearL) return 'left';
  if (nearR) return 'right';
  return null;
}

export function rectsEqual(a: WindowRect, b: WindowRect) {
  return a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h;
}

export function visibleArea(bounds: Bounds, w: WindowRect): number {
  const x1 = Math.max(bounds.x, w.x);
  const y1 = Math.max(bounds.y, w.y);
  const x2 = Math.min(bounds.x + bounds.w, w.x + w.w);
  const y2 = Math.min(bounds.y + bounds.h, w.y + w.h);
  return Math.max(0, x2 - x1) * Math.max(0, y2 - y1);
}
