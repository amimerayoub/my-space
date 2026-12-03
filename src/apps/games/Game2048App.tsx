import { useCallback, useEffect, useRef, useState } from 'react';
import type { AppProps } from '@/types';
import { kv } from '@/services/kv';
import { Button, Icon } from '@/components/ui';
import './games.css';

/* ---------------------------------------------------------------------------
   2048. Four arrows, merge once per move, best score kept in IndexedDB.
   ------------------------------------------------------------------------- */

type Board = number[];
const SIZE = 4;
const empty = (): Board => Array(SIZE * SIZE).fill(0);

function spawn(board: Board): Board {
  const free = board.map((v, i) => (v === 0 ? i : -1)).filter((i) => i >= 0);
  if (!free.length) return board;
  const next = [...board];
  next[free[Math.floor(Math.random() * free.length)]] = Math.random() < 0.9 ? 2 : 4;
  return next;
}

/** Slide + merge one row to the left; returns the row and points gained. */
function collapse(row: number[]): { row: number[]; gained: number } {
  const packed = row.filter((v) => v !== 0);
  const out: number[] = [];
  let gained = 0;
  for (let i = 0; i < packed.length; i++) {
    if (packed[i] === packed[i + 1]) {
      out.push(packed[i] * 2);
      gained += packed[i] * 2;
      i++;
    } else out.push(packed[i]);
  }
  while (out.length < SIZE) out.push(0);
  return { row: out, gained };
}

function move(board: Board, dir: 'left' | 'right' | 'up' | 'down') {
  const grid: number[][] = [];
  for (let y = 0; y < SIZE; y++) grid.push(board.slice(y * SIZE, y * SIZE + SIZE));

  const lines = dir === 'up' || dir === 'down' ? grid[0].map((_, x) => grid.map((r) => r[x])) : grid;
  const reversed = dir === 'right' || dir === 'down';

  let gained = 0;
  const solved = lines.map((line) => {
    const { row, gained: g } = collapse(reversed ? [...line].reverse() : line);
    gained += g;
    const out = reversed ? row.reverse() : row;
    return out;
  });

  const next: Board = [];
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
    next.push(dir === 'left' || dir === 'right' ? solved[y][x] : solved[x][y]);
  }
  const changed = next.some((v, i) => v !== board[i]);
  return { board: next, gained, changed };
}

const stalled = (b: Board) =>
  !['left', 'right', 'up', 'down'].some((d) => move(b, d as never).changed);

export default function Game2048App(_: AppProps) {
  const [board, setBoard] = useState<Board>(() => spawn(spawn(empty())));
  const [score, setScore] = useState(0);
  const [best, setBest] = useState(0);
  const [over, setOver] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    void kv.get<number>('game.2048.best', 0).then(setBest);
    boxRef.current?.focus();
  }, []);

  const reset = useCallback(() => {
    setBoard(spawn(spawn(empty())));
    setScore(0);
    setOver(false);
    boxRef.current?.focus();
  }, []);

  const push = useCallback(
    (dir: 'left' | 'right' | 'up' | 'down') => {
      if (over) return;
      const result = move(board, dir);
      if (!result.changed) return;
      const next = spawn(result.board);
      const total = score + result.gained;
      setBoard(next);
      setScore(total);
      if (total > best) {
        setBest(total);
        void kv.set('game.2048.best', total);
      }
      if (stalled(next)) setOver(true);
    },
    [board, score, best, over],
  );

  const keys: Record<string, 'left' | 'right' | 'up' | 'down'> = {
    ArrowLeft: 'left',
    ArrowRight: 'right',
    ArrowUp: 'up',
    ArrowDown: 'down',
    a: 'left',
    d: 'right',
    w: 'up',
    s: 'down',
  };

  const top = Math.max(...board);

  return (
    <div className="app ga">
      <div className="app__bar">
        <Button size="sm" icon="refresh" onClick={reset}>
          New game
        </Button>
        <span className="ga-spacer" />
        <span className="ga-stat" title="Score">
          <Icon name="zap" size={14} />
          <span className="ga-stat__value">{score}</span>
        </span>
        <span className="ga-stat" title="Best on this device">
          <Icon name="star" size={14} />
          <span className="ga-stat__value">{best}</span>
        </span>
      </div>

      <div className="ga-stage">
        <div
          className="ga-2048"
          ref={boxRef}
          role="grid"
          aria-label="2048 board"
          tabIndex={0}
          onKeyDown={(e) => {
            const dir = keys[e.key];
            if (dir) {
              e.preventDefault();
              push(dir);
            }
          }}
        >
          {board.map((v, i) => (
            <div
              key={i}
              className={`ga-2048__tile ${v === 0 ? 'is-empty' : ''} ${v >= 128 ? 'is-high' : ''}`}
              role="gridcell"
              aria-label={v ? String(v) : 'empty'}
            >
              {v || ''}
            </div>
          ))}
        </div>

        {over ? (
          <div className="ga-overlay" role="status">
            <div className="ga-overlay__card">
              <Icon name="error" size={24} />
              <p className="ga-overlay__title">No moves left</p>
              <p className="ga-overlay__body">
                Score {score} · best tile {top}
              </p>
              <Button size="sm" variant="primary" icon="refresh" onClick={reset}>
                New game
              </Button>
            </div>
          </div>
        ) : null}
      </div>

      <div className="app__foot row">
        <span className="text-xs muted">Arrows or WASD — click the board first if keys do nothing.</span>
        <span className="ga-spacer" />
        <span className="row">
          {(['up', 'left', 'down', 'right'] as const).map((d) => (
            <Button key={d} size="sm" variant="ghost" onClick={() => push(d)} aria-label={d}>
              <Icon
                name={d === 'up' ? 'arrow-up' : d === 'down' ? 'arrow-down' : d === 'left' ? 'arrow-left' : 'arrow-right'}
                size={14}
              />
            </Button>
          ))}
        </span>
      </div>
    </div>
  );
}
