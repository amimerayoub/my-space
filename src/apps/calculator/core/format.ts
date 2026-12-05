import type { Val, ResultVal } from './eval';
import { isFrac } from './eval';
import { type Frac, fToNum, fIsInt, approxFrac } from './rational';

/* Display formatting: NORM/FIX/SCI/ENG with separators, comma decimal,
   exact fractions with mixed-number support, and the S⇌D toggle. */

export interface Fmt {
  mode: 'norm' | 'fix' | 'sci' | 'eng';
  digits: number; // NORM: significant digits (default 11)
  sep: boolean;
  comma: boolean;
  mixed: boolean;
  sd: 'exact' | 'decimal';
}

export const defaultFmt: Fmt = { mode: 'norm', digits: 10, sep: false, comma: false, mixed: false, sd: 'exact' };

const SI = [
  [-24, 'Y'], [-21, 'Z'], [-18, 'E'], [-15, 'P'], [-12, 'T'], [-9, 'G'], [-6, 'M'], [-3, 'k'],
  [0, ''], [3, 'M'], [6, 'G'], [9, 'T'], [12, 'P'], [15, 'E'], [18, 'Z'], [21, 'Y'],
] as const;

function group(s: string, ch: string): string {
  const [ip, fp] = s.split('.');
  const neg = ip.startsWith('-');
  const body = (neg ? ip.slice(1) : ip).replace(/\B(?=(\d{3})+(?!\d))/g, ch);
  return (neg ? '-' : '') + body + (fp !== undefined ? '.' + fp : '');
}

export function fmtFloat(x: number, f: Fmt): string {
  if (Number.isNaN(x)) return 'Math ERROR';
  if (!Number.isFinite(x)) return x > 0 ? '∞' : '-∞';
  if (x === 0) return '0';
  const abs = Math.abs(x);
  let s: string;
  if (f.mode === 'fix') {
    s = x.toFixed(f.digits);
  } else if (f.mode === 'sci') {
    s = x.toExponential(Math.max(0, f.digits - 1));
  } else if (f.mode === 'eng') {
    const e = Math.max(-24, Math.min(21, Math.floor(Math.log10(abs) / 3) * 3));
    const m = x / 10 ** e;
    const ms = m.toPrecision(Math.max(1, f.digits));
    const si = SI.find(([k]) => k === e);
    s = si ? `${ms} ${si[1]}`.trim() : `${ms}×10^${e}`;
  } else {
    const v = Number(x.toPrecision(f.digits));
    const av = Math.abs(v);
    if (av >= 10 ** f.digits || (av !== 0 && av < 1e-9)) s = v.toExponential(Math.max(0, f.digits - 1)).replace(/\.?0+e/, 'e');
    else s = String(v);
  }
  if (f.comma) s = s.replace('.', ',');
  if (f.sep && !/e/i.test(s) && !s.includes('×')) s = group(s.replace(/,/g, '.'), f.comma ? '\u2009' : ',').replace(/\.(?=\d)/g, f.comma ? ',' : '.');
  return s;
}

function fracStr(v: Frac, f: Fmt): string {
  if (fIsInt(v)) return fmtFloat(fToNum(v), { ...f, sd: 'decimal' });
  const whole = v.n / v.d;
  const rem = v.n % v.d;
  if (f.mixed && (v.n > 0n ? v.n > v.d : v.n < -v.d)) {
    const sign = v.n < 0n ? '-' : '';
    return `${sign}${whole < 0n ? -whole : whole} ${rem < 0n ? -rem : rem}/${v.d < 0n ? -v.d : v.d}`;
  }
  return `${v.n}/${v.d}`;
}

/** format an evaluated result; `x` is the float used for S⇌D fallbacks */
export function fmtResult(v: ResultVal, f: Fmt): string {
  if (typeof v === 'object' && v !== null && 't' in v) {
    if (v.t === 'dms') return v.s;
    if (v.t === 'table') return `${v.rows.length} rows`;
  }
  const val = v as Val;
  if (isFrac(val)) {
    if (f.sd === 'exact') return fracStr(val, f);
    return fmtFloat(fToNum(val), { ...f, sd: 'decimal' });
  }
  // float: in exact mode offer the nearest simple fraction
  if (f.sd === 'exact' && Number.isFinite(val) && !Number.isInteger(val)) {
    const q = approxFrac(val);
    if (q && !fIsInt(q) && Math.abs(fToNum(q) - val) < 1e-12 * Math.max(1, Math.abs(val))) return fracStr(q, f);
  }
  return fmtFloat(val, { ...f, sd: 'decimal' });
}
