import type { JobRequest, JobResult, Op, EncodeSpec } from './types';
import { checkDecodeSize, MemoryBudget, WORK_MEMORY_BYTES, WORK_MEMORY_LOW } from './limits';
import { probeSize } from './probe';

/* ---------------------------------------------------------------------------
   Client of pipeline.worker. A small pool (min(hardwareConcurrency-1, 3),
   1 in Low-resource mode) with:
   - latest-wins cancellation per job key (stale results are dropped),
   - a queue gate that pauses work while the tab is hidden,
   - idle termination after 30 s,
   - an approximate memory budget so batches degrade with a friendly error.
   ------------------------------------------------------------------------- */

const IDLE_MS = 30_000;

export interface PipelineOpts {
  lowResource: boolean;
}

interface Slot {
  worker: Worker;
  busy: boolean;
  born: number;
}

interface Queued {
  req: JobRequest;
  key: string;
  seq: number;
  reserve: { w: number; h: number } | null;
  resolve: (r: JobResult) => void;
  reject: (e: Error) => void;
}

export class Pipeline {
  private slots: Slot[] = [];
  private queue: Queued[] = [];
  private pending = new Map<number, Queued>();
  private nextId = 1;
  private seqByKey = new Map<string, number>();
  private idleTimer: ReturnType<typeof setTimeout> | null = null;
  private budget: MemoryBudget;
  private onVisible = () => this.pump();

  constructor(private opts: PipelineOpts) {
    this.budget = new MemoryBudget(opts.lowResource ? WORK_MEMORY_LOW : WORK_MEMORY_BYTES);
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', this.onVisible);
  }

  get concurrency(): number {
    if (this.opts.lowResource) return 1;
    const hc = typeof navigator !== 'undefined' ? navigator.hardwareConcurrency ?? 2 : 2;
    return Math.max(1, Math.min(hc - 1, 3));
  }

  setLowResource(low: boolean) {
    this.opts.lowResource = low;
    this.budget.setTotal(low ? WORK_MEMORY_LOW : WORK_MEMORY_BYTES);
    this.trim();
    this.pump();
  }

  /** Status-bar view of the working-memory budget. */
  memory(): { used: number; total: number } {
    return { used: this.budget.inUse, total: this.budget.capacity };
  }

  /** Queued + running jobs — drives the status bar and busy state. */
  active(): number {
    return this.pending.size + this.queue.length;
  }

  private spawn(): Slot {
    const worker = new Worker(new URL('./pipeline.worker.ts', import.meta.url), { type: 'module' });
    const slot: Slot = { worker, busy: false, born: Date.now() };
    worker.onmessage = (e: MessageEvent<JobResult>) => {
      const q = this.pending.get(e.data.jobId);
      this.pending.delete(e.data.jobId);
      slot.busy = false;
      if (q) {
        if (q.reserve) this.budget.release(q.reserve.w, q.reserve.h);
        const current = this.seqByKey.get(q.key) ?? q.seq;
        if (q.seq < current || e.data.jobId !== q.req.jobId) q.resolve({ jobId: q.req.jobId, ok: false, error: 'cancelled' });
        else q.resolve(e.data);
      }
      this.pump();
      this.armIdle();
    };
    worker.onerror = () => {
      slot.busy = false;
      this.pump();
    };
    this.slots.push(slot);
    return slot;
  }

  private trim() {
    const want = this.concurrency;
    while (this.slots.length > want) {
      const dead = this.slots.find((s) => !s.busy);
      if (!dead) break;
      this.slots.splice(this.slots.indexOf(dead), 1);
      dead.worker.terminate();
    }
  }

  private armIdle() {
    if (this.idleTimer) clearTimeout(this.idleTimer);
    this.idleTimer = setTimeout(() => {
      if (!this.slots.some((s) => s.busy) && !this.queue.length) this.disposeWorkers();
    }, IDLE_MS);
  }

  private disposeWorkers() {
    for (const s of this.slots) s.worker.terminate();
    this.slots = [];
    this.budget.reset();
  }

  /**
   * Run a job. `key` groups jobs whose latest submission wins (preview
   * sliders): an older in-flight result for the same key is discarded.
   */
  run(key: string, blob: Blob, ops: Op[], encode: EncodeSpec, maxSide = 0): Promise<JobResult> {
    const seq = (this.seqByKey.get(key) ?? 0) + 1;
    this.seqByKey.set(key, seq);
    return new Promise<JobResult>((resolve, reject) => {
      const jobId = this.nextId++;
      const req: JobRequest = { jobId, blob, ops, encode, maxSide };
      const item: Queued = { req, key, seq, reserve: null, resolve, reject };
      // Cheap admission control from header sniffing — no full decode.
      void blob.slice(0, 64).arrayBuffer().then(async (head) => {
        const dim = probeSize(new Uint8Array(head), blob.size);
        if (dim) {
          const check = checkDecodeSize(dim.w, dim.h, blob.size);
          if (!check.ok && !check.downscale) {
            resolve({ jobId, ok: false, error: check.error });
            return;
          }
          const rw = check.downscale ? Math.round(dim.w * check.downscale) : dim.w;
          const rh = check.downscale ? Math.round(dim.h * check.downscale) : dim.h;
          if (!this.budget.tryReserve(rw, rh)) {
            resolve({ jobId, ok: false, error: 'Working memory is full for this batch. Wait for running jobs or enable Low-resource mode.' });
            return;
          }
          item.reserve = { w: rw, h: rh };
        }
        this.queue.push(item);
        this.pump();
      });
    });
  }

  private pump() {
    if (typeof document !== 'undefined' && document.hidden) return; // pause while hidden
    for (;;) {
      const slot = this.slots.find((s) => !s.busy) ?? (this.slots.length < this.concurrency ? this.spawn() : null);
      if (!slot) return;
      const q = this.queue.shift();
      if (!q) {
        slot.busy = false;
        this.armIdle();
        return;
      }
      slot.busy = true;
      this.pending.set(q.req.jobId, q);
      slot.worker.postMessage(q.req);
    }
  }

  /** Drop queued (not yet running) jobs for a key; in-flight results are ignored anyway. */
  cancelKey(key: string) {
    this.seqByKey.set(key, (this.seqByKey.get(key) ?? 0) + 1);
    this.queue = this.queue.filter((q) => {
      if (q.key === key) {
        if (q.reserve) this.budget.release(q.reserve.w, q.reserve.h);
        q.resolve({ jobId: q.req.jobId, ok: false, error: 'cancelled' });
        return false;
      }
      return true;
    });
  }

  dispose() {
    if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', this.onVisible);
    this.disposeWorkers();
    this.queue.length = 0;
    this.pending.clear();
  }
}

let shared: Pipeline | null = null;

/** One pool per tab; Convert Lab and future suite apps share it. */
export function pipeline(lowResource = false): Pipeline {
  if (!shared) shared = new Pipeline({ lowResource });
  return shared;
}
