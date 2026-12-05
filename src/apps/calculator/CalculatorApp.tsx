import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { AppProps } from '@/types';
import { kv } from '@/services/kv';
import { useMachine } from '@/services/machine';
import { parse } from './core/parser';
import { evaluate, newCtx, engine, num, isFrac, type ResultVal, type Val } from './core/eval';
import { CalcError } from './core/errors';
import { fmtResult, defaultFmt, type Fmt } from './core/format';
import './calculator.css';

/* ---------------------------------------------------------------------------
   Calculator — scientific, glass keys, 100% local. The keypad is data; every
   action inserts text or runs a command. One source of truth for functions is
   the core registry (engine.catalog()), which also feeds the catalog overlay.
   Modes beyond COMP register through the same engine — see README.md.
   ------------------------------------------------------------------------- */

type Act = { ins: string } | { cmd: string };
interface KeyDef {
  m: [string, Act];
  s?: [string, Act];
  a?: [string, Act];
  cls?: string;
  aria: string;
}

const K = (ins: string): Act => ({ ins });
const C = (cmd: string): Act => ({ cmd });

const KEYS: KeyDef[] = [
  { m: ['SHIFT', C('shift')], cls: 'shift', aria: 'shift layer' },
  { m: ['ALPHA', C('alpha')], cls: 'alpha', aria: 'alpha layer' },
  { m: ['hyp', C('hyp')], cls: 'shift', aria: 'hyperbolic toggle' },
  { m: ['M+', C('mplus')], s: ['M−', C('mminus')], a: ['CLR', C('mclear')], cls: 'function', aria: 'memory add' },
  { m: ['AC', C('ac')], s: ['CLR ALL', C('clrall')], cls: 'delete', aria: 'all clear' },

  { m: ['x²', K('²')], s: ['x³', K('³')], a: ['x⁻¹', K('⁻¹')], cls: 'function', aria: 'square' },
  { m: ['xʸ', K('^')], s: ['√[y]{x}', K('root(')], a: ['10^', K('10^(')], cls: 'function', aria: 'power' },
  { m: ['√(', K('√(')], s: ['∛(', K('∛(')], a: ['abs(', K('abs(')], cls: 'function', aria: 'square root' },
  { m: ['log(', K('log(')], s: ['10^(', K('10^(')], a: ['logb(', K('logb(')], cls: 'function', aria: 'log base ten' },
  { m: ['ln(', K('ln(')], s: ['e^(', K('e^(')], a: ['exp(', K('exp(')], cls: 'function', aria: 'natural log' },

  { m: ['sin(', K('sin(')], s: ['sin⁻¹(', K('sin⁻¹(')], a: ['sinh(', K('sinh(')], cls: 'function', aria: 'sine' },
  { m: ['cos(', K('cos(')], s: ['cos⁻¹(', K('cos⁻¹(')], a: ['cosh(', K('cosh(')], cls: 'function', aria: 'cosine' },
  { m: ['tan(', K('tan(')], s: ['tan⁻¹(', K('tan⁻¹(')], a: ['tanh(', K('tanh(')], cls: 'function', aria: 'tangent' },
  { m: ['(', K('(')], s: ['catalog', C('catalog')], cls: 'operator', aria: 'open paren' },
  { m: [')', K(')')], s: [',', K(', ')], cls: 'operator', aria: 'close paren' },

  { m: ['7', K('7')], s: ['n!', K('!')], a: ['A', K('A')], cls: 'digit', aria: 'seven' },
  { m: ['8', K('8')], s: ['Pol(', K('pol(')], a: ['B', K('B')], cls: 'digit', aria: 'eight' },
  { m: ['9', K('9')], s: ['Rec(', K('rec(')], a: ['C', K('C')], cls: 'digit', aria: 'nine' },
  { m: ['÷', K('÷')], s: ['mod', K(' mod ')], a: ['D', K('D')], cls: 'operator', aria: 'divide' },
  { m: ['⌫', C('del')], s: ['DEL', C('del')], cls: 'delete', aria: 'delete' },

  { m: ['4', K('4')], s: ['π', K('π')], a: ['E', K('E')], cls: 'digit', aria: 'four' },
  { m: ['5', K('5')], s: ['e', K('e')], a: ['F', K('F')], cls: 'digit', aria: 'five' },
  { m: ['6', K('6')], s: ['τ', K('τ')], a: ['G', K('G')], cls: 'digit', aria: 'six' },
  { m: ['×', K('×')], s: ['dms(', K('dms(')], a: ['x', K('x')], cls: 'operator', aria: 'multiply' },
  { m: ['%', K('%')], s: ['°', K('°')], a: ['y', K('y')], cls: 'operator', aria: 'percent' },

  { m: ['1', K('1')], s: ['Ran#', K('ran(')], a: ['z', K('z')], cls: 'digit', aria: 'one' },
  { m: ['2', K('2')], s: ['RanInt(', K('ranint(')], a: ['t', K('t')], cls: 'digit', aria: 'two' },
  { m: ['3', K('3')], s: ['gcd(', K('gcd(')], a: ['′', K('′')], cls: 'digit', aria: 'three' },
  { m: ['−', K('−')], s: ['lcm(', K('lcm(')], a: ['″', K('″')], cls: 'operator', aria: 'minus' },
  { m: ['+', K('+')], s: ['round(', K('round(')], a: ['(', K('(')], cls: 'operator', aria: 'add' },

  { m: ['0', K('0')], s: ['(−)', K('(−')], a: [')', K(')')], cls: 'digit', aria: 'zero' },
  { m: ['.', K('.')], s: [',', K(', ')], a: [',', K(', ')], cls: 'digit', aria: 'decimal point' },
  { m: ['E', K('E')], s: ['Ans', K('Ans')], a: ['Ans', K('Ans')], cls: 'function', aria: 'times ten to the' },
  { m: ['Ans', K('Ans')], s: ['PreAns', K('PreAns')], a: ['int(', K('int(')], cls: 'function', aria: 'answer' },
  { m: ['(', K('(')], s: [')', K(')')], a: ['frac(', K('frac(')], cls: 'operator', aria: 'paren' },

  { m: ['S⇌D', C('sd')], s: ['M−', C('mminus')], a: ['undo', C('undo')], cls: 'function', aria: 'switch fraction decimal' },
  { m: ['DEG', C('drg')], s: ['RAD', C('drg')], a: ['redo', C('redo')], cls: 'function', aria: 'angle unit' },
  { m: ['STO', C('sto')], s: ['RCL', C('rcl')], a: ['copy', C('copy')], cls: 'function', aria: 'store variable' },
  { m: ['≡', C('hist')], s: ['history', C('hist')], a: ['paste', C('paste')], cls: 'function', aria: 'history' },
  { m: ['=', C('eval')], cls: 'equals', aria: 'equals' },
];

interface Settings extends Fmt {
  sound: boolean;
  haptics: boolean;
  labels: boolean;
  timeout: number;
}
const defaultSettings: Settings = { ...defaultFmt, sound: false, haptics: true, labels: true, timeout: 2000 };

interface HistItem {
  e: string;
  r: string;
}

const VAR_NAMES = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'x', 'y', 'z', 't'];

let audioCtx: AudioContext | null = null;
function blip() {
  try {
    audioCtx ??= new AudioContext();
    const o = audioCtx.createOscillator();
    const g = audioCtx.createGain();
    o.frequency.value = 660;
    g.gain.value = 0.03;
    o.connect(g).connect(audioCtx.destination);
    o.start();
    o.stop(audioCtx.currentTime + 0.03);
  } catch {
    /* audio may be blocked; never break a keypress for it */
  }
}

export default function CalculatorApp({ setTitle }: AppProps) {
  const [settings, setSettings] = useState<Settings>(defaultSettings);
  const [expr, setExpr] = useState('');
  const [caret, setCaret] = useState(0);
  const [result, setResult] = useState<ResultVal | null>(null);
  const [error, setError] = useState<{ msg: string; pos: number } | null>(null);
  const [layer, setLayer] = useState<null | 'shift' | 'alpha'>(null);
  const [hyp, setHyp] = useState(false);
  const [angle, setAngle] = useState<'deg' | 'rad' | 'gra'>('deg');
  const [vars, setVars] = useState<Record<string, Val>>({});
  const [mem, setMem] = useState(0);
  const [ans, setAns] = useState<Val>(0);
  const [preAns, setPreAns] = useState<Val>(0);
  const [history, setHistory] = useState<HistItem[]>([]);
  const [overlay, setOverlay] = useState<null | 'catalog' | 'sto' | 'rcl' | 'settings' | 'table' | 'history'>(null);
  const [query, setQuery] = useState('');
  const undoStack = useRef<{ e: string; c: number }[]>([]);
  const redoStack = useRef<{ e: string; c: number }[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);
  const loaded = useRef(false);
  const notify = useMachine((s) => s.notify);

  /* ---- load persisted state once ---- */
  useEffect(() => {
    void Promise.all([
      kv.get<Settings | null>('calc.settings', null),
      kv.get<HistItem[] | null>('calc.history', null),
      kv.get<{ e: string; v: Record<string, number>; m: number; a: number } | null>('calc.state', null),
    ]).then(
      ([st, hist, saved]) => {
        if (st) setSettings((p) => ({ ...p, ...st }));
        if (hist) setHistory(hist);
        if (saved) {
          setExpr(saved.e ?? '');
          setVars(Object.fromEntries(Object.entries(saved.v ?? {}).map(([k, v]) => [k, v])));
          setMem(saved.m ?? 0);
          setAns(saved.a ?? 0);
        }
        loaded.current = true;
      },
    );
  }, []);

  /* ---- persist (light, on change) ---- */
  useEffect(() => {
    if (!loaded.current) return;
    const t = setTimeout(() => {
      void kv.set('calc.settings', settings);
      void kv.set('calc.history', history.slice(-200));
      void kv.set('calc.state', {
        e: expr,
        v: Object.fromEntries(Object.entries(vars).map(([k, v]) => [k, num(v)])),
        m: mem,
        a: num(ans),
      });
    }, 500);
    return () => clearTimeout(t);
  }, [settings, history, expr, vars, mem, ans]);

  const lastResultStr = useMemo(() => (result === null ? '' : fmtResult(result, settings)), [result, settings]);

  const snapshot = useCallback(() => {
    undoStack.current.push({ e: expr, c: caret });
    if (undoStack.current.length > 50) undoStack.current.shift();
    redoStack.current = [];
  }, [expr, caret]);

  const insert = useCallback(
    (text: string) => {
      snapshot();
      setExpr((s) => s.slice(0, caret) + text + s.slice(caret));
      setCaret((c) => c + text.length);
      setError(null);
      inputRef.current?.focus();
    },
    [caret, snapshot],
  );

  const doEval = useCallback(() => {
    const src = expr.trim();
    if (!src) return;
    const ctx = newCtx(angle);
    ctx.vars = { ...vars, Ans: ans, PreAns: preAns };
    ctx.start = performance.now();
    ctx.limit = settings.timeout;
    try {
      const value = evaluate(parse(src), ctx);
      setPreAns(ans);
      if (typeof value === 'number' || 'n' in value) setAns(value);
      setResult(value);
      setError(null);
      setHistory((h) => [...h.slice(-199), { e: src, r: fmtResult(value, settings) }]);
      if (value && typeof value === 'object' && 'rows' in value) setOverlay('table');
      // solver side-effects wrote F/G/E into ctx.vars — merge them back
      if (ctx.vars.F !== undefined || ctx.vars.G !== undefined || ctx.vars.E !== undefined) {
        setVars((old) => {
          const next = { ...old };
          for (const k of ['F', 'G', 'E']) if (ctx.vars[k] !== undefined) next[k] = ctx.vars[k];
          return next;
        });
      }
    } catch (e) {
      const err = e instanceof CalcError ? e : new CalcError('Math ERROR', 0);
      setError({ msg: err.message, pos: err.pos });
      setResult(null);
      const el = inputRef.current;
      if (el) {
        el.focus();
        el.setSelectionRange(err.pos, err.pos);
        setCaret(err.pos);
      }
    }
    setLayer(null);
  }, [expr, angle, vars, ans, preAns, settings]);

  const press = useCallback(
    (act: Act) => {
      if (settings.sound) blip();
      if (settings.haptics && 'vibrate' in navigator) navigator.vibrate?.(8);
      if ('ins' in act) {
        let text = act.ins;
        if (hyp) {
          text = text
            .replace(/^sin\(/, 'sinh(')
            .replace(/^cos\(/, 'cosh(')
            .replace(/^tan\(/, 'tanh(')
            .replace(/^sin⁻¹\(/, 'asinh(')
            .replace(/^cos⁻¹\(/, 'acosh(')
            .replace(/^tan⁻¹\(/, 'atanh(');
        }
        if (text === '(−') {
          // signed entry: wrap the next number
          insert('(−');
          return;
        }
        insert(text);
        setLayer(null);
        return;
      }
      switch (act.cmd) {
        case 'eval':
          doEval();
          break;
        case 'ac':
          setExpr('');
          setCaret(0);
          setError(null);
          setResult(null);
          break;
        case 'clrall':
          setExpr('');
          setCaret(0);
          setError(null);
          setResult(null);
          setVars({});
          setMem(0);
          setAns(0);
          setPreAns(0);
          notify({ title: 'Calculator reset', kind: 'info' });
          break;
        case 'del':
          snapshot();
          if (caret > 0) {
            setExpr((s) => s.slice(0, caret - 1) + s.slice(caret));
            setCaret((c) => c - 1);
          }
          break;
        case 'shift':
          setLayer((l) => (l === 'shift' ? null : 'shift'));
          break;
        case 'alpha':
          setLayer((l) => (l === 'alpha' ? null : 'alpha'));
          break;
        case 'hyp':
          setHyp((h) => !h);
          break;
        case 'sd':
          setSettings((s) => ({ ...s, sd: s.sd === 'exact' ? 'decimal' : 'exact' }));
          break;
        case 'drg':
          setAngle((a) => (a === 'deg' ? 'rad' : a === 'rad' ? 'gra' : 'deg'));
          break;
        case 'mplus': {
          const v = result !== null && typeof result !== 'object' ? result : ans;
          setMem((m) => m + num(v));
          break;
        }
        case 'mminus': {
          const v = result !== null && typeof result !== 'object' ? result : ans;
          setMem((m) => m - num(v));
          break;
        }
        case 'mclear':
          setMem(0);
          break;
        case 'sto':
        case 'rcl':
          setOverlay(act.cmd);
          break;
        case 'catalog':
          setOverlay('catalog');
          setQuery('');
          break;
        case 'hist':
          setOverlay('history');
          break;
        case 'settings':
          setOverlay('settings');
          break;
        case 'undo': {
          const u = undoStack.current.pop();
          if (u) {
            redoStack.current.push({ e: expr, c: caret });
            setExpr(u.e);
            setCaret(u.c);
          }
          break;
        }
        case 'redo': {
          const u = redoStack.current.pop();
          if (u) {
            undoStack.current.push({ e: expr, c: caret });
            setExpr(u.e);
            setCaret(u.c);
          }
          break;
        }
        case 'copy':
          void navigator.clipboard?.writeText(result !== null ? fmtResult(result, settings) : expr);
          break;
        case 'paste':
          void navigator.clipboard?.readText().then((t) => insert(t.slice(0, 200)));
          break;
      }
      if (act.cmd !== 'shift' && act.cmd !== 'alpha') setLayer(null);
    },
    [caret, result, ans, expr, settings, hyp, doEval, insert, snapshot, notify],
  );

  /* ---- keyboard ---- */
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      press(C('eval'));
    } else if (e.key === 'Escape') press(C('ac'));
    else if (e.ctrlKey && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      press(C('undo'));
    } else if (e.ctrlKey && e.key.toLowerCase() === 'y') {
      e.preventDefault();
      press(C('redo'));
    } else if (e.shiftKey && e.key === '+') press(C('shift'));
  };

  useEffect(() => {
    setTitle('Calculator');
  }, [setTitle]);

  const catalog = useMemo(() => engine.catalog(), []);
  const filtered = useMemo(
    () => catalog.filter((f) => !query || f.name.toLowerCase().includes(query.toLowerCase()) || f.help.toLowerCase().includes(query.toLowerCase())),
    [catalog, query],
  );
  const groups = useMemo(() => {
    const g: Record<string, typeof filtered> = {};
    for (const f of filtered) (g[f.cat] ??= []).push(f);
    return g;
  }, [filtered]);

  const exprForCaret = expr;
  const resultShrink = lastResultStr.length > 14;

  return (
    <div className="calc" data-layer={layer ?? ''} data-hyp={hyp ? '1' : ''} style={{ position: 'relative' }}>
      <div className="calc-status" aria-hidden="true">
        <span>COMP</span>
        <span className={`calc-status__ind ${layer === 'shift' ? 'is-on is-shift' : ''}`}>S</span>
        <span className={`calc-status__ind ${layer === 'alpha' ? 'is-on' : ''}`}>A</span>
        <span className={`calc-status__ind ${hyp ? 'is-on' : ''}`}>H</span>
        <span className={`calc-status__ind ${mem !== 0 ? 'is-on' : ''}`}>M</span>
        <span className={`calc-status__ind ${angle === 'deg' ? 'is-on' : ''}`}>{angle.toUpperCase()}</span>
        <span className="calc-status__ind is-on">
          {settings.mode === 'norm' ? `NORM${settings.digits}` : settings.mode.toUpperCase() + settings.digits}
        </span>
        <span className={`calc-status__ind ${settings.sd === 'exact' ? 'is-on' : ''}`}>{settings.sd === 'exact' ? 'MATH' : 'LINE'}</span>
      </div>

      <div className="calc-lcd">
        <div className="calc-history-line">{history.at(-1) ? `${history.at(-1)!.e} = ${history.at(-1)!.r}` : ''}</div>
        <div className="calc-expr">
          <input
            ref={inputRef}
            value={exprForCaret}
            onChange={(e) => {
              setExpr(e.target.value);
              setError(null);
            }}
            onSelect={(e) => setCaret((e.target as HTMLInputElement).selectionStart ?? 0)}
            onKeyDown={onKeyDown}
            spellCheck={false}
            aria-label="Expression"
            placeholder="0"
          />
        </div>
        <div className={`calc-result ${error ? 'is-error' : ''} ${resultShrink ? 'is-shrink' : ''}`} aria-live="polite">
          {error ? error.msg : lastResultStr || (isFrac(ans) ? `${ans.n}/${ans.d}` : String(ans))}
        </div>
      </div>

      <div className="calc-main">
        <div className="calc-keys" role="group" aria-label="Calculator keypad">
          {KEYS.map((k, i) => {
            const active = layer === 'shift' && k.s ? k.s : layer === 'alpha' && k.a ? k.a : k.m;
            const isToggle = active[1] !== undefined && 'cmd' in active[1] && ['shift', 'alpha', 'hyp'].includes(active[1].cmd);
            return (
              <button
                key={i}
                type="button"
                className={`key key--${k.cls ?? 'function'} ${k.cls === 'shift' && layer === 'shift' ? 'is-on' : ''} ${k.cls === 'alpha' && layer === 'alpha' ? 'is-on' : ''}`}
                onClick={() => press(active[1])}
                aria-label={k.aria}
                aria-pressed={isToggle ? (active[1] as { cmd: string }).cmd === (layer ?? (hyp ? 'hyp' : '')) : undefined}
              >
                {settings.labels && k.s && <span className="key__s">{k.s[0]}</span>}
                <span className="key__m">{active[0]}</span>
                {settings.labels && k.a && <span className="key__a">{k.a[0]}</span>}
              </button>
            );
          })}
        </div>
        <aside className="calc-side" aria-label="History">
          <p className="section-label">History</p>
          {history
            .slice()
            .reverse()
            .map((h, i) => (
              <button
                key={i}
                type="button"
                className="calc-side__item"
                onClick={() => {
                  insert(h.e);
                }}
              >
                {h.e} = <span className="calc-side__res">{h.r}</span>
              </button>
            ))}
          {!history.length ? <p className="text-xs muted" style={{ padding: 'var(--space-2)' }}>Nothing yet — press = to save a line.</p> : null}
        </aside>
      </div>

      {overlay === 'catalog' ? (
        <div className="calc-overlay" role="dialog" aria-label="Function catalog">
          <div className="row" style={{ gap: 'var(--space-2)' }}>
            <input
              className="input"
              autoFocus
              placeholder="Search functions…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              style={{ flex: 1 }}
            />
            <button type="button" className="icon-btn" aria-label="Close catalog" onClick={() => setOverlay(null)}>
              ✕
            </button>
          </div>
          <div className="calc-overlay__list">
            {Object.entries(groups).map(([cat, fns]) => (
              <div key={cat}>
                <p className="section-label">{cat}</p>
                {fns.map((f) => (
                  <button
                    key={f.name}
                    type="button"
                    className="calc-side__item"
                    style={{ textAlign: 'start' }}
                    onClick={() => {
                      insert(f.exprArg ? `${f.name}("x",` : `${f.name}(`);
                      setOverlay(null);
                    }}
                  >
                    <b>{f.name}</b> — {f.help}
                  </button>
                ))}
              </div>
            ))}
          </div>
        </div>
      ) : null}

      {overlay === 'sto' || overlay === 'rcl' ? (
        <div className="calc-overlay" role="dialog" aria-label={overlay === 'sto' ? 'Store variable' : 'Recall variable'}>
          <p className="section-label">{overlay === 'sto' ? 'Store Ans →' : 'Recall →'}</p>
          <div className="calc-pick">
            {VAR_NAMES.map((v) => (
              <button
                key={v}
                type="button"
                className="key key--function"
                onClick={() => {
                  if (overlay === 'sto') {
                    setVars((old) => ({ ...old, [v]: result !== null && typeof result !== 'object' ? (result as Val) : ans }));
                  } else {
                    insert(v);
                  }
                  setOverlay(null);
                }}
              >
                <span className="key__m">{v}</span>
              </button>
            ))}
          </div>
          <button type="button" className="btn" onClick={() => setOverlay(null)}>
            Cancel
          </button>
        </div>
      ) : null}

      {overlay === 'history' ? (
        <div className="calc-overlay" role="dialog" aria-label="History">
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <p className="section-label">History</p>
            <button type="button" className="icon-btn" aria-label="Close history" onClick={() => setOverlay(null)}>
              ✕
            </button>
          </div>
          <div className="calc-overlay__list">
            {history
              .slice()
              .reverse()
              .map((h, i) => (
                <button
                  key={i}
                  type="button"
                  className="calc-side__item"
                  style={{ textAlign: 'start' }}
                  onClick={() => {
                    insert(h.e);
                    setOverlay(null);
                  }}
                >
                  {h.e} = <span className="calc-side__res">{h.r}</span>
                </button>
              ))}
            {!history.length ? <p className="text-xs muted">Nothing yet — press = to save a line.</p> : null}
          </div>
        </div>
      ) : null}

      {overlay === 'table' && result !== null && typeof result === 'object' && 't' in result && result.t === 'table' ? (
        <div className="calc-overlay" role="dialog" aria-label="Value table">
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <p className="section-label">Table</p>
            <button type="button" className="icon-btn" aria-label="Close table" onClick={() => setOverlay(null)}>
              ✕
            </button>
          </div>
          <div className="calc-overlay__list">
            <table className="calc-table">
              <thead>
                <tr>
                  <th>x</th>
                  <th>f(x)</th>
                </tr>
              </thead>
              <tbody>
                {result.rows.map(([x, y], i) => (
                  <tr key={i}>
                    <td>{x}</td>
                    <td>{y}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}

      {overlay === 'settings' ? (
        <div className="calc-overlay" role="dialog" aria-label="Calculator settings">
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <p className="section-label">Calculator settings</p>
            <button type="button" className="icon-btn" aria-label="Close settings" onClick={() => setOverlay(null)}>
              ✕
            </button>
          </div>
          <div className="calc-overlay__list">
            <label className="row" style={{ justifyContent: 'space-between' }}>
              Format
              <select className="input" value={settings.mode} onChange={(e) => setSettings((s) => ({ ...s, mode: e.target.value as Fmt['mode'] }))}>
                <option value="norm">NORM</option>
                <option value="fix">FIX</option>
                <option value="sci">SCI</option>
                <option value="eng">ENG</option>
              </select>
            </label>
            <label className="row" style={{ justifyContent: 'space-between' }}>
              Digits
              <input
                className="input"
                type="number"
                min={1}
                max={12}
                style={{ width: 64 }}
                value={settings.digits}
                onChange={(e) => setSettings((s) => ({ ...s, digits: Math.max(1, Math.min(12, Number(e.target.value) || 11)) }))}
              />
            </label>
            <label className="row" style={{ justifyContent: 'space-between' }}>
              Mixed numbers
              <input type="checkbox" checked={settings.mixed} onChange={(e) => setSettings((s) => ({ ...s, mixed: e.target.checked }))} />
            </label>
            <label className="row" style={{ justifyContent: 'space-between' }}>
              Thousands separator
              <input type="checkbox" checked={settings.sep} onChange={(e) => setSettings((s) => ({ ...s, sep: e.target.checked }))} />
            </label>
            <label className="row" style={{ justifyContent: 'space-between' }}>
              Decimal comma
              <input type="checkbox" checked={settings.comma} onChange={(e) => setSettings((s) => ({ ...s, comma: e.target.checked }))} />
            </label>
            <label className="row" style={{ justifyContent: 'space-between' }}>
              Key labels (S/A)
              <input type="checkbox" checked={settings.labels} onChange={(e) => setSettings((s) => ({ ...s, labels: e.target.checked }))} />
            </label>
            <label className="row" style={{ justifyContent: 'space-between' }}>
              Click sound
              <input type="checkbox" checked={settings.sound} onChange={(e) => setSettings((s) => ({ ...s, sound: e.target.checked }))} />
            </label>
            <label className="row" style={{ justifyContent: 'space-between' }}>
              Haptics
              <input type="checkbox" checked={settings.haptics} onChange={(e) => setSettings((s) => ({ ...s, haptics: e.target.checked }))} />
            </label>
            <label className="row" style={{ justifyContent: 'space-between' }}>
              Timeout (ms)
              <input
                className="input"
                type="number"
                min={500}
                max={10000}
                step={500}
                style={{ width: 80 }}
                value={settings.timeout}
                onChange={(e) => setSettings((s) => ({ ...s, timeout: Math.max(500, Math.min(10000, Number(e.target.value) || 2000)) }))}
              />
            </label>
            <button
              type="button"
              className="btn"
              onClick={() => {
                setHistory([]);
                notify({ title: 'History cleared', kind: 'info' });
              }}
            >
              Clear history
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
