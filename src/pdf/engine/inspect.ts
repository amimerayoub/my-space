import { openLibDoc } from './io';
import { loadPdfLib } from './loader';

/* ---------------------------------------------------------------------------
   Byte-level inspection that needs no library: version header, encryption
   marker, linearized hint, trailer id. The deeper object walk (structure,
   fonts, color spaces) runs on pdf.js in the inspectors.
   ------------------------------------------------------------------------- */

export interface PdfHeaderInfo {
  version: string;
  encrypted: boolean;
  linearized: boolean;
  headerBytes: number;
}

export function headerInfo(bytes: Uint8Array): PdfHeaderInfo {
  const head = new TextDecoder('latin1').decode(bytes.subarray(0, 1024));
  const m = /%PDF-(\d+\.\d+)/.exec(head);
  const tail = new TextDecoder('latin1').decode(bytes.subarray(Math.max(0, bytes.length - 2048)));
  return {
    version: m ? m[1] : 'unknown',
    encrypted: /\/Encrypt\b/.test(tail) || /\/Encrypt\b/.test(head),
    linearized: /\/Linearized\s+(1|true)\b/.test(head),
    headerBytes: 8,
  };
}

/** Info dictionary as plain strings; every field optional. */
export async function readInfo(bytes: Uint8Array): Promise<Record<string, string>> {
  const doc = await openLibDoc(bytes);
  const get = (fn: string) => {
    try {
      const v = (doc as any)[fn]?.();
      return v == null ? '' : String(v);
    } catch {
      return '';
    }
  };
  const out: Record<string, string> = {};
  const fields: [string, string][] = [
    ['getTitle', 'Title'],
    ['getAuthor', 'Author'],
    ['getSubject', 'Subject'],
    ['getKeywords', 'Keywords'],
    ['getCreator', 'Creator'],
    ['getProducer', 'Producer'],
    ['getCreationDate', 'CreationDate'],
    ['getModificationDate', 'ModificationDate'],
  ];
  for (const [fn, label] of fields) {
    const v = get(fn);
    if (v) out[label] = v;
  }
  out['Pages'] = String(doc.getPageCount());
  return out;
}

/** Per-page size + rotation from the box data, no rendering. */
export async function pageSizes(bytes: Uint8Array): Promise<{ w: number; h: number; rot: number }[]> {
  const doc = await openLibDoc(bytes);
  const out = doc.getPages().map((p: any) => {
    const { width, height } = p.getSize();
    return { w: Math.round(width * 10) / 10, h: Math.round(height * 10) / 10, rot: (p.getRotation().angle as number) % 360 };
  });
  return out;
}

/** Nearest common paper name for a pt size (portrait values). */
export function paperName(w: number, h: number): string {
  const swap = w > h;
  const [pw, ph] = swap ? [h, w] : [w, h];
  const P: [string, number, number][] = [
    ['A3', 841.9, 1190.6],
    ['A4', 595.3, 841.9],
    ['A5', 419.5, 595.3],
    ['Letter', 612, 792],
    ['Legal', 612, 1008],
    ['Tabloid', 792, 1224],
  ];
  let best = 'Custom';
  let bestErr = Infinity;
  for (const [name, aw, ah] of P) {
    const err = Math.abs(pw - aw) + Math.abs(ph - ah);
    if (err < bestErr) {
      bestErr = err;
      best = name;
    }
  }
  return bestErr > 24 ? 'Custom' : `${best}${swap ? ' landscape' : ''}`;
}

/* ---------- deep structure scans (used by PDF Lab, unit-tested in node) ---- */

/* pdf-lib 1.17's context-resolving lookup throws on streams' own dict entries;
   the underlying JS Map is the stable read path. */
function rawGet(obj: any, name: string, PDFName: any): any {
  try {
    return obj?.dict?.get?.(PDFName.of(name));
  } catch {
    return undefined;
  }
}

/** Fonts declared anywhere in the file: name, type, embedding. */
export async function fontInventory(bytes: Uint8Array): Promise<{ base: string; subtype: string; embedded: boolean; pages: number }[]> {
  const lib = await loadPdfLib();
  const { PDFName } = lib as any;
  const doc = await openLibDoc(bytes);
  const map = new Map<string, { base: string; subtype: string; embedded: boolean; pages: number }>();
  for (let i = 0; i < doc.getPageCount(); i++) {
    const page = doc.getPage(i);
    const res = page.node?.lookup?.(PDFName.of('Resources'));
    const fonts = res?.lookup?.(PDFName.of('Font'));
    if (!fonts?.keys) continue;
    for (const key of fonts.keys()) {
      const f = fonts.lookup?.(key);
      if (!f?.keys) continue;
      const base = String(rawGet(f, 'BaseFont', PDFName) ?? key.toString?.() ?? '?').replace(/^\//, '');
      const subtype = String(rawGet(f, 'Subtype', PDFName) ?? '').replace(/^\//, '');
      const fd = rawGet(f, 'FontDescriptor', PDFName) ?? f;
      const embedded = !!((fd?.has?.(PDFName.of('FontFile')) || fd?.has?.(PDFName.of('FontFile2')) || fd?.has?.(PDFName.of('FontFile3'))) ?? false);
      const hit = map.get(base) ?? { base, subtype, embedded, pages: 0 };
      hit.pages += 1;
      map.set(base, hit);
    }
  }
  return [...map.values()].sort((a, b) => a.base.localeCompare(b.base));
}

/** Color spaces referenced by page resources, per document. */
export async function colorSpaceInventory(bytes: Uint8Array): Promise<{ name: string; pages: number }[]> {
  const lib = await loadPdfLib();
  const { PDFName } = lib as any;
  const doc = await openLibDoc(bytes);
  const map = new Map<string, number>();
  for (let i = 0; i < doc.getPageCount(); i++) {
    const page = doc.getPage(i);
    const res = page.node?.lookup?.(PDFName.of('Resources'));
    const cs = res?.lookup?.(PDFName.of('ColorSpace'));
    const seen = new Set<string>();
    if (cs?.keys) {
      for (const key of cs.keys()) {
        const v = cs.lookup?.(key);
        const label = Array.isArray(v?.arr) ? String(v.arr[0]) : String(v?.encodedName ?? v);
        seen.add(label.replace(/^\//, '') || key.toString?.() || '?');
      }
    }
    // Device* spaces are implicit when no /ColorSpace entry exists
    if (!seen.size) seen.add('DeviceRGB (default)');
    for (const s of seen) map.set(s, (map.get(s) ?? 0) + 1);
  }
  return [...map.entries()].map(([name, pages]) => ({ name, pages })).sort((a, b) => b.pages - a.pages);
}

/** Embedded files (attachments) via pdf-lib Names tree: [{name, size}]. */
export async function attachmentIndex(bytes: Uint8Array): Promise<{ name: string; size: number; ref: any }[]> {
  const lib = await loadPdfLib();
  const { PDFName } = lib as any;
  const doc = await openLibDoc(bytes);
  const out: { name: string; size: number; ref: any }[] = [];
  const names = doc.catalog?.lookup?.(PDFName.of('Names'));
  const ef = names?.lookup?.(PDFName.of('EmbeddedFiles'));
  const arr = ef?.lookup?.(PDFName.of('Names'));
  const list = arr?.arr ?? (Array.isArray(arr) ? arr : null);
  if (list) {
    for (let i = 0; i + 1 < list.length; i += 2) {
      const name = String(list[i]);
      const spec = doc.context?.lookup?.(list[i + 1]);
      const fs = spec?.lookup?.(PDFName.of('FS'));
      const stream = fs ? doc.context?.lookup?.(fs) : null;
      out.push({ name: name.replace(/^\//, ''), size: stream?.contents?.length ?? 0, ref: stream });
    }
  }
  return out;
}

/** Structure report from raw bytes; chunked scan so a 200 MB file fits in RAM. */
export function structureReport(bytes: Uint8Array): { version: string; linearized: boolean; xrefStreams: boolean; objectCount: number; startxref: number; encrypted: boolean; producer: string } {
  const t = new TextDecoder('latin1');
  const head = t.decode(bytes.subarray(0, Math.min(bytes.length, 4096)));
  const tail = t.decode(bytes.subarray(Math.max(0, bytes.length - 2048)));
  const sx = /startxref\s+(\d+)/.exec(tail);
  let objectCount = 0;
  const xrefStreams = tail.includes('/Type/XRef');
  const CH = 4 << 20;
  for (let off = 0; off < bytes.length; off += CH) {
    const part = t.decode(bytes.subarray(off, Math.min(off + CH, bytes.length)));
    objectCount += (part.match(/\b\d+\s+\d+\s+obj\b/g) ?? []).length;
    // objects packed into object streams: /Type /ObjStm ... /N <count>
    for (const m of part.matchAll(/\/ObjStm\b[^>]*?\/N\s+(\d+)/g)) objectCount += Number(m[1]);
    for (const m of part.matchAll(/\/N\s+(\d+)[^>]*?\/ObjStm\b/g)) objectCount += Number(m[1]);
  }
  const encWindow = t.decode(bytes.subarray(0, Math.min(bytes.length, 16384)));
  return {
    version: /%PDF-(\d+\.\d+)/.exec(head)?.[1] ?? '?',
    linearized: head.includes('/Linearized'),
    xrefStreams,
    objectCount,
    startxref: sx ? Number(sx[1]) : -1,
    encrypted: /\/Encrypt\b/.test(tail) || /\/Encrypt\b/.test(encWindow),
    producer: /\/Producer\s*\(([^)]{0,120})\)/.exec(tail + encWindow)?.[1] ?? '',
  };
}

/** Whole-file image inventory in bytes (for the size analyzer). */
export async function imageWeight(bytes: Uint8Array): Promise<{ count: number; total: number; biggest: { name: string; size: number } | null; perPage: number[] }> {
  const lib = await loadPdfLib();
  const { PDFName } = lib as any;
  const doc = await openLibDoc(bytes);
  let count = 0;
  let total = 0;
  let biggest: { name: string; size: number } | null = null;
  const perPage: number[] = [];
  for (let i = 0; i < doc.getPageCount(); i++) {
    let pageBytes = 0;
    const page = doc.getPage(i);
    const res = page.node?.lookup?.(PDFName.of('Resources'));
    const xobjs = res?.lookup?.(PDFName.of('XObject'));
    if (xobjs?.keys) {
      for (const key of xobjs.keys()) {
        const obj = xobjs.lookup?.(key);
        if (String(rawGet(obj, 'Subtype', PDFName) ?? '') !== '/Image') continue;
        const size = obj?.contents?.length ?? 0;
        count += 1;
        total += size;
        pageBytes += size;
        if (!biggest || size > biggest.size) biggest = { name: `${String(key).replace(/^\//, '')} (page ${i + 1})`, size };
      }
    }
    perPage.push(pageBytes);
  }
  return { count, total, biggest, perPage };
}
