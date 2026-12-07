/* ---------------------------------------------------------------------------
   Metadata: read (small EXIF/GPS parser) and LOSSLESS strip. Strip never
   re-encodes pixels — it copies every byte of the image payload and only
   removes metadata segments/chunks, so pixel data stays byte-identical.
   All pure ArrayBuffer functions: unit-testable in Node, no DOM.
   ------------------------------------------------------------------------- */

export interface MetaReport {
  kind: 'exif' | 'xmp' | 'icc' | 'text' | 'comment' | 'appn';
  name: string;
  bytes: number;
}

export interface StripResult {
  bytes: Uint8Array;
  removed: MetaReport[];
  format: 'jpeg' | 'png' | 'webp' | 'gif' | 'other';
  note?: string;
}

export interface ExifData {
  orientation?: number;
  make?: string;
  model?: string;
  software?: string;
  dateTime?: string;
  dateTimeOriginal?: string;
  xmp?: boolean;
  icc?: boolean;
  gps?: { lat: number; lon: number; alt?: number };
  width?: number;
  height?: number;
}

const dv = (b: ArrayBuffer | Uint8Array) =>
  new DataView(b instanceof Uint8Array ? b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) : b);

function ascii(u: Uint8Array, off: number, len: number): string {
  let s = '';
  for (let i = 0; i < len; i++) s += String.fromCharCode(u[off + i] ?? 0);
  return s.replace(/\0+$/, '');
}

/* ------------------------------------------------------------------ detect */

export function containerFormat(u: Uint8Array): 'jpeg' | 'png' | 'webp' | 'gif' | 'other' {
  if (u.length > 3 && u[0] === 0xff && u[1] === 0xd8 && u[2] === 0xff) return 'jpeg';
  if (u.length > 8 && u[0] === 0x89 && u[1] === 0x50 && u[2] === 0x4e && u[3] === 0x47) return 'png';
  if (u.length > 12 && ascii(u, 0, 4) === 'RIFF' && ascii(u, 8, 4) === 'WEBP') return 'webp';
  if (u.length > 6 && /^GIF8[79]a$/.test(ascii(u, 0, 6))) return 'gif';
  return 'other';
}

/* --------------------------------------------------------------- EXIF read */

/** Parse a TIFF block (the payload after "Exif\0\0" in JPEG APP1, or a PNG eXIf chunk). */
export function readTiff(t: Uint8Array): ExifData {
  const out: ExifData = {};
  if (t.length < 8) return out;
  const v = dv(t);
  const le = t[0] === 0x49 && t[1] === 0x49;
  if (!le && !(t[0] === 0x4d && t[1] === 0x4d)) return out;
  const g16 = (o: number) => v.getUint16(o, le);
  const g32 = (o: number) => v.getUint32(o, le);
  const ifd = (off: number, want: Record<number, (type: number, count: number, valOff: number) => void>) => {
    if (off + 2 > t.length) return;
    const n = g16(off);
    for (let i = 0; i < n; i++) {
      const e = off + 2 + i * 12;
      if (e + 12 > t.length) return;
      want[g16(e)]?.(g16(e + 2), g32(e + 4), e + 8);
    }
  };
  const str = (type: number, count: number, valOff: number): string | undefined => {
    if (type !== 2) return undefined;
    const src = count <= 4 ? valOff : g32(valOff);
    return ascii(t, src, Math.min(count, t.length - src));
  };
  const rat = (idx: number, valOff: number): number | undefined => {
    const o = g32(valOff) + idx * 8;
    if (o + 8 > t.length) return undefined;
    const num = g32(o), den = g32(o + 4);
    return den ? num / den : undefined;
  };
  const first = g32(4);
  let exifIfd = 0;
  let gpsIfd = 0;
  type Dms = { d?: number; m?: number; s?: number; ref?: number };
  const lat: Dms = {};
  const lon: Dms = {};
  const alt: { v?: number; ref?: number } = {};
  const readDms = (t: Dms, vo: number) => {
    t.d = rat(0, vo);
    t.m = rat(1, vo);
    t.s = rat(2, vo);
  };
  ifd(first, {
    0x0100: (_t, _c, vo) => (out.width = g32(vo)),
    0x0101: (_t, _c, vo) => (out.height = g32(vo)),
    0x010f: (t2, c, vo) => (out.make = str(t2, c, vo)),
    0x0110: (t2, c, vo) => (out.model = str(t2, c, vo)),
    0x0112: (_t, _c, vo) => (out.orientation = g16(vo)),
    0x0131: (t2, c, vo) => (out.software = str(t2, c, vo)),
    0x0132: (t2, c, vo) => (out.dateTime = str(t2, c, vo)),
    0x8769: (_t, _c, vo) => (exifIfd = g32(vo)),
    0x8825: (_t, _c, vo) => (gpsIfd = g32(vo)),
  });
  if (exifIfd)
    ifd(exifIfd, {
      0x9003: (t2, c, vo) => (out.dateTimeOriginal = str(t2, c, vo)),
    });
  if (gpsIfd)
    ifd(gpsIfd, {
      0x0001: (t2, c, vo) => (lat.ref = str(t2, c, vo)?.[0] === 'S' ? -1 : 1),
      0x0002: (_t, c, vo) => c === 3 && readDms(lat, vo),
      0x0003: (t2, c, vo) => (lon.ref = str(t2, c, vo)?.[0] === 'W' ? -1 : 1),
      0x0004: (_t, c, vo) => c === 3 && readDms(lon, vo),
      0x0006: (_t, c, vo) => c === 3 && (alt.v = rat(0, vo)),
      0x0005: (t2, c, vo) => (alt.ref = str(t2, c, vo)?.[0] === '1' ? -1 : 1),
    });
  const toDeg = (x: Dms) => (x.d ?? 0) + (x.m ?? 0) / 60 + (x.s ?? 0) / 3600;
  if (lat.d != null && lon.d != null) out.gps = { lat: toDeg(lat) * (lat.ref ?? 1), lon: toDeg(lon) * (lon.ref ?? 1), alt: alt.v != null ? alt.v * (alt.ref ?? 1) : undefined };
  return out;
}

function findTiffIn(u: Uint8Array): Uint8Array | null {
  const fmt = containerFormat(u);
  if (fmt === 'jpeg') {
    let o = 2;
    while (o + 4 < u.length && u[o] === 0xff) {
      const m = u[o + 1];
      if (m === 0xd9 || m === 0xda) break;
      const len = (u[o + 2] << 8) | u[o + 3];
      if (m === 0xe1 && ascii(u, o + 4, 4) === 'Exif') return u.slice(o + 10, o + 2 + len);
      o += 2 + len;
    }
    return null;
  }
  if (fmt === 'png') {
    let o = 8;
    const v = dv(u);
    while (o + 8 <= u.length) {
      const len = v.getUint32(o);
      const type = ascii(u, o + 4, 4);
      if (type === 'eXIf') return u.slice(o + 8, o + 8 + len);
      if (type === 'IEND') break;
      o += 12 + len;
    }
  }
  return null;
}

export function readMetadata(bytes: Uint8Array): ExifData {
  const out: ExifData = {};
  const t = findTiffIn(bytes);
  if (t) Object.assign(out, readTiff(t));
  const fmt = containerFormat(bytes);
  if (fmt === 'jpeg') {
    let o = 2;
    while (o + 4 < bytes.length && bytes[o] === 0xff) {
      const m = bytes[o + 1];
      if (m === 0xd9 || m === 0xda) break;
      const len = (bytes[o + 2] << 8) | bytes[o + 3];
      const body = ascii(bytes, o + 4, Math.min(len - 2, 32));
      if (body.startsWith('http://ns.adobe.com/xap')) out.xmp = true;
      if (body.startsWith('ICC_PROFILE')) out.icc = true;
      o += 2 + len;
    }
  }
  if (fmt === 'webp') {
    let o = 12;
    const v = dv(bytes);
    while (o + 8 <= bytes.length) {
      const four = ascii(bytes, o, 4);
      const len = v.getUint32(o + 4, true);
      if (four === 'EXIF') {
        const t2 = bytes.slice(o + 8, o + 8 + len);
        Object.assign(out, readTiff(t2));
      }
      if (four === 'XMP ') out.xmp = true;
      if (four === 'ICCP') out.icc = true;
      o += 8 + len + (len & 1);
    }
  }
  return out;
}

/* ------------------------------------------------------------- strip (lossless) */

export interface StripOpts {
  /** Keep the ICC colour profile chunk/segment. Default true. */
  keepIcc?: boolean;
}

export function stripMetadata(bytes: Uint8Array, opts: StripOpts = {}): StripResult {
  const keepIcc = opts.keepIcc !== false;
  const fmt = containerFormat(bytes);
  if (fmt === 'jpeg') return stripJpeg(bytes, keepIcc);
  if (fmt === 'png') return stripPng(bytes, keepIcc);
  if (fmt === 'webp') return stripWebp(bytes, keepIcc);
  if (fmt === 'gif') return { bytes, removed: [], format: 'gif', note: 'GIF metadata (comment/XMP blocks) is left as-is for now - no re-encode happened.' };
  return { bytes, removed: [], format: 'other', note: 'No known metadata container in this format - nothing removed, nothing re-encoded.' };
}

function stripJpeg(u: Uint8Array, keepIcc: boolean): StripResult {
  const out: number[] = [0xff, 0xd8];
  const removed: MetaReport[] = [];
  let o = 2;
  while (o + 2 <= u.length) {
    if (u[o] !== 0xff) break;
    const m = u[o + 1];
    if (m === 0xd9) {
      out.push(0xff, 0xd9);
      break;
    }
    if (m === 0xda) {
      // SOS: copy the entropy-coded remainder verbatim.
      for (let i = o; i < u.length; i++) out.push(u[i]);
      break;
    }
    if (m === 0x01 || (m >= 0xd0 && m <= 0xd7)) {
      out.push(0xff, m);
      o += 2;
      continue;
    }
    const len = (u[o + 2] << 8) | u[o + 3];
    const body = ascii(u, o + 4, Math.min(Math.max(len - 2, 0), 16));
    const isIcc = m === 0xe2 && body.startsWith('ICC_PROFILE');
    const drop =
      (m >= 0xe1 && m <= 0xef && !isIcc) || // APP1..APP15 (EXIF, XMP, IPTC…)
      (m === 0xe2 && !keepIcc) ||
      (m === 0xfe && !keepIcc); // COM comment
    if (drop) removed.push({ kind: m === 0xe1 ? 'exif' : m === 0xe2 ? isIcc ? 'icc' : 'xmp' : m === 0xed ? 'appn' : 'appn', name: `JPEG APP${m - 0xe0}${isIcc ? ' (ICC)' : ''}`, bytes: 2 + len });
    else for (let i = o; i < o + 2 + len && i < u.length; i++) out.push(u[i]);
    o += 2 + len;
  }
  return { bytes: Uint8Array.from(out), removed, format: 'jpeg' };
}

function stripPng(u: Uint8Array, keepIcc: boolean): StripResult {
  let out = u.slice(0, 8);
  const removed: MetaReport[] = [];
  const v = dv(u);
  let o = 8;
  while (o + 8 <= u.length) {
    const len = v.getUint32(o);
    const type = ascii(u, o + 4, 4);
    const total = 12 + len;
    const drop = type === 'eXIf' || type === 'tEXt' || type === 'iTXt' || type === 'zTXt' || type === 'tIME' || (type === 'iCCP' && !keepIcc);
    if (drop) removed.push({ kind: type === 'eXIf' ? 'exif' : type === 'iCCP' ? 'icc' : 'text', name: `PNG ${type}`, bytes: total });
    else {
      const next = new Uint8Array(out.length + total);
      next.set(out);
      next.set(u.subarray(o, o + total), out.length);
      out = next;
    }
    if (type === 'IEND') break;
    o += total;
  }
  return { bytes: out, removed, format: 'png' };
}

function stripWebp(u: Uint8Array, keepIcc: boolean): StripResult {
  const removed: MetaReport[] = [];
  const v = dv(u);
  const parts: Uint8Array[] = [];
  let o = 12;
  while (o + 8 <= u.length) {
    const four = ascii(u, o, 4);
    const len = v.getUint32(o + 4, true);
    const total = 8 + len + (len & 1);
    const drop = four === 'EXIF' || four === 'XMP ' || (four === 'ICCP' && !keepIcc);
    if (drop) removed.push({ kind: four === 'EXIF' ? 'exif' : four === 'XMP ' ? 'xmp' : 'icc', name: `WebP ${four.trim()}`, bytes: total });
    else parts.push(u.subarray(o, Math.min(o + total, u.length)));
    o += total;
  }
  const body = parts.reduce((a, p) => a + p.length, 0);
  const out = new Uint8Array(12 + body);
  out.set(u.subarray(0, 12)); // 'RIFF' + size placeholder + 'WEBP'
  let w = 12;
  for (const p of parts) {
    out.set(p, w);
    w += p.length;
  }
  const size = (body + 4) >>> 0; // RIFF size = 'WEBP' + chunks
  out[4] = size & 0xff;
  out[5] = (size >> 8) & 0xff;
  out[6] = (size >> 16) & 0xff;
  out[7] = (size >> 24) & 0xff;
  return { bytes: out, removed, format: 'webp' };
}
