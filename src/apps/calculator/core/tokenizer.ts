import { CalcError } from './errors';

export type Tok =
  | { k: 'num'; v: string; pos: number }
  | { k: 'str'; v: string; pos: number }
  | { k: 'id'; v: string; pos: number }
  | { k: 'op'; v: string; pos: number };

export const MAX_TOKENS = 600;

const NUM = /0[xbo][0-9a-fA-F_]+|(?:\d[\d_]*(?:\.\d[\d_]*)?|\.\d[\d_]*)(?:E[-+]?\d+)?/y;
const ID = /[A-Za-zπθ∠ΣΠ∫]+/y;
const OPS = new Set(['+', '-', '−', '×', '*', '÷', '/', '^', '(', ')', ',', '!', '%', '²', '³', '⁻¹', '°', '′', '″', '√', '∛', '(', ')']);

export function tokenize(s: string): Tok[] {
  const out: Tok[] = [];
  let i = 0;
  while (i < s.length) {
    const c = s[i];
    if (/\s/.test(c)) {
      // "1 2" inside a literal stays one number; elsewhere whitespace separates tokens
      const prev = out[out.length - 1];
      if (prev && prev.k === 'num' && /\d/.test(s[i + 1] ?? '')) {
        i++;
        continue;
      }
      i++;
      continue;
    }
    NUM.lastIndex = i;
    const n = NUM.exec(s);
    if (n && n.index === i) {
      out.push({ k: 'num', v: n[0].replace(/_/g, ''), pos: i });
      i += n[0].length;
      continue;
    }
    if (c === '"') {
      const j = s.indexOf('"', i + 1);
      if (j < 0) throw new CalcError('Syntax ERROR', i);
      out.push({ k: 'str', v: s.slice(i + 1, j), pos: i });
      i = j + 1;
      continue;
    }
    ID.lastIndex = i;
    const id = ID.exec(s);
    if (id && id.index === i) {
      let name = id[0];
      i += name.length;
      // sin⁻¹ is one function name, not sin then reciprocal
      if (s.startsWith('⁻¹', i) && /^[a-zθ]+$/i.test(name)) {
        name += '⁻¹';
        i += 2;
      }
      out.push({ k: 'id', v: name, pos: i - name.length });
      continue;
    }
    // two-char first so ⁻¹ is one token
    if (s.startsWith('⁻¹', i)) {
      out.push({ k: 'op', v: '⁻¹', pos: i });
      i += 2;
      continue;
    }
    if (OPS.has(c)) {
      out.push({ k: 'op', v: c, pos: i });
      i++;
      continue;
    }
    throw new CalcError('Syntax ERROR', i);
  }
  if (out.length > MAX_TOKENS) throw new CalcError('Syntax ERROR', s.length);
  return out;
}
