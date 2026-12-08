import { create } from 'zustand';
import type { SnapZone, WindowRect, WindowState } from '@/types';
import { clampRect, snapRect, type Bounds } from '@/lib/geometry';

/* ---------------------------------------------------------------------------
   WindowManager — the only owner of window geometry and z-order. Apps never
   touch this store directly; they receive props from WindowFrame.
   ------------------------------------------------------------------------- */

const CASCADE = 28;

export interface OpenOptions {
  appId: string;
  title: string;
  iconUrl?: string;
  props?: Record<string, unknown>;
  size?: { w: number; h: number };
  singleton?: boolean;
  workspace?: number;
}

interface WindowsStore {
  windows: WindowState[];
  activeId: string | null;
  focusOrder: string[];
  activeWorkspace: number;
  nextZ: number;
  bounds: Bounds;
  workspaceCount: number;
  setBounds: (b: Bounds) => void;
  open: (opts: OpenOptions) => string;
  close: (id: string) => void;
  closeAll: () => void;
  focus: (id: string) => void;
  minimize: (id: string) => void;
  toggleMinimize: (id: string) => void;
  toggleMaximize: (id: string) => void;
  setRect: (id: string, rect: WindowRect, commit?: boolean) => void;
  moveBy: (id: string, dx: number, dy: number) => void;
  snap: (id: string, zone: SnapZone) => void;
  setTitle: (id: string, title: string) => void;
  patchProps: (id: string, props: Record<string, unknown>) => void;
  cycle: (dir: 1 | -1) => void;
  switchWorkspace: (n: number) => void;
  moveToWorkspace: (id: string, n: number) => void;
  hydrate: (data: Partial<Pick<WindowsStore, 'windows' | 'nextZ' | 'activeWorkspace' | 'focusOrder'>>) => void;
  serialize: () => { windows: WindowState[]; nextZ: number; activeWorkspace: number; focusOrder: string[] };
}

let seq = 0;
const uid = () => `w${Date.now().toString(36)}${(seq++).toString(36)}`;

function topZ(windows: WindowState[]) {
  return windows.reduce((max, w) => Math.max(max, w.z), 0);
}

export const useWindows = create<WindowsStore>((set, get) => ({
  windows: [],
  activeId: null,
  focusOrder: [],
  activeWorkspace: 0,
  nextZ: 10,
  bounds: { x: 0, y: 0, w: 1280, h: 720 },
  workspaceCount: 3,

  setBounds: (b) => set({ bounds: b }),

  open: ({ appId, title, iconUrl, props = {}, size, singleton, workspace }) => {
    const state = get();
    if (singleton) {
      const existing = state.windows.find((w) => w.appId === appId);
      if (existing) {
        get().focus(existing.id);
        if (existing.minimized) get().toggleMinimize(existing.id);
        return existing.id;
      }
    }
    const ws = workspace ?? state.activeWorkspace;
    const w = Math.min(size?.w ?? 880, state.bounds.w - 40);
    const h = Math.min(size?.h ?? 560, state.bounds.h - 40);
    // Cascade from the top-left, wrapping when the offset gets large.
    const offset = (state.windows.filter((x) => x.workspace === ws).length % 6) * CASCADE;
    const rect = clampRect(
      {
        x: state.bounds.x + 60 + offset,
        y: state.bounds.y + 40 + offset,
        w,
        h,
      },
      state.bounds,
    );
    const id = uid();
    const z = topZ(state.windows) + 1;
    const win: WindowState = {
      id,
      appId,
      title,
      iconUrl,
      workspace: ws,
      z,
      minimized: false,
      maximized: false,
      snap: null,
      restoreRect: null,
      props,
      createdAt: Date.now(),
      ...rect,
    };
    set({
      windows: [...state.windows, win],
      activeId: id,
      nextZ: z + 1,
      focusOrder: [id, ...state.focusOrder.filter((f) => f !== id)].slice(0, 40),
      activeWorkspace: ws,
    });
    return id;
  },

  close: (id) => {
    const state = get();
    const windows = state.windows.filter((w) => w.id !== id);
    const focusOrder = state.focusOrder.filter((f) => f !== id);
    const nextActive =
      state.activeId === id
        ? windows.filter((w) => w.workspace === state.activeWorkspace && !w.minimized).sort((a, b) => b.z - a.z)[0]
            ?.id ?? null
        : state.activeId;
    set({ windows, focusOrder, activeId: nextActive });
  },

  closeAll: () => set({ windows: [], activeId: null, focusOrder: [] }),

  focus: (id) => {
    const state = get();
    if (state.activeId === id) return;
    const z = state.nextZ;
    set({
      windows: state.windows.map((w) => (w.id === id ? { ...w, z, minimized: false } : w)),
      activeId: id,
      nextZ: z + 1,
      focusOrder: [id, ...state.focusOrder.filter((f) => f !== id)].slice(0, 40),
    });
  },

  minimize: (id) => {
    const state = get();
    const nextActive =
      state.windows
        .filter((w) => w.id !== id && w.workspace === state.activeWorkspace && !w.minimized)
        .sort((a, b) => b.z - a.z)[0]?.id ?? null;
    set({
      windows: state.windows.map((w) => (w.id === id ? { ...w, minimized: true } : w)),
      activeId: state.activeId === id ? nextActive : state.activeId,
    });
  },

  toggleMinimize: (id) => {
    const win = get().windows.find((w) => w.id === id);
    if (!win) return;
    if (win.minimized) get().focus(id);
    else get().minimize(id);
  },

  toggleMaximize: (id) => {
    const { windows, bounds } = get();
    set({
      windows: windows.map((w) => {
        if (w.id !== id) return w;
        if (w.maximized || w.snap) {
          const r = w.restoreRect ?? { x: w.x, y: w.y, w: w.w, h: w.h };
          return { ...w, ...r, maximized: false, snap: null, restoreRect: null };
        }
        return {
          ...w,
          restoreRect: { x: w.x, y: w.y, w: w.w, h: w.h },
          ...snapRect('top', bounds),
          maximized: true,
        };
      }),
    });
  },

  setRect: (id, rect, commit = true) =>
    set((state) => ({
      windows: state.windows.map((w) =>
        w.id === id ? { ...w, ...rect, ...(commit ? { snap: null, maximized: false } : {}) } : w,
      ),
    })),

  moveBy: (id, dx, dy) =>
    set((state) => ({
      windows: state.windows.map((w) =>
        w.id === id ? { ...w, x: w.x + dx, y: Math.max(0, w.y + dy) } : w,
      ),
    })),

  snap: (id, zone) => {
    const { windows, bounds } = get();
    set({
      windows: windows.map((w) => {
        if (w.id !== id) return w;
        if (!zone) {
          const r = w.restoreRect ?? w;
          return { ...w, ...r, snap: null, maximized: false, restoreRect: null };
        }
        return {
          ...w,
          restoreRect: w.restoreRect ?? { x: w.x, y: w.y, w: w.w, h: w.h },
          ...snapRect(zone, bounds),
          snap: zone,
          maximized: false,
        };
      }),
    });
  },

  setTitle: (id, title) =>
    set((state) => ({ windows: state.windows.map((w) => (w.id === id ? { ...w, title } : w)) })),

  patchProps: (id, props) =>
    set((state) => ({
      windows: state.windows.map((w) => (w.id === id ? { ...w, props: { ...w.props, ...props } } : w)),
    })),

  cycle: (dir) => {
    const { windows, activeWorkspace, focusOrder, activeId } = get();
    const list = focusOrder
      .map((id) => windows.find((w) => w.id === id))
      .filter((w): w is WindowState => !!w && w.workspace === activeWorkspace && !w.minimized);
    if (list.length < 2) return;
    const idx = list.findIndex((w) => w.id === activeId);
    const next = list[(idx + dir + list.length) % list.length];
    get().focus(next.id);
  },

  switchWorkspace: (n) =>
    set((state) => {
      const count = Math.max(1, state.workspaceCount);
      const ws = ((n % count) + count) % count;
      const candidate = state.windows
        .filter((w) => w.workspace === ws && !w.minimized)
        .sort((a, b) => b.z - a.z)[0];
      return { activeWorkspace: ws, activeId: candidate?.id ?? null };
    }),

  moveToWorkspace: (id, n) =>
    set((state) => ({
      windows: state.windows.map((w) => (w.id === id ? { ...w, workspace: n } : w)),
    })),

  hydrate: (data) =>
    set((state) => ({
      windows: data.windows ?? state.windows,
      nextZ: data.nextZ ?? topZ(data.windows ?? state.windows) + 1,
      activeWorkspace: data.activeWorkspace ?? 0,
      focusOrder: data.focusOrder ?? [],
      activeId: (data.windows ?? []).filter((w) => !w.minimized)[0]?.id ?? null,
    })),

  serialize: () => {
    const { windows, nextZ, activeWorkspace, focusOrder } = get();
    return { windows, nextZ, activeWorkspace, focusOrder };
  },
}));

export function windowById(id: string | null) {
  if (!id) return undefined;
  return useWindows.getState().windows.find((w) => w.id === id);
}
