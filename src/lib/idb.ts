/* Minimal promise-based IndexedDB wrapper.
   Schema migrations live in services/storage.ts; this file only speaks IDB. */

export const DB_NAME = 'emu';
export const DB_VERSION = 3;

export const STORES = ['state', 'nodes', 'blobs', 'favicons', 'meta'] as const;
export type StoreName = (typeof STORES)[number];

let dbPromise: Promise<IDBDatabase> | null = null;

function upgrade(db: IDBDatabase, oldVersion: number) {
  if (!db.objectStoreNames.contains('state')) db.createObjectStore('state');
  if (!db.objectStoreNames.contains('nodes')) {
    const s = db.createObjectStore('nodes', { keyPath: 'id' });
    s.createIndex('parentId', 'parentId');
    s.createIndex('trashedAt', 'trashedAt');
  }
  if (!db.objectStoreNames.contains('blobs')) db.createObjectStore('blobs');
  if (!db.objectStoreNames.contains('favicons')) db.createObjectStore('favicons');
  if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta');
  void oldVersion;
}

export function openDB(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = (e) => upgrade(req.result, e.oldVersion);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error('IndexedDB upgrade blocked by another tab'));
  });
  return dbPromise;
}

function tx<T>(
  store: StoreName,
  mode: IDBTransactionMode,
  fn: (s: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  return openDB().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const t = db.transaction(store, mode);
        const req = fn(t.objectStore(store));
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      }),
  );
}

export const idb = {
  get<T>(store: StoreName, key: IDBValidKey): Promise<T | undefined> {
    return tx<T | undefined>(store, 'readonly', (s) => s.get(key) as IDBRequest<T | undefined>);
  },
  put<T>(store: StoreName, key: IDBValidKey, value: T, keyPath = false): Promise<IDBValidKey> {
    return tx<IDBValidKey>(store, 'readwrite', (s) =>
      keyPath ? s.put(value as unknown as never) : s.put(value, key),
    );
  },
  delete(store: StoreName, key: IDBValidKey): Promise<undefined> {
    return tx<undefined>(store, 'readwrite', (s) => s.delete(key));
  },
  getAll<T>(store: StoreName): Promise<T[]> {
    return tx<T[]>(store, 'readonly', (s) => s.getAll() as IDBRequest<T[]>);
  },
  getAllByIndex<T>(store: StoreName, index: string, value: IDBValidKey): Promise<T[]> {
    return tx<T[]>(store, 'readonly', (s) =>
      s.index(index).getAll(value) as unknown as IDBRequest<T[]>,
    );
  },
  clear(store: StoreName): Promise<undefined> {
    return tx<undefined>(store, 'readwrite', (s) => s.clear());
  },
  count(store: StoreName): Promise<number> {
    return tx<number>(store, 'readonly', (s) => s.count());
  },
};

/** Rough byte size of everything this origin stores, plus quota. */
export async function storageEstimate(): Promise<{
  usage: number;
  quota: number;
  persisted: boolean;
}> {
  let usage = 0;
  let quota = 0;
  let persisted = false;
  try {
    if (navigator.storage?.estimate) {
      const e = await navigator.storage.estimate();
      usage = e.usage ?? 0;
      quota = e.quota ?? 0;
    }
    if (navigator.storage?.persisted) persisted = await navigator.storage.persisted();
  } catch {
    /* estimate is best-effort */
  }
  return { usage, quota, persisted };
}

export async function requestPersistence(): Promise<boolean> {
  try {
    return (await navigator.storage?.persist?.()) ?? false;
  } catch {
    return false;
  }
}

/** Human-readable byte counts, one place for Files, Settings and Task Manager. */
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  const value = bytes / 1024 ** i;
  return `${value >= 10 || i === 0 ? Math.round(value) : value.toFixed(1)} ${units[i]}`;
}
