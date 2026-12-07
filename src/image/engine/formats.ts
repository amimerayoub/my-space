/* Minimal local PDF writer: one page per image, JPEG frames embedded DCTDecode.
   No dependencies. Good enough for viewers/printers; not for archival. */


export interface PdfPage {
  /** already-JPEG bytes */
  jpeg: Uint8Array;
  w: number;
  h: number;
}

const enc = (s: string) => new TextEncoder().encode(s);

/** Build a PDF 1.4. Pages are scaled so the longest side is `pageSide` pt. */
export function buildPdf(pages: PdfPage[], pageSide = 842): Uint8Array {
  const chunks: Uint8Array[] = [];
  let len = 0;
  const offs: number[] = [];
  const push = (u: Uint8Array | string) => {
    const b = typeof u === 'string' ? enc(u) : u;
    chunks.push(b);
    len += b.length;
  };
  push('%PDF-1.4\n%\xe2\xe3\xcf\xd3\n');
  // objects: 1=Catalog, 2=Pages, then per page: page, image xobject, contents
  let objId = 3;
  const pageObjs: { id: number; xobj: number; cont: number; w: number; h: number }[] = [];
  for (const p of pages) {
    const scale = pageSide / Math.max(p.w, p.h);
    const pw = Math.max(1, Math.round(p.w * scale));
    const ph = Math.max(1, Math.round(p.h * scale));
    const pageId = objId++;
    const xobjId = objId++;
    const contId = objId++;
    pageObjs.push({ id: pageId, xobj: xobjId, cont: contId, w: pw, h: ph });
    offs[pageId] = len;
    push(
      `${pageId} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pw} ${ph}] /Resources << /XObject << /Im0 ${xobjId} 0 R >> >> /Contents ${contId} 0 R >>\nendobj\n`,
    );
    offs[xobjId] = len;
    push(`${xobjId} 0 obj\n<< /Type /XObject /Subtype /Image /Width ${p.w} /Height ${p.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpeg.length} >>\nstream\n`);
    push(p.jpeg);
    push('\nendstream\nendobj\n');
    offs[contId] = len;
    const content = `q ${pw} 0 0 ${ph} 0 0 cm /Im0 Do Q`;
    push(`${contId} 0 obj\n<< /Length ${content.length} >>\nstream\n${content}\nendstream\nendobj\n`);
  }
  const kids = pageObjs.map((o) => `${o.id} 0 R`).join(' ');
  offs[1] = len;
  push(`1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n`);
  offs[2] = len;
  push(`2 0 obj\n<< /Type /Pages /Count ${pageObjs.length} /Kids [${kids}] >>\nendobj\n`);
  const xrefAt = len;
  const n = objId; // 1..n-1 plus free
  let xref = `xref\n0 ${n}\n0000000000 65535 f \n`;
  for (let i = 1; i < n; i++) xref += `${String(offs[i] ?? 0).padStart(10, '0')} 00000 n \n`;
  push(xref);
  push(`trailer\n<< /Size ${n} /Root 1 0 R >>\nstartxref\n${xrefAt}\n%%EOF\n`);
  const out = new Uint8Array(len);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.length;
  }
  return out;
}

const CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
const crc32 = (b: Uint8Array) => {
  let c = 0xffffffff;
  for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const u32 = (v: number) => new Uint8Array([(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255]);
const ascii = (s: string) => enc(s);

function chunk(type: string, data: Uint8Array): Uint8Array {
  const len = u32(data.length);
  const tp = ascii(type);
  const crc = u32(crc32(new Uint8Array([...tp, ...data])));
  return new Uint8Array([...len, ...tp, ...data, ...crc]);
}

/* ---------------------------------------------------------------- scanning */

/** Best-effort embedded-image scanner for PDF→Images without a renderer.
    Finds DCTDecode streams and full PNG signatures; most scan/image PDFs work. */
export function scanPdfImages(buf: Uint8Array): Uint8Array[] {
  const out: Uint8Array[] = [];
  // JPEG: FF D8 FF ... FF D9
  for (let i = 0; i + 4 < buf.length && out.length < 96; i++) {
    if (buf[i] === 0xff && buf[i + 1] === 0xd8 && buf[i + 2] === 0xff) {
      const cut = findEoi(buf, i);
      if (cut > i && cut - i > 400) {
        out.push(buf.subarray(i, cut));
        i = cut;
      }
    }
  }
  // PNG signatures with a walkable chunk chain ending in IEND
  for (let i = 0; i + 20 < buf.length && out.length < 96; i++) {
    if (buf[i] === 0x89 && buf[i + 1] === 0x50 && buf[i + 2] === 0x4e && buf[i + 3] === 0x47) {
      let j = i + 8;
      let ok = false;
      while (j + 12 <= buf.length) {
        const ln = ((buf[j] << 24) | (buf[j + 1] << 16) | (buf[j + 2] << 8) | buf[j + 3]) >>> 0;
        const ty = String.fromCharCode(buf[j + 4], buf[j + 5], buf[j + 6], buf[j + 7]);
        if (!/^[A-Za-z]{4}$/.test(ty) || ln > 100_000_000 || j + 12 + ln > buf.length) break;
        if (ty === 'IEND') {
          ok = true;
          break;
        }
        j += 12 + ln;
      }
      if (ok) {
        out.push(buf.subarray(i, j + 12));
        i = j + 4;
      }
    }
  }
  return out;
}

function findEoi(buf: Uint8Array, start: number): number {
  for (let j = start + 4; j + 1 < buf.length && j - start < 4_000_000; j++) if (buf[j] === 0xff && buf[j + 1] === 0xd9) return j + 2;
  return -1;
}

/* -------------------------------------------------------------- ICO builder */

export interface IcoSize {
  size: number;
  png: Uint8Array;
}

/** ICO container with PNG-encoded entries (supported by all modern browsers). */
export function buildIco(entries: IcoSize[]): Uint8Array {
  const head = new Uint8Array(6);
  head[2] = 1; // type icon
  head[4] = entries.length & 0xff;
  head[5] = (entries.length >> 8) & 0xff;
  let offset = 6 + entries.length * 16;
  const dir = new Uint8Array(entries.length * 16);
  entries.forEach((e, i) => {
    const at = i * 16;
    dir[at] = e.size >= 256 ? 0 : e.size;
    dir[at + 1] = e.size >= 256 ? 0 : e.size;
    const put32 = (o: number, v: number) => {
      dir[at + o] = v & 255;
      dir[at + o + 1] = (v >> 8) & 255;
      dir[at + o + 2] = (v >> 16) & 255;
      dir[at + o + 3] = (v >> 24) & 255;
    };
    put32(8, e.png.length);
    put32(12, offset);
    offset += e.png.length;
  });
  const out = new Uint8Array(offset);
  out.set(head);
  out.set(dir, 6);
  let o = 6 + entries.length * 16;
  for (const e of entries) {
    out.set(e.png, o);
    o += e.png.length;
  }
  return out;
}

/* ------------------------------------------------------------- APNG builder */

const GLOBAL_CHUNKS = ['gAMA', 'cHRM', 'sRGB', 'iCCP', 'bKGD', 'pHYs', 'tIME', 'tEXt', 'zTXt', 'iTXt'];

function splitPng(png: Uint8Array): { type: string; data: Uint8Array }[] {
  const out: { type: string; data: Uint8Array }[] = [];
  let i = 8;
  while (i + 8 <= png.length) {
    const ln = ((png[i] << 24) | (png[i + 1] << 16) | (png[i + 2] << 8) | png[i + 3]) >>> 0;
    const ty = String.fromCharCode(png[i + 4], png[i + 5], png[i + 6], png[i + 7]);
    out.push({ type: ty, data: png.subarray(i + 8, i + 8 + ln) });
    i += 12 + ln;
  }
  return out;
}

/** Animated PNG from already-encoded PNG frames (spec-correct seq numbering). */
export function buildApng(pngFrames: Uint8Array[], delaysMs: number[], loop = 0): Uint8Array {
  if (pngFrames.length < 1) throw new Error('no frames');
  const dims = pngDims(pngFrames[0]);
  if (!dims) throw new Error('bad frame png');
  const { w, h } = dims;
  let seq = 0;
  const fctl = (k: number) => {
    const delay = Math.max(1, Math.round(delaysMs[k] ?? 100));
    const [num, den] = delay % 10 === 0 ? [delay / 10, 100] : [delay, 1000];
    const d = new Uint8Array(26);
    const dv = new DataView(d.buffer);
    dv.setUint32(0, seq++); // fcTL sequence number
    dv.setUint32(4, w);
    dv.setUint32(8, h);
    dv.setUint32(12, 0);
    dv.setUint32(16, 0);
    dv.setUint16(20, num);
    dv.setUint16(22, den || 1);
    dv.setUint8(24, 0); // blend: source
    dv.setUint8(25, k === pngFrames.length - 1 ? 0 : 1); // dispose background between frames
    return chunk('fcTL', d);
  };
  const parts: Uint8Array[] = [];
  const first = splitPng(pngFrames[0]);
  parts.push(pngFrames[0].subarray(0, 33)); // signature + IHDR
  const actl = new Uint8Array(8);
  new DataView(actl.buffer).setUint32(0, pngFrames.length);
  new DataView(actl.buffer).setUint32(4, loop); // num_plays (0 = infinite)
  parts.push(chunk('acTL', actl));
  for (const c of first) if (GLOBAL_CHUNKS.includes(c.type)) parts.push(chunk(c.type, c.data));
  // frame 0: fcTL then IDAT
  seq = 0;
  parts.push(fctl(0));
  for (const c of first) if (c.type === 'IDAT') parts.push(chunk('IDAT', c.data));
  for (let k = 1; k < pngFrames.length; k++) {
    parts.push(fctl(k));
    for (const c of splitPng(pngFrames[k])) {
      if (c.type !== 'IDAT') continue;
      const head = new Uint8Array(4);
      new DataView(head.buffer).setUint32(0, seq++); // fdAT data follows its fcTL number
      parts.push(chunk('fdAT', new Uint8Array([...head, ...c.data])));
    }
  }
  parts.push(chunk('IEND', new Uint8Array()));
  const total = parts.reduce((a, p) => a + p.length, 0);
  const out = new Uint8Array(total);
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

function pngDims(png: Uint8Array): { w: number; h: number } | null {
  if (png.length < 24 || png[1] !== 0x50) return null;
  const dv = new DataView(png.buffer, png.byteOffset);
  return { w: dv.getUint32(16), h: dv.getUint32(20) };
}

/* ------------------------------------------------------------ RGB565 / misc */

export function rgb565css(r: number, g: number, b: number): [number, number, number] {
  return [((r >> 3) << 3) | (r >> 6), ((g >> 2) << 2) | (g >> 5), ((b >> 3) << 3) | (b >> 6)];
}
