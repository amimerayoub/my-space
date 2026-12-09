import type { PdfDoc } from './types';
import { loadPdfLib } from './loader';
import { pdfErrorMessage } from './errors';
import { pdfLimits } from './limits';

/* ---------------------------------------------------------------------------
   Reading files into PdfDocs and writing results out. Bytes are held once;
   workers receive them by transfer, never by structured-clone copies.
   ------------------------------------------------------------------------- */

let seq = 0;
const uid = () => `pdf-${Date.now().toString(36)}-${(seq++).toString(36)}`;

export function isPdf(name: string, type: string): boolean {
  return type === 'application/pdf' || /\.pdf$/i.test(name);
}

export async function readPdfDoc(file: File, lowResource: boolean): Promise<PdfDoc> {
  const lim = pdfLimits(lowResource);
  if (file.size > lim.maxFileBytes) {
    throw new Error('file is too large');
  }
  const head = new Uint8Array(await file.slice(0, 5).arrayBuffer());
  if (String.fromCharCode(...head) !== '%PDF-') {
    throw new Error('This file does not start with %PDF-: it is not a PDF or it is damaged.');
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  return { id: uid(), name: file.name, bytes, pages: null, size: file.size };
}

/** Load bytes with pdf-lib, mapping its failures to human sentences. */
export async function openLibDoc(bytes: Uint8Array): Promise<any> {
  const { PDFDocument } = await loadPdfLib();
  try {
    // A fresh copy per parse: pdf-lib may detach the buffer it is given.
    return await PDFDocument.load(bytes.slice(), { ignoreEncryption: false, updateMetadata: false });
  } catch (err) {
    throw new Error(pdfErrorMessage(err));
  }
}

/** Page count without keeping the document alive. */
export async function pageCount(bytes: Uint8Array): Promise<number> {
  const doc = await openLibDoc(bytes);
  const n = doc.getPageCount() as number;
  doc.cleanup();
  return n;
}

export function makeResultName(base: string, suffix: string, ext = 'pdf'): string {
  const stem = base.replace(/\.pdf$/i, '') || 'document';
  return `${stem}-${suffix}.${ext}`;
}

/** Uint8Array -> Blob with the right type, no copies beyond the one slice. */
export function pdfBlob(bytes: Uint8Array): Blob {
  return new Blob([bytes.slice()], { type: 'application/pdf' });
}
