import { idb } from '@/lib/idb';

/* Small typed key/value store on top of IndexedDB, for scores, flags and
   app-level preferences that do not deserve their own object store. */

export const kv = {
  async get<T>(key: string, fallback: T): Promise<T> {
    try {
      const v = await idb.get<T>('state', `kv:${key}`);
      return v === undefined ? fallback : v;
    } catch {
      return fallback;
    }
  },
  async set<T>(key: string, value: T): Promise<void> {
    try {
      await idb.put('state', `kv:${key}`, value);
    } catch {
      /* quota or private mode */
    }
  },
  async remove(key: string): Promise<void> {
    try {
      await idb.delete('state', `kv:${key}`);
    } catch {
      /* ignore */
    }
  },
};
