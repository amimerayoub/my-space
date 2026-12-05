import { tokenize, type Tok } from './tokenizer';
import { stackError, syntaxError } from './errors';

/* Precedence-climbing parser. Grammar (loosest first):
   add   : mul (('+'|'-'|'−') mul | dms-chain)*   — dms folds ° ′ ″ right-assoc
   mul   : unary (('×'|'÷'|implicit|nPr|nCr|mod) unary)*
   unary : '-' unary | pow
   pow   : postfix ('^' unary)?                — right-assoc, allows 2^-3
   post  : primary ('²'|'³'|'⁻¹'|'!'|'%')*
   prim  : num | str | id | id'(' args ')' | '(' add ')' | '√'pow | '∛'pow
*/

export type Node =
  | { t: 'num'; v: string; pos: number }
  | { t: 'str'; v: string }
  | { t: 'var'; name: string; pos: number }
  | { t: 'bin'; op: string; a: Node; b: Node }
  | { t: 'neg'; a: Node }
  | { t: 'call'; name: string; args: Node[]; pos: number }
  | { t: 'post'; op: string; a: Node };

const MAX_DEPTH = 40;

class P {
  toks: Tok[];
  i = 0;
  depth = 0;
  constructor(toks: Tok[]) {
    this.toks = toks;
  }
  peek(): Tok | undefined {
    return this.toks[this.i];
  }
  eat(v: string) {
    const t = this.peek();
    if (t && t.k === 'op' && t.v === v) return (this.i++, t);
    return null;
  }
  enter<T>(f: () => T): T {
    if (++this.depth > MAX_DEPTH) throw stackError();
    try {
      return f();
    } finally {
      this.depth--;
    }
  }
}

const startsPrimary = (t: Tok | undefined) => !!t && (t.k === 'num' || t.k === 'str' || t.k === 'id' || (t.k === 'op' && (t.v === '(' || t.v === '√' || t.v === '∛')));

const DMS = ['°', '′', '″'];

/** 12°30′15″ → 12+30/60+15/3600; 30′15″ → 30/60+15/3600 (always degrees) */
function foldDms(levels: Node[], startMark: string): Node {
  const start = startMark === '°' ? 0 : startMark === '′' ? 1 : 2;
  const lit = (v: string): Node => ({ t: 'num', v, pos: 0 });
  let v: Node = start === 0 ? levels[0] : { t: 'bin', op: '/', a: levels[0], b: lit(String(60 ** start)) };
  for (let i = 1; i < levels.length; i++) {
    v = { t: 'bin', op: '+', a: v, b: { t: 'bin', op: '/', a: levels[i], b: lit(String(60 ** (start + i))) } };
  }
  return v;
}

function parseAdd(p: P): Node {
  let a = parseMul(p);
  for (;;) {
    const t = p.peek();
    if (t && t.k === 'op' && (t.v === '+' || t.v === '-' || t.v === '−')) {
      p.i++;
      a = { t: 'bin', op: t.v === '+' ? '+' : '-', a, b: parseMul(p) };
    } else if (t && t.k === 'op' && DMS.includes(t.v)) {
      p.i++;
      let lastMark = t.v;
      const marks: string[] = [];
      const levels: Node[] = [a];
      for (;;) {
        const nt = p.peek();
        if (nt && (nt.k === 'num' || (nt.k === 'op' && nt.v === '('))) {
          levels.push(parseMul(p));
          marks.push(lastMark);
          const mt = p.peek();
          if (mt && mt.k === 'op' && DMS.includes(mt.v)) {
            lastMark = mt.v;
            p.i++;
            continue;
          }
        }
        break;
      }
      a = foldDms(levels, marks[0] ?? lastMark);
    } else return a;
  }
}

function parseMul(p: P): Node {
  let a = parseUnary(p);
  for (;;) {
    const t = p.peek();
    if (t && t.k === 'op' && (t.v === '×' || t.v === '*' || t.v === '÷' || t.v === '/')) {
      p.i++;
      a = { t: 'bin', op: t.v === '*' || t.v === '×' ? '*' : '/', a, b: parseUnary(p) };
    } else if (t && t.k === 'id' && ['nPr', 'nCr', 'mod'].includes(t.v.toLowerCase())) {
      p.i++;
      a = { t: 'call', name: t.v.toLowerCase(), args: [a, parseUnary(p)], pos: t.pos };
    } else if (startsPrimary(p.peek())) {
      // implicit multiplication: 2π, 3(4+1), 2sin30
      a = { t: 'bin', op: '*', a, b: parseUnary(p) };
    } else return a;
  }
}

function parseUnary(p: P): Node {
  const t = p.peek();
  if (t && t.k === 'op' && (t.v === '-' || t.v === '−' || t.v === '+')) {
    p.i++;
    const a = parseUnary(p);
    return t.v === '+' ? a : { t: 'neg', a };
  }
  return parsePow(p);
}

function parsePow(p: P): Node {
  const a = parsePost(p);
  const t = p.peek();
  if (t && t.k === 'op' && t.v === '^') {
    p.i++;
    return { t: 'bin', op: '^', a, b: parseUnary(p) };
  }
  return a;
}

function parsePost(p: P): Node {
  let a = parsePrim(p);
  for (;;) {
    const t = p.peek();
    if (t && t.k === 'op' && ['²', '³', '⁻¹', '!', '%'].includes(t.v)) {
      p.i++;
      a = { t: 'post', op: t.v, a };
    } else return a;
  }
}

function parsePrim(p: P): Node {
  const t = p.peek();
  if (!t) throw syntaxError(p.toks.at(-1)?.pos ?? 0);
  if (t.k === 'num') return (p.i++, { t: 'num', v: t.v, pos: t.pos });
  if (t.k === 'str') return (p.i++, { t: 'str', v: t.v });
  if (t.k === 'op' && t.v === '√') return (p.i++, { t: 'call', name: 'sqrt', args: [p.enter(() => parseUnary(p))], pos: t.pos });
  if (t.k === 'op' && t.v === '∛') return (p.i++, { t: 'call', name: 'cbrt', args: [p.enter(() => parseUnary(p))], pos: t.pos });
  if (t.k === 'op' && t.v === '(') {
    p.i++;
    const a = p.enter(() => parseAdd(p));
    if (!p.eat(')')) throw syntaxError(p.peek()?.pos ?? t.pos);
    return a;
  }
  if (t.k === 'id') {
    p.i++;
    if (p.peek()?.k === 'op' && (p.peek() as Tok).v === '(') {
      p.i++;
      const args: Node[] = [];
      if (p.peek()?.k === 'op' && (p.peek() as Tok).v === ')') p.i++;
      else {
        for (;;) {
          args.push(p.enter(() => parseAdd(p)));
          const c = p.eat(',');
          if (!c) break;
        }
        if (!p.eat(')')) throw syntaxError(p.peek()?.pos ?? t.pos);
      }
      return { t: 'call', name: t.v, args, pos: t.pos };
    }
    return { t: 'var', name: t.v, pos: t.pos };
  }
  throw syntaxError(t.pos);
}

export function parse(src: string): Node {
  const toks = tokenize(src);
  if (!toks.length) throw syntaxError(0);
  const p = new P(toks);
  const root = p.enter(() => parseAdd(p));
  if (p.i < toks.length) {
    const t = p.peek()!;
    if (t.k === 'op' && t.v === ')') throw syntaxError(t.pos);
    throw syntaxError(t.pos);
  }
  return root;
}
