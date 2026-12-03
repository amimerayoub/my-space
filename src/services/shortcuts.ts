import { useEffect } from 'react';
import { useUi } from './ui';
import { useWindows } from './windows';
import { launchApp } from './launch';
import { lockMachine } from './power';

/* ---------------------------------------------------------------------------
   Global keyboard shortcuts. Apps handle their own keys; this file only owns
   shell-level bindings so the two never fight.
   ------------------------------------------------------------------------- */

const mod = (e: KeyboardEvent) => e.metaKey || e.ctrlKey;

export interface ShortcutRow {
  keys: string;
  label: string;
}

export const SHORTCUTS:ShortcutRow[] = [
  { keys: 'Ctrl / ⌘ + K', label: 'Global search' },
  { keys: 'Super', label: 'Launcher' },
  { keys: 'Alt + Tab', label: 'Switch windows (hold Alt)' },
  { keys: 'Ctrl / ⌘ + Alt + T', label: 'Terminal' },
  { keys: 'Ctrl / ⌘ + Alt + L', label: 'Lock the machine' },
  { keys: 'Ctrl / ⌘ + Alt + ←/→', label: 'Previous / next workspace' },
  { keys: 'Ctrl / ⌘ + Shift + D', label: 'Show desktop / activities' },
  { keys: 'Ctrl / ⌘ + Shift + ↑', label: 'Maximise focused window' },
  { keys: 'Ctrl / ⌘ + Shift + ←/→', label: 'Snap focused window left / right' },
  { keys: 'Esc', label: 'Close the open panel or overlay' },
];

function activeId() {
  return useWindows.getState().activeId;
}

export function useGlobalShortcuts() {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const ui = useUi.getState();
      if (ui.locked || ui.booting || ui.shutdown) return;
      const inField = (e.target as HTMLElement | null)?.closest('input, textarea, select, [contenteditable]');

      if (e.key === 'Escape') {
        if (ui.search || ui.launcher || ui.panel || ui.overview) ui.closeOverlays();
        return;
      }
      if (mod(e) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        ui.setSearch(!ui.search);
        return;
      }
      if (e.key === 'Meta' && !e.repeat) {
        ui.setLauncher(!ui.launcher);
        return;
      }
      if (e.altKey && e.key === 'Tab') {
        e.preventDefault();
        ui.setSwitcher(true);
        useWindows.getState().cycle(e.shiftKey ? -1 : 1);
        return;
      }
      if (mod(e) && e.altKey && e.key.toLowerCase() === 't') {
        e.preventDefault();
        launchApp('terminal');
        return;
      }
      if (mod(e) && e.altKey && e.key.toLowerCase() === 'l') {
        e.preventDefault();
        void lockMachine();
        return;
      }
      if (mod(e) && e.altKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
        e.preventDefault();
        const s = useWindows.getState();
        s.switchWorkspace(s.activeWorkspace + (e.key === 'ArrowRight' ? 1 : -1));
        return;
      }
      if (mod(e) && e.shiftKey && e.key.toLowerCase() === 'd') {
        e.preventDefault();
        ui.setOverview(!ui.overview);
        return;
      }
      const win = activeId();
      if (!win || inField) return;
      if (mod(e) && e.shiftKey && (e.key === 'ArrowUp' || e.key.toLowerCase() === 'arrowup')) {
        e.preventDefault();
        useWindows.getState().toggleMaximize(win);
        return;
      }
      if (
        mod(e) &&
        e.shiftKey &&
        (e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key.toLowerCase() === 'arrowleft')
      ) {
        e.preventDefault();
        const left = e.key === 'ArrowLeft' || e.key.toLowerCase() === 'arrowleft';
        useWindows.getState().snap(win, left ? 'left' : 'right');
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'Alt') useUi.getState().setSwitcher(false);
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, []);
}

/** Used by the Alt+Tab rail: windows ordered by most recently focused. */
export function switcherList() {
  const { windows, activeWorkspace, focusOrder } = useWindows.getState();
  return focusOrder
    .map((id) => windows.find((w) => w.id === id))
    .filter((w): w is NonNullable<typeof w> => !!w && w.workspace === activeWorkspace);
}
