import { describe, expect, it } from 'vitest';
import { parse } from '../../src/apps/calculator/core/parser';
import { evaluate, newCtx } from '../../src/apps/calculator/core/eval';
import { fmtResult, defaultFmt } from '../../src/apps/calculator/core/format';
import { fToNum } from '../../src/apps/calculator/core/rational';

const ev = (src: string, angle: 'deg' | 'rad' | 'gra' = 'rad') => {
  const ctx = newCtx(angle);
  return evaluate(parse(src), ctx);
};
const val = (src: string, angle?: 'deg' | 'rad' | 'gra') => {
  const v = ev(src, angle);
  if (typeof v === 'object' && 't' in v) throw new Error('not a scalar');
  return typeof v === 'number' ? v : fToNum(v);
};

describe('exact rational core', () => {
  it('keeps fractions exact', () => {
    expect(fmtResult(val('1/3+1/6'), defaultFmt)).toBe('1/2');
    expect(fmtResult(val('0.1+0.2'), defaultFmt)).toBe('3/10');
    expect(fmtResult(val('2/3*3/4'), defaultFmt)).toBe('1/2');
  });
  it('mixed decimal + fraction is exact', () => {
    expect(fmtResult(val('0.25+1/4'), defaultFmt)).toBe('1/2');
  });
  it('S⇌D switches representation', () => {
    const v = val('1/3+1/6');
    expect(fmtResult(v, { ...defaultFmt, sd: 'decimal' })).toBe('0.5');
    expect(fmtResult(val('1/3'), { ...defaultFmt, sd: 'decimal' })).toBe('0.33333333333');
  });
});

describe('basic arithmetic', () => {
  it('precedence and parens', () => {
    expect(val('2+3×4')).toBe(14);
    expect(val('(2+3)×4')).toBe(20);
    expect(val('2^3^2')).toBe(512); // right assoc
    expect(val('−3²')).toBe(-9); // unary minus binds looser than ²
  });
  it('postfix and percent', () => {
    expect(val('5!')).toBe(120);
    expect(val('3²')).toBe(9);
    expect(val('2⁻¹')).toBe(0.5);
    expect(val('50%')).toBe(0.5);
    expect(val('200+5%')).toBe(210);
  });
  it('implicit multiplication', () => {
    expect(val('2(3+4)')).toBe(14);
    expect(val('(1+2)(2+3)')).toBe(15);
  });
});

describe('scientific functions', () => {
  it('trig respects angle unit', () => {
    expect(val('sin(30)', 'deg')).toBe(0.5);
    expect(val('cos(0)', 'rad')).toBe(1);
    expect(val('sin(π/2)')).toBe(1);
  });
  it('log family', () => {
    expect(val('log(1000)')).toBe(3);
    expect(val('ln(e)')).toBe(1);
    expect(val('logb(2,8)')).toBe(3);
  });
  it('roots and powers', () => {
    expect(val('√(16)')).toBe(4);
    expect(val('∛(−8)')).toBe(-2);
    expect(val('root(3,27)')).toBe(3);
    expect(val('2E3')).toBe(2000);
  });
  it('combinatorics', () => {
    expect(val('10!')).toBe(3628800);
    expect(val('ncr(10,3)')).toBe(120);
    expect(val('npr(5,2)')).toBe(20);
  });
  it('guards', () => {
    expect(() => val('1/0')).toThrowError(/Math ERROR/);
    expect(() => val('√(−1)')).toThrowError(/Math ERROR/);
    expect(() => val('(-2)^0.5')).toThrowError(/Math ERROR/);
  });
});

describe('DMS', () => {
  it('degree-minute-second arithmetic', () => {
    expect(val('12°30′')).toBe(12.5);
    expect(val('1°30′+1°15′')).toBeCloseTo(2.75, 10);
  });
});

describe('programmer literals', () => {
  it('bases', () => {
    expect(val('0xFF')).toBe(255);
    expect(val('0b1011')).toBe(11);
    expect(val('0o17')).toBe(15);
  });
});

describe('calculus and solvers', () => {
  it('numeric integral', () => {
    expect(val('∫("x^2",0,1)')).toBeCloseTo(1 / 3, 9);
  });
  it('derivative', () => {
    expect(val('ddx("sin(x)",0)')).toBeCloseTo(1, 6);
    expect(val('ddx("x^2",3)')).toBeCloseTo(6, 6);
  });
  it('root solve', () => {
    expect(val('solve("x^2-4",0,10)')).toBeCloseTo(2, 8);
  });
  it('sum and product', () => {
    expect(val('Σ("x^2",1,5)')).toBe(55);
    expect(val('sum("x",1,10)')).toBe(55);
    expect(val('Π("x",1,5)')).toBe(120);
  });
  it('limit', () => {
    expect(val('lim("sin(x)/x",0)')).toBeCloseTo(1, 8);
  });
  it('table', () => {
    const v = ev('table("x^2",1,3,1)');
    expect(v).toEqual({ t: 'table', rows: [
      [1, 1],
      [2, 4],
      [3, 9],
    ] });
  });
});

describe('variables', () => {
  it('Ans / named vars', () => {
    const ctx = newCtx('rad');
    ctx.vars.A = 5;
    const v = evaluate(parse('A×2'), ctx);
    expect(typeof v === 'number' ? v : fToNum(v)).toBe(10);
  });
});
