import { MSG } from './types';

/* ---------------------------------------------------------------------------
   Safety limits. Pure functions so they are unit-testable in Node and shared
   by the main thread and workers. The working-memory budget is approximate:
   one decoded RGBA frame costs w*h*4 bytes and pipelines hold ~2 frames
   (source + destination) plus encode scratch.
   ------------------------------------------------------------------------- */

export const MAX_MEGAPIXELS = 64;
export const MAX_SVG_BYTES = 25 * 1024 * 1024;
export const MAX_BATCH = 200;
export const MAX_BATCH_LOW = 50;
export const WORK_MEMORY_BYTES = 512 * 1024 * 1024;
export const WORK_MEMORY_LOW = 256 * 1024 * 1024;
/** Images above this are treated as potential decompression bombs if the
    compressed source is absurdly small relative to the declared size. */
const BOMB_RATIO = 1000;

export function rgbaBytes(w: number, h: number): number {
  return w * h * 4;
}

export function megapixels(w: number, h: number): number {
  return (w * h) / 1e6;
}

export interface SizeCheck {
  ok: boolean;
  /** Set when auto-downscale can rescue the job: scale factor to apply. */
  downscale?: number;
  error?: string;
}

/** Guard before decoding: declared dimensions + source bytes. */
export function checkDecodeSize(w: number, h: number, sourceBytes: number): SizeCheck {
  if (w <= 0 || h <= 0) return { ok: false, error: MSG.empty };
  const mp = megapixels(w, h);
  // Decompression-bomb guard: tiny source claiming a huge canvas.
  if (sourceBytes > 0 && w * h > BOMB_RATIO * sourceBytes && mp > 16) {
    return { ok: false, error: 'That file claims an implausibly large image for its size — it was refused as a possible decompression bomb.' };
  }
  if (mp <= MAX_MEGAPIXELS) return { ok: true };
  const scale = Math.sqrt((MAX_MEGAPIXELS * 1e6) / (w * h));
  return { ok: false, downscale: scale, error: MSG.tooBig(mp.toFixed(0)) };
}

export function checkSvgBytes(n: number): SizeCheck {
  if (n > MAX_SVG_BYTES) {
    return { ok: false, error: `That SVG is ${(n / 1024 / 1024).toFixed(1)} MB — the local safety cap is 25 MB.` };
  }
  return { ok: true };
}

export function checkBatchCount(n: number, lowResource: boolean): SizeCheck {
  const cap = lowResource ? MAX_BATCH_LOW : MAX_BATCH;
  if (n > cap) return { ok: false, error: MSG.tooManyFiles(cap) };
  return { ok: true };
}

/**
 * A tiny reservation ledger for concurrent decode jobs. We do not measure the
 * JS heap (that would need permissions and timers); we model the worst case:
 * each active job holds ~2 RGBA frames plus a 1.5x encode margin.
 */
export class MemoryBudget {
  private used = 0;
  constructor(private total: number = WORK_MEMORY_BYTES) {}
  setTotal(total: number) {
    this.total = total;
  }
  get inUse(): number {
    return this.used;
  }
  get capacity(): number {
    return this.total;
  }
  /** Reserve if it fits; returns false (and reserves nothing) otherwise. */
  tryReserve(w: number, h: number, n = 1): boolean {
    const need = Math.ceil(rgbaBytes(w, h) * 2.5) * n;
    if (this.used + need > this.total) return false;
    this.used += need;
    return true;
  }
  release(w: number, h: number, n = 1): void {
    const freed = Math.ceil(rgbaBytes(w, h) * 2.5) * n;
    this.used = Math.max(0, this.used - freed);
  }
  reset(): void {
    this.used = 0;
  }
}

export function formatBytes(n: number): string {
  if (!isFinite(n) || n < 0) return '?';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(n < 100 * 1024 ? 1 : 0)} KB`;
  return `${(n / 1024 / 1024).toFixed(2)} MB`;
}
