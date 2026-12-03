import { useState } from 'react';
import { AppTile } from './Icon';
import { useMachine } from '@/services/machine';
import { useWindows } from '@/services/windows';
import { useUi } from '@/services/ui';
import { getApp } from '@/services/appRegistry';
import { launchApp } from '@/services/launch';
import { useContextMenu } from './ContextMenu';
import { useT } from '@/services/i18n';
import type { Shortcut } from '@/types';

export function openWebsiteShortcut(sc: Shortcut) {
  if (sc.openMode === 'tab') window.open(sc.url, '_blank', 'noopener,noreferrer');
  else launchApp('browser', { url: sc.url, title: sc.label });
}

export function Dock() {
  const t = useT();
  const settings = useMachine((s) => s.settings);
  const pinnedApps = useMachine((s) => s.pinnedApps);
  const setPinnedApps = useMachine((s) => s.setPinnedApps);
  const shortcuts = useMachine((s) => s.shortcuts);
  const windows = useWindows((s) => s.windows);
  const activeId = useWindows((s) => s.activeId);
  const menu = useContextMenu();
  const [revealed, setRevealed] = useState(false);

  const size = settings.dockSize;
  const dockShortcuts = shortcuts.filter((s) => s.target === 'dock');
  const runningIds = [...new Set(windows.map((w) => w.appId))];
  const extras = runningIds.filter((id) => !pinnedApps.includes(id) && getApp(id));

  const handleClick = (appId: string) => {
    const wins = windows.filter((w) => w.appId === appId);
    const active = wins.find((w) => w.id === activeId);
    if (active && !active.minimized) return useWindows.getState().minimize(active.id);
    if (wins.length) {
      const top = wins.some((w) => w.minimized) ? wins.find((w) => w.minimized)! : wins.sort((a, b) => b.z - a.z)[0];
      useWindows.getState().focus(top.id);
    } else launchApp(appId);
    useUi.getState().closeOverlays();
  };

  const appItem = (key: string, appId: string) => {
    const app = getApp(appId);
    if (!app) return null;
    const isRunning = windows.some((w) => w.appId === appId);
    return (
      <button
        key={key}
        type="button"
        className={`dock__item ${isRunning ? 'is-running' : ''}`}
        onClick={() => handleClick(appId)}
        onContextMenu={(e) =>
          menu.open(e, [
            { label: `${t('common.open')} ${app.title}`, icon: 'arrow-right', run: () => handleClick(appId) },
            {
              label: t('dock.newWindow'),
              icon: 'plus',
              run: () => launchApp(appId),
              disabled: !!app.singleton && isRunning,
            },
            { label: '', separator: true },
            {
              label: 'Add to desktop',
              icon: 'monitor',
              run: () => useMachine.getState().addDesktopItem({ id: appId, kind: 'app' }),
            },
            {
              label: pinnedApps.includes(appId) ? t('dock.unpin') : t('dock.pin'),
              icon: pinnedApps.includes(appId) ? 'minus' : 'pin',
              run: () =>
                setPinnedApps(
                  pinnedApps.includes(appId) ? pinnedApps.filter((x) => x !== appId) : [...pinnedApps, appId],
                ),
            },
            {
              label: t('dock.close'),
              icon: 'close',
              danger: true,
              disabled: !isRunning,
              run: () => windows.filter((w) => w.appId === appId).forEach((w) => useWindows.getState().close(w.id)),
            },
          ])
        }
        aria-label={app.title}
      >
        <AppTile name={app.icon} size={size - 12} />
        <span className="dock__label">{app.title}</span>
      </button>
    );
  };

  const hidden = settings.dockAutoHide && !revealed;

  return (
    <>
      {settings.dockAutoHide ? (
        <div className="dock__hotzone" onMouseEnter={() => setRevealed(true)} aria-hidden="true" />
      ) : null}
      <nav
        className={`dock dock--${settings.dockPosition} ${hidden ? 'dock--hidden' : ''}`}
        aria-label={t('menu.apps')}
        onMouseLeave={() => settings.dockAutoHide && setRevealed(false)}
        style={{ ['--dock-size' as string]: `${size}px` }}
      >
        <div className="dock__inner">
          {pinnedApps.map((id) => appItem(`pin-${id}`, id))}
          {extras.length + dockShortcuts.length > 0 ? <span className="dock__sep" aria-hidden="true" /> : null}
          {extras.map((id) => appItem(`run-${id}`, id))}
          {dockShortcuts.map((sc) => (
            <button
              key={sc.id}
              type="button"
              className="dock__item"
              onClick={() => openWebsiteShortcut(sc)}
              aria-label={sc.label}
              onContextMenu={(e) =>
                menu.open(e, [
                  { label: t('common.open'), icon: 'arrow-right', run: () => openWebsiteShortcut(sc) },
                  {
                    label: t('dock.unpin'),
                    icon: 'minus',
                    run: () => useMachine.getState().updateShortcut(sc.id, { target: 'desktop' }),
                  },
                ])
              }
            >
              {sc.favicon || sc.icon?.startsWith('data:') ? (
                <img
                  src={sc.favicon ?? sc.icon}
                  alt=""
                  width={size - 22}
                  height={size - 22}
                  style={{ borderRadius: 'var(--radius-sm)' }}
                />
              ) : (
                <AppTile name={sc.icon ?? 'globe'} size={size - 12} />
              )}
              <span className="dock__label">{sc.label}</span>
            </button>
          ))}
          <span className="dock__sep" aria-hidden="true" />
          <button
            type="button"
            className={`dock__item ${windows.some((w) => w.appId === 'files') ? 'is-running' : ''}`}
            onClick={() => launchApp('files', { view: 'trash' })}
            aria-label="Trash"
          >
            <AppTile name="trash" size={size - 12} />
            <span className="dock__label">Trash</span>
          </button>
        </div>
      </nav>
      {menu.element}
    </>
  );
}
