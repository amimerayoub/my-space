import type { Mode, ResolvedMode, Settings } from '@/types';
import { getPack } from '@/themes';
import { computeLite } from './device';
import { setIconOverrides } from '@/icons/registry';
import { ensureContrast, luminance, rgba, shade } from '@/lib/color';

/* ---------------------------------------------------------------------------
   ThemeService — applies mode, pack tokens, accent and accessibility flags.
   The choice is written to localStorage before paint (see index.html) and to
   IndexedDB (state/settings) for the full record.
   ------------------------------------------------------------------------- */

const applied = new Set<string>();
let mediaQuery: MediaQueryList | null = null;
let mediaHandler: (() => void) | null = null;

function setVar(name: string, value: string) {
  document.documentElement.style.setProperty(name, value);
  applied.add(name);
}

function clearVars() {
  for (const name of applied) document.documentElement.style.removeProperty(name);
  applied.clear();
}

export function resolveMode(mode: Mode): ResolvedMode {
  if (mode !== 'auto') return mode;
  const dark = window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? true;
  return dark ? 'dark' : 'light';
}

export function applyTheme(settings: Settings, onModeChange?: (mode: ResolvedMode) => void) {
  const resolved = resolveMode(settings.mode);
  const root = document.documentElement;
  const pack = getPack(settings.themePack);
  const tokens = pack.tokens[resolved];
  setIconOverrides(pack.icons as never);

  root.dataset.mode = resolved;
  root.dataset.pack = pack.id;
  root.dataset.chrome = pack.chrome ?? 'glass';
  root.dataset.contrast = settings.highContrast ? 'high' : 'normal';
  const lite = computeLite(settings, window.matchMedia('(max-width: 700px), (max-height: 480px) and (pointer: coarse)').matches);
  root.dataset.lite = lite ? '1' : '0';
  root.dataset.motion = settings.reducedMotion || lite ? 'reduced' : 'full';
  root.style.setProperty('--font-scale', String(settings.fontScale));

  clearVars();
  for (const [name, value] of Object.entries(tokens)) setVar(name, value);

  // Glass transparency and blur are user-tunable but stay inside safe bounds.
  setVar('--glass-blur', lite ? '0px' : `${Math.max(0, Math.min(24, settings.blur))}px`);
  setVar('--dock-size', `${Math.max(40, Math.min(80, settings.dockSize))}px`);
  setVar('--dock-icon-size', `${Math.max(36, Math.min(72, settings.dockSize - 12))}px`);
  setVar('--desk-icon-size', `${Math.max(48, Math.min(96, settings.iconSize))}px`);
  root.dataset.iconSet = settings.iconSet ?? 'auto';
  root.dataset.iconShadow = settings.iconShadows === false ? 'off' : 'on';
  root.dataset.iconOutline = settings.iconOutline ? 'on' : 'off';
  const surfaceAlpha = Math.max(0.02, Math.min(0.2, 0.05 + (100 - settings.transparency) / 500));
  setVar('--glass-surface', `rgba(255, 255, 255, ${surfaceAlpha.toFixed(3)})`);

  if (settings.accent) {
    const bg = getComputedStyle(root).getPropertyValue('--color-bg-secondary').trim() || '#000000';
    const accent = ensureContrast(settings.accent, bg, 4.5);
    setVar('--color-accent', accent);
    setVar('--color-accent-fill', accent);
    setVar('--color-accent-soft', rgba(accent, 0.12));
    setVar('--color-accent-glow', rgba(accent, 0.35));
    setVar('--color-accent-line', rgba(accent, 0.45));
    setVar('--color-on-accent', contrastInk(accent));
    setVar('--gradient-electric', `linear-gradient(135deg, ${shade(accent, -0.25)} 0%, ${accent} 100%)`);
  }

  const wallpaper = settings.wallpaper || pack.wallpaper?.[resolved];
  if (wallpaper) setVar('--wallpaper', `url("${wallpaper}") center / cover no-repeat`);

  // Keep the OS chrome in sync (mobile browser UI). index.html carries the two
  // media-scoped defaults; this one is appended last, so an explicit in-app
  // mode beats the device preference.
  let meta = document.head.querySelector<HTMLMetaElement>('meta[data-theme-color]');
  if (!meta) {
    meta = document.createElement('meta');
    meta.name = 'theme-color';
    meta.dataset.themeColor = '';
    document.head.append(meta);
  }
  meta.setAttribute('content', resolved === 'dark' ? '#0d0d0d' : '#f5f5f5');

  if (settings.mode === 'auto') {
    mediaQuery?.removeEventListener('change', mediaHandler as () => void);
    mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
    mediaHandler = () => {
      applyTheme(settings, onModeChange);
      onModeChange?.(resolveMode('auto'));
    };
    mediaQuery.addEventListener('change', mediaHandler);
  } else {
    mediaQuery?.removeEventListener('change', mediaHandler as () => void);
  }
}

function contrastInk(bg: string): string {
  // #001018 on cyan, #ffffff on deep blue — decided by luminance.
  return luminance(bg) > 0.35 ? '#001018' : '#ffffff';
}

/** Persist the small pre-paint subset; full settings go to IndexedDB. */
export function cacheThemeForBoot(settings: Settings) {
  try {
    localStorage.setItem(
      'emu.theme',
      JSON.stringify({
        mode: settings.mode,
        pack: settings.themePack,
        accent: settings.accent,
        fontScale: settings.fontScale,
      }),
    );
  } catch {
    /* storage may be disabled */
  }
}
