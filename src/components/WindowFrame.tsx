import {
  Component,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ErrorInfo,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react';
import type { AppDefinition, AppProps as AppPropsType, SnapZone, WindowRect, WindowState } from '@/types';
import { Icon } from './Icon';
import { AppIcon } from './AppIcon';
import { SiteFav } from './ShortcutIcon';
import { iconIdFor } from '@/services/appRegistry';
import { Button, Spinner } from './ui';
import { useContextMenu, type MenuItem } from './ContextMenu';
import { useWindows } from '@/services/windows';
import { useMachine } from '@/services/machine';
import { clampNum, snapRect, zoneForPointer, type Bounds } from '@/lib/geometry';

/* ---------------------------------------------------------------------------
   WindowFrame: dragging, resizing, snapping, maximise, minimise, focus.
   Geometry is committed to the window store on pointer-up; during a drag only
   local state changes, so the store stays quiet and 60 fps is easy.
   ------------------------------------------------------------------------- */

interface Props {
  win: WindowState;
  app: AppDefinition;
  bounds: Bounds;
  active: boolean;
  layout: 'gnome' | 'macos';
  onPreview: (rect: WindowRect | null) => void;
  onMinimize: () => void;
  onToggleMax: () => void;
  onClose: () => void;
}

type DragMode =
  | { kind: 'move'; startX: number; startY: number; rect: WindowRect }
  | { kind: 'resize'; dir: string; startX: number; startY: number; rect: WindowRect }
  | null;

export function WindowFrame({
  win,
  app,
  bounds,
  active,
  layout,
  onPreview,
  onMinimize,
  onToggleMax,
  onClose,
}: Props) {
  const [live, setLive] = useState<WindowRect | null>(null);
  const liveRef = useRef<WindowRect | null>(null);
  const [dragging, setDragging] = useState(false);
  const drag = useRef<DragMode>(null);
  const activeLayout = layout === 'macos';

  const rect: WindowRect = live ?? { x: win.x, y: win.y, w: win.w, h: win.h };

  // Stable identity: apps keep setTitle in effect dependencies.
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const appProps = useMemo<AppPropsType>(
    () => ({
      windowId: win.id,
      appId: app.id,
      props: win.props,
      setTitle: (title: string) => useWindows.getState().setTitle(win.id, title),
      close: () => closeRef.current(),
    }),
    [win.id, win.props, app.id],
  );

  const updateLive = (next: WindowRect) => {
    liveRef.current = next;
    setLive(next);
  };

  const beginDrag = (e: ReactPointerEvent, mode: 'move' | 'resize', dir = '') => {
    if (e.button !== 0) return;
    if (win.maximized && mode === 'move') return;
    e.preventDefault();
    (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
    const startRect: WindowRect = win.maximized
      ? snapRect('top', bounds)
      : { x: win.x, y: win.y, w: win.w, h: win.h };
    drag.current =
      mode === 'move'
        ? { kind: 'move', startX: e.clientX, startY: e.clientY, rect: startRect }
        : { kind: 'resize', dir, startX: e.clientX, startY: e.clientY, rect: startRect };
    setDragging(true);
  };

  const onPointerMove = useCallback(
    (e: PointerEvent) => {
      const d = drag.current;
      if (!d) return;
      const dx = e.clientX - d.startX;
      const dy = e.clientY - d.startY;
      if (d.kind === 'move') {
        updateLive({
          x: d.rect.x + dx,
          y: Math.max(0, d.rect.y + dy),
          w: d.rect.w,
          h: d.rect.h,
        });
        const zone = zoneForPointer(e.clientX, e.clientY, bounds);
        onPreview(zone ? snapRect(zone, bounds) : null);
      } else {
        const { dir } = d;
        let { x, y, w, h } = d.rect;
        const minW = app.minSize?.w ?? 320;
        const minH = app.minSize?.h ?? 200;
        if (dir.includes('e')) w = clampNum(d.rect.w + dx, minW, bounds.w);
        if (dir.includes('s')) h = clampNum(d.rect.h + dy, minH, bounds.h);
        if (dir.includes('w')) {
          const nextW = clampNum(d.rect.w - dx, minW, d.rect.x + d.rect.w);
          x = d.rect.x + (d.rect.w - nextW);
          w = nextW;
        }
        if (dir.includes('n')) {
          const nextH = clampNum(d.rect.h - dy, minH, d.rect.y + d.rect.h);
          y = Math.max(0, d.rect.y + (d.rect.h - nextH));
          h = nextH;
        }
        updateLive({ x, y, w, h });
      }
    },
    [app.minSize, bounds, onPreview],
  );

  const endDrag = useCallback(
    (e: PointerEvent) => {
      const d = drag.current;
      drag.current = null;
      setDragging(false);
      onPreview(null);
      if (!d) return;
      const store = useWindows.getState();
      const finalRect = liveRef.current;
      if (d.kind === 'move') {
        const zone: SnapZone = zoneForPointer(e.clientX, e.clientY, bounds);
        if (zone) {
          store.snap(win.id, zone);
          liveRef.current = null;
          setLive(null);
          return;
        }
        if (finalRect) {
          if (finalRect.y <= -6) store.toggleMaximize(win.id);
          else store.setRect(win.id, { x: finalRect.x, y: Math.max(0, finalRect.y), w: finalRect.w, h: finalRect.h });
        }
      } else if (finalRect) {
        store.setRect(win.id, finalRect);
      }
      liveRef.current = null;
      setLive(null);
    },
    [bounds, onPreview, win.id],
  );

  const menu = useContextMenu();
  const titleMenu = (e: React.MouseEvent) => {
    const store = useWindows.getState();
    const items: MenuItem[] = [
      {
        label: win.maximized || win.snap ? 'Restore' : 'Maximise',
        icon: win.maximized ? 'restore' : 'maximize',
        shortcut: 'Ctrl/⌘ + Shift + ↑',
        run: onToggleMax,
      },
      { label: 'Minimise', icon: 'minimize', run: onMinimize },
      { label: '', separator: true },
      { label: 'Snap left', icon: 'arrow-left', run: () => store.snap(win.id, 'left') },
      { label: 'Snap right', icon: 'arrow-right', run: () => store.snap(win.id, 'right') },
      { label: 'Snap top (maximise)', icon: 'arrow-up', run: () => store.snap(win.id, 'top') },
      {
        label: 'Quarter: top-left',
        icon: 'grid',
        run: () => store.snap(win.id, 'tl'),
      },
      { label: 'Quarter: bottom-right', icon: 'grid', run: () => store.snap(win.id, 'br') },
      { label: '', separator: true },
      ...Array.from({ length: store.workspaceCount }).map((_, i) => ({
        label: `${i === win.workspace ? '✓ ' : ''}Workspace ${i + 1}`,
        icon: 'layers',
        disabled: i === win.workspace,
        run: () => {
          store.moveToWorkspace(win.id, i);
          store.switchWorkspace(i);
        },
      })),
      { label: '', separator: true },
      { label: 'Close window', icon: 'close', danger: true, shortcut: 'Ctrl/⌘ + W', run: onClose },
    ];
    menu.open(e, items);
  };

  useEffect(() => {
    if (!dragging) return;
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', endDrag);
    window.addEventListener('pointercancel', endDrag);
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', endDrag);
      window.removeEventListener('pointercancel', endDrag);
    };
  }, [dragging, onPointerMove, endDrag]);

  return (
    <div
      className={`window ${active ? 'is-active' : ''} ${dragging ? 'is-dragging' : ''} ${
        win.maximized ? 'is-maximized' : ''
      } ${win.minimized ? 'is-minimized' : ''}`}
      style={{ left: rect.x, top: rect.y, width: rect.w, height: rect.h, zIndex: win.z }}
      role="dialog"
      aria-label={win.title}
      onPointerDownCapture={() => useWindows.getState().focus(win.id)}
      data-window-id={win.id}
      data-app={win.appId}
      tabIndex={-1}
    >
      <div
        className="window__titlebar"
        onPointerDown={(e) => {
          // The controls live inside the bar, so a drag must not swallow them:
          // beginDrag calls preventDefault + setPointerCapture, which cancels the
          // button's click. Anything interactive keeps its own pointer events.
          if ((e.target as HTMLElement).closest('button, [role="menuitem"], input, select')) return;
          beginDrag(e, 'move');
        }}
        onDoubleClick={(e) => {
          if ((e.target as HTMLElement).closest('button')) return;
          if (!win.maximized) onToggleMax();
        }}
        onContextMenu={titleMenu}
      >
        {activeLayout ? (
          <div className="window__lights">
            <button type="button" className="light light--close" onClick={onClose} aria-label="Close">
              <Icon name="close" size={8} strokeWidth={3} />
            </button>
            <button type="button" className="light light--min" onClick={onMinimize} aria-label="Minimise">
              <Icon name="minimize" size={8} strokeWidth={3} />
            </button>
            <button
              type="button"
              className="light light--max"
              onClick={onToggleMax}
              aria-label={win.maximized ? 'Restore' : 'Maximise'}
            >
              <Icon name="maximize" size={7} strokeWidth={3} />
            </button>
          </div>
        ) : (
          <span className="window__icon">
            {win.iconUrl ? (
              <SiteFav url={win.iconUrl} label={win.title} size={16} />
            ) : (
              <AppIcon id={iconIdFor(app) ?? app.id} size={16} className="app-icon--tiny" label={app.title} />
            )}
          </span>
        )}
        <span className="window__title" onContextMenu={titleMenu}>
          {win.title}
        </span>
        {menu.element}
        {!activeLayout && (
          <div className="window__controls">
            <button type="button" className="window__btn" aria-label="Minimise" title="Minimise" onClick={onMinimize}>
              <Icon name="minimize" size={14} />
            </button>
            <button
              type="button"
              className="window__btn"
              aria-label={win.maximized ? 'Restore' : 'Maximise'}
              title={win.maximized ? 'Restore' : 'Maximise'}
              onClick={onToggleMax}
            >
              <Icon name={win.maximized ? 'restore' : 'maximize'} size={13} />
            </button>
            <button
              type="button"
              className="window__btn window__btn--close"
              aria-label="Close"
              title="Close"
              onClick={onClose}
            >
              <Icon name="close" size={14} />
            </button>
          </div>
        )}
      </div>

      <div className="window__body">
        <AppBoundary
          onCrash={() => undefined}
          title={app.title}
          renderFallback={(reload) => (
            <div className="app-crash">
              <p className="app-crash__title">{app.title} stopped responding</p>
              <p className="hint">The rest of the machine is fine. Your files are untouched.</p>
              <div className="row">
                <Button variant="primary" icon="refresh" onClick={reload}>
                  Reload app
                </Button>
                <Button
                  onClick={() =>
                    useMachine.getState().notify({
                      title: 'Crash details',
                      body: 'The error was written to the browser console.',
                      kind: 'info',
                    })
                  }
                >
                  Dismiss
                </Button>
              </div>
            </div>
          )}
        >
          <Suspense
            fallback={
              <div className="app-loading">
                <Spinner size={20} />
                <span>Opening {app.title}…</span>
              </div>
            }
          >
            <app.component {...appProps} />
          </Suspense>
        </AppBoundary>
      </div>

      {!win.maximized &&
        ['n', 's', 'e', 'w', 'nw', 'ne', 'sw', 'se'].map((dir) => (
          <div
            key={dir}
            className={`rz rz-${dir}`}
            onPointerDown={(e) => beginDrag(e, 'resize', dir)}
            aria-hidden="true"
          />
        ))}
    </div>
  );
}

/* --------------------------- error boundary ------------------------------ */

class AppErrorBoundary extends Component<
  { children: ReactNode; onCrash: () => void; renderFallback: (reload: () => void) => ReactNode },
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('[emu] app crashed', error, info.componentStack);
    this.props.onCrash();
  }
  reload = () => this.setState({ failed: false });
  render() {
    if (this.state.failed) return this.props.renderFallback(this.reload);
    return this.props.children;
  }
}

function AppBoundary({
  children,
  onCrash,
  renderFallback,
}: {
  children: ReactNode;
  onCrash: () => void;
  title: string;
  renderFallback: (reload: () => void) => ReactNode;
}) {
  return (
    <AppErrorBoundary onCrash={onCrash} renderFallback={renderFallback}>
      {children}
    </AppErrorBoundary>
  );
}
