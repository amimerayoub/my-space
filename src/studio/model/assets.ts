import { idb } from '@/lib/idb';
import type { AssetRef } from '../model/types';

/* ---------------------------------------------------------------------------
   Asset store: content-hash addressed Blobs in the shared IndexedDB 'blobs'
   store. Uploads dedupe by SHA-256; documents only ever hold hashes + a small
   AssetRef index (name, mime, size, intrinsic dimensions). Nothing is inlined
   as base64, so a 4K image costs one blob no matter how many pages use it.
 ------------------------------------------------------------------------- */

const PREFIX = 'studio:';

export async function hashBlob(blob: Blob): Promise<string> {
  const buf = await blob.arrayBuffer();
  const digest = await crypto.subtle.digest('SHA-256', buf);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export interface StoredAsset extends AssetRef {
  blob: Blob;
}

/** Store (or reuse) a blob; returns its hash. */
export async function putAsset(blob: Blob, kind: AssetRef['kind'], name: string, dims?: { w: number; h: number }): Promise<AssetRef> {
  const hash = await hashBlob(blob);
  const exists = await idb.get<Blob>('blobs', PREFIX + hash);
  if (!exists) await idb.put('blobs', PREFIX + hash, blob);
  const ref: AssetRef = { hash, kind, name, mime: blob.type || 'application/octet-stream', bytes: blob.size, w: dims?.w, h: dims?.h };
  await idb.put('meta', PREFIX + hash, ref);
  return ref;
}

export async function getAssetBlob(hash: string): Promise<Blob | null> {
  return (await idb.get<Blob>('blobs', PREFIX + hash)) ?? null;
}

export async function getAssetRef(hash: string): Promise<AssetRef | null> {
  return (await idb.get<AssetRef>('meta', PREFIX + hash)) ?? null;
}

export async function dropAsset(hash: string): Promise<void> {
  await idb.delete('blobs', PREFIX + hash);
  await idb.delete('meta', PREFIX + hash);
}

/** All studio asset refs (storage manager / free-up-space list). */
export async function listAssetRefs(): Promise<AssetRef[]> {
  const all = await idb.getAll<AssetRef>('meta');
  return all.filter((r) => r && typeof r === 'object' && 'hash' in r && typeof r.hash === 'string');
}
