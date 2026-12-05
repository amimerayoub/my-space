import { idb, requestPersistence } from '@/lib/idb';
import type { SessionState } from '@/types';
import { defaultPinned, seedNotes, useMachine } from './machine';
import { useWindows } from './windows';
import { vfs } from './vfs';

/* ---------------------------------------------------------------------------
   Persistence: hydrate on boot, debounce writes to IndexedDB, and guard
   against two tabs corrupting each other through a Web Lock write token.
   ------------------------------------------------------------------------- */

const SCHEMA_VERSION = 2;
const WRITE_DELAY = 350;

let writerToken: (() => void) | null = null;
let isWriter = false;
let saveTimer: number | undefined;
let detach: (() => void) | null = null;
let channel: BroadcastChannel | null = null;

export function isWriteOwner() {
  return isWriter;
}

export async function hydrateMachine(): Promise<void> {
  const [machine, session, version] = await Promise.all([
    idb.get<Record<string, unknown>>('state', 'machine'),
    idb.get<SessionState>('state', 'session'),
    idb.get<number>('meta', 'schemaVersion'),
  ]);

  // v2: the 1.0 icon sizes were too big for the dock and the desktop grid. A
  // stored value that still equals the old default means the slider was never
  // moved, so it is safe to bring it down; a deliberate choice is left alone.
  if (machine && (version ?? 1) < 2) {
    const st = machine.settings as Record<string, number> | undefined;
    if (st) {
      if (st.iconSize === 64) st.iconSize = 44;
      if (st.dockSize === 56) st.dockSize = 44;
    }
  }
  if ((version ?? 1) < SCHEMA_VERSION) await idb.put('meta', 'schemaVersion', SCHEMA_VERSION);

  if (machine) {
    useMachine.getState().hydrate(machine as never);
  } else {
    useMachine.getState().hydrate({
      settings: { ...useMachine.getState().settings, firstRunDone: false },
      notes: seedNotes,
      pinnedApps: defaultPinned,
    });
  }
  if (session?.windows) useWindows.getState().hydrate(session);

  await vfs.init();
  await requestPersistence();
}

export async function saveMachine(): Promise<void> {
  if (!isWriter) return;
  await idb.put('state', 'machine', useMachine.getState().serialize());
}

export async function saveSession(): Promise<void> {
  if (!isWriter) return;
  await idb.put('state', 'session', useWindows.getState().serialize());
}

export async function saveAll(): Promise<void> {
  if (!isWriter) return;
  await Promise.all([saveMachine(), saveSession()]);
}

function scheduleSave() {
  if (!isWriter) return;
  window.clearTimeout(saveTimer);
  saveTimer = window.setTimeout(() => {
    void saveAll();
  }, WRITE_DELAY);
}

/** Subscribe to both stores; returns an unsubscribe function. */
export function attachPersistence(): () => void {
  if (detach) return detach;
  const unsubMachine = useMachine.subscribe(scheduleSave);
  const unsubWindows = useWindows.subscribe(scheduleSave);
  const onHide = () => {
    if (document.visibilityState === 'hidden') void saveAll();
  };
  document.addEventListener('visibilitychange', onHide);
  window.addEventListener('pagehide', () => void saveAll());
  detach = () => {
    unsubMachine();
    unsubWindows();
    document.removeEventListener('visibilitychange', onHide);
  };
  return detach;
}

/**
 * Claim the single-writer token for this origin. Resolves true when this tab
 * owns persistence, false when another tab is already running the machine.
 */
export function claimWriter(): Promise<boolean> {
  if (isWriter) return Promise.resolve(true);
  if (!('locks' in navigator)) {
    isWriter = true;
    return Promise.resolve(true);
  }
  return new Promise<boolean>((resolve) => {
    navigator.locks
      .request('emu.writer', { mode: 'exclusive', ifAvailable: true }, (lock) => {
        if (!lock) {
          resolve(false);
          return;
        }
        isWriter = true;
        resolve(true);
        // Hold the lock for the lifetime of the tab.
        return new Promise<void>((release) => {
          writerToken = release;
        });
      })
      .catch(() => {
        isWriter = true;
        resolve(true);
      });
  });
}

export function releaseWriter(): void {
  writerToken?.();
  writerToken = null;
  isWriter = false;
}

/** Ask the owning tab to hand the machine over (used by the "take over" flow). */
export function startChannel(onHandover: () => void): () => void {
  if (!('BroadcastChannel' in window)) return () => {};
  channel = new BroadcastChannel('emu.machine');
  channel.onmessage = (e: MessageEvent<{ type: string }>) => {
    if (e.data?.type === 'takeover-request' && isWriter) {
      void saveAll().then(() => {
        releaseWriter();
        channel?.postMessage({ type: 'takeover-ready' });
        onHandover();
      });
    }
    if (e.data?.type === 'takeover-ready') {
      window.setTimeout(() => window.location.reload(), 150);
    }
  };
  return () => {
    channel?.close();
    channel = null;
  };
}

export function requestTakeover() {
  channel?.postMessage({ type: 'takeover-request' });
  // Fallback: if no owner answers, reload and try to claim ourselves.
  window.setTimeout(() => window.location.reload(), 1200);
}

export async function resetMachine(): Promise<void> {
  const stores = ['state', 'nodes', 'blobs', 'favicons', 'meta'] as const;
  for (const store of stores) await idb.clear(store);
  try {
    localStorage.removeItem('emu.theme');
    localStorage.removeItem('emu.firstRun');
  } catch {
    /* ignore */
  }
  window.location.reload();
}
