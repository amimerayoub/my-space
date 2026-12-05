import type { Node } from './parser';
import { parse } from './parser';
import { CalcError, mathError, syntaxError, timeError } from './errors';
import {
  type Frac, fr, fAdd, fSub, fMul, fDiv, fNeg, fToNum, fPow, parseDecimalLit,
} from './rational';

/* ---------------------------------------------------------------------------
   The evaluator is pure and synchronous. Everything it can do is one entry in
   FN — the same registry feeds the catalog and HELP, so a new function is
   added with a single register() call and no UI change. Heavy forms (solver,
   integral, Σ) run inline under an evaluation budget; the UI may also route
   them to the worker through the same entry points.
   ------------------------------------------------------------------------- */

export type Val = number | Frac;
export type TableVal = { t: 'table'; rows: [number, number][] };
export type DmsVal = { t: 'dms'; s: string };
export type ResultVal = Val | TableVal | DmsVal;

export interface Ctx {
  angle: 'deg' | 'rad' | 'gra';
  vars: Record<string, Val>;
  start: number;
  limit: number;
  evals: { n: number };
}

export interface FnSpec {
  name: string;
  arity: number;
  /** exprArg forms receive (…numbers, exprString, ctx); plain ones (…numbers, ctx) */
  fn: (...a: never[]) => number | TableVal | DmsVal;
  cat: string;
  help: string;
  exprArg?: boolean;
}

export interface ComputeEngine {
  register(spec: FnSpec): void;
  fn(name: string): FnSpec | undefined;
  catalog(): FnSpec[];
  eval(src: string, ctx: Ctx): ResultVal;
}

const FN = new Map<string, FnSpec>();
const ALIAS: Record<string, string> = {
  'sin⁻¹': 'asin', 'cos⁻¹': 'acos', 'tan⁻¹': 'atan', 'log₁₀': 'log', '10^': 'pow10', 'e^': 'exp', Σ: 'sum', Π: 'prod', '∫': 'int', '√[': 'root',
};
const norm = (name: string) => ALIAS[name] ?? ALIAS[name.toLowerCase()] ?? name.toLowerCase();

export const isFrac = (v: Val): v is Frac => typeof v !== 'number' && 'n' in v;
export const num = (v: Val) => (isFrac(v) ? fToNum(v) : v);
/** 15 significant digits internally kills the 0.1+0.2 drift */
export const clean = (x: number) => (Number.isFinite(x) ? parseFloat(x.toPrecision(15)) : x);

/* the angle unit lives in the ctx; builtins grab it via the active-ctx side
   door set by evaluate(), so FnSpec.fn stays a plain (…args, ctx) signature */
let CUR: Ctx = { angle: 'rad', vars: {}, start: 0, limit: 1e9, evals: { n: 0 } };

const toRad = (x: number) => (CUR.angle === 'deg' ? (x * Math.PI) / 180 : CUR.angle === 'gra' ? (x * Math.PI) / 200 : x);
const fromRad = (x: number) => (CUR.angle === 'deg' ? (x * 180) / Math.PI : CUR.angle === 'gra' ? (x * 200) / Math.PI : x);

function bgcd(a: bigint, b: bigint): bigint {
  a = a < 0n ? -a : a;
  b = b < 0n ? -b : b;
  while (b) [a, b] = [b, a % b];
  return a || 1n;
}

function fact(n: number): number {
  if (n < 0 || !Number.isInteger(n)) throw mathError();
  if (n > 170) throw mathError();
  let r = 1;
  for (let i = 2; i <= n; i++) r *= i;
  return r;
}

/* ---- numeric solvers (no symbolic anything) ---- */
function subEval(expr: string, x: number, ctx: Ctx): number {
  const v = evaluate(parse(expr), { ...ctx, vars: { ...ctx.vars, x } });
  if (typeof v === 'number' || 'n' in v) return num(v);
  return NaN;
}
function tick(ctx: Ctx) {
  if (++ctx.evals.n % 256 === 0 && performance.now() - ctx.start > ctx.limit) throw timeError();
}

function solveExpr(expr: string, a: number, b: number, ctx: Ctx): number {
  const f = (x: number) => subEval(expr, x, ctx);
  let lo = a;
  let hi = b === a ? a + 10 : b;
  let fl = f(lo);
  let fh = f(hi);
  if (fl === 0) return clean(lo);
  if (fh === 0) return clean(hi);
  if (Math.sign(fl) === Math.sign(fh)) {
    let found = false;
    let px = lo;
    let pf = fl;
    const steps = 400;
    for (let i = 1; i <= steps && !found; i++) {
      const x = lo + ((hi - lo) * i) / steps;
      const fx = f(x);
      tick(ctx);
      if (fx === 0) return clean(x);
      if (Math.sign(fx) !== Math.sign(pf)) {
        lo = px;
        fl = pf;
        hi = x;
        fh = fx;
        found = true;
      } else {
        px = x;
        pf = fx;
      }
    }
    if (!found) throw mathError();
  }
  for (let i = 0; i < 200; i++) {
    const m = (lo + hi) / 2;
    const fm = f(m);
    tick(ctx);
    if (fm === 0 || (hi - lo) / 2 < 1e-12 * Math.max(1, Math.abs(m))) return clean(m);
    if (Math.sign(fm) === Math.sign(fl)) {
      lo = m;
      fl = fm;
    } else {
      hi = m;
      fh = fm;
    }
  }
  return clean((lo + hi) / 2);
}

function adaptiveSimpson(expr: string, a: number, b: number, ctx: Ctx): number {
  const f = (x: number) => subEval(expr, x, ctx);
  const tol = 1e-10;
  const m = (x0: number, x1: number, f0: number, fm: number, f1: number) => ((x1 - x0) / 6) * (f0 + 4 * fm + f1);
  function rec(x0: number, x1: number, f0: number, fm: number, f1: number, whole: number, depth: number): number {
    tick(ctx);
    const mid = (x0 + x1) / 2;
    const lm = f((x0 + mid) / 2);
    const rm = f((mid + x1) / 2);
    const left = m(x0, mid, f0, lm, fm);
    const right = m(mid, x1, fm, rm, f1);
    const s = left + right;
    if (depth <= 0 || Math.abs(s - whole) <= 15 * tol) return s + (s - whole) / 15;
    return rec(x0, mid, f0, lm, fm, left, depth - 1) + rec(mid, x1, fm, rm, f1, right, depth - 1);
  }
  const f0 = f(a);
  const fm = f((a + b) / 2);
  const f1 = f(b);
  return clean(rec(a, b, f0, fm, f1, m(a, b, f0, fm, f1), 14));
}

function deriv(expr: string, x: number, h0: number, ctx: Ctx): number {
  const f = (t: number) => subEval(expr, t, ctx);
  const h = h0 || Math.max(1e-6, Math.abs(x) * 1e-6);
  let best = NaN;
  for (let i = 0; i < 5; i++) {
    // Richardson: halve h each round and keep the last finite central diff
    const hh = h / 2 ** i;
    const d = (f(x + hh) - f(x - hh)) / (2 * hh);
    tick(ctx);
    if (Number.isFinite(d)) best = d;
  }
  if (!Number.isFinite(best)) throw mathError();
  return clean(best);
}

function lim(expr: string, x: number, eps: number, ctx: Ctx): number {
  const f = (t: number) => subEval(expr, t, ctx);
  const e = eps || 1e-9;
  let h = Math.max(Math.abs(x), 1) * 1e-3;
  let prev = (f(x + h) + f(x - h)) / 2;
  for (let i = 0; i < 40; i++) {
    h /= 2;
    const v = (f(x + h) + f(x - h)) / 2;
    tick(ctx);
    if (Math.abs(v - prev) < e * Math.max(1, Math.abs(v))) return clean(v);
    prev = v;
  }
  return clean(prev);
}

function series(expr: string, a: number, b: number, kind: 'sum' | 'prod', ctx: Ctx): number {
  const n = Math.floor(b - a) + 1;
  if (n <= 0 || n > 100_000) throw mathError();
  let acc = kind === 'sum' ? 0 : 1;
  for (let i = 0; i < n; i++) {
    const v = subEval(expr, a + i, ctx);
    acc = kind === 'sum' ? acc + v : acc * v;
    tick(ctx);
  }
  return clean(acc);
}

function tableOf(expr: string, a: number, b: number, step: number, ctx: Ctx): TableVal {
  const n = Math.min(100, Math.floor((b - a) / step) + 1);
  if (n <= 0) throw mathError();
  const rows: [number, number][] = [];
  for (let i = 0; i < n; i++) {
    const x = a + i * step;
    rows.push([clean(x), clean(subEval(expr, x, ctx))]);
    tick(ctx);
  }
  return { t: 'table', rows };
}

function dmsVal(x: number): DmsVal {
  const sign = x < 0 ? '-' : '';
  const a = Math.abs(x);
  const d = Math.floor(a);
  const mFull = (a - d) * 60;
  const m = Math.floor(mFull);
  const s = Math.round((mFull - m) * 60 * 1000) / 1000;
  return { t: 'dms', s: `${sign}${d}°${m}′${s}″` };
}

/* ---- registry: one source of truth for eval + catalog + help ---- */
function reg(name: string, arity: number, fn: (...a: never[]) => number | TableVal | DmsVal, cat: string, help: string, exprArg = false) {
  FN.set(name, { name, arity, fn, cat, help, exprArg });
}
/** unpack (…numbers, exprString, ctx) for exprArg forms */
const ex = (r: unknown[]) => {
  const nums = r.filter((v): v is number => typeof v === 'number');
  const expr = r.find((v) => typeof v === 'string') as string;
  const ctx = r[r.length - 1] as Ctx;
  return { nums, expr, ctx };
};

function registerBuiltins() {
  reg('sin', 1, ((x: number) => Math.sin(toRad(x))) as never, 'trig', 'sine');
  reg('cos', 1, ((x: number) => Math.cos(toRad(x))) as never, 'trig', 'cosine');
  reg('tan', 1, ((x: number) => Math.tan(toRad(x))) as never, 'trig', 'tangent');
  reg('asin', 1, ((x: number) => fromRad(Math.asin(x))) as never, 'trig', 'inverse sine');
  reg('acos', 1, ((x: number) => fromRad(Math.acos(x))) as never, 'trig', 'inverse cosine');
  reg('atan', 1, ((x: number) => fromRad(Math.atan(x))) as never, 'trig', 'inverse tangent');
  reg('sinh', 1, Math.sinh as never, 'trig', 'hyperbolic sine');
  reg('cosh', 1, Math.cosh as never, 'trig', 'hyperbolic cosine');
  reg('tanh', 1, Math.tanh as never, 'trig', 'hyperbolic tangent');
  reg('asinh', 1, Math.asinh as never, 'trig', 'inverse hyperbolic sine');
  reg('acosh', 1, Math.acosh as never, 'trig', 'inverse hyperbolic cosine');
  reg('atanh', 1, Math.atanh as never, 'trig', 'inverse hyperbolic tangent');
  reg('cot', 1, ((x: number) => 1 / Math.tan(toRad(x))) as never, 'trig', 'cotangent');
  reg('sec', 1, ((x: number) => 1 / Math.cos(toRad(x))) as never, 'trig', 'secant');
  reg('csc', 1, ((x: number) => 1 / Math.sin(toRad(x))) as never, 'trig', 'cosecant');
  reg('log', 1, ((x: number) => Math.log10(x)) as never, 'log', 'log base 10');
  reg('ln', 1, Math.log as never, 'log', 'natural log');
  reg('logb', 2, ((b: number, x: number) => Math.log(x) / Math.log(b)) as never, 'log', 'logb(b,x): log of x base b');
  reg('exp', 1, Math.exp as never, 'log', 'e^x');
  reg('pow10', 1, ((x: number) => 10 ** x) as never, 'log', '10^x');
  reg('sqrt', 1, Math.sqrt as never, 'arith', 'square root');
  reg('cbrt', 1, Math.cbrt as never, 'arith', 'cube root');
  reg('root', 2, ((d: number, x: number) => (x < 0 && d % 2 === 0 ? NaN : Math.sign(x) * Math.abs(x) ** (1 / d))) as never, 'arith', 'root(d,x): x to the 1/d');
  reg('abs', 1, Math.abs as never, 'arith', 'absolute value');
  reg('fact', 1, ((n: number) => fact(n)) as never, 'comb', 'factorial of n');
  reg('npr', 2, ((n: number, r: number) => fact(n) / fact(n - r)) as never, 'comb', 'permutations nPr');
  reg('ncr', 2, ((n: number, r: number) => fact(n) / (fact(n - r) * fact(r))) as never, 'comb', 'combinations nCr');
  reg('gcd', 2, ((a: number, b: number) => Number(bgcd(BigInt(Math.trunc(a)), BigInt(Math.trunc(b))))) as never, 'num', 'greatest common divisor');
  reg('lcm', 2, ((a: number, b: number) => {
    const x = Math.trunc(a);
    const y = Math.trunc(b);
    return x === 0 || y === 0 ? 0 : Math.abs(x * y) / Number(bgcd(BigInt(x), BigInt(y)));
  }) as never, 'num', 'least common multiple');
  reg('mod', 2, ((a: number, b: number) => a - b * Math.trunc(a / b)) as never, 'num', 'a mod b');
  reg('ceil', 1, Math.ceil as never, 'num', 'round toward +∞');
  reg('floor', 1, Math.floor as never, 'num', 'round toward −∞');
  reg('int', 1, Math.trunc as never, 'num', 'integer part');
  reg('frac', 1, ((x: number) => x - Math.trunc(x)) as never, 'num', 'fractional part');
  reg('round', 1, Math.round as never, 'num', 'nearest integer');
  reg('roundb', 2, ((x: number, d: number) => {
    const k = 10 ** d;
    return Math.round(x * k) / k;
  }) as never, 'num', 'round(x,d): to d decimal digits');
  reg('ran', 0, Math.random as never, 'num', 'Ran#: random in [0,1)');
  reg('ranint', 2, ((a: number, b: number) => Math.floor(Math.random() * (Math.max(a, b) - Math.min(a, b) + 1)) + Math.min(a, b)) as never, 'num', 'RanInt(a,b): random integer');
  reg('pol', 2, ((x: number, y: number) => {
    CUR.vars.F = clean(Math.hypot(x, y));
    CUR.vars.G = clean(fromRad(Math.atan2(y, x)));
    return clean(Math.hypot(x, y));
  }) as never, 'polar', 'Pol(x,y): r; angle in F, θ in G');
  reg('rec', 2, ((r: number, th: number) => {
    const rad = toRad(th);
    CUR.vars.E = clean(r * Math.sin(rad));
    return clean(r * Math.cos(rad));
  }) as never, 'polar', 'Rec(r,θ): x; y stored in E');
  reg('dms', 1, ((x: number) => dmsVal(x)) as never, 'num', 'dms(x): angle as °′″');
  reg('nInf', 0, Number.NEGATIVE_INFINITY as never, 'const', '−∞');
  reg('nPi', 0, -Math.PI as never, 'const', '−π');

  reg('solve', 2, ((...r: unknown[]) => {
    const { nums, expr, ctx } = ex(r as never[]);
    return solveExpr(expr, nums[0], nums[1] ?? nums[0], ctx);
  }) as never, 'solver', 'solve("f(x)",a,b): root of f(x)=0 in [a,b]', true);
  reg('int', 2, ((...r: unknown[]) => {
    const { nums, expr, ctx } = ex(r as never[]);
    return adaptiveSimpson(expr, nums[0], nums[1], ctx);
  }) as never, 'calc', '∫("f(x)",a,b): definite integral', true);
  reg('ddx', 2, ((...r: unknown[]) => {
    const { nums, expr, ctx } = ex(r as never[]);
    return deriv(expr, nums[0], nums[1] ?? 0, ctx);
  }) as never, 'calc', 'd/dx: derivative of "f(x)" at x', true);
  reg('lim', 3, ((...r: unknown[]) => {
    const { nums, expr, ctx } = ex(r as never[]);
    return lim(expr, nums[0], nums[1] ?? 1e-9, ctx);
  }) as never, 'calc', 'lim("f(x)",x,a): numeric limit', true);
  reg('sum', 2, ((...r: unknown[]) => {
    const { nums, expr, ctx } = ex(r as never[]);
    return series(expr, nums[0], nums[1], 'sum', ctx);
  }) as never, 'calc', 'Σ("f(x)",a,b): sum for x=a..b', true);
  reg('prod', 2, ((...r: unknown[]) => {
    const { nums, expr, ctx } = ex(r as never[]);
    return series(expr, nums[0], nums[1], 'prod', ctx);
  }) as never, 'calc', 'Π("f(x)",a,b): product for x=a..b', true);
  reg('table', 3, ((...r: unknown[]) => {
    const { nums, expr, ctx } = ex(r as never[]);
    return tableOf(expr, nums[0], nums[1], nums[2] ?? 1, ctx);
  }) as never, 'calc', 'table("f(x)",start,end,step): up to 100 rows', true);
  reg('poly', 4, ((...r: unknown[]) => {
    const { nums, ctx } = ex(r as never[]);
    void ctx;
    return polyRoots(nums);
  }) as never, 'solver', 'poly(a,b,c[,d,e]): real roots of a·xⁿ+…', true);
}

/* Durand–Kerner for 2..4 degree; the result is shown as a roots line */
function polyRoots(coef: number[]): DmsVal {
  const a = coef;
  const deg = a.length - 1;
  if (deg < 1 || deg > 4) throw mathError();
  // Durand–Kerner on complex plane
  let zs = Array.from({ length: deg }, (_, k) => ({ re: Math.cos((2 * Math.PI * k) / deg) * 0.4 + 0.1, im: Math.sin((2 * Math.PI * k) / deg) * 0.4 + 0.1 }));
  const p = (z: { re: number; im: number }) => {
    let acc = { re: 0, im: 0 };
    for (const co of a) acc = { re: acc.re * z.re - acc.im * z.im + co, im: acc.re * z.im + acc.im * z.re };
    return acc;
  };
  for (let it = 0; it < 300; it++) {
    zs = zs.map((z, i) => {
      const pz = p(z);
      let den = { re: 0, im: 0 };
      for (let j = 0; j < zs.length; j++) {
        if (j === i) continue;
        const d = { re: z.re - zs[j].re, im: z.im - zs[j].im };
        den = { re: den.re * d.re - den.im * d.im, im: den.re * d.im + den.im * d.re };
      }
      const m2 = den.re * den.re + den.im * den.im || 1e-30;
      const q = { re: (pz.re * den.re + pz.im * den.im) / m2, im: (pz.im * den.re - pz.re * den.im) / m2 };
      return { re: z.re - q.re, im: z.im - q.im };
    });
  }
  const reals = zs.filter((z) => Math.abs(z.im) < 1e-7).map((z) => clean(z.re)).sort((x, y) => x - y);
  if (!reals.length) throw mathError();
  return { t: 'dms', s: reals.join('  ,  ') };
}

/* ---- exact rational core for + − × ÷ ^ on rational values ---- */
function fracPow(a: Frac, e: Frac): Val {
  const r = fPow(a, e);
  if (r) return r;
  if (fToNum(a) < 0) throw mathError();
  return clean(fToNum(a) ** fToNum(e));
}
const add = (a: Val, b: Val): Val => (isFrac(a) && isFrac(b) ? fAdd(a, b) : clean(num(a) + num(b)));
const sub = (a: Val, b: Val): Val => (isFrac(a) && isFrac(b) ? fSub(a, b) : clean(num(a) - num(b)));
const mul = (a: Val, b: Val): Val => (isFrac(a) && isFrac(b) ? fMul(a, b) : clean(num(a) * num(b)));
const div60 = (a: Val): Val => (isFrac(a) ? fDiv(a, fr(60n)) : clean(num(a) / 60));
const div3600 = (a: Val): Val => (isFrac(a) ? fDiv(a, fr(3600n)) : clean(num(a) / 3600));

const num_ = (v: ResultVal): number => {
  if (typeof v === 'object' && 't' in v) throw mathError();
  return num(v);
};

function evalNode(n: Node, ctx: Ctx): ResultVal {
  switch (n.t) {
    case 'num': {
      if (/^0[xbo]/i.test(n.v)) {
        const base = { x: 16n, b: 2n, o: 8n }[n.v[1].toLowerCase() as 'x' | 'b' | 'o']!;
        let v = 0n;
        for (const ch of n.v.slice(2).toLowerCase()) {
          const d = BigInt(parseInt(ch, 16));
          if (d >= base) throw mathError(n.pos);
          v = v * base + d;
        }
        return fr(v);
      }
      if (/^\d+(?:\.\d+)?$/.test(n.v) || /^\.\d+$/.test(n.v)) return parseDecimalLit(n.v.startsWith('.') ? '0' + n.v : n.v);
      return clean(Number(n.v)); // E-notation keeps float
    }
    case 'str':
      throw new CalcError('Syntax ERROR: bare "string"', 0);
    case 'var': {
      const name = n.name;
      if (name === 'Ans') return ctx.vars.Ans ?? 0;
      if (name === 'PreAns') return ctx.vars.PreAns ?? 0;
      if (name === 'π' || name.toLowerCase() === 'pi') return Math.PI;
      if (name === 'τ') return 2 * Math.PI;
      if (name === 'e') return Math.E;
      const v = ctx.vars[name] ?? ctx.vars[name.toUpperCase()];
      if (v === undefined) throw new CalcError(`Variable ERROR (${name})`, n.pos);
      return v;
    }
    case 'neg': {
      const a = evalNode(n.a, ctx);
      if (typeof a === 'object' && 't' in a) throw mathError();
      return isFrac(a) ? fNeg(a) : -num(a);
    }
    case 'bin': {
      const a = evalNode(n.a, ctx);
      if (typeof a === 'object' && 't' in a) throw mathError();
      let b: Val;
      if (n.b.t === 'post' && n.b.op === '%' && (n.op === '+' || n.op === '-')) {
        // a + b% means a + a·(b/100)
        const inner = evalNode(n.b.a, ctx);
        if (typeof inner === 'object' && 't' in inner) throw mathError();
        b = mul(a, isFrac(inner) ? fDiv(inner, fr(100n)) : clean(num(inner) / 100));
      } else {
        const bb = evalNode(n.b, ctx);
        if (typeof bb === 'object' && 't' in bb) throw mathError();
        b = bb;
      }
      switch (n.op) {
        case '+': return add(a, b);
        case '-': return sub(a, b);
        case '*': return mul(a, b);
        case '/':
          if (isFrac(a) && isFrac(b)) {
            if (b.n === 0n) throw mathError();
            return fDiv(a, b);
          }
          if (num(b) === 0) throw mathError();
          return clean(num(a) / num(b));
        case '^':
          if (isFrac(a) && isFrac(b)) return fracPow(a, b);
          return clean(pow(num(a), num(b)));
        case '°':
        case '′': return add(a, div60(b));
        case '″': return add(a, div3600(b));
        default: throw syntaxError();
      }
    }
    case 'post': {
      // a Pratt parser handles postfix operators (5! = fact(5))
      const a = evalNode(n.a, ctx);
      if (typeof a === 'object' && 't' in a) throw mathError();
      const av: Val = a;
      switch (n.op) {
        case '²': return isFrac(av) ? fMul(av, av) : clean(num(av) ** 2);
        case '³': return isFrac(av) ? fMul(fMul(av, av), av) : clean(num(av) ** 3);
        case '⁻¹':
          if (isFrac(av)) {
            if (av.n === 0n) throw mathError();
            return fr(av.d, av.n);
          }
          if (num(av) === 0) throw mathError();
          return clean(1 / num(av));
        case '!': return clean(fact(num(av)));
        case '%': return isFrac(av) ? fDiv(av, fr(100n)) : clean(num(av) / 100);
        default: throw syntaxError();
      }
    }
    case 'call': {
      const name = norm(n.name);
      const spec = FN.get(name);
      if (!spec) throw new CalcError(`Syntax ERROR (${n.name})`, n.pos);
      if (spec.exprArg) {
        const first = n.args[0];
        if (first?.t !== 'str') throw new CalcError(`Syntax ERROR: ${name} needs "quoted expr"`, n.pos);
        const rest = n.args.slice(1).map((arg) => num_(evalNode(arg, ctx)));
        const r = (spec.fn as unknown as (...a: unknown[]) => number | TableVal | DmsVal)(...rest, first.v, ctx);
        return typeof r === 'number' ? clean(r) : r;
      }
      if (n.args.length !== spec.arity) throw new CalcError(`Syntax ERROR: ${name} takes ${spec.arity} argument${spec.arity === 1 ? '' : 's'}`, n.pos);
      const args = n.args.map((arg) => num_(evalNode(arg, ctx)));
      const r = (spec.fn as unknown as (...a: unknown[]) => number | TableVal | DmsVal)(...args, ctx);
      if (typeof r !== 'number') return r;
      if (!Number.isFinite(r)) throw mathError(n.pos);
      return clean(r);
    }
  }
}

function pow(a: number, b: number): number {
  if (a < 0 && !Number.isInteger(b)) throw mathError();
  return a ** b;
}

export function evaluate(ast: Node, ctx: Ctx): ResultVal {
  const prev = CUR;
  CUR = ctx;
  try {
    return evalNode(ast, ctx);
  } finally {
    CUR = prev;
  }
}

registerBuiltins();

export const engine: ComputeEngine = {
  register: (s) => void FN.set(s.name.toLowerCase(), s),
  fn: (name) => FN.get(norm(name)),
  catalog: () => [...FN.values()],
  eval: (src, ctx) => evaluate(parse(src), ctx),
};

export function newCtx(angle: Ctx['angle'] = 'rad'): Ctx {
  return { angle, vars: {}, start: performance.now(), limit: 2000, evals: { n: 0 } };
}
