import { openLibDoc } from './io';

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
  doc.cleanup();
  return out;
}

/** Per-page size + rotation from the box data, no rendering. */
export async function pageSizes(bytes: Uint8Array): Promise<{ w: number; h: number; rot: number }[]> {
  const doc = await openLibDoc(bytes);
  const out = doc.getPages().map((p: any) => {
    const { width, height } = p.getSize();
    return { w: Math.round(width * 10) / 10, h: Math.round(height * 10) / 10, rot: (p.getRotation().angle as number) % 360 };
  });
  doc.cleanup();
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
