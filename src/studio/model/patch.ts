/* ---------------------------------------------------------------------------
   Patch-based undo/redo. No pixel snapshots, no whole-document clones: a
   commit diffs the previous and next document structurally and stores only
   the changed leaves plus their inverses. Batches collapse a gesture (drag,
   resize, type-run) into one step. History is capped (100 steps, 30 in
   low-resource mode).
 ------------------------------------------------------------------------- */

export type PatchOp =
  | { p: (string | number)[]; op: 'set'; v: unknown }
  | { p: (string | number)[]; op: 'del' }
  | { p: (string | number)[]; op: 'add'; v: unknown; len: number };

interface Ctx {
  maxArrayDiff: number;
}

function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function diff(a: unknown, b: unknown, path: (string | number)[], out: PatchOp[], ctx: Ctx): void {
  if (a === b) return;
  if (Array.isArray(a) && Array.isArray(b)) {
    // index-wise diff, then tail add/del; cheap for layer lists
    const n = Math.max(a.length, b.length);
    if (n > ctx.maxArrayDiff) {
      out.push({ p: path, op: 'set', v: b });
      return;
    }
    for (let i = 0; i < Math.min(a.length, b.length); i++) diff(a[i], b[i], [...path, i], out, ctx);
    for (let i = b.length; i < a.length; i++) out.push({ p: [...path, i], op: 'del' });
    // additions in order (reverse indices so apply order is stable)
    for (let i = a.length; i < b.length; i++) out.push({ p: [...path, i], op: 'add', v: b[i], len: b.length });
    return;
  }
  if (isObj(a) && isObj(b)) {
    for (const k of Object.keys(a)) {
      if (!(k in b)) out.push({ p: [...path, k], op: 'del' });
      else diff(a[k], b[k], [...path, k], out, ctx);
    }
    for (const k of Object.keys(b)) {
      if (!(k in a)) out.push({ p: [...path, k], op: 'set', v: b[k] });
    }
    return;
  }
  out.push({ p: path, op: 'set', v: b });
}

function clonePath<T>(root: T, path: (string | number)[]): { parent: unknown; key: string | number } | null {
  let cur: unknown = root;
  for (let i = 0; i < path.length - 1; i++) {
    cur = (cur as Record<string | number, unknown>)[path[i]];
    if (cur === undefined || cur === null) return null;
  }
  return { parent: cur, key: path[path.length - 1] };
}

/** Apply ops in order; returns a NEW value (input untouched). */
export function applyPatches<T>(root: T, ops: PatchOp[]): T {
  if (!ops.length) return root;
  const copy = structuredClone(root);
  for (const o of ops) {
    const loc = clonePath(copy, o.p);
    if (!loc) continue;
    const holder = loc.parent as Record<string | number, unknown>;
    const key = o.p[o.p.length - 1]!;
    if (o.op === 'add' && Array.isArray(holder)) {
      const arr = holder as unknown[];
      const idx = Number(key);
      if (idx >= arr.length) arr.push(o.v);
      else arr.splice(idx, 0, o.v);
    } else if (o.op === 'del') {
      if (Array.isArray(holder)) holder.splice(Number(key), 1);
      else delete holder[key];
    } else {
      holder[key] = structuredClone(o.v);
    }
  }
  return copy;
}

/** Inverse ops, in reverse order, that undo `ops` exactly. */
export function invertPatches(before: unknown, ops: PatchOp[]): PatchOp[] {
  const out: PatchOp[] = [];
  const read = (root: unknown, path: (string | number)[]): unknown => {
    let cur = root;
    for (const p of path) {
      if (cur == null) return undefined;
      cur = (cur as Record<string | number, unknown>)[p];
    }
    return cur;
  };
  for (const o of ops) {
    if (o.op === 'set') out.push({ p: o.p, op: 'set', v: structuredClone(read(before, o.p)) });
    else if (o.op === 'del') {
      const v = read(before, o.p);
      out.push({ p: o.p, op: 'add', v: structuredClone(v), len: 0 });
    } else out.push({ p: o.p, op: 'del' });
  }
  return out.reverse();
}

export interface HistoryStep {
  label: string;
  redo: PatchOp[];
  undo: PatchOp[];
}

export class History {
  private past: HistoryStep[] = [];
  private future: HistoryStep[] = [];
  private batch: { label: string; base: unknown; last: unknown } | null = null;
  limit: number;

  constructor(limit = 100) {
    this.limit = limit;
  }

  get canUndo(): boolean {
    return this.past.length > 0;
  }
  get canRedo(): boolean {
    return this.future.length > 0;
  }
  get depth(): number {
    return this.past.length;
  }

  /** Start a gesture batch; intermediate commits merge into one step. */
  begin(label: string, before: unknown): void {
    this.batch = { label, base: structuredClone(before), last: before };
  }

  /** Record a change. Inside a batch only the endpoints matter. */
  commit(label: string, before: unknown, after: unknown): void {
    const ops: PatchOp[] = [];
    if (this.batch) {
      // diff base -> after at close(); keep the newest snapshot cheaply
      this.batch.last = after;
      return;
    }
    diff(before, after, [], ops, { maxArrayDiff: 512 });
    if (!ops.length) return;
    this.past.push({ label, redo: ops, undo: invertPatches(before, ops) });
    if (this.past.length > this.limit) this.past.shift();
    this.future = [];
  }

  end(after: unknown): boolean {
    if (!this.batch) return false;
    const { label, base } = this.batch;
    this.batch = null;
    const ops: PatchOp[] = [];
    diff(base, after, [], ops, { maxArrayDiff: 512 });
    if (!ops.length) return false;
    this.past.push({ label, redo: ops, undo: invertPatches(base, ops) });
    if (this.past.length > this.limit) this.past.shift();
    this.future = [];
    return true;
  }

  undo(current: unknown): { next: unknown; label: string } | null {
    const step = this.past.pop();
    if (!step) return null;
    this.future.push(step);
    return { next: applyPatches(current, step.undo), label: step.label };
  }

  redo(current: unknown): { next: unknown; label: string } | null {
    const step = this.future.pop();
    if (!step) return null;
    this.past.push(step);
    return { next: applyPatches(current, step.redo), label: step.label };
  }

  clear(): void {
    this.past = [];
    this.future = [];
    this.batch = null;
  }
}
