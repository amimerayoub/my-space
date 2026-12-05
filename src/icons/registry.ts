import pack from '../../public/icons.json';
import type { ResolvedMode } from '@/types';

/* ---------------------------------------------------------------------------
   Icon registry — the only place that knows where app artwork lives.

   public/icons.json is the pack manifest: one entry per app id, with a path
   per theme and per pixel size. Dropping two files into /icons/{light,dark}
   and adding one entry here is all it takes to give a new app real artwork;
   nothing in the UI hard-codes a path.
   ------------------------------------------------------------------------- */

export type IconTheme = ResolvedMode; // 'light' | 'dark'
export type IconSet = 'auto' | IconTheme;

export interface IconEntry {
  name: string;
  light: Record<string, string>;
  dark: Record<string, string>;
}

/** Bump `_rev` in public/icons.json when the files are replaced: it is the
 * cache-busting query, and the service worker reads the same field, so the two
 * can never disagree. */
const { _rev: ICON_REVISION, ...entriesRaw } = pack as unknown as { _rev: string } & Record<string, IconEntry>;

/** Sizes present in the pack, ascending. */
const SIZES = [16, 32, 64, 128, 256] as const;

const entries = entriesRaw;

/** Below this the smoked set loses contrast on black, so the white set wins. */
const TINY_SLOT = 24;

let overrides: Record<string, IconEntry> = {};

/** A theme pack may replace artwork; applyTheme pushes its `icons` map here.
 * Resolution order is pack override → default pack → FallbackIcon. */
export function setIconOverrides(map: Record<string, IconEntry> | undefined) {
  overrides = map ?? {};
}

export function iconIds(): string[] {
  return Object.keys(entries);
}

export function hasIcon(id: string): boolean {
  return Boolean(entries[id] ?? overrides[id]);
}

export function iconLabel(id: string): string {
  return entries[id]?.name ?? id;
}

function asset(path: string): string {
  const base = import.meta.env.BASE_URL ?? '/';
  const url = `${base.endsWith('/') ? base : `${base}/`}${path.replace(/^\/?/, '')}`;
  return `${url}?v=${ICON_REVISION}`;
}

/**
 * The file to load for a `slot` CSS-pixel box at `dpr`, or null when the id has
 * no artwork (the caller renders FallbackIcon). Never upscales: the smallest
 * file that covers slot*dpr wins, and if nothing does, the largest available.
 */
export function getIconUrl(id: string, theme: IconTheme, slot: number, dpr = 1): string | null {
  const entry = overrides[id] ?? entries[id];
  if (!entry) return null;
  // Tiny chrome slots (titlebar, tray, notifications) use the white set in both
  // themes; see the pack README.
  // An override may ship only some sizes; fall back to the default set for the
  // rest instead of losing the artwork at the missing size.
  const pickSet = (t: IconTheme): Record<string, string> => {
    const own = entry[t];
    const base = entries[id]?.[t];
    return own && base ? { ...base, ...own } : (own ?? base ?? {});
  };
  const set = slot <= TINY_SLOT ? pickSet('light') : pickSet(theme);
  const sizes = Object.keys(set)
    .map(Number)
    .filter((n) => Number.isFinite(n))
    .sort((a, b) => a - b);
  if (!sizes.length) return null;
  const need = Math.max(1, Math.round(slot * dpr));
  const pick = sizes.find((s) => s >= need) ?? sizes[sizes.length - 1];
  return asset(set[pick]);
}

/** srcset for 1x/2x/3x, deduped, with the density the browser should pick. */
export function getIconSrcSet(id: string, theme: IconTheme, slot: number): string {
  const seen = new Map<string, string>();
  for (const dpr of [1, 2, 3]) {
    const url = getIconUrl(id, theme, slot, dpr);
    if (url && !seen.has(url)) seen.set(url, `${dpr}x`);
  }
  return [...seen].map(([url, d]) => `${url} ${d}`).join(', ');
}

/** Files worth warming before the first paint: the Start clover and the dock. */
export function criticalIconUrls(theme: IconTheme, ids: string[], slot: number): string[] {
  const out = new Set<string>();
  for (const id of ['emu', ...ids]) {
    const url = getIconUrl(id, theme, slot);
    if (url) out.add(url);
  }
  return [...out];
}

/** Warm the other theme's dock sizes so a mode swap never flashes empty tiles.
 *  new Image() rather than <link rel=preload>: the browser counts it as usage,
 *  so nothing warns, and the decode is already done when the swap happens. */
export function preloadOtherTheme(theme: IconTheme, ids: string[]): void {
  if (typeof Image === 'undefined') return;
  const other: IconTheme = theme === 'dark' ? 'light' : 'dark';
  for (const id of new Set(['emu', ...ids])) {
    const url = getIconUrl(id, other, 44, 2);
    if (!url) continue;
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
  }
}

export const ICON_SIZES = SIZES;
