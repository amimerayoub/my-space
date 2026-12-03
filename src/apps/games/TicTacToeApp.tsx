import { useCallback, useEffect, useMemo, useState } from 'react';
import type { AppProps } from '@/types';
import { kv } from '@/services/kv';
import { Button, Icon, Segmented } from '@/components/ui';
import './games.css';

/* ---------------------------------------------------------------------------
   Tic-Tac-Toe against a small, honest opponent: it takes a win, blocks a loss,
   otherwise prefers the centre and corners. Never magical, never unbeatable.
   ------------------------------------------------------------------------- */

type Cell = 'X' | 'O' | null;
type Side = 'X' | 'O';

const LINES = [
  [0, 1, 2],
  [3, 4, 5],
  [6, 7, 8],
  [0, 3, 6],
  [1, 4, 7],
  [2, 5, 8],
  [0, 4, 8],
  [2, 4, 6],
];

function winner(b: Cell[]): { side: Side; line: number[] } | null {
  for (const line of LINES) {
    const [a, c, d] = line;
    if (b[a] && b[a] === b[c] && b[a] === b[d]) return { side: b[a] as Side, line };
  }
  return null;
}

const other = (s: Side): Side => (s === 'X' ? 'O' : 'X');

function pickMove(board: Cell[], me: Side): number {
  const free = board.map((v, i) => (v === null ? i : -1)).filter((i) => i >= 0);
  const find = (side: Side) =>
    free.find((i) => {
      const trial = [...board];
      trial[i] = side;
      return winner(trial)?.side === side;
    });
  const win = find(me);
  if (win !== undefined) return win;
  const block = find(other(me));
  if (block !== undefined) return block;
  if (free.includes(4)) return 4;
  const corners = [0, 2, 6, 8].filter((i) => free.includes(i));
  if (corners.length) return corners[Math.floor(Math.random() * corners.length)];
  return free[Math.floor(Math.random() * free.length)];
}

export default function TicTacToeApp(_: AppProps) {
  const [board, setBoard] = useState<Cell[]>(Array(9).fill(null));
  const [turn, setTurn] = useState<Side>('X');
  const [you, setYou] = useState<Side>('X');
  const [tally, setTally] = useState({ you: 0, emu: 0, draw: 0 });

  useEffect(() => {
    void kv.get('game.ttt.tally', { you: 0, emu: 0, draw: 0 }).then(setTally);
  }, []);

  const result = useMemo(() => winner(board), [board]);
  const full = board.every(Boolean);
  const finished = !!result || full;

  const record = useCallback(
    (outcome: 'you' | 'emu' | 'draw') => {
      setTally((old) => {
        const next = { ...old, [outcome]: old[outcome] + 1 };
        void kv.set('game.ttt.tally', next);
        return next;
      });
    },
    [],
  );

  useEffect(() => {
    if (!finished) return;
    if (result) record(result.side === you ? 'you' : 'emu');
    else record('draw');
  }, [finished, result, you, record]);

  // The computer answers after a beat so the move is readable.
  useEffect(() => {
    if (finished || turn === you) return;
    const id = window.setTimeout(() => {
      const move = pickMove(board, other(you));
      setBoard((b) => {
        const next = [...b];
        next[move] = other(you);
        return next;
      });
      setTurn(you);
    }, 340);
    return () => window.clearTimeout(id);
  }, [turn, you, board, finished]);

  const play = (i: number) => {
    if (board[i] || finished || turn !== you) return;
    const next = [...board];
    next[i] = you;
    setBoard(next);
    setTurn(other(you));
  };

  const reset = (side: Side = you) => {
    setBoard(Array(9).fill(null));
    setYou(side);
    setTurn('X');
  };

  return (
    <div className="app ga">
      <div className="app__bar">
        <Button size="sm" icon="refresh" onClick={() => reset()}>
          New round
        </Button>
        <Segmented
          size="sm"
          label="You play"
          value={you}
          onChange={(side: Side) => reset(side)}
          options={[
            { value: 'X', label: 'X (first)' },
            { value: 'O', label: 'O (second)' },
          ]}
        />
        <span className="ga-spacer" />
        <span className="ga-stat">
          <Icon name="user" size={14} />
          <span className="ga-stat__value">{tally.you}</span>
        </span>
        <span className="ga-stat">
          <Icon name="zap" size={14} />
          <span className="ga-stat__value">{tally.emu}</span>
        </span>
        <span className="ga-stat" title="Draws">
          <Icon name="minus" size={14} />
          <span className="ga-stat__value">{tally.draw}</span>
        </span>
      </div>

      <div className="ga-stage">
        <div className="ga-ttt" role="grid" aria-label="Tic-tac-toe board">
          {board.map((c, i) => (
            <button
              key={i}
              type="button"
              role="gridcell"
              disabled={!!c || finished || turn !== you}
              className={`ga-ttt__cell ${c === 'X' ? 'is-x' : c === 'O' ? 'is-o' : ''} ${
                result?.line.includes(i) ? 'is-line' : ''
              }`}
              onClick={() => play(i)}
              aria-label={`Cell ${i + 1}${c ? `, ${c}` : ', empty'}`}
            >
              {c ?? ''}
            </button>
          ))}
        </div>

        {finished ? (
          <div className="ga-overlay" role="status">
            <div className="ga-overlay__card">
              <Icon name={result?.side === you ? 'check-circle' : result ? 'error' : 'minus'} size={24} />
              <p className="ga-overlay__title">
                {result ? (result.side === you ? 'You win' : 'emu wins') : 'Draw'}
              </p>
              <p className="ga-overlay__body">
                You {tally.you} · emu {tally.emu} · {tally.draw} drawn
              </p>
              <Button size="sm" variant="primary" icon="refresh" onClick={() => reset()}>
                Next round
              </Button>
            </div>
          </div>
        ) : null}
      </div>

      <div className="app__foot row text-xs muted">
        <Icon name="info" size={12} /> The opponent takes a win and blocks yours, then prefers centre and corners — it
        is possible to draw every round.
        <span className="ga-spacer" />
        <span className="mono">{finished ? 'round over' : turn === you ? 'your move' : 'emu thinking'}</span>
      </div>
    </div>
  );
}
