import type { ComponentType } from 'react';

/* ---------------------------------------------------------------------------
   Core shared types. Apps import from here only; the window manager never
   imports an app implementation directly (see services/appRegistry.ts).
   ------------------------------------------------------------------------- */

export type Mode = 'auto' | 'light' | 'dark';
export type ResolvedMode = 'light' | 'dark';
export type LayoutStyle = 'gnome' | 'macos';
export type Locale = 'en' | 'ar' | 'fr';

export interface WindowRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export type SnapZone = 'left' | 'right' | 'top' | 'bottom' | 'tl' | 'tr' | 'bl' | 'br' | null;

export interface WindowState extends WindowRect {
  id: string;
  appId: string;
  title: string;
  /** favicon tile for website shortcuts: shown instead of the app pack icon */
  iconUrl?: string;
  workspace: number;
  z: number;
  minimized: boolean;
  maximized: boolean;
  snap: SnapZone;
  /** geometry to restore when leaving maximize/snap */
  restoreRect: WindowRect | null;
  /** launch payload, e.g. { path: '/Documents/plan.md' } */
  props: Record<string, unknown>;
  createdAt: number;
}

export interface AppProps {
  windowId: string;
  appId: string;
  props: Record<string, unknown>;
  /** patch the window title / props from inside an app */
  setTitle: (title: string) => void;
  close: () => void;
}

export type AppCategory =
  | 'system'
  | 'productivity'
  | 'media'
  | 'internet'
  | 'utilities'
  | 'games'
  | 'tools';

export interface AppDefinition {
  id: string;
  title: string;
  /** registry key of the icon in components/Icon.tsx (fallback tile glyph) */
  icon: string;
  /** pack app id in public/icons.json; omit to reuse `id`, see src/icons/registry.ts */
  iconId?: string;
  category: AppCategory;
  component: ComponentType<AppProps>;
  /** lazy chunk; resolved by apps/index.ts */
  defaultSize?: { w: number; h: number };
  minSize?: { w: number; h: number };
  singleton?: boolean;
  /** file extensions this app can open, e.g. ['md', 'txt'] */
  fileTypes?: string[];
  /** e.g. ['ctrl+alt+t'] */
  shortcuts?: string[];
  keywords?: string[];
  /** shown in the launcher; false hides (e.g. hidden dialogs) */
  hidden?: boolean;
  /** not shown on touch/mobile mode */
  desktopOnly?: boolean;
  /** one-liner shown by the launcher rows, search results and the suite hub */
  description?: string;
  /** id of the collection (group) this app belongs to, see src/apps/collections.ts */
  collection?: string;
  /** shows a "New" badge in the launcher until the app has been opened once */
  isNew?: boolean;
  /** same dynamic import as `component`, exposed so the shell can
   * idle-prefetch one app without importing anything at module level */
  load?: () => Promise<unknown>;
}

/** A named group of apps shown as one unit in the launcher and on disk.
 * Adding a collection = one entry in src/apps/collections.ts + `collection`
 * fields on the apps. No UI code changes. */
export interface CollectionManifest {
  id: string;
  /** localized display name; en is required, others fall back to en */
  name: { en: string; fr?: string; ar?: string };
  description?: { en: string; fr?: string; ar?: string };
  /** app ids, in display order; ids with no registered app are skipped */
  apps: string[];
  /** how the group icon is drawn; only 'composite' (2x2 CSS tile) for now */
  iconMode: 'composite';
  defaultState: 'expanded' | 'collapsed';
  /** extra launcher/search terms that find the group itself */
  keywords?: string[];
  /** optional hidden app opened by "Open suite" (grid of cards + drop zone) */
  hubAppId?: string;
}

/** Per-collection user customization, persisted in IndexedDB with the machine. */
export interface CollectionOverride {
  /** force the group collapsed/expanded regardless of defaultState */
  collapsed?: boolean;
  /** custom display name */
  name?: string;
  /** apps the user removed from the group (they show flat) */
  hiddenApps?: string[];
  /** custom app order inside the group */
  order?: string[];
  /** dissolve the group: its apps render as ordinary flat entries */
  ungrouped?: boolean;
}

export interface ThemeTokens {
  [cssVar: `--${string}`]: string;
}

export interface ThemePack {
  id: string;
  name: string;
  author: string;
  version: string;
  description?: string;
  /** partial token overrides per mode */
  tokens: { dark: ThemeTokens; light: ThemeTokens };
  wallpaper?: { dark?: string; light?: string };
  /** replace pack artwork for specific apps: id -> { light|dark: { size: path } } */
  icons?: Record<string, { light?: Record<string, string>; dark?: Record<string, string> }>;
  chrome?: 'glass' | 'solid';
  radius?: 'tight' | 'round';
}

export interface VNode {
  id: string;
  parentId: string | null;
  name: string;
  kind: 'file' | 'folder';
  mime: string;
  size: number;
  createdAt: number;
  updatedAt: number;
  /** text content, when the file is textual and small */
  text?: string;
  /** key in the blobs store for binary content */
  blobKey?: string;
  /** set when the node sits in the trash */
  trashedAt?: number;
  originalParentId?: string | null;
  starred?: boolean;
}

export interface Note {
  id: string;
  title: string;
  body: string;
  color: string;
  pinned: boolean;
  tags: string[];
  createdAt: number;
  updatedAt: number;
  /** shown as a sticky note on the desktop */
  onDesktop?: boolean;
  desktopPos?: { x: number; y: number };
}

export interface Shortcut {
  id: string;
  label: string;
  url: string;
  icon?: string;
  /** data URL of a cached favicon */
  favicon?: string;
  target: 'desktop' | 'dock';
  openMode: 'window' | 'tab';
  createdAt: number;
}

export interface Toast {
  id: string;
  /** set when the notification is filed in the notification centre */
  createdAt?: number;
  title: string;
  body?: string;
  kind: 'info' | 'success' | 'warning' | 'error';
  /** ms; 0 = sticky */
  timeout?: number;
  action?: { label: string; run: () => void };
}

export interface Settings {
  mode: Mode;
  themePack: string;
  accent: string | null;
  layout: LayoutStyle;
  locale: Locale;
  wallpaper: string | null;
  wallpaperDim: number;
  transparency: number;
  blur: number;
  iconSize: number;
  dockSize: number;
  /** which artwork set to use regardless of mode */
  iconSet: 'auto' | 'light' | 'dark';
  iconShadows: boolean;
  /** thin hairline ring drawn around every app icon */
  iconOutline: boolean;
  dockPosition: 'bottom' | 'left' | 'right';
  dockAutoHide: boolean;
  fontScale: number;
  /** 'auto' runs lite on phones; lite = no blur, no animation, capped processing */
  performance: 'auto' | 'full' | 'lite';
  reducedMotion: boolean;
  highContrast: boolean;
  clock24h: boolean;
  showSeconds: boolean;
  firstRunDone: boolean;
  lockPinHash: string | null;
  pinSalt: string | null;
  backupReminder: boolean;
  lastBackupAt: number | null;
  weatherConsent: boolean;
  analytics: boolean;
  showDesktopIcons: boolean;
}

export interface ToolEntry {
  id: string;
  name: string;
  description: string;
  icon: string;
  /** pack app id for the artwork; native tools inherit their app's iconId */
  iconId?: string;
  category: 'security' | 'pdf' | 'image' | 'text' | 'dev';
  mode: 'embedded' | 'external' | 'native';
  url?: string;
  appId?: string;
  /** third-party services need an explicit warning before a file is sent */
  thirdParty?: boolean;
  note?: string;
}

export interface SessionState {
  windows: WindowState[];
  nextZ: number;
  activeWorkspace: number;
  focusOrder: string[];
}
