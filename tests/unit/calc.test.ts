import { describe, expect, it } from 'vitest';
import { evaluateExpression, formatGrouped, isExpression } from '@/lib/calc';

// The parser reports bad input by throwing; every caller wraps it in try/catch.
const value = (input: string) => evaluateExpression(input).value;

describe('calculator expression parser', () => {
  it('honours precedence and parentheses', () => {
    expect(value('2+3*4')).toBe(14);
    expect(value('(2+3)*4')).toBe(20);
    expect(value('2^10')).toBe(1024);
    expect(value('-6/3')).toBe(-2);
  });

  it('accepts the unicode operators the keypad uses', () => {
    expect(value('6×7')).toBe(42);
    expect(value('9−4')).toBe(5);
    expect(value('8÷2')).toBe(4);
  });

  it('supports functions, percent and constants', () => {
    expect(value('sqrt(16)')).toBe(4);
    expect(value('50%')).toBe(0.5);
    expect(value('200+10%')).toBe(220);
    expect(value('200-10%')).toBe(180);
    expect(value('50%7')).toBe(1); // a following operand keeps % as modulo
    expect(value('pi')).toBeCloseTo(Math.PI, 10);
  });

  it('reports errors instead of throwing', () => {
    for (const bad of ['1+', '(1', 'sqrt(-1)', '1/0', 'let x = 1', '', '2 3']) {
      expect(() => evaluateExpression(bad), bad).toThrow();
    }
  });

  it('formats for display', () => {
    expect(formatGrouped(1234567.5)).toBe('1,234,567.5');
    expect(isExpression('2*2')).toBe(true);
    expect(isExpression('42')).toBe(false);
  });
});
