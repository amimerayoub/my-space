import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from 'react';
import type { AppProps } from '@/types';
import { kv } from '@/services/kv';
import { Button } from '@/components/ui';
import { Icon } from '@/components/Icon';
import './games.css';

/* ---------------------------------------------------------------------------
   Snake. 20x20 canvas, arrows/WASD, Space pause, wall and self collision.
   ------------------------------------------------------------------------- */

const SIZE = 20;
const START_SPEED = 160; // ms per step
const MIN_SPEED = 70;

interface Point {
  x: number;
  y: number;
}

type Status = 'idle' | 'running' | 'paused' | 'over';

interface Game {
  snake: Point[];
  dir: Point;
  queue: Point[];
  food: Point;
  score: number;
}

const same = (a: Point, b: Point) => a.x === b.x && a.y === b.y;

function spawnFood(snake: Point[]): Point {
  const free: Point[] = [];
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      if (!snake.some((s) => s.x === x && s.y === y)) free.push({ x, y });
    }
  }
  return free[Math.floor(Math.random() * free.length)] ?? { x: 0, y: 0 };
}

function freshGame(): Game {
  const snake: Point[] = [
    { x: 9, y: 10 },
    { x: 8, y: 10 },
    { x: 7, y: 10 },
    { x: 6, y: 10 },
  ];
  return { snake, dir: { x: 1, y: 0 }, queue: [], food: spawnFood(snake), score: 0 };
}

const DIRS: Record<string, Point> = {
  ArrowUp: { x: 0, y: -1 },
  ArrowDown: { x: 0, y: 1 },
  ArrowLeft: { x: -1, y: 0 },
  ArrowRight: { x: 1, y: 0 },
  w: { x: 0, y: -1 },
  s: { x: 0, y: 1 },
  a: { x: -1, y: 0 },
  d: { x: 1, y: 0 },
};

function cssVar(name: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

export default function SnakeApp(_: AppProps) {
  const [status, setStatus] = useState<Status>('idle');
  const [score, setScore] = useState(0);
  const [best, setBest] = useState(0);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const gameRef = useRef<Game>(freshGame());
  const bestRef = useRef(0);
  const statusRef = useRef<Status>('idle');

  useEffect(() => {
    statusRef.current = status;
  }, [status]);

  useEffect(() => {
    let alive = true;
    void kv.get<number>('games.snake.best', 0).then((v) => {
      if (!alive) return;
      bestRef.current = v;
      setBest(v);
    });
    return () => {
      alive = false;
    };
  }, []);

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const g = gameRef.current;
    const cell = canvas.width / SIZE;
    const pad = Math.max(1, cell * 0.06);

    ctx.fillStyle = cssVar('--color-bg-primary');
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    ctx.strokeStyle = cssVar('--glass-border');
    ctx.globalAlpha = 0.5;
    ctx.lineWidth = Math.max(1, cell * 0.03);
    for (let i = 1; i < SIZE; i++) {
      ctx.beginPath();
      ctx.moveTo(i * cell, 0);
      ctx.lineTo(i * cell, canvas.height);
      ctx.moveTo(0, i * cell);
      ctx.lineTo(canvas.width, i * cell);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;

    ctx.fillStyle = cssVar('--color-accent-2');
    roundRect(ctx, g.food.x * cell + pad, g.food.y * cell + pad, cell - pad * 2, cell - pad * 2, cell * 0.25);
    ctx.fill();

    for (let i = g.snake.length - 1; i >= 0; i--) {
      const seg = g.snake[i];
      ctx.fillStyle = i === 0 ? cssVar('--color-accent') : cssVar('--color-accent');
      ctx.globalAlpha = i === 0 ? 1 : Math.max(0.35, 0.85 - i * 0.02);
      roundRect(ctx, seg.x * cell + pad, seg.y * cell + pad, cell - pad * 2, cell - pad * 2, cell * 0.22);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    const head = g.snake[0];
    ctx.fillStyle = cssVar('--color-on-accent');
    const eye = Math.max(1.2, cell * 0.09);
    ctx.beginPath();
    ctx.arc((head.x + 0.32) * cell, (head.y + 0.35) * cell, eye, 0, Math.PI * 2);
    ctx.arc((head.x + 0.68) * cell, (head.y + 0.35) * cell, eye, 0, Math.PI * 2);
    ctx.fill();
  }, []);

  const resize = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const rect = canvas.getBoundingClientRect();
    const px = Math.max(120, Math.round(rect.width * dpr));
    if (canvas.width !== px || canvas.height !== px) {
      canvas.width = px;
      canvas.height = px;
    }
    draw();
  }, [draw]);

  useEffect(() => {
    resize();
    const canvas = canvasRef.current;
    if (!canvas) return;
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);
    return () => observer.disconnect();
  }, [resize]);

  const endGame = useCallback(() => {
    const g = gameRef.current;
    statusRef.current = 'over';
    setStatus('over');
    if (g.score > bestRef.current) {
      bestRef.current = g.score;
      setBest(g.score);
      void kv.set('games.snake.best', g.score);
    }
  }, []);

  const advance = useCallback(() => {
    const g = gameRef.current;
    const nextDir = g.queue.shift();
    if (nextDir) g.dir = nextDir;
    const head = { x: g.snake[0].x + g.dir.x, y: g.snake[0].y + g.dir.y };

    if (head.x < 0 || head.y < 0 || head.x >= SIZE || head.y >= SIZE) {
      endGame();
      return;
    }

    const eating = same(head, g.food);
    const limit = eating ? g.snake.length : g.snake.length - 1;
    for (let i = 0; i < limit; i++) {
      if (same(head, g.snake[i])) {
        endGame();
        return;
      }
    }

    const next = [head, ...g.snake];
    if (!eating) next.pop();
    g.snake = next;

    if (eating) {
      g.score += 10;
      g.food = spawnFood(next);
      setScore(g.score);
    }
  }, [endGame]);

  useEffect(() => {
    if (status !== 'running') return;
    let raf = 0;
    let last = performance.now();
    let acc = 0;

    const frame = (now: number) => {
      acc += now - last;
      last = now;
      const g = gameRef.current;
      const step = Math.max(MIN_SPEED, START_SPEED - g.score * 0.4);
      let moved = false;
      while (acc >= step) {
        acc -= step;
        advance();
        moved = true;
        if (statusRef.current !== 'running') break;
      }
      if (moved) draw();
      raf = requestAnimationFrame(frame);
    };

    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [status, advance, draw]);

  function start() {
    gameRef.current = freshGame();
    statusRef.current = 'running';
    setScore(0);
    setStatus('running');
    draw();
  }

  function togglePause() {
    if (status === 'running') {
      statusRef.current = 'paused';
      setStatus('paused');
    } else if (status === 'paused') {
      statusRef.current = 'running';
      setStatus('running');
    } else {
      start();
    }
  }

  function turn(dir: Point) {
    if (statusRef.current === 'idle' || statusRef.current === 'over') {
      gameRef.current = freshGame();
      statusRef.current = 'running';
      setScore(0);
      setStatus('running');
    } else if (statusRef.current === 'paused') {
      statusRef.current = 'running';
      setStatus('running');
    }
    const g = gameRef.current;
    const lastDir = g.queue.length ? g.queue[g.queue.length - 1] : g.dir;
    if (lastDir.x === -dir.x && lastDir.y === -dir.y) return;
    if (lastDir.x === dir.x && lastDir.y === dir.y) return;
    if (g.queue.length < 2) g.queue.push(dir);
    draw();
  }

  function onKey(e: KeyboardEvent<HTMLDivElement>) {
    const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    const dir = DIRS[key];
    if (dir) {
      e.preventDefault();
      turn(dir);
      return;
    }
    if (e.key === ' ' || e.key === 'Spacebar') {
      const target = e.target as HTMLElement | null;
      if (target && target.tagName === 'BUTTON') return;
      e.preventDefault();
      togglePause();
    }
  }

  const overlay =
    status === 'idle'
      ? { title: 'Snake', body: 'Arrows or WASD to move. Space to pause.', action: 'Start' }
      : status === 'paused'
        ? { title: 'Paused', body: 'Take your time.', action: 'Resume' }
        : status === 'over'
          ? { title: 'Game over', body: `Score ${score}`, action: 'Play again' }
          : null;

  return (
    <div className="app ga" onKeyDown={onKey} tabIndex={0}>
      <div className="app__bar">
        <Button size="sm" icon="play" onClick={togglePause}>
          {status === 'running' ? 'Pause' : status === 'paused' ? 'Resume' : 'Play'}
        </Button>
        <Button size="sm" icon="refresh" onClick={start}>
          New game
        </Button>
        <span className="ga-spacer" />
        <span className="ga-stat" title="Score">
          <Icon name="star" size={14} />
          <span className="ga-stat__value">{score}</span>
        </span>
        <span className="ga-stat" title="Best score">
          <Icon name="sparkles" size={14} />
          <span className="ga-stat__value">{best}</span>
        </span>
      </div>

      <div className="ga-stage">
        <div className="ga-snake-frame">
          <canvas
            ref={canvasRef}
            className="ga-snake-canvas"
            aria-label={`Snake board, score ${score}`}
            role="img"
          />
          {overlay ? (
            <div className="ga-overlay">
              <div className="ga-overlay__card">
                <p className="ga-overlay__title">{overlay.title}</p>
                <p className="ga-overlay__body">{overlay.body}</p>
                <Button size="sm" variant="primary" icon="play" onClick={togglePause}>
                  {overlay.action}
                </Button>
              </div>
            </div>
          ) : null}
        </div>
      </div>

      <div className="app__foot">
        <span>{status === 'running' ? 'Space to pause' : 'Arrows / WASD to steer'}</span>
        <span className="ga-spacer" />
        <span>20 × 20</span>
        <span>{status === 'over' ? 'Crash' : status === 'paused' ? 'Paused' : '\u00a0'}</span>
      </div>
    </div>
  );
}
