/* ---------------------------------------------------------------------------
   Human errors for the PDF Suite. Every failure a user can hit has one clear
   sentence here, so the shells never show stack traces or raw codes.
   ------------------------------------------------------------------------- */

export function pdfErrorMessage(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err);
  if (/encrypt|password|DecodingError/i.test(msg)) {
    return 'This PDF is password protected. Enter the password first (Unlock PDF in PDF Lab opens it locally).';
  }
  if (/InvalidPDFException|bad XRef|No trailer/i.test(msg)) {
    return 'This file is damaged or not a real PDF. Nothing was changed; try the original copy.';
  }
  if (/page count|too many pages/i.test(msg)) {
    return 'This document is larger than the safe page limit. Split it first, or enable Low-resource mode.';
  }
  if (/out of memory|ArrayBuffer length|allocated/i.test(msg)) {
    return 'The browser ran out of memory for this job. Close other windows, lower the export DPI, and retry.';
  }
  if (/cancelled/i.test(msg)) {
    return 'Cancelled.';
  }
  if (/file is too large/i.test(msg)) {
    return 'That file is over the 200 MB limit. Process it in smaller pieces.';
  }
  return `Something went wrong: ${msg}`;
}
