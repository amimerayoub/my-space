import { describe, expect, it } from 'vitest';
import { DEFAULT_THEME, frameLayout, gridCells, gridLayout } from '../../src/image/frame/frames';

const th = (over: Partial<typeof DEFAULT_THEME> = {}) => ({ ...DEFAULT_THEME, ...over });

describe('frame layouts (pure geometry, no canvas)', () => {
  it('browser frame adds padding on the sides and a bar on top', () => {
    const l = frameLayout('browser', 400, 300, th({ pad: 56 }));
    expect(l.w).toBe(400 + 56 * 2);
    expect(l.iw).toBe(400);
    expect(l.ih).toBe(300);
    expect(l.ix).toBe(56);
    expect(l.iy).toBeGreaterThan(56); // bar sits between top pad and the image
    expect(l.h).toBe(300 + (l.iy - 56) + 56 * 2); // image + bar block + symmetric bottom pad
    expect(l.iy - 56).toBeGreaterThanOrEqual(40); // min bar height
  });
  it('social presets are pixel-exact regardless of source', () => {
    const og = frameLayout('og', 6000, 4000, th());
    expect([og.w, og.h]).toEqual([1200, 630]);
    const card = frameLayout('card', 10, 10, th());
    expect([card.w, card.h]).toEqual([1600, 900]);
    const yt = frameLayout('thumb', 777, 123, th());
    expect([yt.w, yt.h]).toEqual([1280, 720]);
  });
  it('thumb is full-bleed', () => {
    const yt = frameLayout('thumb', 500, 500, th());
    expect([yt.ix, yt.iy, yt.iw, yt.ih]).toEqual([0, 0, 1280, 720]);
  });
  it('rounded keeps source size; border grows by width', () => {
    expect(frameLayout('rounded', 321, 123, th()).w).toBe(321);
    const b = frameLayout('border', 321, 123, th({ border: 18 }));
    expect([b.w, b.h, b.ix, b.iy]).toEqual([321 + 36, 123 + 36, 18, 18]);
  });
  it('shadow layout leaves margin around the card', () => {
    const s = frameLayout('shadow', 200, 100, th({ shadow: 30, offsetY: 10 }));
    expect(s.ix).toBeGreaterThanOrEqual(30);
    expect(s.w - (s.iw + s.ix * 2)).toBeGreaterThanOrEqual(0);
  });
  it('mirror grows the height, keeps the width', () => {
    const m = frameLayout('mirror', 400, 300, th());
    expect(m.w).toBe(400);
    expect(m.h).toBeGreaterThan(300 * 1.4);
    expect(m.h).toBeLessThanOrEqual(300 * 1.6);
  });
  it('grid layout is square-ish and cells tile the first row', () => {
    const l = gridLayout(4, 8, 500, 500);
    const cols = Math.ceil(Math.sqrt(4));
    expect(l.w).toBe(cols * l.iw + (cols + 1) * 8);
    const cells = gridCells(l, 4, 8);
    expect(cells).toHaveLength(4);
    expect(cells[1].x).toBe(l.ix + l.iw + 8);
    expect(cells[2].y).toBeGreaterThan(cells[0].y);
  });
  it('polaroid has a deeper bottom lip than side border', () => {
    const p = frameLayout('polaroid', 300, 300, th({ pad: 26 }));
    const bottom = p.h - (p.iy + p.ih);
    expect(bottom).toBeGreaterThan(p.ix);
    expect(p.ix).toBe(p.iy);
  });
});
