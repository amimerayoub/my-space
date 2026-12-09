/* ---------------------------------------------------------------------------
   Engine packs: optional heavier engines (secure: AES-256 + true redaction;
   latex: deferred) that are NOT part of the bundle. They download once, on an
   explicit click, from the same origin, are checksum-verified and cached in
   IndexedDB, so they work offline afterwards.

   Nothing here auto-downloads: saveData, slow connections and Low-resource
   mode all keep the button idle. Until a pack file is published, download()
   fails with an honest message and the tools show "Needs engine pack".
   ------------------------------------------------------------------------- */

export interface EnginePack {
  id: string;
  name: string;
  sizeBytes: number;
  sha256: string;
  url: string;
  tools: string[];
}

export const ENGINE_PACKS: EnginePack[] = [
  {
    id: 'secure',
    name: 'Secure engine (AES-256, true text redaction)',
    sizeBytes: 4.2 * 1024 * 1024,
    sha256: '', // filled when the pack file is published; empty = not published
    url: '/packs/secure-v1.wasm',
    tools: ['protect-pdf', 'change-pdf-password', 'restrict-pdf-permissions', 'unlock-pdf', 'redact-pdf', 'compress-pdf'],
  },
  {
    id: 'latex',
    name: 'LaTeX engine (deferred)',
    sizeBytes: 0,
    sha256: '',
    url: '',
    tools: ['latex-editor'],
  },
];

export type PackState = 'absent' | 'downloading' | 'ready' | 'error';

const listeners = new Set<() => void>();
const states = new Map<string, { state: PackState; progress: number; error?: string }>();

export function packStatus(id: string): { state: PackState; progress: number; error?: string } {
  return states.get(id) ?? { state: 'absent', progress: 0 };
}

export function onPackChange(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function set(id: string, v: { state: PackState; progress: number; error?: string }) {
  states.set(id, v);
  listeners.forEach((l) => l());
}

/** Refuse silent downloads on constrained connections. */
interface Conn { saveData?: boolean; effectiveType?: string }

export function packAutoAllowed(): boolean {
  const c = (navigator as Navigator & { connection?: Conn }).connection;
  if (c?.saveData) return false;
  if (c && /(^|-)2g/.test(c.effectiveType ?? '')) return false;
  return true;
}

async function sha256(buf: ArrayBuffer): Promise<string> {
  const h = await crypto.subtle.digest('SHA-256', buf);
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

const DB = 'emu-pdf-packs';

async function cachePack(id: string, blob: Blob): Promise<void> {
  const db = await new Promise<IDBDatabase>((res, rej) => {
    const q = indexedDB.open(DB, 1);
    q.onupgradeneeded = () => q.result.createObjectStore('packs');
    q.onsuccess = () => res(q.result);
    q.onerror = () => rej(q.error);
  });
  await new Promise<void>((res, rej) => {
    const tx = db.transaction('packs', 'readwrite');
    tx.objectStore('packs').put(blob, id);
    tx.oncomplete = () => res();
    tx.onerror = () => rej(tx.error);
  });
  db.close();
}

export async function loadCachedPack(id: string): Promise<Blob | null> {
  try {
    const db = await new Promise<IDBDatabase>((res, rej) => {
      const q = indexedDB.open(DB, 1);
      q.onupgradeneeded = () => q.result.createObjectStore('packs');
      q.onsuccess = () => res(q.result);
      q.onerror = () => rej(q.error);
    });
    const blob = await new Promise<Blob | null>((res, rej) => {
      const tx = db.transaction('packs', 'readonly');
      const r = tx.objectStore('packs').get(id);
      r.onsuccess = () => res((r.result as Blob) ?? null);
      r.onerror = () => rej(r.error);
    });
    db.close();
    return blob;
  } catch {
    return null;
  }
}

/** Explicit user click only. Verifies integrity before marking ready. */
export async function downloadPack(pack: EnginePack, onProgress?: (fraction: number) => void): Promise<void> {
  if (!pack.url || !pack.sha256) {
    set(pack.id, { state: 'error', progress: 0, error: 'This engine pack is not published yet. The tool stays in its safe fallback mode.' });
    return;
  }
  set(pack.id, { state: 'downloading', progress: 0 });
  try {
    const res = await fetch(pack.url);
    if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
    const reader = res.body.getReader();
    const chunks: Uint8Array[] = [];
    let got = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      got += value.length;
      onProgress?.(Math.min(1, got / pack.sizeBytes));
      set(pack.id, { state: 'downloading', progress: Math.min(1, got / pack.sizeBytes) });
    }
    const buf = new Uint8Array(got);
    let o = 0;
    for (const c of chunks) {
      buf.set(c, o);
      o += c.length;
    }
    const sum = await sha256(buf.buffer as ArrayBuffer);
    if (sum !== pack.sha256) throw new Error('checksum mismatch');
    await cachePack(pack.id, new Blob([buf]));
    set(pack.id, { state: 'ready', progress: 1 });
  } catch (err) {
    set(pack.id, { state: 'error', progress: 0, error: err instanceof Error ? err.message : 'download failed' });
  }
}

export async function removePack(id: string): Promise<void> {
  set(id, { state: 'absent', progress: 0 });
  try {
    const db = await new Promise<IDBDatabase>((res, rej) => {
      const q = indexedDB.open(DB, 1);
      q.onupgradeneeded = () => q.result.createObjectStore('packs');
      q.onsuccess = () => res(q.result);
      q.onerror = () => rej(q.error);
    });
    await new Promise<void>((res, rej) => {
      const tx = db.transaction('packs', 'readwrite');
      tx.objectStore('packs').delete(id);
      tx.oncomplete = () => res();
      tx.onerror = () => rej(tx.error);
    });
    db.close();
  } catch {
    /* nothing cached: fine */
  }
}

/** Is a pack's engine usable now (cached or downloaded)? */
export async function packAvailable(id: string): Promise<boolean> {
  const st = packStatus(id).state;
  if (st === 'ready') return true;
  const blob = await loadCachedPack(id);
  if (blob) set(id, { state: 'ready', progress: 1 });
  return !!blob;
}
