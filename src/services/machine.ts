import { create } from 'zustand';
import type { CollectionOverride, Note, Settings, Shortcut, Toast } from '@/types';
import { useUi } from './ui';

/* ---------------------------------------------------------------------------
   Machine state: settings, notes, shortcuts, desktop layout, toasts.
   Persisted to IndexedDB by services/persistence.ts.
   ------------------------------------------------------------------------- */

export const defaultSettings: Settings = {
  mode: 'auto',
  themePack: 'electric',
  accent: null,
  layout: 'gnome',
  locale: 'en',
  wallpaper: null,
  wallpaperDim: 0,
  transparency: 80,
  blur: 16,
  iconSize: 44,
  dockSize: 44,
  iconSet: 'auto',
  iconShadows: false,
  iconOutline: false,
  dockPosition: 'bottom',
  dockAutoHide: false,
  fontScale: 1,
  performance: 'auto',
  reducedMotion: false,
  highContrast: false,
  clock24h: false,
  showSeconds: false,
  firstRunDone: false,
  lockPinHash: null,
  pinSalt: null,
  backupReminder: true,
  lastBackupAt: null,
  weatherConsent: false,
  analytics: false,
  showDesktopIcons: true,
};

export interface DesktopItem {
  id: string;
  kind: 'app' | 'shortcut' | 'note' | 'collection';
}

export const defaultDesktopItems: DesktopItem[] = [
  { id: 'files', kind: 'app' },
  { id: 'notes', kind: 'app' },
  { id: 'terminal', kind: 'app' },
  { id: 'portfolio', kind: 'app' },
  { id: 'calculator', kind: 'app' },
  { id: 'settings', kind: 'app' },
];

const welcomeBody = `# Welcome to emu

This note lives in your browser. There is no account, no server and no sync.
IndexedDB keeps it on this device, and **export** is how you take it with you.

## Three things to try

1. Drag a window to the screen edge to snap it, or double-click its title bar.
2. Press **Ctrl/Cmd + K** and type \`calc 12*9\` or \`theme\`.
3. Add a website to the desktop: emu fetches its favicon and caches it.

> Open Settings → Storage to see how much space your machine uses.
`;

export const seedNotes: Note[] = [
  {
    id: 'note_welcome',
    title: 'Welcome to emu',
    body: welcomeBody,
    color: 'cyan',
    pinned: true,
    tags: ['start'],
    createdAt: Date.now(),
    updatedAt: Date.now(),
  },
  {
    id: 'note_ideas',
    title: 'Reading list',
    body: `- A Pattern Language — Christopher Alexander\n- The Design of Everyday Things — Don Norman\n- Thinking in Systems — Donella Meadows\n`,
    color: 'neutral',
    pinned: false,
    tags: [],
    createdAt: Date.now() - 86_400_000,
    updatedAt: Date.now() - 86_400_000,
  },
];

export const defaultPinned = ['files', 'notes', 'browser', 'calculator', 'terminal', 'settings', 'portfolio'];

interface MachineStore {
  settings: Settings;
  /** live device flag: small/coarse screen (not persisted) */
  phone: boolean;
  setPhone: (phone: boolean) => void;
  notes: Note[];
  shortcuts: Shortcut[];
  desktopItems: DesktopItem[];
  desktopPositions: Record<string, { x: number; y: number }>;
  pinnedApps: string[];
  /** launcher customizations per collection id (collapse, rename, ungroup…) */
  menuOverrides: Record<string, CollectionOverride>;
  /** apps opened at least once; drives the launcher "New" badge */
  seenApps: string[];
  toasts: Toast[];
  ready: boolean;

  patchSettings: (patch: Partial<Settings>) => void;
  resetSettings: () => void;

  upsertNote: (note: Partial<Note> & { id?: string }) => string;
  deleteNote: (id: string) => void;
  toggleNotePinned: (id: string) => void;
  moveNoteOnDesktop: (id: string, pos: { x: number; y: number }) => void;

  addShortcut: (s: Omit<Shortcut, 'id' | 'createdAt'>) => string;
  updateShortcut: (id: string, patch: Partial<Shortcut>) => void;
  removeShortcut: (id: string) => void;

  addDesktopItem: (item: DesktopItem) => void;
  removeDesktopItem: (item: DesktopItem) => void;
  moveDesktopItem: (key: string, pos: { x: number; y: number }) => void;
  setPinnedApps: (ids: string[]) => void;

  patchCollectionOverride: (collectionId: string, patch: Partial<CollectionOverride>) => void;
  resetCollectionOverride: (collectionId: string) => void;
  resetMenuLayout: () => void;
  markAppSeen: (appId: string) => void;

  notify: (t: Omit<Toast, 'id'>) => void;
  dismissToast: (id: string) => void;

  hydrate: (
    data: Partial<
      Pick<
        MachineStore,
        'settings' | 'notes' | 'shortcuts' | 'desktopItems' | 'desktopPositions' | 'pinnedApps' | 'menuOverrides' | 'seenApps'
      >
    >,
  ) => void;
  setReady: (ready: boolean) => void;
  serialize: () => unknown;
}

const uid = (p: string) => `${p}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;

export const useMachine = create<MachineStore>((set, get) => ({
  settings: defaultSettings,
  phone: false,
  setPhone: (phone: boolean) => set({ phone }),
  notes: [],
  shortcuts: [],
  desktopItems: defaultDesktopItems,
  desktopPositions: {},
  pinnedApps: defaultPinned,
  menuOverrides: {},
  seenApps: [],
  toasts: [],
  ready: false,

  patchSettings: (patch) => set((s) => ({ settings: { ...s.settings, ...patch } })),
  resetSettings: () => set({ settings: { ...defaultSettings } }),

  upsertNote: (note) => {
    const now = Date.now();
    const existing = note.id ? get().notes.find((n) => n.id === note.id) : undefined;
    const id = note.id ?? uid('note');
    const next: Note = {
      id,
      title: note.title ?? existing?.title ?? 'Untitled',
      body: note.body ?? existing?.body ?? '',
      color: note.color ?? existing?.color ?? 'neutral',
      pinned: note.pinned ?? existing?.pinned ?? false,
      tags: note.tags ?? existing?.tags ?? [],
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
      onDesktop: note.onDesktop ?? existing?.onDesktop,
      desktopPos: note.desktopPos ?? existing?.desktopPos,
    };
    set((s) => ({
      notes: existing ? s.notes.map((n) => (n.id === id ? next : n)) : [next, ...s.notes],
    }));
    return id;
  },

  deleteNote: (id) => set((s) => ({ notes: s.notes.filter((n) => n.id !== id) })),

  toggleNotePinned: (id) =>
    set((s) => ({
      notes: s.notes.map((n) => (n.id === id ? { ...n, pinned: !n.pinned, updatedAt: Date.now() } : n)),
    })),

  moveNoteOnDesktop: (id, pos) =>
    set((s) => ({
      notes: s.notes.map((n) => (n.id === id ? { ...n, onDesktop: true, desktopPos: pos } : n)),
    })),

  addShortcut: (s) => {
    const id = uid('sc');
    set((state) => ({
      shortcuts: [...state.shortcuts, { ...s, id, createdAt: Date.now() }],
    }));
    return id;
  },
  updateShortcut: (id, patch) =>
    set((s) => ({ shortcuts: s.shortcuts.map((x) => (x.id === id ? { ...x, ...patch } : x)) })),
  removeShortcut: (id) =>
    set((s) => ({
      shortcuts: s.shortcuts.filter((x) => x.id !== id),
      desktopItems: s.desktopItems.filter((i) => !(i.kind === 'shortcut' && i.id === id)),
    })),

  addDesktopItem: (item) =>
    set((s) =>
      s.desktopItems.some((i) => i.id === item.id && i.kind === item.kind)
        ? s
        : { desktopItems: [...s.desktopItems, item] },
    ),
  removeDesktopItem: (item) =>
    set((s) => ({
      desktopItems: s.desktopItems.filter((i) => !(i.id === item.id && i.kind === item.kind)),
    })),
  moveDesktopItem: (key, pos) => set((s) => ({ desktopPositions: { ...s.desktopPositions, [key]: pos } })),
  setPinnedApps: (ids) => set({ pinnedApps: ids }),

  patchCollectionOverride: (collectionId, patch) =>
    set((s) => ({
      menuOverrides: { ...s.menuOverrides, [collectionId]: { ...s.menuOverrides[collectionId], ...patch } },
    })),
  resetCollectionOverride: (collectionId) =>
    set((s) => {
      const next = { ...s.menuOverrides };
      delete next[collectionId];
      return { menuOverrides: next };
    }),
  resetMenuLayout: () => set({ menuOverrides: {} }),
  markAppSeen: (appId) =>
    set((s) => (s.seenApps.includes(appId) ? s : { seenApps: [...s.seenApps, appId] })),

  notify: (t) => {
    const id = uid('toast');
    const toast: Toast = { ...t, id, createdAt: Date.now() };
    set((s) => ({ toasts: [...s.toasts.slice(-4), toast] }));
    useUi.getState().pushLog(toast);
    const timeout = t.timeout ?? (t.kind === 'error' ? 7000 : 4200);
    if (timeout > 0) {
      window.setTimeout(() => {
        set((s) => ({ toasts: s.toasts.filter((x) => x.id !== id) }));
      }, timeout);
    }
  },
  dismissToast: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),

  hydrate: (data) =>
    set((s) => ({
      settings: { ...defaultSettings, ...(data.settings ?? {}) },
      notes: data.notes ?? s.notes,
      shortcuts: data.shortcuts ?? s.shortcuts,
      desktopItems: data.desktopItems ?? s.desktopItems,
      desktopPositions: data.desktopPositions ?? s.desktopPositions,
      pinnedApps: data.pinnedApps ?? s.pinnedApps,
      menuOverrides: data.menuOverrides ?? s.menuOverrides,
      seenApps: data.seenApps ?? s.seenApps,
    })),
  setReady: (ready) => set({ ready }),
  serialize: () => {
    const { settings, notes, shortcuts, desktopItems, desktopPositions, pinnedApps, menuOverrides, seenApps } = get();
    return { settings, notes, shortcuts, desktopItems, desktopPositions, pinnedApps, menuOverrides, seenApps };
  },
}));

export const notify = (t: Omit<Toast, 'id'>) => useMachine.getState().notify(t);
