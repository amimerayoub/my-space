/* ---------------------------------------------------------------------------
   Lazy loaders. Nothing in this module is imported at shell time: each heavy
   library arrives only when a tool that needs it runs, and only once. The
   service worker keeps them in cache afterwards, so offline works too.
   ------------------------------------------------------------------------- */

export interface PdfLibModule {
  PDFDocument: any;
  PDFName: any;
  PDFPage: any;
  StandardFonts: Record<string, string>;
  rgb: (r: number, g: number, b: number) => any;
  degrees: (d: number) => number;
  PageSizes: Record<string, readonly [number, number]>;
}

let pdfLib: PdfLibModule | null = null;
let pdfJs: any = null;
let fontkitMod: unknown = null;

/** Tier 1: pdf-lib (~170 KB gz), the page surgery workhorse. */
export async function loadPdfLib(): Promise<PdfLibModule> {
  if (!pdfLib) pdfLib = (await import('pdf-lib')) as unknown as PdfLibModule;
  return pdfLib!;
}

/** Tier 2: pdf.js with its own worker (~450 KB gz) for reading and rendering. */
export async function loadPdfJs(): Promise<any> {
  if (!pdfJs) {
    const lib = await import('pdfjs-dist');
    const worker = await import('pdfjs-dist/build/pdf.worker.min.mjs?url');
    lib.GlobalWorkerOptions.workerSrc = (worker as { default: string }).default;
    pdfJs = lib;
  }
  return pdfJs;
}

/** Custom font embedding, only when a tool actually asks for it (~120 KB gz). */
export async function loadFontkit(): Promise<unknown> {
  if (!fontkitMod) fontkitMod = (await import('@pdf-lib/fontkit')).default;
  return fontkitMod;
}

/** Which loaders are warm, for the status bar and tests. */
export function engineWarm(): { pdfLib: boolean; pdfJs: boolean; fontkit: boolean } {
  return { pdfLib: !!pdfLib, pdfJs: !!pdfJs, fontkit: !!fontkitMod };
}
