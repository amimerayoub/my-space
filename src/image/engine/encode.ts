import type { EncodeSpec } from './types';
import { MSG } from './types';

/* ---------------------------------------------------------------------------
   Encoding. PNG/JPEG/WebP/AVIF go through OffscreenCanvas.convertToBlob
   (works on main thread and in workers). BMP and ICO are written by hand.
   AVIF is native-encode-if-supported: browsers without an AVIF canvas
   encoder get a clear message instead of a silent JPEG.
   ------------------------------------------------------------------------- */

let avifEncode: boolean | null = null;

/** Does this browser encode AVIF from a canvas? Probed once, cached. */
export async function canEncodeAvif(): Promise<boolean> {
  if (avifEncode !== null) return avifEncode;
  try {
    const c = new OffscreenCanvas(1, 1);
    c.getContext('2d')!.fillRect(0, 0, 1, 1);
    const b = await c.convertToBlob({ type: 'image/avif', quality: 0.5 });
    avifEncode = b.type === 'image/avif' && b.size > 0;
  } catch {
    avifEncode = false;
  }
  return avifEncode;
}

function toCanvas(source: CanvasImageSource, w: number, h: number): OffscreenCanvas {
  const c = new OffscreenCanvas(w, h);
  const ctx = c.getContext('2d', { willReadFrequently: false })!;
  ctx.drawImage(source, 0, 0, w, h);
  return c;
}

/** Encode a bitmap (or image element) per spec. Throws friendly errors. */
export async function encode(source: CanvasImageSource, w: number, h: number, spec: EncodeSpec): Promise<Blob> {
  if (spec.format === 'bmp') {
    const c = toCanvas(source, w, h);
    return encodeBmp(c.getContext('2d')!.getImageData(0, 0, w, h));
  }
  if (spec.format === 'ico') {
    const c = toCanvas(source, w, h);
    const png = await c.convertToBlob({ type: 'image/png' });
    return encodeIco([{ blob: png, w, h }]);
  }
  const c = toCanvas(source, w, h);
  switch (spec.format) {
    case 'png':
      return c.convertToBlob({ type: 'image/png' });
    case 'jpeg': {
      if (spec.background) flattenOn(c, spec.background);
      return c.convertToBlob({ type: 'image/jpeg', quality: spec.quality ?? 0.9 });
    }
    case 'webp':
      return c.convertToBlob({ type: 'image/webp', quality: spec.lossless ? 1 : (spec.quality ?? 0.8) });
    case 'avif': {
      if (!(await canEncodeAvif())) throw new Error(MSG.avifEncodeUnsupported);
      const b = await c.convertToBlob({ type: 'image/avif', quality: spec.quality ?? 0.5 });
      if (b.type !== 'image/avif') throw new Error(MSG.avifEncodeUnsupported);
      return b;
    }
  }
}

/** Paint a background under transparent pixels (in place). */
export function flattenOn(c: OffscreenCanvas | HTMLCanvasElement, color: string): void {
  const ctx = c.getContext('2d')!;
  const img = ctx.getImageData(0, 0, c.width, c.height);
  const d = img.data;
  let anyAlpha = false;
  for (let i = 3; i < d.length; i += 4)
    if (d[i] < 255) {
      anyAlpha = true;
      break;
    }
  if (!anyAlpha) return;
  const flat = toRgb(color);
  ctx.save();
  ctx.globalCompositeOperation = 'destination-over';
  ctx.fillStyle = `rgb(${flat[0]},${flat[1]},${flat[2]})`;
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.restore();
}

export function toRgb(css: string): [number, number, number] {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(css.trim());
  if (m) return [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)];
  if (/^#([0-9a-f]{3})$/i.test(css.trim())) {
    const [r, g, b] = css.trim().slice(1);
    return [parseInt(r + r, 16), parseInt(g + g, 16), parseInt(b + b, 16)];
  }
  return [255, 255, 255];
}

/* ------------------------------------------------------------------ BMP */

/** 32-bit BGRA BMP (BI_RGB, bottom-up). Valid per the Windows BITMAPINFOHEADER. */
export function encodeBmp(img: ImageData): Blob {
  const { width: w, height: h, data } = img;
  const rowBytes = w * 4;
  const pixelBytes = rowBytes * h;
  const size = 54 + pixelBytes;
  const buf = new ArrayBuffer(size);
  const v = new DataView(buf);
  const u = new Uint8Array(buf);
  u[0] = 0x42;
  u[1] = 0x4d; // 'BM'
  v.setUint32(2, size, true);
  v.setUint32(10, 54, true); // pixel data offset
  v.setUint32(14, 40, true); // BITMAPINFOHEADER size
  v.setInt32(18, w, true);
  v.setInt32(22, h, true); // positive = bottom-up
  v.setUint16(26, 1, true); // planes
  v.setUint16(28, 32, true); // bpp
  v.setUint32(30, 0, true); // BI_RGB
  v.setUint32(34, pixelBytes, true);
  v.setInt32(38, 2835, true); // 72 dpi
  v.setInt32(42, 2835, true);
  v.setUint32(46, 0, true);
  v.setUint32(50, 0, true);
  for (let y = 0; y < h; y++) {
    const src = y * rowBytes;
    const dst = 54 + (h - 1 - y) * rowBytes;
    for (let x = 0; x < rowBytes; x += 4) {
      u[dst + x] = data[src + x + 2]; // B
      u[dst + x + 1] = data[src + x + 1]; // G
      u[dst + x + 2] = data[src + x]; // R
      u[dst + x + 3] = data[src + x + 3]; // A
    }
  }
  return new Blob([buf], { type: 'image/bmp' });
}

/* ------------------------------------------------------------------ ICO */

export interface IcoFrame {
  blob: Blob; // PNG-encoded frame (Vista+ readers accept PNG inside ICO)
  w: number;
  h: number;
}

/** ICO container: header + one entry per frame + the PNG payloads. */
export async function encodeIco(frames: IcoFrame[]): Promise<Blob> {
  const parts: Blob[] = [];
  const head = new ArrayBuffer(6);
  const hv = new DataView(head);
  hv.setUint16(0, 0, true);
  hv.setUint16(2, 1, true);
  hv.setUint16(4, frames.length, true);
  parts.push(new Blob([head]));
  const buffers: ArrayBuffer[] = [];
  for (const f of frames) buffers.push(await f.blob.arrayBuffer());
  let offset = 6 + frames.length * 16;
  frames.forEach((f, i) => {
    const e = new ArrayBuffer(16);
    const ev = new DataView(e);
    ev.setUint8(0, f.w >= 256 ? 0 : f.w);
    ev.setUint8(1, f.h >= 256 ? 0 : f.h);
    ev.setUint8(2, 0);
    ev.setUint8(3, 0);
    ev.setUint16(4, 1, true); // planes
    ev.setUint16(6, 32, true); // bpp
    ev.setUint32(8, buffers[i].byteLength, true);
    ev.setUint32(12, offset, true);
    offset += buffers[i].byteLength;
    parts.push(new Blob([e]));
  });
  buffers.forEach((b) => parts.push(new Blob([b])));
  return new Blob(parts, { type: 'image/vnd.microsoft.icon' });
}

/* ------------------------------------------------- target-size search */

/**
 * Binary-search the encoder quality so the output lands within `tolerance`
 * (default 5 %) of `targetBytes`. Size is monotone in quality for
 * lossy formats, so ~7 steps converge. If the target is unreachable the
 * closest attempt is returned (never a failure).
 */
export async function searchTargetSize(
  encodeAt: (quality: number) => Promise<Blob>,
  targetBytes: number,
  opts: { tolerance?: number; steps?: number } = {},
): Promise<{ blob: Blob; quality: number }> {
  const tolerance = opts.tolerance ?? 0.05;
  const steps = opts.steps ?? 9;
  // 0.98, not 1: Chromium's canvas encoder treats quality=1 as a special
  // "default" case (WebP emits a tiny file), which would short-circuit the search.
  const QMAX = 0.98;
  const top = await encodeAt(QMAX);
  if (top.size <= targetBytes) return { blob: top, quality: QMAX };
  const bottom = await encodeAt(0.05);
  if (bottom.size > targetBytes) return { blob: bottom, quality: 0.05 };
  let lo = 0.05, hi = QMAX;
  let best = { blob: bottom, quality: 0.05 };
  for (let i = 0; i < steps; i++) {
    const mid = (lo + hi) / 2;
    const b = await encodeAt(mid);
    if (b.size <= targetBytes) {
      lo = mid;
      best = { blob: b, quality: mid };
      if ((targetBytes - b.size) / targetBytes <= tolerance) break;
    } else hi = mid;
  }
  return best;
}

/* ------------------------------------------------- PNG quantizer (lossy PNG) */

/**
 * Median-cut quantizer: reduces an ImageData to `colors` palette entries and
 * remaps pixels. A 256-colour PNG is dramatically smaller than a full-RGB one
 * — our stand-in for "lossy PNG" without a third-party encoder.
 */
export function quantizeImageData(img: ImageData, colors: number): ImageData {
  const d = img.data;
  const n = d.length / 4;
  const stride = Math.max(1, Math.floor(n / 20000)); // sample big images for the cut
  const sample: number[] = [];
  for (let i = 0; i < n; i += stride) sample.push(i * 4);
  type Box = { px: number[] };
  let boxes: Box[] = [{ px: sample }];
  const range = (b: Box, axis: number) => {
    let lo = 255,
      hi = 0;
    for (const p of b.px) {
      const v = d[p + axis];
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
    return hi - lo;
  };
  const target = Math.max(2, Math.min(colors, 256));
  while (boxes.length < target) {
    let worst = -1,
      worstRange = 0,
      worstAxis = 0;
    for (let i = 0; i < boxes.length; i++) {
      for (let a = 0; a < 3; a++) {
        const r = range(boxes[i], a);
        if (r > worstRange) {
          worstRange = r;
          worst = i;
          worstAxis = a;
        }
      }
    }
    if (worst < 0 || boxes[worst].px.length < 2) break;
    const b = boxes[worst];
    b.px.sort((p, q) => d[p + worstAxis] - d[q + worstAxis]);
    const mid = b.px.length >> 1;
    boxes = boxes.filter((x) => x !== b).concat({ px: b.px.slice(0, mid) }, { px: b.px.slice(mid) });
  }
  const palette: [number, number, number][] = boxes.map((b) => {
    let r = 0,
      g = 0,
      bl = 0;
    for (const p of b.px) {
      r += d[p];
      g += d[p + 1];
      bl += d[p + 2];
    }
    const k = Math.max(1, b.px.length);
    return [Math.round(r / k), Math.round(g / k), Math.round(bl / k)];
  });
  // Nearest-colour lookup cached on 4-bit-per-channel buckets: O(1) per pixel.
  const cache = new Map<number, number>();
  const key = (r: number, g: number, b: number) => ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
  const nearest = (r: number, g: number, b: number): number => {
    const k = key(r, g, b);
    let hit = cache.get(k);
    if (hit === undefined) {
      let best = 0,
        bd = Infinity;
      for (let i = 0; i < palette.length; i++) {
        const dr = palette[i][0] - r,
          dg = palette[i][1] - g,
          db = palette[i][2] - b;
        const dist = dr * dr + dg * dg + db * db;
        if (dist < bd) {
          bd = dist;
          best = i;
        }
      }
      hit = best;
      cache.set(k, best);
    }
    return hit;
  };
  const out = new ImageData(img.width, img.height);
  const o = out.data;
  for (let p = 0; p < d.length; p += 4) {
    const idx = nearest(d[p], d[p + 1], d[p + 2]);
    o[p] = palette[idx][0];
    o[p + 1] = palette[idx][1];
    o[p + 2] = palette[idx][2];
    o[p + 3] = d[p + 3];
  }
  return out;
}
