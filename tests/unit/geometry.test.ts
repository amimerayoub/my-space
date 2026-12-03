import { describe, expect, it } from 'vitest';
import { clampRect, snapRect, zoneForPointer, MIN_W, MIN_H } from '@/lib/geometry';

const bounds = { x: 0, y: 32, w: 1280, h: 768 - 32 };

describe('window geometry', () => {
  it('keeps a draggable strip of the title bar on screen', () => {
    // Rects are relative to the desktop layer, which already starts below the top bar.
    const r = clampRect({ x: 5000, y: -9000, w: 600, h: 400 }, bounds);
    expect(r.y).toBeGreaterThanOrEqual(0);
    expect(r.y).toBeLessThanOrEqual(bounds.h - 40);
    expect(r.x).toBeLessThanOrEqual(bounds.w - 80);
    expect(r.x).toBeGreaterThanOrEqual(-r.w + 120);
  });

  it('never shrinks a window below the minimum size', () => {
    const r = clampRect({ x: 0, y: 0, w: 10, h: 10 }, bounds);
    expect(r.w).toBeGreaterThanOrEqual(MIN_W);
    expect(r.h).toBeGreaterThanOrEqual(MIN_H);
  });

  it('snaps to exact halves of the work area', () => {
    const left = snapRect('left', bounds);
    const right = snapRect('right', bounds);
    expect(left.w).toBeCloseTo(bounds.w / 2, 0);
    expect(left.x + left.w).toBeCloseTo(right.x, 0);
    expect(snapRect('top', bounds)).toEqual({ x: bounds.x, y: bounds.y, w: bounds.w, h: bounds.h });
  });

  it('reads the snap zone from the pointer position', () => {
    expect(zoneForPointer(bounds.w / 2, bounds.y + 2, bounds)).toBe('top');
    expect(zoneForPointer(5, 400, bounds)).toBe('left');
    expect(zoneForPointer(bounds.w - 5, 400, bounds)).toBe('right');
    expect(zoneForPointer(bounds.w / 2, bounds.y + bounds.h / 2, bounds)).toBeNull();
  });
});
