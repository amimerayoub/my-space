/* ---------------------------------------------------------------------------
   Shared engine types. Pure — no DOM, no imports — so unit tests and the
   worker can both use them. An image job is: decode(blob) -> ops -> encode.
   ------------------------------------------------------------------------- */

export type Format = 'png' | 'jpeg' | 'webp' | 'avif' | 'bmp' | 'ico' | 'gif' | 'svg' | 'tiff' | 'heic' | 'unknown';

export type EncodeFormat = 'png' | 'jpeg' | 'webp' | 'avif' | 'bmp' | 'ico';

export interface EncodeSpec {
  format: EncodeFormat;
  /** 0..1 — ignored for png/bmp/ico */
  quality?: number;
  /** WebP lossless mode */
  lossless?: boolean;
  /** AVIF effort: 0 (fast) .. 9 (small). Mapped to browser knobs where possible. */
  speed?: number;
  /** Flatten transparency onto this color for formats without alpha (jpeg, bmp). */
  background?: string;
  /** ICO: sizes to include (px). Defaults to the source size clamped to 256. */
  sizes?: number[];
}

export type Fit = 'contain' | 'cover' | 'stretch' | 'fill';

export type Op =
  | { op: 'resize'; w: number; h: number; fit: Fit; sharpen?: number }
  | { op: 'crop'; x: number; y: number; w: number; h: number }
  | { op: 'pad'; w: number; h: number; color: string }
  | { op: 'flatten'; color: string }
  | { op: 'rotate'; deg: 90 | 180 | 270 }
  | { op: 'flip'; axis: 'h' | 'v' }
  | { op: 'sharpen'; amount: number }
  | { op: 'quantize'; colors: number }
  | { op: 'filter'; css: string; vignette?: number }
  | { op: 'rotateFree'; deg: number; bg: string }
  | { op: 'tone'; blk?: number; wht?: number; gamma?: number; shadow?: number; high?: number }
  | { op: 'duotone'; dark: string; light: string; mix?: number }
  | { op: 'pixelate'; size: number }
  | { op: 'filmgrain'; amount: number; mono?: boolean }
  | { op: 'watermark'; text: string; pos?: number; scale?: number; opacity?: number; color?: string; tile?: boolean }
  | { op: 'blurbokeh'; radius?: number; focus?: number }
  | { op: 'warp'; skew?: number }
  | { op: 'skin'; amount?: number }
  | { op: 'redeye' };

export interface JobRequest {
  jobId: number;
  /** Transferred to the worker; originals stay as Blobs on the main thread. */
  blob: Blob;
  ops: Op[];
  encode: EncodeSpec;
  /** Decode proxy cap for previews (0 = full size). */
  maxSide: number;
}

export interface JobResult {
  jobId: number;
  ok: boolean;
  error?: string;
  blob?: Blob;
  w?: number;
  h?: number;
  ms?: number;
  /** bytes removed by a metadata strip, when applicable */
  stripped?: number;
}

export interface EngineError {
  kind: 'decode' | 'encode' | 'limits' | 'cancel' | 'memory';
  message: string;
}

export function engineError(kind: EngineError['kind'], message: string): EngineError {
  return { kind, message };
}

/** Friendly messages reused across engine + UI so wording stays consistent. */
export const MSG = {
  avifEncodeUnsupported:
    'This browser cannot encode AVIF yet (Chrome/Edge can). Try WebP — it is nearly as small.',
  avifDecodeUnsupported: 'This browser cannot decode AVIF. Update Chrome/Edge/Firefox or convert from PNG/JPEG/WebP.',
  heicUnsupported: 'HEIC cannot be decoded in the browser without extra codecs. Open it in an image app and export as JPEG first.',
  tiffUnsupported: 'TIFF cannot be decoded in the browser without extra codecs. Export as PNG from your viewer first.',
  tooBig: (mp: string) => `That image is ${mp} megapixels — over the 64 MP safety limit. Use auto-downscale to continue.`,
  tooManyFiles: (cap: number) => `Batches are limited to ${cap} files at a time.`,
  memory: 'Not enough working memory for that batch. Enable Low-resource mode or reduce the file count.',
  empty: 'No image data received.',
} as const;
