import type { TextRun } from '../model/types';

/* ---------------------------------------------------------------------------
   Multi-run helpers. A text layer's visual text is runs.map(r=>r.text)
   concatenated. The overlay editor sees the flat string; selecting a range
   and hitting B/I/color SPLITS the affected runs so only that span carries
   the new style. Everything is pure + unit-tested; the renderer already
   paints runs back-to-back but still uses run[0] per line - full per-run
   layout is the follow-up once these helpers have carried real edits.
 ------------------------------------------------------------------------- */

export interface RunSpan {
  run: TextRun;
  start: number;
  end: number;
}

export function flattenRuns(runs: TextRun[]): string {
  return runs.map((r) => r.text).join('');
}

export function runSpans(runs: TextRun[]): RunSpan[] {
  let off = 0;
  return runs.map((run) => {
    const s = { run, start: off, end: off + run.text.length };
    off += run.text.length;
    return s;
  });
}

/** Split at a single offset (no-op if already a boundary or outside). */
function splitAt(runs: TextRun[], at: number): TextRun[] {
  const out: TextRun[] = [];
  let off = 0;
  for (const r of runs) {
    const end = off + r.text.length;
    if (at > off && at < end) {
      out.push({ ...r, text: r.text.slice(0, at - off) });
      out.push({ ...r, text: r.text.slice(at - off) });
    } else out.push(r);
    off = end;
  }
  return out;
}

/** Split runs to the exact boundaries of [start,end). */
export function isolateRange(runs: TextRun[], start: number, end: number): TextRun[] {
  return splitAt(splitAt(runs, start), end);
}

/** Apply a style patch to the runs intersecting [start,end); merge neighbours that end up identical. */
export function styleRange(runs: TextRun[], start: number, end: number, patch: Partial<TextRun>): TextRun[] {
  if (start >= end) return runs;
  const flat = flattenRuns(runs);
  const s = Math.max(0, Math.min(start, flat.length));
  const e = Math.max(s, Math.min(end, flat.length));
  if (s === e) return runs;
  const cut = isolateRange(runs, s, e);
  const styled = cut.map((r) => {
    let off = 0;
    for (const orig of cut) {
      if (orig === r) break;
      off += orig.text.length;
    }
    const overlaps = off < e && off + r.text.length > s;
    return overlaps ? { ...r, ...patch } : r;
  });
  return mergeRuns(styled);
}

export function mergeRuns(runs: TextRun[]): TextRun[] {
  const out: TextRun[] = [];
  for (const r of runs) {
    const prev = out[out.length - 1];
    if (prev && prev.text.slice(-1) !== '\n' && styleKey(prev) === styleKey(r) && out.length < 64) prev.text += r.text;
    else out.push({ ...r });
  }
  return out;
}

function styleKey(r: TextRun): string {
  return `${r.font}|${r.size}|${r.weight}|${r.italic}|${r.underline}|${r.strike}|${r.color}|${r.grad ? r.grad.a + r.grad.s.join(',') : ''}`;
}

/** Apply a plain-text edit (replace [start,end) with text) while keeping the
    untouched runs' styles: the inserted text inherits the FIRST overlapping
    run's style; fully covered styled spans collapse (standard behavior for a
    run you select across and retype). */
export function applyTextEdit(runs: TextRun[], start: number, end: number, text: string): TextRun[] {
  const s = Math.max(0, Math.min(start, flattenRuns(runs).length));
  const e = Math.max(s, Math.min(end, flattenRuns(runs).length));
  if (s === e && !text) return runs;
  const cut = isolateRange(runs, s, e);
  const out: TextRun[] = [];
  let off = 0;
  let inserted = false;
  for (const r of cut) {
    const re = off + r.text.length;
    const fullyInside = off >= s && re <= e;
    if (fullyInside) {
      if (!inserted) {
        out.push({ ...r, text });
        inserted = true;
      }
      // else: drop this run's text entirely (absorbed by the first)
    } else if (off < s && re > s) {
      out.push({ ...r, text: r.text.slice(0, s - off) + (inserted ? '' : text) });
      if (!inserted) inserted = true;
      if (re > e) out.push({ ...r, text: r.text.slice(e - off) });
    } else if (off < e && re > e) {
      out.push({ ...r, text: r.text.slice(e - off) });
    } else {
      out.push(r);
    }
    off = re;
  }
  if (!inserted && text) {
    const last = out[out.length - 1];
    if (last) out[out.length - 1] = { ...last, text: last.text + text };
    else out.push({ ...runs[0]!, text });
  }
  return mergeRuns(out.filter((r) => r.text.length > 0));
}
