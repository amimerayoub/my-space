import { useEffect, useRef, useState } from 'react';
import { Icon } from './Icon';
import { AppIcon } from './AppIcon';
import { useMachine } from '@/services/machine';
import { useUi } from '@/services/ui';
import { useT, useI18n } from '@/services/i18n';
import { useWindows } from '@/services/windows';
import { getApp } from '@/services/appRegistry';
import { launchApp } from '@/services/launch';
import { useContextMenu, type MenuItem } from './ContextMenu';
import { lockMachine, restartMachine, shutDown } from '@/services/power';
import { isStandalone } from '@/services/device';
import { installDismissed } from '@/services/install';

/* ---------------------------------------------------------------------------
   Top bar / menu bar. GNOME-inspired by default, macOS-inspired when chosen.
   Right-click the clock or the window title for the usual window actions.
   ------------------------------------------------------------------------- */

function useClock() {
  const [now, setNow] = useState(() => new Date());
  const showSeconds = useMachine((s) => s.settings.showSeconds);
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), showSeconds ? 1000 : 10_000);
    return () => window.clearInterval(id);
  }, [showSeconds]);
  return now;
}

function useOnline() {
  const [online, setOnline] = useState(() => navigator.onLine);
  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, []);
  return online;
}

/** Show the install nudge on phones, in a browser tab, until acted on. */
function useShowInstall(): boolean {
  const phone = useMachine((s) => s.phone);
  const [dismissed, setDismissed] = useState(true);
  useEffect(() => {
    let live = true;
    const refresh = () => void installDismissed().then((d) => live && setDismissed(d));
    refresh();
    window.addEventListener('emu:install-available', refresh);
    return () => {
      live = false;
      window.removeEventListener('emu:install-available', refresh);
    };
  }, []);
  return phone && !dismissed && !isStandalone();
}

interface MenuDef {
  label: string;
  items: MenuItem[];
}

export function TopBar() {
  const showInstall = useShowInstall();
  const t = useT();
  const locale = useI18n((s) => s.locale);
  const now = useClock();
  const online = useOnline();
  const clock24h = useMachine((s) => s.settings.clock24h);
  const showSeconds = useMachine((s) => s.settings.showSeconds);
  const layout = useMachine((s) => s.settings.layout);
  const panel = useUi((s) => s.panel);
  const launcherOpen = useUi((s) => s.launcher);
  const windows = useWindows((s) => s.windows);
  const activeId = useWindows((s) => s.activeId);
  const activeWorkspace = useWindows((s) => s.activeWorkspace);
  const workspaceCount = useWindows((s) => s.workspaceCount);
  const [openMenu, setOpenMenu] = useState<string | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const quickMenu = useContextMenu();

  useEffect(() => {
    if (!openMenu) return;
    const onDown = (e: MouseEvent) => {
      if (!menuRef.current?.contains(e.target as Node)) setOpenMenu(null);
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpenMenu(null);
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [openMenu]);

  const activeWin = windows.find((w) => w.id === activeId);
  const activeApp = activeWin ? getApp(activeWin.appId) : undefined;

  const time = now.toLocaleTimeString(locale, {
    hour: '2-digit',
    minute: '2-digit',
    second: showSeconds ? '2-digit' : undefined,
    hour12: !clock24h,
  });
  const date = now.toLocaleDateString(locale, { weekday: 'short', day: 'numeric', month: 'short' });

  const menus: MenuDef[] = [
    {
      label: t('menu.file'),
      items: [
        {
          label: 'New window',
          icon: 'plus',
          run: () => activeApp && window.dispatchEvent(new CustomEvent('emu:new-window', { detail: activeApp.id })),
          disabled: !activeApp,
        },
        { label: 'Separator', separator: true },
        {
          label: 'Close window',
          icon: 'close',
          run: () => activeWin && useWindows.getState().close(activeWin.id),
          disabled: !activeWin,
        },
      ],
    },
    {
      label: t('menu.view'),
      items: [
        { label: t('shell.showDesktop'), icon: 'monitor', run: () => useUi.getState().setOverview(true) },
        {
          label: 'Toggle dark mode',
          icon: 'moon',
          run: () =>
            useMachine.getState().patchSettings({
              mode: useMachine.getState().settings.mode === 'dark' ? 'light' : 'dark',
            }),
        },
        { label: t('settings.appearance'), icon: 'palette', run: () => launchApp('settings', { section: 'appearance' }) },
      ],
    },
    {
      label: t('menu.window'),
      items: [
        { label: 'Next window', icon: 'chevron-right', run: () => useWindows.getState().cycle(1) },
        { label: 'Previous window', icon: 'chevron-left', run: () => useWindows.getState().cycle(-1) },
        { label: 'Minimise all', icon: 'minimize', run: () => windows.forEach((w) => useWindows.getState().minimize(w.id)) },
        { label: 'Close all windows', icon: 'close', run: () => useWindows.getState().closeAll() },
      ],
    },
    {
      label: t('menu.help'),
      items: [
        { label: 'Get Started', icon: 'sparkles', run: () => window.dispatchEvent(new CustomEvent('emu:get-started')) },
        { label: 'Keyboard shortcuts', icon: 'key', run: () => dispatchEvent(new CustomEvent('emu:shortcuts')) },
        { label: 'About this machine', icon: 'info', run: () => launchApp('settings', { section: 'about' }) },
      ],
    },
  ];

  const windowMenu = (e: React.MouseEvent) => {
    if (!activeWin) return;
    const id = activeWin.id;
    const store = useWindows.getState();
    quickMenu.open(e, [
      { label: 'Minimise', icon: 'minimize', run: () => store.minimize(id) },
      { label: activeWin.maximized ? 'Restore' : 'Maximise', icon: 'maximize', run: () => store.toggleMaximize(id) },
      { label: 'Snap left', icon: 'arrow-left', run: () => store.snap(id, 'left') },
      { label: 'Snap right', icon: 'arrow-right', run: () => store.snap(id, 'right') },
      { label: '', separator: true },
      { label: 'Close window', icon: 'close', danger: true, run: () => store.close(id) },
    ]);
  };

  return (
    <div className={`topbar ${layout === 'macos' ? 'topbar--mac' : ''}`} ref={menuRef}>
      <div className="topbar__group">
        <button
          type="button"
          className="topbar__btn start-btn"
          onClick={() => useUi.getState().setLauncher(!launcherOpen)}
          aria-label={`Start menu — ${t('menu.activities')}`}
          aria-expanded={launcherOpen}
          title={`${t('menu.apps')} — Super`}
        >
          <span className="start-btn__clover">
            {/* the clover is the button's only mark, so it is eager and named */}
            <AppIcon id="emu" size={layout === 'macos' ? 18 : 22} eager label={t('menu.apps')} />
          </span>
          <span className="hide-sm">{layout === 'macos' ? t('menu.apps') : t('menu.activities')}</span>
        </button>

        {layout === 'macos' ? (
          <span className="topbar__title">{activeApp ? activeApp.title : 'emu'}</span>
        ) : (
          <span
            className="topbar__app truncate"
            onContextMenu={(e) => {
              e.preventDefault();
              if (activeWin) windowMenu(e);
            }}
          >
            {activeWin ? activeWin.title : 'emu'}
          </span>
        )}

        {layout === 'macos' &&
          menus.map((menu) => (
            <div key={menu.label} style={{ position: 'relative' }}>
              <button
                type="button"
                className="topbar__btn"
                aria-haspopup="menu"
                aria-expanded={openMenu === menu.label}
                onClick={() => setOpenMenu(openMenu === menu.label ? null : menu.label)}
              >
                {menu.label}
              </button>
              {openMenu === menu.label ? (
                <div className="topbar-menu" role="menu">
                  {menu.items.map((item) =>
                    item.separator ? (
                      <span key={item.label} className="ctx-sep" role="separator" />
                    ) : (
                      <button
                        key={item.label}
                        type="button"
                        role="menuitem"
                        className="ctx-item"
                        disabled={item.disabled}
                        onClick={() => {
                          item.run?.();
                          setOpenMenu(null);
                        }}
                      >
                        {item.icon ? <Icon name={item.icon} size={14} /> : null}
                        {item.label}
                      </button>
                    ),
                  )}
                </div>
              ) : null}
            </div>
          ))}
      </div>

      <div className="spacer" />

      <div className="topbar__group">
        <div className="topbar__ws" role="tablist" aria-label={t('shell.workspaces')}>
          {Array.from({ length: workspaceCount }).map((_, i) => (
            <button
              key={i}
              type="button"
              role="tab"
              aria-selected={i === activeWorkspace}
              aria-label={`${t('shell.workspaces')} ${i + 1}`}
              className={`topbar__ws-dot ${i === activeWorkspace ? 'is-active' : ''}`}
              onClick={() => useWindows.getState().switchWorkspace(i)}
              onContextMenu={(e) =>
                quickMenu.open(e, [
                  ...Array.from({ length: workspaceCount }, (_, n) => ({
                    label: `${n === activeWorkspace ? '✓ ' : ''}${t('shell.workspaces')} ${n + 1}`,
                    icon: 'layers',
                    disabled: n === activeWorkspace,
                    run: () => useWindows.getState().switchWorkspace(n),
                  })),
                  { label: '', separator: true },
                  {
                    label: 'Move this window here',
                    icon: 'arrow-right',
                    disabled: !activeWin,
                    run: () => activeWin && useWindows.getState().moveToWorkspace(activeWin.id, i),
                  },
                ])
              }
            />
          ))}
        </div>

        <div className="topbar__status" aria-hidden="true">
          <Icon name="wifi" size={13} style={{ opacity: online ? 1 : 0.3 }} />
          <span className="hide-sm">{online ? 'Online' : 'Offline'}</span>
        </div>

        {showInstall && (
          <button
            type="button"
            className="topbar__btn topbar__install"
            onClick={() => useUi.getState().togglePanel('install')}
            aria-label={t('install.button')}
            aria-expanded={panel === 'install'}
            title={t('install.button')}
          >
            <Icon name="download" size={14} />
            <span>{t('install.button')}</span>
          </button>
        )}

        <button
          type="button"
          className="topbar__btn"
          onClick={() => useUi.getState().setSearch(true)}
          aria-label={t('common.search')}
          title="Search (Ctrl/Cmd + K)"
        >
          <Icon name="search" size={14} />
        </button>

        <button
          type="button"
          className={`topbar__btn ${panel === 'notifications' ? 'is-accent' : ''}`}
          onClick={() => useUi.getState().togglePanel('notifications')}
          aria-label={t('shell.notifications')}
          aria-expanded={panel === 'notifications'}
          title={t('shell.notifications')}
        >
          <Icon name="bell" size={14} />
        </button>

        <button
          type="button"
          className={`topbar__btn ${panel === 'quick' ? 'is-accent' : ''}`}
          onClick={() => useUi.getState().togglePanel('quick')}
          aria-label={t('shell.quickSettings')}
          aria-expanded={panel === 'quick'}
          title={t('shell.quickSettings')}
        >
          <Icon name="sliders" size={14} />
        </button>

        <button
          type="button"
          className="topbar__clock"
          onClick={() => useUi.getState().togglePanel('calendar')}
          onContextMenu={(e) =>
            quickMenu.open(e, [
              { label: 'Calendar & clock', icon: 'calendar', run: () => useUi.getState().togglePanel('calendar') },
              {
                label: 'Date & time settings',
                icon: 'settings',
                run: () => launchApp('settings', { section: 'language' }),
              },
              { label: '', separator: true },
              { label: t('shell.lock'), icon: 'lock', run: () => void lockMachine() },
              { label: t('shell.restart'), icon: 'restart', run: () => void restartMachine() },
            ])
          }
          aria-label={`${date} ${time}`}
          aria-expanded={panel === 'calendar'}
        >
          <span className="topbar__clock-date">{date}</span>
          <span className="mono" style={{ marginInlineStart: 8 }}>
            {time}
          </span>
        </button>
      </div>
      {quickMenu.element}
    </div>
  );
}

/** Power and session actions, shared by the top bar, quick settings and the launcher. */
export function PowerMenu() {
  return (
    <div className="row">
      <button type="button" className="icon-btn" aria-label="Lock" title="Lock" onClick={() => void lockMachine()}>
        <Icon name="lock" size={16} />
      </button>
      <button type="button" className="icon-btn" aria-label="Restart" title="Restart" onClick={() => void restartMachine()}>
        <Icon name="restart" size={16} />
      </button>
      <button type="button" className="icon-btn" aria-label="Power off" title="Power off" onClick={shutDown}>
        <Icon name="power" size={16} />
      </button>
    </div>
  );
}
