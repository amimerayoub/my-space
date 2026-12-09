/* ---------------------------------------------------------------------------
   Imposition math. Pure functions, no pdf-lib: unit tests pin the exact page
   order for n-up sheets and folded booklets.
   ------------------------------------------------------------------------- */

/** Page indices (0-based) grouped per sheet, reading order, for N-up.
   perSheet is 2, 4, 6, 9 or 16; short sheets are padded with nulls. */
export function nUpSheets(total: number, perSheet: number): (number | null)[][] {
  const sheets: (number | null)[][] = [];
  for (let p = 0; p < total; p += perSheet) {
    const sheet: (number | null)[] = [];
    for (let k = 0; k < perSheet; k++) {
      const idx = p + k;
      sheet.push(idx < total ? idx : null);
    }
    sheets.push(sheet);
  }
  return sheets;
}

/** Saddle-stitch booklet, 2-up (4 pages per leaf). Returns the leaves:
   front = [outer, inner-left, inner-right...] in print order so that folding
   yields sequential pages. Classic pairing for N rounded up to a multiple
   of 4: leaf i front = [N-1-2i, 2i], back = [2i+1, N-2-2i] (0-based). */
export function bookletLeaves(total: number): { front: number[]; back: number[] }[] {
  const n = Math.ceil(total / 4) * 4;
  const leaves: { front: number[]; back: number[] }[] = [];
  for (let i = 0; i < n / 4; i++) {
    const front = [n - 1 - 2 * i, 2 * i];
    const back = [2 * i + 1, n - 2 - 2 * i];
    leaves.push({
      front: front.map((p) => (p < total ? p : null)).filter((p): p is number => p !== null),
      back: back.map((p) => (p < total ? p : null)).filter((p): p is number => p !== null),
    });
  }
  return leaves;
}

/** Interleave two page lists (front scan + back scan) into duplex order.
   reverseBack flips the second list, the common case for ream feeds. */
export function interleave(front: number[], back: number[], reverseBack = false): number[] {
  const b = reverseBack ? [...back].reverse() : back;
  const out: number[] = [];
  const n = Math.max(front.length, b.length);
  for (let i = 0; i < n; i++) {
    if (i < front.length) out.push(front[i]);
    if (i < b.length) out.push(b[i]);
  }
  return out;
}
