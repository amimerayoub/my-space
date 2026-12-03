/* Recursive-descent arithmetic parser used by the Calculator, Spotlight and
   the terminal. No eval, no globals: an unknown token is an error. */

type Token = { type: 'num'; value: number } | { type: 'op'; value: string } | { type: 'name'; value: string };

const OPS = ['+', '-', '*', '/', '%', '^', '(', ')', ','];

function tokenize(input: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  const s = input
    .replace(/×/g, '*')
    .replace(/÷/g, '/')
    .replace(/−/g, '-')
    .replace(/,/g, '')
    .toLowerCase();
  while (i < s.length) {
    const c = s[i];
    if (/\s/.test(c)) {
      i++;
      continue;
    }
    if (/[0-9.]/.test(c)) {
      let j = i;
      while (j < s.length && /[0-9._]/.test(s[j])) j++;
      const raw = s.slice(i, j).replace(/_/g, '');
      if ((raw.match(/\./g) ?? []).length > 1) throw new Error('Malformed number');
      tokens.push({ type: 'num', value: Number(raw) });
      i = j;
      continue;
    }
    if (/[a-z]/.test(c)) {
      let j = i;
      while (j < s.length && /[a-z0-9]/.test(s[j])) j++;
      tokens.push({ type: 'name', value: s.slice(i, j) });
      i = j;
      continue;
    }
    if (OPS.includes(c)) {
      tokens.push({ type: 'op', value: c });
      i++;
      continue;
    }
    throw new Error(`Unexpected character "${c}"`);
  }
  return tokens;
}

const FUNCS: Record<string, (x: number) => number> = {
  sqrt: Math.sqrt,
  abs: Math.abs,
  sin: (x) => Math.sin(x),
  cos: (x) => Math.cos(x),
  tan: (x) => Math.tan(x),
  asin: Math.asin,
  acos: Math.acos,
  atan: Math.atan,
  ln: Math.log,
  log: Math.log10,
  log2: Math.log2,
  exp: Math.exp,
  round: Math.round,
  floor: Math.floor,
  ceil: Math.ceil,
  cbrt: Math.cbrt,
};

const CONSTS: Record<string, number> = { pi: Math.PI, e: Math.E, tau: Math.PI * 2 };

export interface CalcResult {
  value: number;
  formatted: string;
}

export function evaluateExpression(input: string): CalcResult {
  const tokens = tokenize(input);
  let pos = 0;
  let percentSeen = false;

  const peek = () => tokens[pos];
  const eat = (v?: string) => {
    const t = tokens[pos];
    if (!t) throw new Error('Unexpected end of expression');
    if (v && (t.type !== 'op' || t.value !== v)) throw new Error(`Expected "${v}"`);
    pos++;
    return t;
  };

  function parseExpression(): number {
    let value = parseTerm();
    while (peek()?.type === 'op' && (peek() as { value: string }).value.match(/^[+-]$/)) {
      const op = eat().value as string;
      percentSeen = false;
      const rhs = parseTerm();
      value = percentSeen
        ? op === '+'
          ? value + value * rhs
          : value - value * rhs
        : op === '+'
          ? value + rhs
          : value - rhs;
    }
    return value;
  }

  function parseTerm(): number {
    let value = parseUnary();
    for (;;) {
      const t = peek();
      if (t?.type === 'op' && ['*', '/', '%'].includes(t.value)) {
        const op = eat().value as string;
        const rhs = parseUnary();
        if (op === '*') value *= rhs;
        else if (op === '/') value /= rhs;
        else value %= rhs;
      } else break;
    }
    return value;
  }

  /* Percent: a trailing `%` with nothing after it scales its operand by 1/100,
     and after + or - it is relative to the left side (200+10% = 220). With an
     operand after it, `%` stays the modulo operator (50%3 = 2). */
  function percentPostfix(value: number): number {
    const t = peek();
    if (t?.type !== 'op' || t.value !== '%') return value;
    const next = tokens[pos + 1];
    const binary = next && (next.type === 'num' || next.type === 'name' || (next.type === 'op' && next.value === '('));
    if (binary) return value;
    eat();
    percentSeen = true;
    return value / 100;
  }

  function parseUnary(): number {
    const t = peek();
    if (t?.type === 'op' && (t.value === '-' || t.value === '+')) {
      const op = eat().value;
      return op === '-' ? -parseUnary() : parseUnary();
    }
    return percentPostfix(parsePower());
  }

  function parsePower(): number {
    const base = parsePrimary();
    const t = peek();
    if (t?.type === 'op' && t.value === '^') {
      eat();
      return Math.pow(base, parseUnary());
    }
    return base;
  }

  function parsePrimary(): number {
    const t = peek();
    if (!t) throw new Error('Unexpected end of expression');
    if (t.type === 'num') {
      pos++;
      return t.value;
    }
    if (t.type === 'name') {
      pos++;
      const name = t.value;
      if (name in CONSTS) return CONSTS[name];
      const fn = FUNCS[name];
      if (!fn) throw new Error(`Unknown name "${name}"`);
      const open = peek();
      const hasParen = open?.type === 'op' && open.value === '(';
      if (hasParen) eat('(');
      const arg = parseExpression();
      if (hasParen) eat(')');
      return fn(arg);
    }
    if (t.value === '(') {
      eat('(');
      const v = parseExpression();
      eat(')');
      return v;
    }
    throw new Error('Expected a number');
  }

  const value = parseExpression();
  if (pos < tokens.length) throw new Error('Unexpected trailing input');
  if (!Number.isFinite(value)) throw new Error('Result is not a finite number');
  return { value, formatted: formatNumber(value) };
}

export function formatNumber(value: number): string {
  if (Number.isInteger(value)) return String(value);
  const abs = Math.abs(value);
  if (abs !== 0 && (abs < 1e-6 || abs >= 1e12)) return value.toExponential(6).replace(/e\+?/, 'e');
  const rounded = Number(value.toFixed(10));
  return String(rounded);
}

/** Format with grouped thousands for display. */
export function formatGrouped(value: number): string {
  const [int, dec] = formatNumber(value).split('.');
  const sign = int.startsWith('-') ? '-' : '';
  const digits = sign ? int.slice(1) : int;
  const grouped = digits.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${sign}${grouped}${dec ? `.${dec}` : ''}`;
}

export function isExpression(input: string): boolean {
  if (!/[0-9]/.test(input)) return false;
  if (!/[+\-*/%^()]|sqrt|sin|cos|tan|log|ln|pi|tau/.test(input)) return false;
  try {
    evaluateExpression(input);
    return true;
  } catch {
    return false;
  }
}
