import { containerFormat } from './metadata';
import { MSG } from './types';

/* ---------------------------------------------------------------------------
   Decoding. createImageBitmap with orientation honoured; SVG through a
   sanitized <img> (scripts, foreignObject and external refs stripped).
   Format support is feature-detected once with tiny fixtures so unsupported
   inputs fail with a clear message instead of a silent blank.
   ------------------------------------------------------------------------- */

export interface Decoded {
  bitmap: ImageBitmap;
  w: number;
  h: number;
  format: SniffedFormat;
}

const FIXTURES: Record<string, string> = {
  // 1x1 images, base64.
  webp: 'UklGRhoAAABXRUJQVlA4TA0AAAAvAAAAEAcQERGIiP4HAA==',
  png: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  jpeg: '/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q==',
  avif: 'AAAAH2Z0eXBhdmlmAAAAAGF2aWZtaWYxbWlhZgAAAOptZXRhAAAAAAAAACFoZGxyAAAAAAAAAABwaWN0AAAAAAAAAAAAAAAAAAAAAA5waXRtAAAAAAABAAAALmlpbmYAAAAAAAEAAAABAAAAAQAAACFpcG1hAAAAAAEAAAAIAAAAAWloNjQgAAQABAAAAAEAAAAgacGh5eAAAAEgAAABIAAAAQAAAAAAAAAAAAAAAAAKc3R5ZAAAAAAAVN0eXA=',
  bmp: 'Qk06AAAAAAAAADYAAAAoAAAAAQAAAAEAAAABACAAAAAAAAQAAAASCwAAEgsAAAAAAAAAAAAA',
};

let support: Record<string, boolean> | null = null;

/** Which of AVIF/WebP/BMP this browser can decode. Cached after first call. */
export async function detectSupport(): Promise<Record<string, boolean>> {
  if (support) return support;
  const probe = async (fmt: keyof typeof FIXTURES): Promise<boolean> => {
    try {
      const bin = atob(FIXTURES[fmt]);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      const b = await createImageBitmap(new Blob([bytes], { type: `image/${fmt}` }));
      b.close();
      return true;
    } catch {
      return false;
    }
  };
  support = {
    png: true,
    jpeg: true,
    gif: true,
    webp: await probe('webp'),
    avif: await probe('avif'),
    bmp: await probe('bmp'),
  };
  return support;
}

/** Strip everything that can execute or phone home from an SVG document. */
export function sanitizeSvg(text: string): string {
  let s = text;
  s = s.replace(/<script[\s\S]*?<\/script\s*>/gi, '');
  s = s.replace(/<foreignObject[\s\S]*?<\/foreignObject\s*>/gi, '');
  s = s.replace(/<iframe[\s\S]*?<\/iframe\s*>/gi, '');
  // external references: href/src pointing at any scheme (keep #fragments + data:)
  s = s.replace(/\b(xlink:|xml:)?href\s*=\s*(["'])\s*(?!#|data:)[^"']*\2/gi, '');
  s = s.replace(/\bsrc\s*=\s*(["'])\s*(?!data:)[^"']*\1/gi, '');
  s = s.replace(/\son[a-z]+\s*=\s*(["']).*?\1/gi, '');
  s = s.replace(/@import\s+[^;{]*;/gi, '');
  s = s.replace(/url\(\s*(['"]?)(?!(?:#|data:))[^)"']*\1\s*\)/gi, 'none');
  // external entity declarations (billion-laughs / SSRF vectors)
  s = s.replace(/<!ENTITY[\s\S]*?>/gi, '');
  return s;
}

function svgIntrinsicSize(text: string): { w: number; h: number } {
  const vb = /viewBox\s*=\s*["']\s*[\d.+-]+ [\d.+-]+ ([\d.]+) ([\d.]+)/i.exec(text);
  if (vb) return { w: +vb[1], h: +vb[2] };
  const wh = /<svg[^>]*\bwidth\s*=\s*["']?([\d.]+)[^>]*\bheight\s*=\s*["']?([\d.]+)/i.exec(text);
  if (wh) return { w: +wh[1], h: +wh[2] };
  return { w: 512, h: 512 };
}

async function decodeSvg(bytes: Uint8Array, maxSide: number): Promise<Decoded> {
  const clean = sanitizeSvg(new TextDecoder().decode(bytes));
  const { w, h } = svgIntrinsicSize(clean);
  const blob = new Blob([clean], { type: 'image/svg+xml' });
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.decoding = 'sync';
    await new Promise<void>((res, rej) => {
      img.onload = () => res();
      img.onerror = () => rej(new Error('This SVG could not be rasterized (unsupported features).'));
      img.src = url;
    });
    const scale = maxSide > 0 ? Math.min(1, maxSide / Math.max(w, h)) : 2; // default 2x for crispness
    const canvas = new OffscreenCanvas(Math.max(1, Math.round(w * scale)), Math.max(1, Math.round(h * scale)));
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const bitmap = canvas.transferToImageBitmap();
    return { bitmap, w: canvas.width, h: canvas.height, format: 'svg' };
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * Decode a file to an ImageBitmap. `maxSide` caps the long edge (preview
 * proxies: 2048, or 1280 in Low-resource mode; 0 = full size for export).
 * Throws Error with a friendly message when the format is unsupported here.
 */
export async function decodeFile(file: Blob & { name?: string }, opts: { maxSide?: number; bytes?: Uint8Array } = {}): Promise<Decoded> {
  const maxSide = opts.maxSide ?? 0;
  const name = file.name ?? '';
  if (/\.svg$/i.test(name) || file.type === 'image/svg+xml') {
    const bytes = opts.bytes ?? new Uint8Array(await file.arrayBuffer());
    return decodeSvg(bytes, maxSide);
  }
  const bytes = opts.bytes ?? new Uint8Array(await file.arrayBuffer());
  const fmt = sniffFormat(bytes, name);
  const sup = await detectSupport();
  if (fmt === 'avif' && !sup.avif) throw new Error(MSG.avifDecodeUnsupported);
  if (fmt === 'webp' && !sup.webp) throw new Error('This browser cannot decode WebP. A current Chrome/Firefox can.');
  if (fmt === 'bmp' && !sup.bmp) throw new Error('This browser cannot decode BMP. Convert from PNG instead.');
  if (fmt === 'heic') throw new Error(MSG.heicUnsupported);
  if (fmt === 'tiff') throw new Error(MSG.tiffUnsupported);
  try {
    const bitmap = await createImageBitmap(file, {
      imageOrientation: 'from-image',
      resizeQuality: 'high',
    } as ImageBitmapOptions);
    const w = bitmap.width,
      h = bitmap.height;
    if (maxSide > 0 && Math.max(w, h) > maxSide) {
      const s = maxSide / Math.max(w, h);
      const scaled = await createImageBitmap(bitmap, {
        resizeWidth: Math.round(w * s),
        resizeHeight: Math.round(h * s),
        resizeQuality: 'high',
      });
      bitmap.close();
      return { bitmap: scaled, w: scaled.width, h: scaled.height, format: fmt };
    }
    return { bitmap, w, h, format: fmt };
  } catch (e) {
    throw new Error(`Could not decode this ${fmt === 'other' ? 'file' : fmt.toUpperCase()} — it may be corrupt or unsupported. (${(e as Error).message})`);
  }
}

export type SniffedFormat = 'jpeg' | 'png' | 'gif' | 'webp' | 'avif' | 'bmp' | 'ico' | 'svg' | 'tiff' | 'heic' | 'other';

/** Magic-byte sniff with extension fallback. */
export function sniffFormat(u: Uint8Array, name = ''): SniffedFormat {
  if (u.length > 12) {
    const fcc = String.fromCharCode(u[8], u[9], u[10], u[11]);
    if (fcc === 'ftyp') {
      const brand = String.fromCharCode(u[12], u[13], u[14], u[15]);
      if (/^avif|^avis/i.test(brand)) return 'avif';
      if (/^hei|^mif/i.test(brand)) return 'heic';
      return 'other';
    }
  }
  const c = containerFormat(u);
  if (c !== 'other') return c;
  if (u.length > 2 && u[0] === 0x42 && u[1] === 0x4d) return 'bmp';
  if (u.length > 3 && u[0] === 0 && u[1] === 0 && u[2] === 1 && u[3] === 0) return 'ico';
  if (u.length > 7 && u[0] === 0x49 && (u[2] === 0x2a || u[2] === 0x2b)) return 'tiff';
  if (/<svg/i.test(new TextDecoder().decode(u.subarray(0, Math.min(u.length, 512))))) return 'svg';
  if (/\.avif$/i.test(name)) return 'avif';
  if (/\.heic?$/i.test(name)) return 'heic';
  if (/\.bmp$/i.test(name)) return 'bmp';
  return 'other';
}
