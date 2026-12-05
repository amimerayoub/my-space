import { useEffect, useRef, useState } from 'react';
import type { IconSet, IconTheme } from '@/icons/registry';
import { getIconSrcSet, getIconUrl, preloadOtherTheme } from '@/icons/registry';
import { useMachine } from '@/services/machine';
import { getApp, iconIdFor } from '@/services/appRegistry';
import { FallbackIcon } from './FallbackIcon';

/* ---------------------------------------------------------------------------
   AppIcon: the one way app artwork reaches the screen.

   Renders the pack PNG for an app id at the requested CSS size, picks the
   theme set from Settings (Auto follows the resolved mode), and degrades to a
   generated glass tile when the id has no artwork or the file fails to load.
   Every surface goes through this, so a theme swap is a src change on an
   already-sized box: no layout shift, no flash.
   ------------------------------------------------------------------------- */

export function useIconTheme(): IconTheme {
  const mode = useMachine((s) => s.settings.mode);
  const iconSet = useMachine((s) => (s.settings.iconSet ?? 'auto')) as IconSet;
  // `mode: 'auto'` also tracks prefers-color-scheme, which the store does not
  // know about, so mirror it here instead of reading the (already applied) DOM.
  const [systemDark, setSystemDark] = useState(() =>
    typeof window === 'undefined' ? true : window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? true
  );
  useEffect(() => {
    const mq = window.matchMedia?.('(prefers-color-scheme: dark)');
    if (!mq) return;
    const onChange = () => setSystemDark(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  // Auto follows the mode; 'auto' mode follows the device, which the store does
  // not track, hence the media-query mirror above.
  const theme =
    iconSet !== 'auto' ? iconSet : mode === 'dark' || (mode === 'auto' && systemDark) ? 'dark' : 'light';

  return theme;
}

/* Warming the other set is a job for the whole shell, not for each mounted
   icon: run it once per theme, and only for what is visible without scrolling
   (the Start clover and the dock). Doing it per instance downloaded the pack
   twice and every link warned "preloaded but not used". */
let warmed: string | null = null;

export function useIconWarmup(): void {
  const theme = useIconTheme();
  const pinned = useMachine((s) => s.pinnedApps);
  const done = useRef<string | null>(null);

  useEffect(() => {
    const key = `${theme}:${pinned.join(',')}`;
    if (done.current === key || warmed === key) return;
    done.current = key;
    const ids = pinned.map((id) => iconIdFor(getApp(id)) ?? id);
    const run = () => {
      if (warmed === key) return;
      warmed = key;
      preloadOtherTheme(theme, ids);
    };
    const w = window as Window & { requestIdleCallback?: (cb: () => void) => number };
    if (w.requestIdleCallback) {
      const handle = w.requestIdleCallback(run);
      return () => w.cancelIdleCallback?.(handle);
    }
    const timer = window.setTimeout(run, 1500);
    return () => window.clearTimeout(timer);
  }, [theme, pinned]);
}

interface Props {
  /** pack app id, e.g. 'browser' | 'text-editor' | 'emu' */
  id: string;
  /** the box in CSS pixels; the file is chosen from it and the DPR */
  size: number;
  /** accessible name; omit when a text label sits next to the icon */
  label?: string;
  /** dock, Start button, boot: fetch now rather than when scrolled into view */
  eager?: boolean;
  className?: string;
  /** line-icon key for the fallback tile, when the app has one */
  glyph?: string;
}

export function AppIcon({ id, size, label, eager = false, className, glyph }: Props) {
  const theme = useIconTheme();
  const [failed, setFailed] = useState(0);
  const dpr = typeof window === 'undefined' ? 1 : Math.min(3, window.devicePixelRatio || 1);
  const src = getIconUrl(id, theme, size, dpr);

  // A theme or id change is a new image, not a broken one.
  useEffect(() => setFailed(0), [id, theme]);

  if (!src || failed > 1) return <FallbackIcon label={label ?? id} size={size} glyph={glyph} />;

  // One retry means a request the browser has not already answered, so the
  // second attempt carries a marker; the third state is the fallback tile.
  const attempt = failed === 0 ? src : `${src}&retry=1`;
  const srcSet = failed === 0 ? getIconSrcSet(id, theme, size) : '';

  return (
    <img
      className={`app-icon${className ? ` ${className}` : ''}`}
      src={attempt}
      srcSet={srcSet || undefined}
      width={size}
      height={size}
      alt={label ? label : ''}
      aria-hidden={label ? undefined : true}
      draggable={false}
      decoding="async"
      loading={eager ? 'eager' : 'lazy'}
      onError={() => setFailed((n) => n + 1)}
    />
  );
}
