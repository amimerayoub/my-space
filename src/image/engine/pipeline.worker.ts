import { encode, flattenOn, quantizeImageData, toRgb } from './encode';
import type { JobRequest, JobResult, Op } from './types';
import { MSG } from './types';

/* ---------------------------------------------------------------------------
   Pipeline worker: decode -> ops -> encode, entirely off the main thread.
   One message = one JobRequest in, one JobResult out. Blobs are cloned,
   bitmaps closed, nothing is retained between jobs.
   ------------------------------------------------------------------------- */

declare const self: Worker;

const jobs = new Map<number, JobRequest>();

self.onmessage = async (e: MessageEvent<JobRequest>) => {
  const req = e.data;
  jobs.set(req.jobId, req);
  const t0 = performance.now();
  let bitmap: ImageBitmap | null = null;
  try {
    bitmap = await createImageBitmap(req.blob, { imageOrientation: 'from-image' });
    let w = bitmap.width,
      h = bitmap.height;
    if (req.maxSide > 0 && Math.max(w, h) > req.maxSide) {
      const s = req.maxSide / Math.max(w, h);
      const nw = Math.max(1, Math.round(w * s));
      const nh = Math.max(1, Math.round(h * s));
      const proxy = drawScaled(bitmap, w, h, nw, nh);
      bitmap.close();
      bitmap = proxy;
      w = nw;
      h = nh;
    }
    let canvas = new OffscreenCanvas(w, h);
    let ctx = canvas.getContext('2d')!;
    ctx.drawImage(bitmap, 0, 0);
    for (const op of req.ops) {
      const next = applyOp(canvas, ctx, op);
      canvas = next.canvas;
      ctx = next.ctx;
      w = canvas.width;
      h = canvas.height;
    }
    if (req.encode.background && (req.encode.format === 'jpeg' || req.encode.format === 'bmp')) flattenOn(canvas, req.encode.background);
    if (req.encode.format === 'png' && req.encode.quality !== undefined && req.encode.quality < 1) {
      // "lossy PNG": quantize to a palette derived from quality before encoding.
      const img = ctx.getImageData(0, 0, w, h);
      const colors = Math.max(2, Math.round(2 + Math.pow(req.encode.quality, 2) * 254));
      ctx.putImageData(quantizeImageData(img, colors), 0, 0);
    }
    const blob = await encode(canvas, w, h, req.encode);
    bitmap?.close();
    const result: JobResult = { jobId: req.jobId, ok: true, blob, w, h, ms: Math.round(performance.now() - t0) };
    (self as unknown as Worker).postMessage(result);
  } catch (err) {
    bitmap?.close();
    const msg = err instanceof Error ? err.message : String(err);
    const result: JobResult = { jobId: req.jobId, ok: false, error: /avif/i.test(msg) ? MSG.avifEncodeUnsupported : msg, ms: Math.round(performance.now() - t0) };
    (self as unknown as Worker).postMessage(result);
  } finally {
    jobs.delete(req.jobId);
  }
};

function drawScaled(src: ImageBitmap, sw: number, sh: number, dw: number, dh: number): ImageBitmap {
  // Stepped half-downscale keeps quality close to bicubic-reference results.
  let canvas = new OffscreenCanvas(sw, sh);
  let ctx = canvas.getContext('2d')!;
  ctx.drawImage(src, 0, 0);
  let cw = sw,
    ch = sh;
  while (cw / 2 >= dw && ch / 2 >= dh) {
    const nw = Math.max(dw, Math.round(cw / 2));
    const nh = Math.max(dh, Math.round(ch / 2));
    const next = new OffscreenCanvas(nw, nh);
    const nctx = next.getContext('2d')!;
    nctx.imageSmoothingEnabled = true;
    nctx.imageSmoothingQuality = 'high';
    nctx.drawImage(canvas, 0, 0, nw, nh);
    canvas = next;
    ctx = nctx;
    cw = nw;
    ch = nh;
  }
  if (cw !== dw || ch !== dh) {
    const final = new OffscreenCanvas(dw, dh);
    const fctx = final.getContext('2d')!;
    fctx.imageSmoothingEnabled = true;
    fctx.imageSmoothingQuality = 'high';
    fctx.drawImage(canvas, 0, 0, dw, dh);
    canvas = final;
  }
  return canvas.transferToImageBitmap();
}

function applyOp(canvas: OffscreenCanvas, ctx: OffscreenCanvasRenderingContext2D, op: Op): { canvas: OffscreenCanvas; ctx: OffscreenCanvasRenderingContext2D } {
  const w = canvas.width,
    h = canvas.height;
  const mk = (nw: number, nh: number) => {
    const c = new OffscreenCanvas(nw, nh);
    const x = c.getContext('2d')!;
    x.imageSmoothingEnabled = true;
    x.imageSmoothingQuality = 'high';
    return { canvas: c, ctx: x };
  };
  switch (op.op) {
    case 'resize': {
      const dw = op.w,
        dh = op.h;
      if (op.fit === 'stretch') {
        const t = mk(dw, dh);
        t.ctx.drawImage(canvas, 0, 0, dw, dh);
        return t;
      }
      // contain/cover target box first, then crop or pad.
      const scale = op.fit === 'cover' ? Math.max(dw / w, dh / h) : Math.min(dw / w, dh / h);
      const sw = Math.round(w * scale),
        sh = Math.round(h * scale);
      const scaled = drawScaledBitmap(canvas, sw, sh);
      if (op.fit === 'fill' || (sw === dw && sh === dh)) return { canvas: scaled.canvas, ctx: scaled.ctx };
      if (op.fit === 'cover') {
        const t = mk(dw, dh);
        t.ctx.drawImage(scaled.canvas, Math.round((dw - sw) / 2), Math.round((dh - sh) / 2));
        return t;
      }
      const t = mk(dw, dh);
      t.ctx.drawImage(scaled.canvas, Math.round((dw - sw) / 2), Math.round((dh - sh) / 2));
      return t;
    }
    case 'crop': {
      const t = mk(op.w, op.h);
      t.ctx.drawImage(canvas, op.x, op.y, op.w, op.h, 0, 0, op.w, op.h);
      return t;
    }
    case 'pad': {
      const t = mk(op.w, op.h);
      const [r, g, b] = toRgb(op.color);
      t.ctx.fillStyle = `rgb(${r},${g},${b})`;
      t.ctx.fillRect(0, 0, op.w, op.h);
      t.ctx.drawImage(canvas, Math.round((op.w - w) / 2), Math.round((op.h - h) / 2));
      return t;
    }
    case 'flatten': {
      const [r, g, b] = toRgb(op.color);
      ctx.save();
      ctx.globalCompositeOperation = 'destination-over';
      ctx.fillStyle = `rgb(${r},${g},${b})`;
      ctx.fillRect(0, 0, w, h);
      ctx.restore();
      return { canvas, ctx };
    }
    case 'rotate': {
      const swap = op.deg === 90 || op.deg === 270;
      const t = mk(swap ? h : w, swap ? w : h);
      t.ctx.translate(t.canvas.width / 2, t.canvas.height / 2);
      t.ctx.rotate((op.deg * Math.PI) / 180);
      t.ctx.drawImage(canvas, -w / 2, -h / 2);
      return t;
    }
    case 'flip': {
      const t = mk(w, h);
      t.ctx.translate(op.axis === 'h' ? w : 0, op.axis === 'v' ? h : 0);
      t.ctx.scale(op.axis === 'h' ? -1 : 1, op.axis === 'v' ? -1 : 1);
      t.ctx.drawImage(canvas, 0, 0);
      return t;
    }
    case 'sharpen': {
      const img = ctx.getImageData(0, 0, w, h);
      const out = sharpen(img, op.amount);
      ctx.putImageData(out, 0, 0);
      return { canvas, ctx };
    }
    case 'filter': {
      // CSS filter string runs on the compositor path; vignette is a radial
      // multiply on top. Both need a temp copy because we sample our own canvas.
      const t = mk(w, h);
      t.ctx.filter = op.css || 'none';
      t.ctx.drawImage(canvas, 0, 0);
      t.ctx.filter = 'none';
      if (op.vignette) {
        const g = t.ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.35, w / 2, h / 2, Math.max(w, h) * 0.72);
        g.addColorStop(0, 'rgba(0,0,0,0)');
        g.addColorStop(1, `rgba(0,0,0,${Math.min(1, op.vignette)})`);
        t.ctx.globalCompositeOperation = 'multiply';
        t.ctx.fillStyle = g;
        t.ctx.fillRect(0, 0, w, h);
        t.ctx.globalCompositeOperation = 'source-over';
      }
      return t;
    }
    case 'rotateFree': {
      const rad = (op.deg * Math.PI) / 180;
      const cos = Math.abs(Math.cos(rad)),
        sin = Math.abs(Math.sin(rad));
      const nw = Math.ceil(w * cos + h * sin),
        nh = Math.ceil(w * sin + h * cos);
      const t = mk(nw, nh);
      const [r, g, b] = toRgb(op.bg);
      t.ctx.fillStyle = `rgb(${r},${g},${b})`;
      t.ctx.fillRect(0, 0, nw, nh);
      t.ctx.translate(nw / 2, nh / 2);
      t.ctx.rotate(rad);
      t.ctx.drawImage(canvas, -w / 2, -h / 2);
      return t;
    }
    case 'quantize': {
      const img = ctx.getImageData(0, 0, w, h);
      ctx.putImageData(quantizeImageData(img, op.colors), 0, 0);
      return { canvas, ctx };
    }
    case 'tone': {
      const img = ctx.getImageData(0, 0, w, h);
      const d = img.data;
      const lut = new Uint8ClampedArray(256);
      const b = Math.max(0, Math.min(0.4, (op.blk ?? 0) / 100));
      const wh = Math.max(0.55, 1 - Math.max(0, Math.min(0.4, (op.wht ?? 0) / 100)));
      const g = Math.max(0.3, Math.min(3, op.gamma ?? 1));
      const sh = (op.shadow ?? 0) / 100;
      const hi = (op.high ?? 0) / 100;
      for (let x = 0; x < 256; x++) {
        let v = (x / 255 - b) / (wh - b);
        v = v < 0 ? 0 : v > 1 ? 1 : v;
        v = Math.pow(v, 1 / g);
        v += sh * (1 - v) * Math.max(0, 1 - v * 3);
        v += hi * (1 - v) * Math.max(0, v * 1.4 - 0.4);
        lut[x] = Math.round(Math.max(0, Math.min(1, v)) * 255);
      }
      for (let i = 0; i < d.length; i += 4) {
        d[i] = lut[d[i]];
        d[i + 1] = lut[d[i + 1]];
        d[i + 2] = lut[d[i + 2]];
      }
      ctx.putImageData(img, 0, 0);
      return { canvas, ctx };
    }
    case 'duotone': {
      const img = ctx.getImageData(0, 0, w, h);
      const d = img.data;
      const p = (h2: string): [number, number, number] => {
        const m = /^#?([0-9a-f]{6})$/i.exec(h2.trim());
        const n = m ? parseInt(m[1], 16) : 0x808080;
        return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
      };
      const [dr, dg, db] = p(op.dark);
      const [lr, lg, lb] = p(op.light);
      const mx = Math.max(0, Math.min(100, op.mix ?? 100)) / 100;
      for (let i = 0; i < d.length; i += 4) {
        const g0 = (0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]) / 255;
        d[i] = d[i] + (dr + (lr - dr) * g0 - d[i]) * mx;
        d[i + 1] = d[i + 1] + (dg + (lg - dg) * g0 - d[i + 1]) * mx;
        d[i + 2] = d[i + 2] + (db + (lb - db) * g0 - d[i + 2]) * mx;
      }
      ctx.putImageData(img, 0, 0);
      return { canvas, ctx };
    }
    case 'pixelate': {
      const s2 = Math.max(2, Math.min(240, Math.round(op.size)));
      const small = new OffscreenCanvas(Math.max(1, Math.round(w / s2)), Math.max(1, Math.round(h / s2)));
      const sx = small.getContext('2d')!;
      sx.imageSmoothingQuality = 'high';
      sx.drawImage(canvas, 0, 0, small.width, small.height);
      const t = new OffscreenCanvas(w, h);
      const tx = t.getContext('2d')!;
      tx.imageSmoothingEnabled = false;
      tx.drawImage(small, 0, 0, w, h);
      return { canvas: t, ctx: tx };
    }
    case 'filmgrain': {
      const img = ctx.getImageData(0, 0, w, h);
      const d = img.data;
      const a = Math.max(0, Math.min(1, op.amount / 100)) * 90;
      let seed = 0x2f6e2b1;
      const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff - 0.5);
      for (let i = 0; i < d.length; i += 4) {
        if (d[i + 3] < 250) continue;
        const n = rnd() * a;
        if (op.mono !== false) {
          const l0 = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
          const g0 = Math.max(0, Math.min(255, l0 + n));
          d[i] = d[i + 1] = d[i + 2] = g0;
        } else {
          d[i] = Math.max(0, Math.min(255, d[i] + n));
          d[i + 1] = Math.max(0, Math.min(255, d[i + 1] + n * 0.85));
          d[i + 2] = Math.max(0, Math.min(255, d[i + 2] + n * 1.2));
        }
      }
      ctx.putImageData(img, 0, 0);
      return { canvas, ctx };
    }
    case 'watermark': {
      const fs = Math.max(10, Math.round((w * (op.scale ?? 6)) / 100));
      ctx.font = `600 ${fs}px "Segoe UI", system-ui, sans-serif`;
      ctx.textBaseline = 'top';
      ctx.fillStyle = op.color || '#ffffff';
      const txt = op.text || '\u00a9';
      const pad = Math.round(fs * 0.6);
      const tw = ctx.measureText(txt).width;
      if (op.tile) {
        ctx.globalAlpha = (op.opacity ?? 18) / 100;
        ctx.save();
        ctx.translate(w / 2, h / 2);
        ctx.rotate((-24 * Math.PI) / 180);
        ctx.translate(-w, -h);
        const sxs = tw + fs * 2.2;
        const sys = fs * 2.6;
        for (let y = 0; y < h * 2; y += sys) for (let x = (Math.round(y / sys) % 2) * sxs * 0.5; x < w * 1.6; x += sxs) ctx.fillText(txt, x, y);
        ctx.restore();
        ctx.globalAlpha = 1;
      } else {
        const pos = Math.max(1, Math.min(9, op.pos ?? 9));
        const col = (pos - 1) % 3;
        const row = Math.floor((pos - 1) / 3);
        const x = col === 0 ? pad : col === 1 ? (w - tw) / 2 : w - tw - pad;
        const y = row === 0 ? pad : row === 1 ? (h - fs) / 2 : h - fs - pad;
        ctx.globalAlpha = (op.opacity ?? 55) / 100;
        ctx.shadowColor = 'rgba(0,0,0,0.45)';
        ctx.shadowBlur = fs * 0.14;
        ctx.fillText(txt, x, y);
        ctx.shadowBlur = 0;
        ctx.globalAlpha = 1;
      }
      return { canvas, ctx };
    }
    case 'blurbokeh': {
      const r = Math.max(4, op.radius ?? 26);
      const focus = Math.max(0.05, Math.min(0.9, (op.focus ?? 0.32) * (Math.min(w, h) / 2)));
      const blurred = new OffscreenCanvas(w, h);
      const bx = blurred.getContext('2d')!;
      bx.filter = `blur(${Math.max(1, Math.round(r / 3))}px)`;
      bx.drawImage(canvas, 0, 0);
      bx.filter = 'none';
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, w, h);
      ctx.arc(w / 2, h / 2, Math.round(focus * Math.min(w, h)), 0, Math.PI * 2, true);
      ctx.clip('evenodd');
      ctx.drawImage(blurred, 0, 0);
      ctx.restore();
      const step = Math.max(14, Math.round(Math.min(w, h) / 26));
      const img = ctx.getImageData(0, 0, w, h);
      const d = img.data;
      ctx.globalAlpha = 0.16;
      let sd = 77;
      const rn = () => ((sd = (sd * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
      for (let y = step; y < h; y += step) {
        for (let x = step; x < w; x += step) {
          const i = (y * w + x) * 4;
          const l0 = (d[i] + d[i + 1] + d[i + 2]) / 765;
          if (l0 > 0.86 && Math.hypot(x - w / 2, y - h / 2) > focus && rn() > 0.62) {
            ctx.beginPath();
            ctx.fillStyle = '#ffffff';
            ctx.arc(x, y, Math.round(r * (0.5 + rn() * 0.7)), 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }
      ctx.globalAlpha = 1;
      return { canvas, ctx };
    }
    case 'warp': {
      // keystone-style vertical perspective: rows near the top compress,
      // bottom expands (48 clipped horizontal bands, cheap and artefact-light)
      const k = Math.max(0, Math.min(40, op.skew ?? 10)) / 100;
      const t = new OffscreenCanvas(w, h);
      const tx = t.getContext('2d')!;
      tx.imageSmoothingQuality = 'high';
      const N = 48;
      const mapY = (f: number) => f * h + k * h * (0.5 - f) * (1 - f) * 2; // f in 0..1
      for (let r = 0; r < N; r++) {
        const sy0 = (r / N) * h;
        const sy1 = ((r + 1) / N) * h;
        const ty0 = mapY(r / N);
        const ty1 = mapY((r + 1) / N);
        tx.drawImage(canvas, 0, sy0, w, sy1 - sy0, 0, ty0, w, Math.max(1, ty1 - ty0 + 1));
      }
      return { canvas: t, ctx: tx };
    }
    case 'skin': {
      const a = Math.max(0, Math.min(100, op.amount ?? 50)) / 100;
      const blur = new OffscreenCanvas(w, h);
      const bx = blur.getContext('2d')!;
      bx.filter = `blur(${Math.max(1, Math.round(Math.min(w, h) / 260))}px)`;
      bx.drawImage(canvas, 0, 0);
      bx.filter = 'none';
      const orig = ctx.getImageData(0, 0, w, h);
      const soft = bx.getImageData(0, 0, w, h);
      const out = new ImageData(w, h);
      const od = out.data;
      const sd2 = orig.data;
      const ld = soft.data;
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const i = (y * w + x) * 4;
          let edge = 0;
          for (let c = 0; c < 3; c++) {
            const gx = (x + 1 < w ? sd2[i + 4 + c] : sd2[i + c]) - (x > 0 ? sd2[i - 4 + c] : sd2[i + c]);
            const gy = (y + 1 < h ? sd2[i + w * 4 + c] : sd2[i + c]) - (y > 0 ? sd2[i - w * 4 + c] : sd2[i + c]);
            edge += gx * gx + gy * gy;
          }
          const e = Math.min(1, Math.sqrt(edge / 3) / 28);
          const mix = a * (1 - e);
          od[i] = ld[i] + (sd2[i] - ld[i]) * mix;
          od[i + 1] = ld[i + 1] + (sd2[i + 1] - ld[i + 1]) * mix;
          od[i + 2] = ld[i + 2] + (sd2[i + 2] - ld[i + 2]) * mix;
          od[i + 3] = sd2[i + 3];
        }
      }
      ctx.putImageData(out, 0, 0);
      return { canvas, ctx };
    }
    case 'redeye': {
      const img = ctx.getImageData(0, 0, w, h);
      const d = img.data;
      for (let i = 0; i < d.length; i += 4) {
        const r0 = d[i];
        const g0 = d[i + 1];
        const b0 = d[i + 2];
        if (r0 > 78 && r0 > g0 * 1.55 && r0 > b0 * 1.55) {
          const lum0 = (g0 + b0) / 2;
          d[i] = Math.round(Math.min(r0 * 0.55, lum0 * 1.4 + 24));
          d[i + 1] = Math.round(lum0 * 0.7 + d[i] * 0.22);
          d[i + 2] = Math.round(lum0 * 0.72 + d[i] * 0.2);
        }
      }
      ctx.putImageData(img, 0, 0);
      return { canvas, ctx };
    }
  }
}

function drawScaledBitmap(canvas: OffscreenCanvas, dw: number, dh: number): { canvas: OffscreenCanvas; ctx: OffscreenCanvasRenderingContext2D } {
  const t = new OffscreenCanvas(dw, dh);
  const x = t.getContext('2d')!;
  x.imageSmoothingEnabled = true;
  x.imageSmoothingQuality = 'high';
  x.drawImage(canvas, 0, 0, dw, dh);
  return { canvas: t, ctx: x };
}

/** Unsharp mask: identity + amount * (center - blurred 4-neighbour). */
function sharpen(img: ImageData, amount: number): ImageData {
  const { width: w, height: h, data } = img;
  const out = new ImageData(w, h);
  const o = out.data;
  const a = Math.max(0, Math.min(2, amount));
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      for (let c = 0; c < 3; c++) {
        const up = y > 0 ? data[i - w * 4 + c] : data[i + c];
        const dn = y < h - 1 ? data[i + w * 4 + c] : data[i + c];
        const lf = x > 0 ? data[i - 4 + c] : data[i + c];
        const rt = x < w - 1 ? data[i + 4 + c] : data[i + c];
        const v = data[i + c] * (1 + a) - (a / 4) * (up + dn + lf + rt);
        o[i + c] = v < 0 ? 0 : v > 255 ? 255 : v;
      }
      o[i + 3] = data[i + 3];
    }
  }
  return out;
}
