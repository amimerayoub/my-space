import { describe, expect, it } from 'vitest';
import { probeSize } from '@/image/engine/probe';
import { checkBatchCount, checkDecodeSize, MemoryBudget, formatBytes } from '@/image/engine/limits';
import { containerFormat, readMetadata, stripMetadata } from '@/image/engine/metadata';
import { encodeBmp, encodeIco, searchTargetSize, quantizeImageData } from '@/image/engine/encode';
import { sanitizeSvg } from '@/image/engine/decode';
import { buildRegistry } from '@/image/engine/registry';
import { applyTemplate, extForMime } from '@/image/convert/export';
import tools from '@/apps/imagesuite/tools.json';

/* Node-side engine tests: pure byte logic (probe, limits, lossless strip,
   writers, target-size search, registry, SVG sanitizer, naming). Anything
   that needs createImageBitmap/OffscreenCanvas is covered by the browser
   e2e suite instead. */

const enc = (s: string) => new TextEncoder().encode(s);
const cat = (...parts: Uint8Array[]) => {
  const n = parts.reduce((a, p) => a + p.length, 0);
  const out = new Uint8Array(n);
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
};
const u8 = (...b: number[]) => Uint8Array.from(b);
const u32le = (n: number) => Uint8Array.from([n & 255, (n >>> 8) & 255, (n >>> 16) & 255, (n >>> 24) & 255]);
const u32be = (n: number) => Uint8Array.from([(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]);

/* --------------------------------------------------------------- fixtures */

function jpegWith(appSegments: Uint8Array[], scan: Uint8Array): Uint8Array {
  const app0 = u8(0xff, 0xe0, 0x00, 0x10, ...enc('JFIF\0'), 1, 1, 0, ...new Uint8Array(6));
  const sof = u8(0xff, 0xc0, 0x00, 0x11, 8, 0, 0x10, 0, 3, 3, 1, 17, 0, 2, 17, 1, 3, 17, 1);
  const sos = u8(0xff, 0xda, 0x00, 0x0c, 3, 1, 0, 2, 17, 3, 17, 0, 63, 0);
  return cat(u8(0xff, 0xd8), app0, ...appSegments, sof, sos, scan, u8(0xff, 0xd9));
}

/** Tiny little-endian TIFF: IFD0 with given entries + heap. */
function tiffBlock(entries: { tag: number; type: number; count: number; value: number }[], heap: Uint8Array, heapStart = 8 + 2 + entries.length * 12 + 4): Uint8Array {
  const head = cat(enc('II'), u8(42, 0), u32le(8));
  const body = new Uint8Array(2 + entries.length * 12 + 4);
  const v = new DataView(body.buffer);
  v.setUint16(0, entries.length, true);
  entries.forEach((e, i) => {
    const o = 2 + i * 12;
    v.setUint16(o, e.tag, true);
    v.setUint16(o + 2, e.type, true);
    v.setUint32(o + 4, e.count, true);
    v.setUint32(o + 8, e.value, true);
  });
  v.setUint32(2 + entries.length * 12, 0, true);
  void heapStart;
  return cat(head, body, heap);
}
const u16le = (n: number) => Uint8Array.from([n & 255, n >> 8]);

function app1Exif(): Uint8Array {
  // heap: "TestCam\0" at offset 0 of heap; orientation SHORT inline.
  const heap = enc('TestCam\0');
  const t = tiffBlock([{ tag: 0x010f, type: 2, count: 8, value: heapStart() }, { tag: 0x0112, type: 3, count: 1, value: 6 }], heap);
  function heapStart() {
    return 8 + 2 + 2 * 12 + 4; // after IFD0 (2 entries) + next-ifd pointer
  }
  void t;
  const payload = cat(enc('Exif\0\0'), t);
  return cat(u8(0xff, 0xe1, ((payload.length + 2) >> 8) & 255, (payload.length + 2) & 255), payload);
}

/* ------------------------------------------------------------------- probe */

describe('probeSize', () => {
  it('reads PNG / GIF / BMP / ICO / WebP headers', () => {
    const png = cat(u8(0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 13), u32be(13), enc('IHDR'), u32be(640), u32be(480), new Uint8Array(10));
    expect(probeSize(png)).toEqual({ w: 640, h: 480 });
    const gif = cat(enc('GIF89a'), u16le(320), u16le(200), new Uint8Array(50));
    expect(probeSize(gif)).toEqual({ w: 320, h: 200 });
    const bmp = cat(enc('BM'), new Uint8Array(16), u32le(64), u32le(32), new Uint8Array(40));
    expect(probeSize(bmp)).toEqual({ w: 64, h: 32 });
    const ico = u8(0, 0, 1, 0, 1, 0, 32, 32, ...new Uint8Array(20));
    expect(probeSize(ico)).toEqual({ w: 32, h: 32 });
    const vp8 = cat(enc('RIFF'), u32le(100), enc('WEBP'), enc('VP8 '), u32le(20), u8(0, 0, 0, 0x9d, 0x01, 0x2a, 0x90, 0x01, 0xc8, 0x00), new Uint8Array(20));
    expect(probeSize(vp8)).toEqual({ w: 400, h: 200 });
  });
});

/* ------------------------------------------------------------------ limits */

describe('limits', () => {
  it('refuses >64MP but offers auto-downscale', () => {
    const ok = checkDecodeSize(8000, 6000, 5_000_000);
    expect(ok.ok).toBe(true);
    const big = checkDecodeSize(12000, 10000, 8_000_000);
    expect(big.ok).toBe(false);
    expect(big.downscale).toBeGreaterThan(0.6);
    expect(big.downscale).toBeLessThan(1);
    expect(big.error).toContain('64 MP');
  });
  it('flags decompression bombs', () => {
    const r = checkDecodeSize(30000, 30000, 40_000);
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/bomb/i);
  });
  it('caps batch size (200 / 50 low-resource)', () => {
    expect(checkBatchCount(200, false).ok).toBe(true);
    expect(checkBatchCount(201, false).ok).toBe(false);
    expect(checkBatchCount(51, true).ok).toBe(false);
  });
  it('memory budget reserves and releases', () => {
    const b = new MemoryBudget(100 * 1024 * 1024);
    expect(b.tryReserve(2000, 2000)).toBe(true);
    expect(b.tryReserve(4000, 4000)).toBe(false);
    b.release(2000, 2000);
    expect(b.inUse).toBe(0);
  });
  it('formats bytes', () => {
    expect(formatBytes(999)).toBe('999 B');
    expect(formatBytes(2048)).toBe('2.0 KB');
    expect(formatBytes(3_500_000)).toBe('3.34 MB');
  });
});

/* ---------------------------------------------------------------- metadata */

describe('metadata strip (lossless)', () => {
  it('JPEG: removes APP1 EXIF, keeps pixels byte-identical, keeps ICC', () => {
    const scan = u8(0x11, 0x22, 0x33, 0x44, 0x55, 0x66, 0x77, 0x88);
    const icc = u8(0xff, 0xe2, 0x00, 0x12, ...enc('ICC_PROFILE\0'), 1, 2, 3, 4);
    const file = jpegWith([app1Exif(), icc], scan);
    const r = stripMetadata(file);
    expect(r.format).toBe('jpeg');
    expect(r.removed.some((x) => /APP1/.test(x.name))).toBe(true);
    // SOI + APP0 + ICC + SOF/SOS headers + the scan payload + EOI must all survive
    expect(containerFormat(r.bytes)).toBe('jpeg');
    const src = String.fromCharCode(...scan);
    const out = String.fromCharCode(...r.bytes);
    expect(out).toContain(src);
    expect(out).toContain('JFIF');
    expect(out).toContain('ICC_PROFILE');
    expect(out).not.toContain('Exif');
    // keepIcc:false drops it
    expect(stripMetadata(file, { keepIcc: false }).removed.some((x) => /ICC/.test(x.name))).toBe(true);
  });

  it('PNG: removes eXIf/tEXt chunks, keeps IHDR+IDAT byte-identical', () => {
    const chunk = (type: string, data: Uint8Array) => cat(u32be(data.length), enc(type), data, u32be(0x12345678));
    const ihdr = chunk('IHDR', cat(u32be(10), u32be(20), u8(8, 2, 0, 0, 0)));
    const idat = chunk('IDAT', u8(1, 2, 3, 4, 5));
    const exif = chunk('eXIf', u8(9, 9));
    const text = chunk('tEXt', enc('Comment\0hi'));
    const file = cat(u8(0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 13), ihdr, exif, text, idat, chunk('IEND', new Uint8Array(0)));
    const r = stripMetadata(file);
    expect(r.removed.map((x) => x.name).sort()).toEqual(['PNG eXIf', 'PNG tEXt']);
    const outStr = String.fromCharCode(...r.bytes);
    expect(outStr).toContain(String.fromCharCode(...ihdr));
    expect(outStr).toContain(String.fromCharCode(...idat));
    expect(outStr).not.toContain('Comment');
  });

  it('WebP: removes EXIF/XMP chunks and fixes the RIFF size', () => {
    const vp8 = cat(enc('VP8 '), u32le(4), u8(1, 2, 3, 4));
    const exif = cat(enc('EXIF'), u32le(2), u8(5, 6));
    const xmp = cat(enc('XMP '), u32le(2), u8(7, 8));
    const body = cat(enc('WEBP'), vp8, exif, xmp);
    const file = cat(enc('RIFF'), u32le(body.length), body);
    const r = stripMetadata(file);
    expect(r.removed.map((x) => x.name).sort()).toEqual(['WebP EXIF', 'WebP XMP']);
    const v = new DataView(r.bytes.buffer);
    expect(v.getUint32(4, true)).toBe(4 + vp8.length); // 'WEBP' + VP8 chunk
    expect(String.fromCharCode(...r.bytes.subarray(0, 4))).toBe('RIFF');
    expect(String.fromCharCode(...r.bytes.subarray(12, 16))).toBe('VP8 ');
  });

  it('reads EXIF make/orientation from a JPEG APP1', () => {
    const file = jpegWith([app1Exif()], u8(1, 2));
    const m = readMetadata(file);
    expect(m.make).toBe('TestCam');
    expect(m.orientation).toBe(6);
  });

  it('unknown containers pass through untouched', () => {
    const junk = u8(1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13);
    const r = stripMetadata(junk);
    expect(r.bytes).toBe(junk);
    expect(r.removed).toEqual([]);
  });
});

/* ------------------------------------------------------------------ writers */

describe('BMP / ICO writers', () => {
  const fakeImageData = (w: number, h: number, px: (x: number, y: number) => [number, number, number, number]) => {
    const data = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) data.set(px(x, y), (y * w + x) * 4);
    return { width: w, height: h, data } as ImageData;
  };

  it('BMP header is valid 32bpp BI_RGB and rows are bottom-up BGRA', async () => {
    const img = fakeImageData(2, 2, (x, y) => (y === 0 ? [255, 0, 0, 255] : [0, 0, 255, 255]));
    const blob = encodeBmp(img);
    expect(blob.type).toBe('image/bmp');
    const u = new Uint8Array(await blob.arrayBuffer());
    const v = new DataView(u.buffer);
    expect(String.fromCharCode(u[0], u[1])).toBe('BM');
    expect(v.getUint32(2, true)).toBe(u.length);
    expect(v.getUint32(10, true)).toBe(54);
    expect(v.getInt32(18, true)).toBe(2);
    expect(v.getInt32(22, true)).toBe(2);
    expect(v.getUint16(28, true)).toBe(32);
    // top row of the file is the bottom row of the image (blue first)
    expect([u[54], u[55], u[56], u[57]]).toEqual([255, 0, 0, 255]);
  });

  it('ICO wraps PNG frames with correct directory entries', async () => {
    const png = new Blob([u8(137, 80, 78, 71)], { type: 'image/png' });
    const blob = await encodeIco([
      { blob: png, w: 16, h: 16 },
      { blob: png, w: 256, h: 256 },
    ]);
    const u = new Uint8Array(await blob.arrayBuffer());
    const v = new DataView(u.buffer);
    expect(v.getUint16(2, true)).toBe(1);
    expect(v.getUint16(4, true)).toBe(2);
    expect(u[6]).toBe(16);
    expect(u[6 + 16]).toBe(0); // 256 encodes as 0
    expect(v.getUint32(6 + 16 + 8, true)).toBe(4); // bytesInRes
    expect(v.getUint32(6 + 12, true)).toBe(6 + 2 * 16); // first data offset
  });
});

/* ------------------------------------------------------ target-size search */

describe('searchTargetSize', () => {
  const fakeEncoder = (at: (q: number) => number) => async (q: number) => new Blob([new Uint8Array(Math.round(at(q)))], { type: 'image/webp' });

  it('converges within 5 % on a monotone size curve', async () => {
    const size = (q: number) => 500_000 * q + 10_000; // 10 KB .. 510 KB
    const r = await searchTargetSize(fakeEncoder(size), 100_000);
    expect(r.blob.size).toBeLessThanOrEqual(100_000);
    expect(r.blob.size).toBeGreaterThanOrEqual(95_000);
  });
  it('returns max quality when already under target', async () => {
    const r = await searchTargetSize(fakeEncoder(() => 1000), 50_000);
    expect(r.quality).toBe(0.98);
  });
  it('returns best effort when target is unreachable', async () => {
    const r = await searchTargetSize(fakeEncoder((q) => 1_000_000 * q), 100);
    expect(r.quality).toBe(0.05);
  });
});

/* ---------------------------------------------------------------- quantize */

describe('quantizeImageData', () => {
  it('reduces to <= N distinct colors and keeps alpha', () => {
    (globalThis as Record<string, unknown>).ImageData = class {
      width: number;
      height: number;
      data: Uint8ClampedArray;
      constructor(w: number, h: number) {
        this.width = w;
        this.height = h;
        this.data = new Uint8ClampedArray(w * h * 4);
      }
    };
    const w = 64,
      h = 64;
    const img = new ImageData(w, h);
    for (let i = 0; i < w * h; i++) {
      img.data.set([i % 256, (i * 7) % 256, (i * 13) % 256, i % 2 === 0 ? 255 : 128], i * 4);
    }
    const out = quantizeImageData(img, 16);
    const colors = new Set<string>();
    for (let i = 0; i < w * h; i++) colors.add(`${out.data[i * 4]},${out.data[i * 4 + 1]},${out.data[i * 4 + 2]}`);
    expect(colors.size).toBeLessThanOrEqual(16);
    expect(out.data[3]).toBe(255);
    expect(out.data[4 * (w * h - 1) + 3]).toBe(128);
  });
});

/* ------------------------------------------------------------------- svg */

describe('sanitizeSvg', () => {
  it('strips scripts, foreignObject, event handlers and external refs', () => {
    const dirty = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10" onload="steal()">
      <script>alert(1)</script>
      <foreignObject><div>html</div></foreignObject>
      <image href="https://evil.example/x.png"/>
      <image xlink:href="http://evil.example/y.png"/>
      <rect fill="url(https://evil.example/grad)" width="10" height="10"/>
      <use href="#ok"/>
      <image href="data:image/png;base64,AAA"/>
    </svg>`;
    const clean = sanitizeSvg(dirty);
    expect(clean).not.toContain('alert');
    expect(clean).not.toContain('foreignObject');
    expect(clean).not.toContain('evil.example');
    expect(clean).not.toContain('onload');
    expect(clean).toContain('href="#ok"');
    expect(clean).toContain('data:image/png');
  });
});

/* ---------------------------------------------------------------- registry */

describe('tool registry', () => {
  const reg = buildRegistry(tools as never);
  it('covers all 99 slugs with the spec split 39/34/17/9', () => {
    expect(reg.size).toBe(99);
    const byApp = (app: string) => [...reg.values()].filter((t) => t.app === app).length;
    expect(byApp('photo-studio')).toBe(39);
    expect(byApp('convert-lab')).toBe(34);
    expect(byApp('frame-studio')).toBe(17);
    expect(byApp('image-lab')).toBe(9);
  });
  it('marks the 16 + 39 + 9 + 17 live tools as such, the rest soon', () => {
    const live = (app: string) => [...reg.values()].filter((t) => !t.soon && t.app === app);
    expect(live('convert-lab').length).toBe(16);
    expect(live('photo-studio').length).toBe(39);
    expect(live('image-lab').length).toBe(9);
    expect(live('frame-studio').length).toBe(17);
    expect([...reg.values()].every((t) => t.soon || ['convert-lab', 'photo-studio', 'image-lab', 'frame-studio'].includes(t.app))).toBe(true);
    expect(reg.get('browser-frame')?.frame).toBe('browser');
    expect(reg.get('collage-grid')?.frame).toBe('grid');
    expect(reg.get('collage-grid')?.inputs).toBe(9);
    expect(reg.get('histogram')?.view).toBe('histogram');
    expect(reg.get('image-diff')?.inputs).toBe(2);
    expect(reg.get('webp-convert')?.name).toBe('Image Converter');
    expect(reg.get('jpg-to-png')?.preset?.target).toBe('png');
    expect(reg.get('image-to-pdf')?.soon).toBe(true);
    expect(reg.get('crop')?.tab).toBe('crop');
    expect(reg.get('grayscale')?.tab).toBe('filter');
    expect(reg.get('auto-enhance')?.group).toBe('filters');
    expect(reg.get('white-balance')?.group).toBe('adjust');
    expect(reg.get('pixel-zoom')?.tab).toBe('inspect');
  });
});

/* ---------------------------------------------------------------- naming */

describe('export naming', () => {
  const item = { id: 'x', name: 'holiday.photo.jpg', bytes: 1, blob: new Blob([]), url: '' };
  it('applies the template', () => {
    expect(applyTemplate('{name}-{width}x{height}', item, 800, 600, 'webp')).toBe('holiday.photo-800x600.webp');
    expect(applyTemplate('{name}', item, 0, 0, 'png')).toBe('holiday.photo.png');
    expect(extForMime('image/jpeg')).toBe('jpg');
    expect(extForMime('application/zip')).toBe('zip');
  });
});

describe('zip stream', () => {
  it('produces a valid stored-entry ZIP and completes', async () => {
    const { zipStream } = await import('@/image/engine/zip');
    const blob = await zipStream([
      { name: 'a.png', data: Uint8Array.from([1, 2, 3]) },
      { name: 'b.png', data: Uint8Array.from([4, 5, 6]) },
    ]);
    expect(blob.type).toBe('application/zip');
    const u = new Uint8Array(await blob.arrayBuffer());
    expect(String.fromCharCode(u[0], u[1])).toBe('PK');
    const text = new TextDecoder().decode(u.subarray(0, 200));
    expect(text).toContain('a.png');
    expect(text).toContain('b.png');
  });
});
