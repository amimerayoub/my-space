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
