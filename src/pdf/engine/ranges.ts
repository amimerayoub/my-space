import type { PdfRange, RangeSpec } from './types';

/* ---------------------------------------------------------------------------
   Range syntax shared by every page tool: "2-4, 9, 12-" (1-based, inclusive;
   an open end means "to the last page"). Pure and total: it never throws, it
   reports the first bad token so the UI can show it live.
   ------------------------------------------------------------------------- */

export function parseRanges(input: string, total: number, allowOpen = true): RangeSpec {
  const ranges: PdfRange[] = [];
  const text = input.trim();
  if (!text) return { ok: false, error: 'Enter at least one page or range, like 2-4, 9, 12-', ranges };
  if (total <= 0) return { ok: false, error: 'Load a document first.', ranges };
  for (const part of text.split(',')) {
    const chunk = part.trim();
    if (!chunk) continue;
    const m = /^(\d+)\s*(?:-\s*(\d+)?)?$/.exec(chunk);
    if (!m) return { ok: false, error: `"${chunk}" is not a page or range.`, ranges };
    const from = Number(m[1]);
    const open = m[2] === undefined && chunk.includes('-');
    const to = m[2] !== undefined ? Number(m[2]) : open ? total : from;
    if (from < 1 || from > total) return { ok: false, error: `Page ${from} does not exist (1-${total}).`, ranges };
    if (to < from) return { ok: false, error: `"${chunk}" counts backwards.`, ranges };
    if (to > total) return { ok: false, error: `Page ${to} does not exist (1-${total}).`, ranges };
    if (open && !allowOpen) return { ok: false, error: `"${chunk}" needs an end page.`, ranges };
    ranges.push({ from, to });
  }
  if (!ranges.length) return { ok: false, error: 'Enter at least one page or range.', ranges };
  return { ok: true, ranges };
}

/** Expand ranges to the 0-based page list they cover, in order given. */
export function rangePages(ranges: PdfRange[]): number[] {
  const out: number[] = [];
  for (const r of ranges) for (let p = r.from; p <= r.to; p++) out.push(p - 1);
  return out;
}

/** Invert a selection against the page count ("delete these" = "keep those"). */
export function complementPages(ranges: PdfRange[], total: number): number[] {
  const cut = new Set(rangePages(ranges));
  const out: number[] = [];
  for (let p = 0; p < total; p++) if (!cut.has(p)) out.push(p);
  return out;
}
