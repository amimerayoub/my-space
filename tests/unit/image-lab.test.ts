import { describe, expect, it } from 'vitest';
import { aspectLabel, averageColor, diffStats, dominantColors, histogram, paletteCss, simulateColorBlind, toHex, type Pixels } from '../../src/image/lab/analyze';

/** synthetic RGBA image from a per-pixel color fn */
function img(w: number, h: number, fn: (x: number, y: number) => [number, number, number, number]): Pixels {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const [r, g, b, a] = fn(x, y);
      const i = (y * w + x) * 4;
      data[i] = r;
      data[i + 1] = g;
      data[i + 2] = b;
      data[i + 3] = a;
    }
  return { data, w, h };
}

describe('image lab analysis', () => {
  it('averageColor on a split red/green image is olive', () => {
    const a = averageColor(img(20, 10, (x) => (x < 10 ? [255, 0, 0, 255] : [0, 255, 0, 255])));
    expect(Math.round(a.r)).toBe(128);
    expect(Math.round(a.g)).toBe(128);
    expect(Math.round(a.b)).toBe(0);
    expect(toHex(a.r, a.g, a.b)).toBe('#808000');
  });

  it('averageColor ignores fully transparent pixels', () => {
    const a = averageColor(img(4, 4, (x, y) => (x === 0 && y === 0 ? [255, 255, 255, 0] : [10, 20, 30, 255])));
    expect(a.r).toBeCloseTo(10, 0);
    expect(a.count).toBe(15);
  });

  it('dominantColors separates two clear clusters', () => {
    const px = img(40, 10, (x) => (x < 20 ? [240, 20, 20, 255] : [20, 20, 240, 255]));
    const cols = dominantColors(px, 2);
    expect(cols.length).toBe(2);
    const hexes = cols.map((c) => toHex(c.r, c.g, c.b));
    const isRed = (h: string) => parseInt(h.slice(1, 3), 16) > 200 && parseInt(h.slice(3, 5), 16) < 80;
    const isBlue = (h: string) => parseInt(h.slice(5, 7), 16) > 200 && parseInt(h.slice(1, 3), 16) < 80;
    expect(hexes.filter(isRed).length + hexes.filter(isBlue).length).toBe(2);
    expect(cols.reduce((s, c) => s + c.share, 0)).toBeCloseTo(1, 5);
  });

  it('dominantColors on uniform image returns that one color', () => {
    const cols = dominantColors(img(16, 16, () => [7, 128, 250, 255]), 6);
    expect(cols.length).toBe(1);
    expect(toHex(cols[0].r, cols[0].g, cols[0].b)).toBe('#0780fa');
  });

  it('histogram bins and luma are consistent', () => {
    const px = img(10, 10, () => [100, 100, 100, 255]);
    const h = histogram(px);
    expect(h.r[100]).toBe(100);
    expect(h.r[101]).toBe(0);
    // luma of equal channels is the channel value
    expect(h.y[100]).toBe(100);
  });

  it('simulateColorBlind maps pure green to a brownish gray for deuteranopes', () => {
    const px = img(4, 4, () => [0, 255, 0, 255]);
    const sim = simulateColorBlind(px, 'deuteranopia');
    // green becomes a yellowish gray: red and green channels converge, blue drops
    expect(sim.data[1] - sim.data[0]).toBeLessThan(20);
    expect(sim.data[2]).toBeLessThan(80);
  });

  it('simulateColorBlind keeps grays near-neutral', () => {
    const px = img(4, 4, () => [128, 128, 128, 255]);
    for (const kind of ['protanopia', 'deuteranopia', 'tritanopia'] as const) {
      const s = simulateColorBlind(px, kind);
      // prototype matrices are row-stochastic -> sum=1 keeps flat gray
      expect(Math.abs(s.data[0] - 128)).toBeLessThanOrEqual(2);
    }
  });

  it('diffStats counts changed pixels and reports percentage', () => {
    const a = img(10, 10, () => [10, 10, 10, 255]);
    const b = img(10, 10, (x, y) => (x === 0 && y === 0 ? [250, 250, 250, 255] : [10, 10, 10, 255]));
    const d = diffStats(a, b);
    expect(d.total).toBe(100);
    expect(d.mismatched).toBe(1);
    expect(d.pct).toBeCloseTo(1);
    expect(d.mask?.[0]).toBe(1);
    expect(d.mask?.[5]).toBe(0);
  });

  it('diffStats size-mismatch returns zeroed result', () => {
    const d = diffStats(img(2, 2, () => [0, 0, 0, 255]), img(3, 2, () => [0, 0, 0, 255]));
    expect(d.pct).toBe(0);
  });

  it('paletteCss is copy-pasteable CSS', () => {
    const css = paletteCss([{ r: 255, g: 0, b: 0, count: 1 }]);
    expect(css).toContain('--color-1: #ff0000;');
  });

  it('aspectLabel reduces exact ratios and falls back to decimals', () => {
    expect(aspectLabel(600, 400)).toBe('3:2');
    expect(aspectLabel(1920, 1080)).toBe('16:9');
    expect(aspectLabel(640, 481)).toMatch(/:1$/);
  });
});
