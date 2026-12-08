import { useEffect, useRef, useState } from 'react';
import type { WindowRect } from '@/types';
import { useWindows } from '@/services/windows';
import { useMachine } from '@/services/machine';
import { getApp } from '@/services/appRegistry';
import { WindowFrame } from './WindowFrame';
import { EmptyState } from './ui';

/* ---------------------------------------------------------------------------
   The layer owns desktop bounds, stacking order and the snap preview.
   ------------------------------------------------------------------------- */

export function WindowsLayer() {
  const windows = useWindows((s) => s.windows);
  const activeWorkspace = useWindows((s) => s.activeWorkspace);
  const activeId = useWindows((s) => s.activeId);
  const bounds = useWindows((s) => s.bounds);
  const layout = useMachine((s) => s.settings.layout);
  const showDesktop = useMachine((s) => s.settings.showDesktopIcons);
  const [preview, setPreview] = useState<WindowRect | null>(null);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const measure = () => {
      const el = ref.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      useWindows.getState().setBounds({ x: 0, y: 0, w: Math.round(r.width), h: Math.round(r.height) });
    };
    measure();
    const ro = new ResizeObserver(measure);
    if (ref.current) ro.observe(ref.current);
    window.addEventListener('resize', measure);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, []);

  // minimized windows stay mounted so the shell can animate them away
  const layer = windows.filter((w) => w.workspace === activeWorkspace).sort((a, b) => a.z - b.z);
  const visible = layer.filter((w) => !w.minimized);

  return (
    <div className="windows-layer" ref={ref}>
      {preview ? (
        <div
          className="snap-preview"
          style={{ left: preview.x, top: preview.y, width: preview.w, height: preview.h }}
          aria-hidden="true"
        />
      ) : null}

      {visible.length === 0 ? (
        <div className="windows-empty">
          <EmptyState
            icon="layers"
            title={showDesktop ? 'A quiet desktop' : 'No windows on this workspace'}
            body="Press Ctrl/Cmd + K to search, or open the launcher from the dock."
          />
        </div>
      ) : null}

      {layer.map((win) => {
        const app = getApp(win.appId);
        if (!app) return null;
        return (
          <WindowFrame
            key={win.id}
            win={win}
            app={app}
            bounds={bounds}
            active={activeId === win.id}
            layout={layout}
            onPreview={setPreview}
            onMinimize={() => useWindows.getState().minimize(win.id)}
            onToggleMax={() => useWindows.getState().toggleMaximize(win.id)}
            onClose={() => useWindows.getState().close(win.id)}
          />
        );
      })}
    </div>
  );
}
