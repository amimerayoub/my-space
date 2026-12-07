/* ---------------------------------------------------------------------------
   Image Lab analysis core — pure functions over RGBA pixel data (no DOM, so
   vitest can exercise them directly). Views feed ImageData-shaped objects.
   All processing is local: nothing here touches the network.
   ------------------------------------------------------------------------- */

export interface Pixels {
  data: Uint8ClampedArray | Uint8Array;
  w: number;
  h: number;
}

export interface Swatch {
  r: number;
  g: number;
  b: number;
  count: number;
}

export const toHex = (r: number, g: number, b: number) =>
  '#' + [r, g, b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');

/** 4x downsampled mean color as a single swatch. */
export function averageColor(img: Pixels): Swatch {
  let r = 0;
  let g = 0;
  let b = 0;
  let n = 0;
  const step = img.data.length > 4 * 250_000 ? 16 : 4; // sample ≤250k px
  for (let i = 0; i < img.data.length; i += step) {
    const a = img.data[i + 3];
    if (a === 0) continue;
    r += img.data[i];
    g += img.data[i + 1];
    b += img.data[i + 2];
    n++;
  }
  if (!n) return { r: 0, g: 0, b: 0, count: 0 };
  return { r: r / n, g: g / n, b: b / n, count: n };
}

/** Median-cut palette: n dominant colors ordered by population share. */
export function dominantColors(img: Pixels, n = 6): (Swatch & { share: number })[] {
  type Box = { px: number[]; lo: [number, number, number]; hi: [number, number, number] };
  const stride = img.data.length > 4 * 200_000 ? 16 : 4;
  const px: number[] = [];
  for (let i = 0; i < img.data.length; i += stride) {
    if (img.data[i + 3] < 128) continue;
    px.push((img.data[i] << 16) | (img.data[i + 1] << 8) | img.data[i + 2]);
  }
  if (!px.length) return [];
  const bounds = (arr: number[]): Box => {
    let rMin = 255;
    let rMax = 0;
    let gMin = 255;
    let gMax = 0;
    let bMin = 255;
    let bMax = 0;
    for (const v of arr) {
      const r = v >> 16;
      const g = (v >> 8) & 255;
      const b = v & 255;
      if (r < rMin) rMin = r;
      if (r > rMax) rMax = r;
      if (g < gMin) gMin = g;
      if (g > gMax) gMax = g;
      if (b < bMin) bMin = b;
      if (b > bMax) bMax = b;
    }
    return { px: arr, lo: [rMin, gMin, bMin], hi: [rMax, gMax, bMax] };
  };
  let boxes = [bounds(px)];
  while (boxes.length < n) {
    // split the largest real extent box along its longest axis; uniform boxes
    // are terminal (otherwise a flat color would "split" into n identical swatches)
    let target = -1;
    let best = -1;
    for (let i = 0; i < boxes.length; i++) {
      const bx = boxes[i];
      if (bx.px.length < 2) continue;
      if (bx.hi[0] === bx.lo[0] && bx.hi[1] === bx.lo[1] && bx.hi[2] === bx.lo[2]) continue;
      const ext = [bx.hi[0] - bx.lo[0], bx.hi[1] - bx.lo[1], bx.hi[2] - bx.lo[2]];
      const score = bx.px.length * (1 + Math.max(...ext));
      if (score > best) {
        best = score;
        target = i;
      }
    }
    if (target < 0) break;
    const bx = boxes[target];
    const axis = bx.hi[0] - bx.lo[0] >= bx.hi[1] - bx.lo[1] && bx.hi[0] - bx.lo[0] >= bx.hi[2] - bx.lo[2] ? 0 : bx.hi[1] - bx.lo[1] >= bx.hi[2] - bx.lo[2] ? 1 : 2;
    const sorted = [...bx.px].sort((p, q) => ((p >> (16 - axis * 8)) & 255) - ((q >> (16 - axis * 8)) & 255));
    const mid = sorted.length >> 1;
    boxes = [...boxes.slice(0, target), bounds(sorted.slice(0, mid)), bounds(sorted.slice(mid)), ...boxes.slice(target + 1)];
  }
  const total = px.length;
  return boxes
    .filter((b) => b.px.length)
    .map((b) => {
      let r = 0;
      let g = 0;
      let bb = 0;
      for (const v of b.px) {
        r += v >> 16;
        g += (v >> 8) & 255;
        bb += v & 255;
      }
      return { r: r / b.px.length, g: g / b.px.length, b: bb / b.px.length, count: b.px.length, share: b.px.length / total };
    })
    .sort((x, y) => y.count - x.count);
}

/** 256-bin channel histograms + luma. */
export function histogram(img: Pixels): { r: Uint32Array; g: Uint32Array; b: Uint32Array; y: Uint32Array } {
  const R = new Uint32Array(256);
  const G = new Uint32Array(256);
  const B = new Uint32Array(256);
  const Y = new Uint32Array(256);
  const stride = img.data.length > 4 * 400_000 ? 16 : 4;
  for (let i = 0; i < img.data.length; i += stride) {
    if (img.data[i + 3] === 0) continue;
    const r = img.data[i];
    const g = img.data[i + 1];
    const b = img.data[i + 2];
    R[r]++;
    G[g]++;
    B[b]++;
    Y[Math.round(0.2126 * r + 0.7152 * g + 0.0722 * b)]++;
  }
  return { r: R, g: G, b: B, y: Y };
}

/** Viénot/Brettel-style approximation matrices (row-major 3x3). */
export const CB_MATRICES: Record<string, readonly number[]> = {
  protanopia: [0.567, 0.433, 0, 0.558, 0.442, 0, 0, 0.242, 0.758],
  deuteranopia: [0.33, 0.67, 0, 0.33, 0.67, 0, 0, 0.125, 0.875],
  tritanopia: [0.5, 0.5, 0, 0, 0.493, 0.507, 0.264, 0.325, 0.411],
};

/** In-place-ish color-blindness simulation; returns a new pixel array. */
export function simulateColorBlind(img: Pixels, kind: keyof typeof CB_MATRICES): { data: Uint8ClampedArray; w: number; h: number } {
  const m = CB_MATRICES[kind];
  const out = new Uint8ClampedArray(img.data.length);
  for (let i = 0; i < img.data.length; i += 4) {
    const r = img.data[i];
    const g = img.data[i + 1];
    const b = img.data[i + 2];
    out[i] = m[0] * r + m[1] * g + m[2] * b;
    out[i + 1] = m[3] * r + m[4] * g + m[5] * b;
    out[i + 2] = m[6] * r + m[7] * g + m[8] * b;
    out[i + 3] = img.data[i + 3];
  }
  return { data: out, w: img.w, h: img.h };
}

/** Hamming-ish pixel diff over same-size images; tolerance beats encoder noise. */
export function diffStats(a: Pixels, b: Pixels, tolerance = 12): { total: number; mismatched: number; pct: number; mask: Uint8Array | null } {
  if (a.w !== b.w || a.h !== b.h) return { total: 0, mismatched: 0, pct: 0, mask: null };
  const total = a.w * a.h;
  let mismatched = 0;
  const mask = new Uint8Array(total);
  for (let i = 0, p = 0; i < a.data.length; i += 4, p++) {
    const d = Math.abs(a.data[i] - b.data[i]) + Math.abs(a.data[i + 1] - b.data[i + 1]) + Math.abs(a.data[i + 2] - b.data[i + 2]);
    if (d > tolerance) {
      mismatched++;
      mask[p] = 1;
    }
  }
  return { total, mismatched, pct: total ? (mismatched / total) * 100 : 0, mask };
}

/** Paint a red-on-gray version of the diff mask into pixels for preview. */
export function diffOverlay(a: Pixels, mask: Uint8Array): { data: Uint8ClampedArray; w: number; h: number } {
  const out = new Uint8ClampedArray(a.data.length);
  for (let i = 0, p = 0; i < a.data.length; i += 4, p++) {
    if (mask[p]) {
      out[i] = 235;
      out[i + 1] = 60;
      out[i + 2] = 60;
    } else {
      const y = Math.round(0.2126 * a.data[i] + 0.7152 * a.data[i + 1] + 0.0722 * a.data[i + 2]);
      out[i] = out[i + 1] = out[i + 2] = Math.round(y * 0.4 + 60);
    }
    out[i + 3] = 255;
  }
  return { data: out, w: a.w, h: a.h };
}

/** CSS custom-properties export for a palette. */
export function paletteCss(colors: Swatch[]): string {
  return [':root {', ...colors.map((c, i) => `  --color-${i + 1}: ${toHex(c.r, c.g, c.b)};`), '}'].join('\n');
}

export function paletteJson(colors: Swatch[]): string {
  return JSON.stringify(colors.map((c) => ({ name: toHex(c.r, c.g, c.b), value: toHex(c.r, c.g, c.b), share: +(c.count / 1) })), null, 2);
}

/** megapixel-aware aspect ratio label, e.g. 6000x4000 → "3:2" */
export function aspectLabel(w: number, h: number): string {
  const g = (a: number, b: number): number => (b ? g(b, a % b) : a);
  const d = g(w, h) || 1;
  const rw = w / d;
  const rh = h / d;
  if (rw <= 32 && rh <= 32) return `${rw}:${rh}`;
  return (w / h).toFixed(2) + ':1';
}
