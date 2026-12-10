import { getAssetBlob } from '../model/assets';

/* ---------------------------------------------------------------------------
   Decoded-bitmap cache with a hard byte budget. One proxy per (hash, size
   bucket): we never keep full 4K decodes at 0.5x zoom. Eviction closes the
   ImageBitmap for real memory release.
 ------------------------------------------------------------------------- */

const BUDGET = 200 * 1024 * 1024;
const BUDGET_LOW = 100 * 1024 * 1024;

interface Entry {
  bmp: ImageBitmap;
  bytes: number;
}

const cache = new Map<string, Entry>(); // key: hash@bucket
let used = 0;

function bucketFor(targetSide: number): number {
  // quantized proxy sizes: swaps happen at zoom thresholds, not every pixel
  for (const b of [128, 256, 512, 1024, 2048, 4096]) if (targetSide <= b) return b;
  return 4096;
}

export function imageCacheReset(): void {
  for (const e of cache.values()) e.bmp.close();
  cache.clear();
  used = 0;
}

export function imageCacheBytes(): number {
  return used;
}

/** Decode (or reuse) a proxy sized to cover `targetSide` source px. */
export async function getProxy(hash: string, targetSide: number, lowResource = false): Promise<ImageBitmap | null> {
  const bucket = bucketFor(lowResource ? Math.min(targetSide, 1024) : targetSide);
  const key = `${hash}@${bucket}`;
  const hit = cache.get(key);
  if (hit) {
    // refresh LRU position
    cache.delete(key);
    cache.set(key, hit);
    return hit.bmp;
  }
  const blob = await getAssetBlob(hash);
  if (!blob) return null;
  let bmp: ImageBitmap;
  try {
    bmp = await createImageBitmap(blob, { resizeWidth: bucket, resizeQuality: 'high' });
  } catch {
    bmp = await createImageBitmap(blob);
  }
  const bytes = bmp.width * bmp.height * 4;
  const budget = lowResource ? BUDGET_LOW : BUDGET;
  while (used + bytes > budget && cache.size > 1) {
    const oldestKey = cache.keys().next().value as string;
    const old = cache.get(oldestKey)!;
    old.bmp.close();
    cache.delete(oldestKey);
    used -= old.bytes;
  }
  if (bytes <= budget) {
    cache.set(key, { bmp, bytes });
    used += bytes;
  }
  return bmp;
}
