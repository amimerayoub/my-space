/* Exact rationals on BigInt. Every arithmetic op keeps Frac×Frac exact; the
   moment a transcendental touches a value it becomes a float. */

export interface Frac {
  n: bigint;
  d: bigint;
}

function gcd(a: bigint, b: bigint): bigint {
  a = a < 0n ? -a : a;
  b = b < 0n ? -b : b;
  while (b) {
    [a, b] = [b, a % b];
  }
  return a || 1n;
}

export function fr(n: bigint, d = 1n): Frac {
  if (d === 0n) throw new Error('division by zero');
  if (d < 0n) {
    n = -n;
    d = -d;
  }
  const k = gcd(n, d);
  return { n: n / k, d: d / k };
}

export const fAdd = (a: Frac, b: Frac) => fr(a.n * b.d + b.n * a.d, a.d * b.d);
export const fSub = (a: Frac, b: Frac) => fr(a.n * b.d - b.n * a.d, a.d * b.d);
export const fMul = (a: Frac, b: Frac) => fr(a.n * b.n, a.d * b.d);
export const fDiv = (a: Frac, b: Frac) => (b.n === 0n ? (() => { throw new Error('division by zero'); })() : fr(a.n * b.d, a.d * b.n));
export const fNeg = (a: Frac) => fr(-a.n, a.d);
export const fToNum = (a: Frac) => Number(a.n) / Number(a.d);
export const fIsInt = (a: Frac) => a.d === 1n;

export function fPow(a: Frac, e: Frac): Frac | null {
  if (fIsInt(e)) {
    const k = e.n;
    if (k === 0n) return fr(1n);
    const inv = k < 0n;
    const p = inv ? -k : k;
    if (p > 4096n) return null; // keep BigInt sane
    const bn = a.n ** p;
    const bd = a.d ** p;
    return inv ? fr(bd, bn) : fr(bn, bd);
  }
  return null;
}

/** 0.25 -> Frac(1,4); floats with > 12 decimals stay floats. */
export function fromNumber(x: number): Frac | number {
  if (Number.isInteger(x) && Math.abs(x) < 1e15) return fr(BigInt(x));
  const s = x.toString();
  const m = /^(-?)(\d+)(?:\.(\d+))$/.exec(s);
  if (!m || (m[3]?.length ?? 0) > 12) return x;
  const digits = BigInt(m[2] + (m[3] ?? '0'));
  const scale = 10n ** BigInt(m[3]?.length ?? 0);
  return fr(m[1] === '-' ? -digits : digits, scale);
}

/** Parse a decimal literal exactly (never through float). */
export function parseDecimalLit(text: string): Frac {
  const m = /^(-?)(\d+)(?:\.(\d+))?$/.exec(text);
  if (!m) throw new Error('bad literal');
  const digits = BigInt(m[2] + (m[3] ?? ''));
  const scale = 10n ** BigInt(m[3]?.length ?? 0);
  return fr(m[1] === '-' ? -digits : digits, scale);
}

/** Continued fractions: nearest a/b with b <= maxDen. */
export function approxFrac(x: number, maxDen = 1_000_000, tol = 1e-12): Frac | null {
  if (!Number.isFinite(x)) return null;
  const h = [0n, 1n];
  const k = [1n, 0n];
  let b = Math.abs(x);
  for (let i = 0; i < 24; i++) {
    const a = BigInt(Math.floor(b));
    const h2 = a * h[1] + h[0];
    const k2 = a * k[1] + k[0];
    [h[0], h[1]] = [h[1], h2];
    [k[0], k[1]] = [k[1], k2];
    if (k2 > BigInt(maxDen)) break;
    if (Math.abs(fToNum({ n: h2, d: k2 }) - x) < tol) return fr(h2, k2);
    const rem = b - Number(a);
    if (rem < 1e-15) break;
    b = 1 / rem;
  }
  return null;
}
