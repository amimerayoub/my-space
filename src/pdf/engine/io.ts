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
  return { id: uid(), name: file.name, bytes, pages: null, size: file.size, kind: 'pdf' };
}

/** Workspace input kinds, derived from the file name only. */
export function kindForFile(f: File): PdfDoc['kind'] {
  if (isPdf(f.name, f.type)) return 'pdf';
  if (f.type.startsWith('image/')) return 'image';
  if (/\.(docx|pptx|xlsx)$/i.test(f.name) || /officedocument/.test(f.type)) return 'office';
  return 'text';
}

/** Non-pdf inputs: keep the File handle, bytes load lazily per run. */
export function readOtherDoc(file: File, lowResource: boolean): PdfDoc {
  const lim = pdfLimits(lowResource);
  if (file.size > lim.maxFileBytes) throw new Error('file is too large');
  return { id: uid(), name: file.name, bytes: new Uint8Array(0), pages: null, size: file.size, kind: kindForFile(file), file };
}

/** Bytes of a doc whether they were read at drop time or kept as a handle. */
export async function docBytes(doc: PdfDoc): Promise<Uint8Array> {
  if (doc.bytes.length) return doc.bytes;
  if (!doc.file) throw new Error('this file is no longer readable; drop it again');
  const b = new Uint8Array(await doc.file.arrayBuffer());
  doc.bytes = b;
  return b;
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

/** Remove /Info entries from a pdf-lib document. The setTitle(undefined)
    "clear" idiom throws (pdf-lib assertIs string), so delete the names off
    the info dict directly. */
export async function stripDocInfo(doc: any, keys?: string[]): Promise<void> {
  const lib = await loadPdfLib();
  const info = doc?.catalog?.getInfo?.();
  if (!info || !lib.PDFName) return;
  for (const k of keys ?? ['Title', 'Author', 'Subject', 'Keywords', 'Creator', 'Producer', 'CreationDate', 'ModDate']) {
    info.delete(lib.PDFName.of(k));
  }
}
