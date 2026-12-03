import { useEffect, useState } from 'react';
import type { AppProps } from '@/types';
import { evaluateExpression, formatGrouped } from '@/lib/calc';
import { kv } from '@/services/kv';
import { Button, Icon, Segmented } from '@/components/ui';

/* ---------------------------------------------------------------------------
   Calculator: standard, scientific and programmer modes plus a stored history.
   Expressions are parsed by lib/calc (no eval).
   ------------------------------------------------------------------------- */

type Mode = 'standard' | 'scientific' | 'programmer';

interface Row {
  expr: string;
  result: string;
  at: number;
}

const PAD: string[][] = [
  ['C', '⌫', '%', '÷'],
  ['7', '8', '9', '×'],
  ['4', '5', '6', '−'],
  ['1', '2', '3', '+'],
  ['±', '0', '.', '='],
];

const SCI: string[][] = [
  ['sin', 'cos', 'tan', 'ln'],
  ['√', '^', 'π', 'e'],
  ['(', ')', '%', 'mod'],
];

function toMachine(expr: string) {
  return expr
    .replace(/×/g, '*')
    .replace(/÷/g, '/')
    .replace(/−/g, '-')
    .replace(/π/g, 'pi')
    .replace(/√/g, 'sqrt')
    .replace(/mod/g, '%');
}

export default function CalculatorApp(_: AppProps) {
  const [mode, setMode] = useState<Mode>('standard');
  const [expr, setExpr] = useState('');
  const [out, setOut] = useState('0');
  const [history, setHistory] = useState<Row[]>([]);

  useEffect(() => {
    void kv.get<Row[]>('calc.history', []).then(setHistory);
  }, []);

  const commit = () => {
    const machine = toMachine(expr);
    if (!machine) return;
    try {
      const { value } = evaluateExpression(machine);
      setOut(formatGrouped(value));
      const next = [{ expr, result: formatGrouped(value), at: Date.now() }, ...history].slice(0, 30);
      setHistory(next);
      void kv.set('calc.history', next);
      setExpr('');
    } catch (err) {
      setOut(err instanceof Error ? err.message : 'Invalid expression');
    }
  };

  const press = (key: string) => {
    if (key === '=') return commit();
    if (key === 'C') return setExpr('');
    if (key === '⌫') return setExpr((e) => e.slice(0, -1));
    if (key === '±') return setExpr((e) => (e.startsWith('-') ? e.slice(1) : `-${e}`));
    if (key === 'mod') return setExpr((e) => `${e} mod`);
    if (['sin', 'cos', 'tan', 'ln', '√', '^', '%'].includes(key)) {
      const map: Record<string, string> = { sin: 'sin(', cos: 'cos(', tan: 'tan(', ln: 'ln(', '√': 'sqrt(', '^': '^', '%': '%' };
      return setExpr((e) => e + map[key]);
    }
    setExpr((e) => e + key);
  };

  const radix = mode === 'programmer' ? Math.round(Number(out.replace(/[^\d.-]/g, '')) || 0) : 0;

  return (
    <div className="app">
      <div className="app__bar">
        <span className="app__bar-title">Calculator</span>
        <span className="spacer" />
        <Segmented
          label="Mode"
          size="sm"
          value={mode}
          onChange={setMode}
          options={[
            { value: 'standard', label: '123' },
            { value: 'scientific', label: 'sci' },
            { value: 'programmer', label: 'hex' },
          ]}
        />
      </div>

      <div className="app__body">
        <div className="app__main col" style={{ padding: 'var(--space-3)', gap: 'var(--space-3)' }} dir="ltr">
          <div
            className="card"
            style={{ padding: 'var(--space-3)', textAlign: 'end' }}
            aria-live="polite"
          >
            <div className="mono muted truncate" style={{ fontSize: 'var(--text-xs)', minHeight: 16 }}>
              {expr || '\u00a0'}
            </div>
            <div className="mono truncate" style={{ fontSize: 'var(--text-2xl)', fontWeight: 600 }}>
              {out}
            </div>
            {mode === 'programmer' ? (
              <div className="mono muted" style={{ fontSize: 'var(--text-2xs)', marginTop: 4 }}>
                hex {Math.abs(radix).toString(16).toUpperCase()} · bin {Math.abs(radix).toString(2)}
              </div>
            ) : null}
          </div>

          {mode !== 'standard' ? (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 'var(--space-2)' }}>
              {SCI.flat().map((k) => (
                <Button key={k} size="sm" variant="ghost" onClick={() => press(k)}>
                  <span className="mono">{k}</span>
                </Button>
              ))}
            </div>
          ) : null}

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 'var(--space-2)' }}>
            {PAD.flat().map((k) => (
              <Button
                key={k}
                size="lg"
                variant={k === '=' ? 'primary' : 'secondary'}
                onClick={() => press(k)}
                aria-label={k}
              >
                {k}
              </Button>
            ))}
          </div>

          {mode === 'programmer' ? (
            <div className="row">
              {['AND', 'OR', 'XOR', '<<', '>>'].map((k) => (
                <Button key={k} size="sm" variant="ghost" onClick={() => setExpr((e) => `${e} ${k}`)}>
                  <span className="mono">{k}</span>
                </Button>
              ))}
            </div>
          ) : null}
        </div>

        <aside className="app__pane app__scroll" aria-label="History">
          <p className="section-label">History</p>
          {!history.length ? (
            <p className="muted text-sm pad-3">Nothing calculated yet.</p>
          ) : (
            <div className="list">
              {history.map((h) => (
                <button
                  type="button"
                  key={h.at}
                  className="list-row"
                  onClick={() => setExpr(h.expr)}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    setHistory(history.filter((x) => x !== h));
                  }}
                >
                  <span className="list-row__main">
                    <span className="list-row__title mono truncate">{h.expr}</span>
                    <span className="list-row__sub mono">= {h.result}</span>
                  </span>
                  <Icon name="refresh" size={13} />
                </button>
              ))}
            </div>
          )}
          {history.length ? (
            <div className="pad-3">
              <Button
                size="sm"
                variant="ghost"
                icon="trash"
                onClick={() => {
                  setHistory([]);
                  void kv.set('calc.history', []);
                }}
              >
                Clear history
              </Button>
            </div>
          ) : null}
        </aside>
      </div>

      <div className="app__foot row">
        <span className="muted text-xs">
          Typed expressions work too — use × ÷ − or * / -, and functions like sqrt(2), sin(0.5), 5%.
        </span>
      </div>
    </div>
  );
}
