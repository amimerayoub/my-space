import { create } from 'zustand';
import type { Toast } from '@/types';

/* Shell UI state: which overlay is open. Never persisted. */

export type PanelId = 'notifications' | 'quick' | 'calendar' | 'install' | null;

interface UiStore {
  launcher: boolean;
  search: boolean;
  panel: PanelId;
  switcher: boolean;
  overview: boolean;
  shortcuts: boolean;
  locked: boolean;
  shutdown: boolean;
  booting: boolean;
  volume: number;
  brightness: number;
  showDesktop: boolean;
  /** bump that tells a collection tile "open your folder popover now" */
  collectionPing: { id: string; at: number } | null;
  pingCollection: (id: string) => void;
  /** collection id awaiting the rename dialog */
  collectionRename: string | null;
  renameCollection: (id: string | null) => void;
  /** notification centre history for this session */
  logs: Toast[];
  pushLog: (t: Toast) => void;
  clearLogs: () => void;
  setLauncher: (v: boolean) => void;
  setSearch: (v: boolean) => void;
  setPanel: (p: PanelId) => void;
  togglePanel: (p: Exclude<PanelId, null>) => void;
  setSwitcher: (v: boolean) => void;
  setOverview: (v: boolean) => void;
  setShortcuts: (v: boolean) => void;
  setLocked: (v: boolean) => void;
  setShutdown: (v: boolean) => void;
  setBooting: (v: boolean) => void;
  setVolume: (v: number) => void;
  setBrightness: (v: number) => void;
  setShowDesktop: (v: boolean) => void;
  closeOverlays: () => void;
}

export const useUi = create<UiStore>((set, get) => ({
  launcher: false,
  collectionPing: null,
  pingCollection: (id) => set({ collectionPing: { id, at: Date.now() } }),
  collectionRename: null,
  renameCollection: (collectionRename) => set({ collectionRename }),
  search: false,
  panel: null,
  switcher: false,
  overview: false,
  shortcuts: false,
  locked: false,
  shutdown: false,
  booting: true,
  volume: 70,
  brightness: 100,
  showDesktop: false,
  logs: [],
  pushLog: (toast) => set((s) => ({ logs: [...s.logs.slice(-29), toast] })),
  clearLogs: () => set({ logs: [] }),
  setLauncher: (launcher) => set({ launcher, search: false, panel: null, overview: false, shortcuts: false }),
  setSearch: (search) => set({ search, launcher: false, panel: null, shortcuts: false }),
  setPanel: (panel) => set({ panel, launcher: false, search: false, shortcuts: false }),
  togglePanel: (p) => set((s) => ({ panel: s.panel === p ? null : p, launcher: false, search: false, shortcuts: false })),
  setSwitcher: (switcher) => set({ switcher }),
  setOverview: (overview) => set({ overview, launcher: false, panel: null }),
  setShortcuts: (shortcuts) => set({ shortcuts, launcher: false, search: false, panel: null }),
  setLocked: (locked) => set({ locked, launcher: false, search: false, panel: null }),
  setShutdown: (shutdown) => set({ shutdown }),
  setBooting: (booting) => set({ booting }),
  setVolume: (volume) => set({ volume }),
  setBrightness: (brightness) => set({ brightness }),
  setShowDesktop: (showDesktop) => set({ showDesktop }),
  closeOverlays: () => {
    const s = get();
    if (s.launcher || s.search || s.panel || s.overview || s.shortcuts) {
      set({ launcher: false, search: false, panel: null, overview: false, shortcuts: false });
    }
  },
}));
