/* ---------------------------------------------------------------------------
   PDF Suite limits. One place, honest numbers, low-resource aware. The image
   suite keeps its own limits (pixels); these are pages, bytes and renders.
   ------------------------------------------------------------------------- */

export interface PdfLimits {
  /** hard file cap */
  maxFileBytes: number;
  /** soft page cap: warn above, still allowed */
  softPageCap: number;
  /** batch job file cap */
  maxBatchFiles: number;
  /** memory ceiling for the tab */
  memoryCeilingBytes: number;
  /** preview DPI range */
  previewDpi: [number, number];
  /** export DPI cap (an A4 page at 300 DPI is ~35 MB of pixels) */
  maxExportDpi: number;
  /** concurrent page renders */
  renderConcurrency: number;
  /** LRU entries of rendered pages */
  renderCachePages: number;
  /** thumbnail px */
  thumbPx: number;
}

const FULL: PdfLimits = {
  maxFileBytes: 200 * 1024 * 1024,
  softPageCap: 2000,
  maxBatchFiles: 100,
  memoryCeilingBytes: 512 * 1024 * 1024,
  previewDpi: [96, 144],
  maxExportDpi: 300,
  renderConcurrency: 2,
  renderCachePages: 10,
  thumbPx: 120,
};

const LITE: PdfLimits = {
  ...FULL,
  maxBatchFiles: 20,
  memoryCeilingBytes: 256 * 1024 * 1024,
  previewDpi: [72, 72],
  renderConcurrency: 1,
  thumbPx: 80,
};

/** Low-resource: explicit toggle wins, otherwise infer from the device. */
export function pdfLimits(lowResource: boolean): PdfLimits {
  return lowResource ? LITE : FULL;
}

interface Conn { saveData?: boolean }

export function detectLowResource(): boolean {
  const nav = navigator as Navigator & { deviceMemory?: number; connection?: Conn };
  return (
    (nav.deviceMemory !== undefined && nav.deviceMemory <= 2) ||
    (navigator.hardwareConcurrency !== undefined && navigator.hardwareConcurrency <= 2) ||
    nav.connection?.saveData === true
  );
}

/** A4 at the requested DPI, used for the memory estimate before a render. */
export function pagePixelBytes(widthPt: number, heightPt: number, dpi: number): number {
  return Math.ceil((widthPt * dpi) / 72) * Math.ceil((heightPt * dpi) / 72) * 4;
}
