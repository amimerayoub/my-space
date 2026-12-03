import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import type { AppProps } from '@/types';
import { kv } from '@/services/kv';
import { Button, Segmented } from '@/components/ui';
import { Icon } from '@/components/Icon';
import './games.css';

/* ---------------------------------------------------------------------------
   Minesweeper. 9x9 / 16x16, safe first click, flags, per-difficulty best time.
   ------------------------------------------------------------------------- */

type Difficulty = 'easy' | 'hard';
type Status = 'ready' | 'playing' | 'won' | 'lost';

interface Cell {
  mine: boolean;
  adj: number;
  open: boolean;
  flag: boolean;
}

interface Level {
  size: number;
  mines: number;
  label: string;
}

const LEVELS: Record<Difficulty, Level> = {
  easy: { size: 9, mines: 10, label: '9 × 9' },
  hard: { size: 16, mines: 40, label: '16 × 16' },
};

const DIFFICULTIES: { value: Difficulty; label: string }[] = [
  { value: 'easy', label: LEVELS.easy.label },
  { value: 'hard', label: LEVELS.hard.label },
];

const bestKey = (d: Difficulty) => `games.minesweeper.best.${LEVELS[d].size}`;

function makeBoard(size: number): Cell[] {
  return Array.from({ length: size * size }, () => ({ mine: false, adj: 0, open: false, flag: false }));
}

function neighbours(i: number, size: number): number[] {
  const out: number[] = [];
  const r = Math.floor(i / size);
  const c = i % size;
  for (let dr = -1; dr <= 1; dr++) {
    for (let dc = -1; dc <= 1; dc++) {
      if (dr === 0 && dc === 0) continue;
      const nr = r + dr;
      const nc = c + dc;
      if (nr >= 0 && nr < size && nc >= 0 && nc < size) out.push(nr * size + nc);
    }
  }
  return out;
}

/** Place mines so the first clicked cell and its neighbours stay clear. */
function plantMines(base: Cell[], size: number, mines: number, safe: number): Cell[] {
  const board = base.map((c) => ({ ...c }));
  const banned = new Set<number>([safe, ...neighbours(safe, size)]);
  const pool: number[] = [];
  for (let i = 0; i < board.length; i++) if (!banned.has(i)) pool.push(i);
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  for (const idx of pool.slice(0, Math.min(mines, pool.length))) board[idx].mine = true;
  for (let i = 0; i < board.length; i++) {
    if (board[i].mine) continue;
    board[i].adj = neighbours(i, size).filter((n) => board[n].mine).length;
  }
  return board;
}

function revealFrom(base: Cell[], size: number, start: number): Cell[] {
  const board = base.map((c) => ({ ...c }));
  const stack = [start];
  while (stack.length) {
    const i = stack.pop();
    if (i === undefined) break;
    const cell = board[i];
    if (cell.open || cell.flag) continue;
    cell.open = true;
    if (cell.adj === 0) {
      for (const n of neighbours(i, size)) {
        if (!board[n].open && !board[n].flag) stack.push(n);
      }
    }
  }
  return board;
}

function isClear(board: Cell[]): boolean {
  return board.every((c) => c.open || c.mine);
}

function clock(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export default function MinesweeperApp(_: AppProps) {
  const [difficulty, setDifficulty] = useState<Difficulty>('easy');
  const [board, setBoard] = useState<Cell[]>(() => makeBoard(LEVELS.easy.size));
  const [status, setStatus] = useState<Status>('ready');
  const [seconds, setSeconds] = useState(0);
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [flagMode, setFlagMode] = useState(false);
  const [best, setBest] = useState<number | null>(null);
  const [cursor, setCursor] = useState(0);

  const level = LEVELS[difficulty];
  const cellRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const pendingFocus = useRef(false);

  const flags = board.reduce((n, c) => n + (c.flag ? 1 : 0), 0);
  const mineCount = level.mines - flags;

  useEffect(() => {
    let alive = true;
    setBest(null);
    void kv.get<number>(bestKey(difficulty), 0).then((v) => {
      if (alive && v > 0) setBest(v);
    });
    return () => {
      alive = false;
    };
  }, [difficulty]);

  useEffect(() => {
    if (status !== 'playing' || startedAt === null) return;
    const id = window.setInterval(() => {
      setSeconds(Math.floor((Date.now() - startedAt) / 1000));
    }, 250);
    return () => window.clearInterval(id);
  }, [status, startedAt]);

  useEffect(() => {
    if (!pendingFocus.current) return;
    pendingFocus.current = false;
    cellRefs.current[cursor]?.focus();
  }, [cursor]);

  function reset(d: Difficulty) {
    setDifficulty(d);
    setBoard(makeBoard(LEVELS[d].size));
    setStatus('ready');
    setSeconds(0);
    setStartedAt(null);
    setCursor(0);
  }

  function finishWin(next: Cell[], elapsed: number) {
    setBoard(next);
    setStatus('won');
    setSeconds(elapsed);
    if (elapsed > 0 && (best === null || elapsed < best)) {
      setBest(elapsed);
      void kv.set(bestKey(difficulty), elapsed);
    }
  }

  function openCell(i: number) {
    if (status === 'won' || status === 'lost') return;
    const cell = board[i];
    if (cell.flag) return;
    if (cell.open) return;
    if (flagMode) {
      toggleFlag(i);
      return;
    }

    let next = board;
    let elapsed = startedAt === null ? 0 : Math.floor((Date.now() - startedAt) / 1000);
    if (status === 'ready') {
      next = plantMines(board, level.size, level.mines, i);
      setStartedAt(Date.now());
      setStatus('playing');
      elapsed = 0;
      setSeconds(0);
    }

    if (next[i].mine) {
      const revealed = next.map((c) => ({ ...c, open: c.open || c.mine }));
      setBoard(revealed);
      setStatus('lost');
      return;
    }

    const opened = revealFrom(next, level.size, i);
    if (isClear(opened)) {
      finishWin(opened, elapsed);
      return;
    }
    setBoard(opened);
  }

  function toggleFlag(i: number) {
    if (status === 'won' || status === 'lost') return;
    if (board[i].open) return;
    setBoard(board.map((c, idx) => (idx === i ? { ...c, flag: !c.flag } : c)));
  }

  function onCellKey(e: KeyboardEvent<HTMLButtonElement>, i: number) {
    const size = level.size;
    const r = Math.floor(i / size);
    const c = i % size;
    let nr = r;
    let nc = c;
    if (e.key === 'ArrowUp') nr = Math.max(0, r - 1);
    else if (e.key === 'ArrowDown') nr = Math.min(size - 1, r + 1);
    else if (e.key === 'ArrowLeft') nc = Math.max(0, c - 1);
    else if (e.key === 'ArrowRight') nc = Math.min(size - 1, c + 1);
    else if (e.key === 'f' || e.key === 'F') {
      e.preventDefault();
      toggleFlag(i);
      return;
    } else return;

    e.preventDefault();
    pendingFocus.current = true;
    setCursor(nr * size + nc);
  }

  function label(cell: Cell, i: number): string {
    const where = `Row ${Math.floor(i / level.size) + 1}, column ${(i % level.size) + 1}`;
    if (cell.flag) return `${where}, flagged`;
    if (!cell.open) return `${where}, hidden`;
    if (cell.mine) return `${where}, mine`;
    if (cell.adj === 0) return `${where}, empty`;
    return `${where}, ${cell.adj} adjacent mines`;
  }

  const statusText =
    status === 'won'
      ? 'Field cleared.'
      : status === 'lost'
        ? 'Boom — mine hit.'
        : flagMode
          ? 'Flag mode on: click a tile to flag it.'
          : 'Click to open, right-click to flag.';

  return (
    <div className="app ga">
      <div className="app__bar">
        <Button size="sm" icon="refresh" onClick={() => reset(difficulty)}>
          New game
        </Button>
        <Segmented
          size="sm"
          label="Difficulty"
          value={difficulty}
          options={DIFFICULTIES}
          onChange={(d) => reset(d)}
        />
        <span className="ga-spacer" />
        <span className="ga-stat" title="Mines remaining">
          <Icon name="mine" size={14} />
          <span className="ga-stat__value">{mineCount}</span>
        </span>
        <span className="ga-stat" title="Elapsed time">
          <Icon name="clock" size={14} />
          <span className="ga-stat__value">{clock(seconds)}</span>
        </span>
        <Button
          size="sm"
          icon="pin"
          variant={flagMode ? 'primary' : 'secondary'}
          aria-pressed={flagMode}
          onClick={() => setFlagMode((v) => !v)}
        >
          Flag
        </Button>
      </div>

      <div className="ga-stage">
        <div
          className={`ga-ms ga-ms--${level.size === 9 ? 'sm' : 'lg'} ${status === 'lost' ? 'is-lost' : ''}`}
          role="grid"
          aria-label="Minesweeper board"
        >
          {board.map((cell, i) => {
            const open = cell.open;
            const bad = status === 'lost' && cell.flag && !cell.mine;
            const cls = [
              'ga-ms__cell',
              open ? 'is-open' : 'is-hidden',
              cell.flag ? 'is-flagged' : '',
              bad ? 'is-wrong' : '',
              open && cell.mine ? 'is-mine' : '',
            ]
              .filter(Boolean)
              .join(' ');
            return (
              <button
                key={i}
                ref={(el) => {
                  cellRefs.current[i] = el;
                }}
                type="button"
                role="gridcell"
                className={cls}
                aria-label={label(cell, i)}
                aria-pressed={cell.flag}
                tabIndex={cursor === i ? 0 : -1}
                onFocus={() => setCursor(i)}
                onClick={() => openCell(i)}
                onContextMenu={(e) => {
                  e.preventDefault();
                  toggleFlag(i);
                }}
                onKeyDown={(e) => onCellKey(e, i)}
              >
                {cell.flag ? (
                  <span className="ga-ms__flag" aria-hidden="true">
                    ⚑
                  </span>
                ) : open && cell.mine ? (
                  <Icon name="mine" size={level.size === 9 ? 16 : 13} />
                ) : open && cell.adj > 0 ? (
                  <span className={`ga-ms__n ga-ms__n--${cell.adj}`} aria-hidden="true">
                    {cell.adj}
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>

        {status === 'won' || status === 'lost' ? (
          <div className="ga-overlay" role="status">
            <div className="ga-overlay__card">
              <Icon name={status === 'won' ? 'check-circle' : 'error'} size={26} />
              <p className="ga-overlay__title">{status === 'won' ? 'Field cleared' : 'Mine hit'}</p>
              <p className="ga-overlay__body">
                {status === 'won'
                  ? `Time ${clock(seconds)}${best !== null && seconds <= best ? ' · new best' : ''}`
                  : 'Press New game and try again.'}
              </p>
              <Button size="sm" icon="refresh" variant="primary" onClick={() => reset(difficulty)}>
                New game
              </Button>
            </div>
          </div>
        ) : null}
      </div>

      <div className="app__foot">
        <span>{statusText}</span>
        <span className="ga-spacer" />
        <span>{level.mines} mines</span>
        <span>Best {best === null ? '—' : clock(best)}</span>
      </div>
    </div>
  );
}
